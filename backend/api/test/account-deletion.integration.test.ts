import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { decryptEmailMessage } from "../src/modules/auth/email-outbox.js";
import { deletePrivateObject, readPrivateObject, storePrivateObject } from "../src/modules/domain/private-storage.js";
import { dispatchEmailDeliveryBatch } from "../src/modules/domain/email-delivery-worker.js";
import { dispatchPrivateObjectDeletionJobs } from "../src/modules/domain/private-object-deletion-worker.js";
import { prisma } from "../src/db/prisma.js";

const integrationEnabled = process.env.RUN_DB_INTEGRATION === "true";
const origin = "http://localhost:5173";
const password = "Correct-Horse-Battery-42!";

describe.skipIf(!integrationEnabled)("Self-service account deletion PostgreSQL integration", () => {
  let app: Express;
  const userIds = new Set<string>();
  const photoKeys = new Set<string>();
  const commercialEvidence = { purchases: [] as string[], acceptances: [] as string[], withdrawals: [] as string[], subscriptionContracts: [] as string[] };

  beforeAll(() => {
    app = createApp({ checkDatabase: async () => undefined });
  });

  afterAll(async () => {
    if (commercialEvidence.purchases.length) await prisma.qrTemplatePurchase.deleteMany({ where: { id: { in: commercialEvidence.purchases } } });
    if (commercialEvidence.acceptances.length) await prisma.termsAcceptance.deleteMany({ where: { id: { in: commercialEvidence.acceptances } } });
    if (commercialEvidence.withdrawals.length) await prisma.consumerWithdrawal.deleteMany({ where: { id: { in: commercialEvidence.withdrawals } } });
    if (commercialEvidence.subscriptionContracts.length) await prisma.subscriptionContract.deleteMany({ where: { id: { in: commercialEvidence.subscriptionContracts } } });
    if (userIds.size) {
      await prisma.healthRecord.deleteMany({ where: { animal: { is: { userId: { in: [...userIds] } } } } });
      await prisma.user.deleteMany({ where: { id: { in: [...userIds] } } });
    }
    await Promise.all([...photoKeys].map((key) => deletePrivateObject(key).catch(() => undefined)));
    await prisma.$disconnect();
  });

  it("requires password and explicit confirmation, removes the session, and leaves only an anonymous tombstone", async () => {
    const user = await prisma.user.create({
      data: {
        email: `account-deletion-${randomUUID()}@example.com`,
        passwordHash: await argon2.hash(password, {
          type: argon2.argon2id,
          memoryCost: 19_456,
          timeCost: 2,
          parallelism: 1,
        }),
        displayName: "Deletion Integration",
        emailVerifiedAt: new Date(),
      },
      select: { id: true, email: true },
    });
    userIds.add(user.id);

    const photoKey = await storePrivateObject("animal-photos", "jpg", Buffer.from([0xff, 0xd8, 0xff, 0x00]));
    photoKeys.add(photoKey);
    const animal = await prisma.animal.create({
      data: { userId: user.id, name: "Photo cleanup", species: "Test species", photoKey },
      select: { id: true },
    });
    const room = await prisma.animalLocation.create({
      data: { userId: user.id, kind: "room", name: "Deletion fixture room" },
      select: { id: true },
    });
    await prisma.animalLocation.create({
      data: { userId: user.id, parentId: room.id, kind: "rack", name: "Deletion fixture rack" },
    });
    await prisma.animalTransfer.create({
      data: {
        userId: user.id,
        animalId: animal.id,
        transferType: "sale",
        recipientName: "Deletion fixture",
        transferredAt: new Date(),
      },
    });
    await prisma.healthRecord.create({
      data: {
        animalId: animal.id,
        recordType: "visit",
        occurredAt: new Date(),
        title: "Deletion fixture health record",
      },
    });
    const inventoryItem = await prisma.inventoryItem.create({
      data: { userId: user.id, name: "Deletion fixture stock", category: "food", unit: "unit", quantityOnHand: 1 },
      select: { id: true },
    });
    await prisma.inventoryLot.create({
      data: {
        itemId: inventoryItem.id,
        quantityReceived: 1,
        quantityRemaining: 1,
        purchasedAt: new Date(),
      },
    });
    const [female, male] = await Promise.all([
      prisma.animal.create({ data: { userId: user.id, name: "Deletion fixture female", species: "Budgerigar", category: "birds", sex: "female" }, select: { id: true } }),
      prisma.animal.create({ data: { userId: user.id, name: "Deletion fixture male", species: "Budgerigar", category: "birds", sex: "male" }, select: { id: true } }),
    ]);
    const [dogMother, dogFather] = await Promise.all([
      prisma.animal.create({ data: { userId: user.id, name: "Deletion fixture mother", species: "Labrador", category: "dogs_cats", sex: "female" }, select: { id: true } }),
      prisma.animal.create({ data: { userId: user.id, name: "Deletion fixture father", species: "Labrador", category: "dogs_cats", sex: "male" }, select: { id: true } }),
    ]);
    const companionReproduction = await prisma.companionReproduction.create({
      data: {
        userId: user.id, femaleAnimalId: dogMother.id, maleAnimalId: dogFather.id,
        matedAt: new Date("2026-07-01"), pregnancyConfirmedAt: new Date("2026-08-01"),
        deliveredAt: new Date("2026-10-01"), status: "delivered",
        totalBorn: 1, liveBorn: 1, stillborn: 0,
      },
      select: { id: true },
    });
    const companionLitter = await prisma.companionLitter.create({
      data: {
        userId: user.id, reproductionId: companionReproduction.id,
        bornAt: new Date("2026-10-01"), totalBorn: 1, liveBorn: 1, stillborn: 0,
        puppies: { create: { ordinal: 1, name: "Deletion fixture puppy" } },
      },
      select: { id: true },
    });
    const companionPuppy = await prisma.companionLitterPuppy.findFirstOrThrow({ where: { litterId: companionLitter.id } });
    await prisma.companionPuppyWeight.create({
      data: { puppyId: companionPuppy.id, measuredAt: new Date("2026-10-02"), weightG: 410 },
    });
    await prisma.companionPuppyEvent.create({
      data: { puppyId: companionPuppy.id, occurredAt: new Date("2026-10-02"), kind: "vet_visit", title: "Deletion fixture check" },
    });

    const cycle = await prisma.reproductionCycle.create({
      data: { userId: user.id, parentAAnimalId: female.id, parentBAnimalId: male.id, name: "Deletion fixture cycle", startedOn: new Date() },
      select: { id: true },
    });
    await prisma.birdBreedingPair.create({
      data: { userId: user.id, femaleAnimalId: female.id, maleAnimalId: male.id, cycleId: cycle.id, pairedAt: new Date() },
    });
    await prisma.importJob.createMany({
      data: ["animals", "feedings", "inventory"].map((entityType) => ({
        userId: user.id,
        entityType,
        storageKey: "database-preview-report",
        status: "preview",
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        report: { validRows: [], errors: [] },
      })),
    });

    const purchaseEvidence = await prisma.qrTemplatePurchase.create({
      data: {
        userId: user.id,
        templateId: "classic",
        status: "paid",
        amountTotal: 149,
        currency: "eur",
        paidAt: new Date(),
        unlockedAt: new Date(),
        stripePaymentIntentId: "pi_account_deletion_" + randomUUID(),
        checkoutUrl: "https://checkout.stripe.com/c/pay/temporary",
        checkoutReturnPath: "/animals/" + animal.id,
      },
      select: { id: true },
    });
    commercialEvidence.purchases.push(purchaseEvidence.id);
    const pendingCheckout = await prisma.qrTemplatePurchase.create({
      data: {
        userId: user.id,
        templateId: "registry",
        status: "pending",
        checkoutUrl: "https://checkout.stripe.com/c/pay/pending-delete-test",
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
      select: { id: true },
    });
    commercialEvidence.purchases.push(pendingCheckout.id);
    const acceptanceEvidence = await prisma.termsAcceptance.create({
      data: {
        userId: user.id,
        termsVersion: "2026-12-31-v1.2",
        source: "registration",
        acceptedAt: new Date(),
      },
      select: { id: true },
    });
    commercialEvidence.acceptances.push(acceptanceEvidence.id);
    const withdrawalEvidence = await prisma.consumerWithdrawal.create({
      data: {
        userId: user.id,
        contractType: "qr_template",
        contractReference: purchaseEvidence.id,
        contractDescription: "Classic QR layout",
        contractConcludedAt: new Date(),
        requesterName: "Deletion Integration",
        confirmationEmail: user.email,
        declarationText: "I exercise my right of withdrawal.",
        submittedAt: new Date(),
        retentionExpiresAt: new Date(Date.now() + 10 * 365 * 24 * 60 * 60 * 1000),
      },
      select: { id: true },
    });
    commercialEvidence.withdrawals.push(withdrawalEvidence.id);
    const subscriptionContractEvidence = await prisma.subscriptionContract.create({
      data: {
        userId: user.id,
        stripeCustomerId: "cus_deletion_" + randomUUID(),
        stripeSubscriptionId: "sub_deletion_" + randomUUID(),
        billingInterval: "monthly",
        status: "canceled",
        contractConcludedAt: new Date(),
      },
      select: { id: true },
    });
    commercialEvidence.subscriptionContracts.push(subscriptionContractEvidence.id);

    const aquarium = await prisma.aquarium.create({
      data: { userId: user.id, name: "Deletion fixture aquarium", waterType: "freshwater", volumeLiters: 80 },
      select: { id: true },
    });
    await prisma.aquariumPopulationMovement.create({
      data: {
        toAquariumId: aquarium.id,
        speciesKey: "poecilia-reticulata",
        commonName: "Guppy",
        scientificName: "Poecilia reticulata",
        movementType: "introduction",
        quantity: 5,
        occurredAt: new Date(),
      },
    });

    const agent = request.agent(app);
    const csrf = (await agent.get("/api/v1/auth/csrf").expect(200)).body.csrfToken as string;
    const login = await agent
      .post("/api/v1/auth/login")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({ email: user.email, password })
      .expect(200);
    expect(login.headers["set-cookie"]).toBeDefined();

    await agent
      .delete("/api/v1/account")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({ confirmation: "DELETE" })
      .expect(400);
    expect(await prisma.user.count({ where: { id: user.id, accountStatus: "active", deletedAt: null } })).toBe(1);

    await agent
      .delete("/api/v1/account")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({ currentPassword: "not-the-password", confirmation: "DELETE" })
      .expect(401);
    expect(await prisma.user.count({ where: { id: user.id, accountStatus: "active", deletedAt: null } })).toBe(1);

    const pendingBlocked = await agent
      .delete("/api/v1/account")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({ currentPassword: password, confirmation: "DELETE" })
      .expect(409);
    expect(pendingBlocked.body.code).toBe("QR_CHECKOUT_IN_PROGRESS");
    expect(await prisma.user.count({ where: { id: user.id, accountStatus: "active", deletedAt: null } })).toBe(1);

    await prisma.qrTemplatePurchase.update({
      where: { id: pendingCheckout.id },
      data: { status: "expired", checkoutUrl: null },
    });
    const response = await agent
      .delete("/api/v1/account")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({ currentPassword: password, confirmation: "DELETE" })
      .expect(204);

    expect(response.headers["set-cookie"]).toBeDefined();
    const tombstone = await prisma.user.findUnique({ where: { id: user.id } });
    expect(tombstone).toMatchObject({ accountStatus: "deleted", displayName: "Account eliminato" });
    expect(tombstone?.email).toBe(`deleted+${user.id}@accounts-deleted.invalid`);
    expect(tombstone?.deletedAt).toBeInstanceOf(Date);
    const deletionConfirmation = await prisma.emailDeliveryAttempt.findFirstOrThrow({
      where: { userId: user.id, emailKind: "account_deletion_completed" },
    });
    expect(deletionConfirmation).toMatchObject({
      recipientEmail: user.email,
      status: "queued",
    });
    const deletionMessage = decryptEmailMessage(deletionConfirmation.encryptedMessage!);
    expect(deletionMessage.subject).toBe("Account Vivarqo eliminato");
    expect(deletionMessage.html).toContain("cancellazione fisica");
    expect(deletionMessage.html).toContain("10 anni");
    const deletionEmailSubjects: string[] = [];
    await dispatchEmailDeliveryBatch(new Date(), {
      async send(message) { deletionEmailSubjects.push(message.subject); },
    }, user.id);
    expect(deletionEmailSubjects).toContain("Account Vivarqo eliminato");
    expect(await prisma.emailDeliveryAttempt.findUniqueOrThrow({
      where: { id: deletionConfirmation.id },
      select: { status: true, recipientEmail: true, encryptedMessage: true },
    })).toMatchObject({ status: "sent", recipientEmail: null, encryptedMessage: null });
    const [detachedPurchase, detachedAcceptance, detachedWithdrawal, detachedSubscriptionContract] = await Promise.all([
      prisma.qrTemplatePurchase.findUniqueOrThrow({ where: { id: purchaseEvidence.id } }),
      prisma.termsAcceptance.findUniqueOrThrow({ where: { id: acceptanceEvidence.id } }),
      prisma.consumerWithdrawal.findUniqueOrThrow({ where: { id: withdrawalEvidence.id } }),
      prisma.subscriptionContract.findUniqueOrThrow({ where: { id: subscriptionContractEvidence.id } }),
    ]);
    expect(detachedPurchase).toMatchObject({ userId: null, checkoutUrl: null, checkoutReturnPath: null });
    expect(detachedPurchase.retentionExpiresAt?.getTime()).toBeGreaterThan(Date.now());
    expect(detachedAcceptance).toMatchObject({ userId: null });
    expect(detachedAcceptance.retentionExpiresAt?.getTime()).toBeGreaterThan(Date.now());
    expect(detachedWithdrawal).toMatchObject({ userId: null, requesterName: "Deletion Integration" });
    expect(detachedWithdrawal.retentionExpiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(detachedSubscriptionContract).toMatchObject({ userId: null, stripeSubscriptionId: expect.stringMatching(/^sub_deletion_/) });
    expect(detachedSubscriptionContract.retentionExpiresAt?.getTime()).toBeGreaterThan(Date.now());
    expect(await prisma.userSession.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.importJob.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.animalTransfer.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.healthRecord.count({ where: { animalId: animal.id } })).toBe(0);
    expect(await prisma.inventoryLot.count({ where: { item: { is: { userId: user.id } } } })).toBe(0);
    expect(await prisma.inventoryItem.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.birdBreedingPair.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.companionLitter.count({ where: { id: companionLitter.id } })).toBe(0);
    expect(await prisma.companionReproduction.count({ where: { id: companionReproduction.id } })).toBe(0);
    expect(await prisma.animalLocation.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.aquariumPopulationMovement.count({
      where: { OR: [{ fromAquariumId: aquarium.id }, { toAquariumId: aquarium.id }] },
    })).toBe(0);
    // The logical deletion committed first; the object is still present until
    // the post-commit worker consumes its outbox row.
    await expect(readPrivateObject(photoKey)).resolves.toBeInstanceOf(Buffer);
    const deletionJob = await prisma.privateObjectDeletionJob.findUniqueOrThrow({
      where: { storageKey: photoKey },
      select: { id: true, status: true },
    });
    expect(deletionJob.status).toBe("queued");
    const cleanup = await dispatchPrivateObjectDeletionJobs(deletionJob.id);
    expect(cleanup.claimed).toBe(1);
    expect(cleanup.deleted).toBe(1);
    expect(await prisma.privateObjectDeletionJob.findUniqueOrThrow({
      where: { id: deletionJob.id },
      select: { status: true },
    })).toMatchObject({ status: "completed" });
    await expect(readPrivateObject(photoKey)).rejects.toMatchObject({ statusCode: 404 });
  }, 45_000);
});
