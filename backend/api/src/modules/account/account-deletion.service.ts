import argon2 from "argon2";
import { randomBytes } from "node:crypto";
import { env } from "../../config/env.js";
import { prisma } from "../../db/prisma.js";
import { AppError } from "../../errors/app-error.js";
import { enqueuePrivateObjectDeletions } from "../domain/private-object-deletion.js";
import { createBrandedEmail, formatEmailDate, queueEmailMessage } from "../auth/email-outbox.js";

function providerError(): AppError {
  return new AppError(503, "ACCOUNT_DELETION_BILLING_UNAVAILABLE", "The subscription could not be safely cancelled. Contact support before deleting the account.");
}

async function cancelStripeSubscription(userId: string): Promise<void> {
  const subscription = await prisma.subscription.findUnique({
    where: { userId },
    select: { stripeSubscriptionId: true, status: true },
  });
  if (!subscription?.stripeSubscriptionId || subscription.status === "canceled") return;
  if (!env.STRIPE_SECRET_KEY) throw providerError();

  let response: Response;
  try {
    response = await fetch(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(subscription.stripeSubscriptionId)}`, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
        // Scope retries to the exact Stripe subscription: a later subscription
        // on the same account must not reuse the cached result for an older DELETE.
        "Idempotency-Key": `vivarqo-account-delete-${userId}-${subscription.stripeSubscriptionId}`,
      },
      signal: AbortSignal.timeout(15_000),
      redirect: "error",
    });
  } catch {
    throw providerError();
  }
  if (!response.ok && response.status !== 404) {
    await response.body?.cancel().catch(() => undefined);
    throw providerError();
  }
  await response.body?.cancel().catch(() => undefined);
  // Persist the provider-confirmed terminal state before the current entitlement
  // row is deleted below. The historical contract is the retained commercial
  // evidence and must not keep an obsolete "active" status after account erasure.
  await prisma.subscriptionContract.updateMany({
    where: { stripeSubscriptionId: subscription.stripeSubscriptionId },
    data: { status: "canceled" },
  });
}

export async function deleteUserAccount(userId: string, currentPassword: string): Promise<void> {
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null, accountStatus: "active" },
    select: { id: true, email: true, passwordHash: true, emailVerifiedAt: true, locale: true, timezone: true },
  });
  if (!user) throw new AppError(404, "ACCOUNT_NOT_FOUND", "Account not found");

  let validPassword = false;
  try {
    validPassword = await argon2.verify(user.passwordHash, currentPassword);
  } catch {
    validPassword = false;
  }
  if (!validPassword) throw new AppError(401, "INVALID_CREDENTIALS", "The current password is incorrect");

  // Do not detach an in-flight one-time QR payment: a late Stripe completion
  // would otherwise be unable to correlate the payment with its purchase row.
  // The user can retry account deletion once the Checkout webhook has made the
  // attempt terminal (paid, expired or failed).
  const pendingQrCheckout = await prisma.qrTemplatePurchase.findFirst({
    where: { userId, status: { in: ["creating", "pending"] } },
    select: { id: true },
  });
  if (pendingQrCheckout) {
    throw new AppError(
      409,
      "QR_CHECKOUT_IN_PROGRESS",
      "Complete, cancel or let the pending QR checkout expire before deleting the account",
    );
  }

  // Do not erase the verified mailbox or cascade-delete its outbox confirmation
  // while a paid QR digital supply is waiting for the durable-medium email.
  const pendingQrConfirmation = await prisma.qrTemplatePurchase.findFirst({
    where: { userId, status: "paid", unlockedAt: null },
    select: { id: true },
  });
  if (pendingQrConfirmation) {
    throw new AppError(
      409,
      "QR_CONFIRMATION_IN_PROGRESS",
      "Wait for the QR purchase confirmation email and template unlock before deleting the account",
    );
  }

  const anonymizedEmail = `deleted+${userId}@accounts-deleted.invalid`;
  const unusablePasswordHash = await argon2.hash(randomBytes(64).toString("hex"), {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });
  const now = new Date();

  // Cancel the external subscription before committing local erasure. If the
  // database transaction fails, the account and all files remain intact; a
  // retry safely repeats the idempotent Stripe DELETE.
  await cancelStripeSubscription(userId);

  await prisma.$transaction(async (tx) => {
    const [animals, cycles, eggs, documents, exports, imports] = await Promise.all([
      tx.animal.findMany({ where: { userId }, select: { id: true, photoKey: true } }),
      tx.reproductionCycle.findMany({ where: { userId }, select: { id: true } }),
      tx.egg.findMany({
        where: { clutch: { is: { cycle: { is: { userId } } } } },
        select: { photoKey: true },
      }),
      tx.document.findMany({ where: { userId }, select: { storageKey: true } }),
      tx.exportJob.findMany({ where: { userId, storageKey: { not: null } }, select: { storageKey: true } }),
      tx.importJob.findMany({ where: { userId }, select: { storageKey: true } }),
    ]);
    const animalIds = animals.map((animal) => animal.id);
    const cycleIds = cycles.map((cycle) => cycle.id);
    const storageKeys = [
      ...animals.flatMap((animal) => animal.photoKey ? [animal.photoKey] : []),
      ...eggs.flatMap((egg) => egg.photoKey ? [egg.photoKey] : []),
      ...documents.map((document) => document.storageKey),
      ...exports.flatMap((job) => job.storageKey ? [job.storageKey] : []),
      // Import previews are persisted in PostgreSQL; this sentinel is not an object key.
      ...imports.flatMap((job) => job.storageKey !== "database-preview-report" ? [job.storageKey] : []),
    ];

    // The outbox rows and account tombstone commit atomically. The worker only
    // deletes objects afterwards, so a rollback can never leave live DB rows
    // pointing to files that have already been removed.
    await enqueuePrivateObjectDeletions(tx, storageKeys);

    // Remove restrictive references before their parent records. Historical business
    // data is erased as a group; no animal/care/reproduction record is retained.
    await tx.publicShare.deleteMany({ where: { userId } });
    await tx.financeEntry.deleteMany({ where: { userId } });
    await tx.document.deleteMany({ where: { userId } });
    // These records use RESTRICT foreign keys to animals/cycles. Delete them
    // explicitly before their parents; relying on User cascades is insufficient
    // because account deletion keeps an anonymized tombstone row.
    await tx.animalTransfer.deleteMany({ where: { userId } });
    await tx.birdBreedingPair.deleteMany({ where: { userId } });
    if (animalIds.length) {
      await tx.healthRecord.deleteMany({ where: { animalId: { in: animalIds } } });
      await tx.animalGeneticTrait.deleteMany({
        where: { OR: [{ animalId: { in: animalIds } }, { sourceAnimalId: { in: animalIds } }] },
      });
      await tx.reproductiveEvent.deleteMany({ where: { animalId: { in: animalIds } } });
      await tx.feedingEntry.deleteMany({ where: { animalId: { in: animalIds } } });
      await tx.weightMeasurement.deleteMany({ where: { animalId: { in: animalIds } } });
      await tx.shedRecord.deleteMany({ where: { animalId: { in: animalIds } } });
      await tx.animalNote.deleteMany({ where: { animalId: { in: animalIds } } });
      await tx.animal.updateMany({
        where: { id: { in: animalIds } },
        data: { originClutchId: null, originOffspringBatchId: null },
      });
    }
    if (cycleIds.length) {
      await tx.reproductiveEvent.deleteMany({ where: { cycleId: { in: cycleIds } } });
      await tx.incubationLog.deleteMany({ where: { clutch: { is: { cycleId: { in: cycleIds } } } } });
      await tx.egg.deleteMany({ where: { clutch: { is: { cycleId: { in: cycleIds } } } } });
      await tx.offspringBatch.deleteMany({ where: { cycleId: { in: cycleIds } } });
      await tx.clutch.deleteMany({ where: { cycleId: { in: cycleIds } } });
      await tx.reproductionCycle.deleteMany({ where: { id: { in: cycleIds } } });
    }
    await tx.feedingEntry.deleteMany({ where: { session: { is: { userId } } } });
    await tx.feedingSession.deleteMany({ where: { userId } });
    await tx.task.deleteMany({ where: { userId } });
    await tx.reminderRule.deleteMany({ where: { userId } });
    await tx.stockMovement.deleteMany({ where: { item: { is: { userId } } } });
    await tx.inventoryLot.deleteMany({ where: { item: { is: { userId } } } });
    await tx.inventoryItem.deleteMany({ where: { userId } });
    await tx.companionLitter.deleteMany({ where: { userId } });
    await tx.companionReproduction.deleteMany({ where: { userId } });
    await tx.animal.deleteMany({ where: { userId } });
    await tx.animalLocationMove.deleteMany({ where: { userId } });
    // Locations form a self-referencing tree with RESTRICT parent links. Delete
    // leaves first so nested rack/room structures are removed without disabling FK checks.
    while (true) {
      const leaves = await tx.animalLocation.findMany({
        where: { userId, children: { none: {} } },
        select: { id: true },
      });
      if (leaves.length === 0) {
        const remaining = await tx.animalLocation.count({ where: { userId } });
        if (remaining > 0) throw new AppError(409, "ACCOUNT_LOCATION_TREE_INVALID", "Account locations could not be safely removed");
        break;
      }
      await tx.animalLocation.deleteMany({ where: { id: { in: leaves.map((leaf) => leaf.id) } } });
    }
    await tx.pushDeliveryAttempt.deleteMany({ where: { userId } });
    await tx.emailDeliveryAttempt.deleteMany({ where: { userId } });
    await tx.notification.deleteMany({ where: { userId } });
    await tx.notificationPreferences.deleteMany({ where: { userId } });
    await tx.userPreference.deleteMany({ where: { userId } });
    await tx.pushSubscription.deleteMany({ where: { userId } });
    await tx.importJob.deleteMany({ where: { userId } });
    await tx.exportJob.deleteMany({ where: { userId } });
    await tx.auditEvent.deleteMany({ where: { userId } });
    await tx.subscription.deleteMany({ where: { userId } });
    await tx.financeBudget.deleteMany({ where: { userId } });
    await tx.financeRecurrence.deleteMany({ where: { userId } });
    await tx.inventorySupplier.deleteMany({ where: { userId } });
    await tx.speciesBreedingProfile.deleteMany({ where: { userId } });
    await tx.geneticGene.deleteMany({ where: { userId } });
    await tx.aquariumCompatibilityRule.deleteMany({ where: { userId } });
    // Aquarium population movements have CHECK constraints that require a
    // valid source/destination pair. Remove the account's movement history
    // before deleting aquariums, otherwise ON DELETE SET NULL would create
    // invalid introduction/removal records.
    const ownedAquariums = await tx.aquarium.findMany({ where: { userId }, select: { id: true } });
    const ownedAquariumIds = ownedAquariums.map((aquarium) => aquarium.id);
    if (ownedAquariumIds.length) {
      await tx.aquariumPopulationMovement.deleteMany({
        where: { OR: [{ fromAquariumId: { in: ownedAquariumIds } }, { toAquariumId: { in: ownedAquariumIds } }] },
      });
    }
    await tx.aquarium.deleteMany({ where: { userId } });
    await tx.aviary.deleteMany({ where: { userId } });
    await tx.incubator.deleteMany({ where: { userId } });
    await tx.companionPolicy.deleteMany({ where: { userId } });
    await tx.companionCareLog.deleteMany({ where: { userId } });
    await tx.companionCareRecord.deleteMany({ where: { userId } });
    await tx.accountConfiguration.deleteMany({ where: { userId } });
    await tx.savedAnimalFilter.deleteMany({ where: { userId } });
    await tx.workspaceMembership.deleteMany({ where: { OR: [{ ownerUserId: userId }, { collaboratorUserId: userId }] } });
    await tx.workspaceInvitation.deleteMany({ where: { ownerUserId: userId } });
    await tx.authToken.deleteMany({ where: { userId } });
    await tx.userSession.deleteMany({ where: { userId } });

    // The durable subscription-contract history below is the retained commercial
    // evidence. Remove the single current-entitlement row and its webhook inbox
    // references so it is not left linked to the account tombstone.
    const currentSubscription = await tx.subscription.findUnique({
      where: { userId },
      select: { stripeCustomerId: true, stripeSubscriptionId: true },
    });
    const webhookReferenceFilters = [
      ...(currentSubscription?.stripeCustomerId ? [{ stripeCustomerId: currentSubscription.stripeCustomerId }] : []),
      ...(currentSubscription?.stripeSubscriptionId ? [{ stripeSubscriptionId: currentSubscription.stripeSubscriptionId }] : []),
    ];
    if (webhookReferenceFilters.length) {
      await tx.stripeWebhookEvent.deleteMany({ where: { OR: webhookReferenceFilters } });
    }
    await tx.subscription.deleteMany({ where: { userId } });

    // Detach legal/commercial evidence from the pseudonymised account record.
    // Keep only the transaction identifiers and declaration evidence required
    // for the approved retention window; clear transient Checkout return data.
    const commercialRetentionUntil = new Date(now);
    commercialRetentionUntil.setUTCFullYear(commercialRetentionUntil.getUTCFullYear() + 10);
    await Promise.all([
      tx.qrTemplatePurchase.updateMany({
        where: { userId },
        data: {
          userId: null,
          checkoutUrl: null,
          checkoutReturnPath: null,
          retentionExpiresAt: commercialRetentionUntil,
        },
      }),
      tx.termsAcceptance.updateMany({
        where: { userId },
        data: { userId: null, retentionExpiresAt: commercialRetentionUntil },
      }),
      tx.consumerWithdrawal.updateMany({
        where: { userId },
        data: { userId: null, retentionExpiresAt: commercialRetentionUntil },
      }),
      tx.subscriptionContract.updateMany({
        where: { userId },
        data: { userId: null, retentionExpiresAt: commercialRetentionUntil },
      }),
    ]);

    const updated = await tx.user.updateMany({
      where: { id: userId, deletedAt: null },
      data: {
        email: anonymizedEmail,
        displayName: "Account eliminato",
        passwordHash: unusablePasswordHash,
        locale: "it",
        timezone: "Europe/Rome",
        emailVerifiedAt: null,
        accountStatus: "deleted",
        deletedAt: now,
      },
    });
    if (updated.count !== 1) throw new AppError(409, "ACCOUNT_DELETION_CONFLICT", "Account deletion could not be completed because the account changed concurrently");

    // The confirmation is queued atomically with the tombstone, but targets the
    // previously verified mailbox because the account email is now anonymized.
    if (user.emailVerifiedAt) {
      const english = user.locale === "en";
      const completedAt = formatEmailDate(now, user.locale, user.timezone);
      await queueEmailMessage(tx, {
        userId,
        to: user.email,
        deliveryKey: "account-deletion:completed:" + user.id,
        emailKind: "account_deletion_completed",
        message: createBrandedEmail({
          locale: user.locale,
          title: english ? "Vivarqo account deleted" : "Account Vivarqo eliminato",
          paragraphs: english
            ? [
                "Your Vivarqo account was successfully deleted on " + completedAt + ". Access has been disabled and your account data has been removed or anonymized.",
                "Private files and stored documents have been queued for physical deletion. This storage cleanup runs asynchronously after the account deletion has completed.",
                "Some transaction, subscription, consent and withdrawal evidence is detached from your account and retained separately for the applicable legal period, currently up to 10 years.",
                "This confirmation was sent to the email address verified on your account before deletion.",
              ]
            : [
                "Il tuo account Vivarqo è stato eliminato correttamente il " + completedAt + ". L'accesso è stato disabilitato e i dati dell'account sono stati rimossi o anonimizzati.",
                "I file privati e i documenti archiviati sono stati messi in coda per la cancellazione fisica. La pulizia dello spazio di archiviazione viene completata in modo asincrono dopo l'eliminazione dell'account.",
                "Alcune evidenze relative a transazioni, abbonamento, consensi e richieste di recesso sono state separate dall'account e vengono conservate per il periodo legale applicabile, attualmente fino a 10 anni.",
                "Questa conferma è stata inviata all'indirizzo email verificato associato all'account prima dell'eliminazione.",
              ],
        }),
      });
    }
  });
}
