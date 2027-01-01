import type { RequestHandler } from "express";
import type { Prisma } from "../../generated/prisma/client.js";
import type { BillingEntitlementsDto } from "@vivarqo/contracts/settings";
import { env } from "../../config/env.js";
import { prisma } from "../../db/prisma.js";
import { AppError } from "../../errors/app-error.js";
import type { AuthContext } from "../auth/session.js";
import { assertQuotaWithinLimit, assertStorageWithinLimit, PlanLimitExceededError, resolveBillingEntitlements } from "./billing-policy.js";
import { getPrivateObjectSize } from "./private-storage.js";

const subscriptionSelect = { status: true, stripePriceId: true, currentPeriodEnd: true } as const;
function configuredPriceIds(): string[] {
  return [env.STRIPE_PRICE_MONTHLY_ID, env.STRIPE_PRICE_ANNUAL_ID, env.STRIPE_PRICE_ID]
    .filter((value): value is string => Boolean(value));
}
function policy(expectedPriceIds: readonly string[] = configuredPriceIds(), annualPriceId = env.STRIPE_PRICE_ANNUAL_ID) {
  return {
    accessMode: env.BILLING_ACCESS_MODE,
    pastDueGraceDays: env.BILLING_PAST_DUE_GRACE_DAYS,
    freeMaxAnimals: env.BILLING_FREE_MAX_ANIMALS,
    freeMaxDocuments: env.BILLING_FREE_MAX_DOCUMENTS,
    freeMaxStorageBytes: env.BILLING_FREE_MAX_STORAGE_BYTES,
    premiumMaxStorageBytes: env.BILLING_PREMIUM_MAX_STORAGE_BYTES,
    expectedPriceIds,
    annualPriceId,
  };
}

export async function hasPaidSubscriptionEntitlement(userId: string): Promise<boolean> {
  const [user, subscription] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { isPlatformAdmin: true } }),
    prisma.subscription.findUnique({ where: { userId }, select: subscriptionSelect }),
  ]);
  const entitlements = resolveBillingEntitlements(subscription, policy(), new Date(), user?.isPlatformAdmin === true);
  return entitlements.paidSubscription || entitlements.isPlatformAdmin;
}

type LegacyPhotoReference = { id: string; photoKey: string | null };

/**
 * Older releases stored only the private object key for animal and egg photos.
 * Persist their exact size once so quota reads and uploads count existing files,
 * including objects already living in S3.
 */
async function backfillPhotoBatch<T extends LegacyPhotoReference>(
  rows: T[],
  persist: (row: T, sizeBytes: bigint) => Promise<unknown>,
): Promise<void> {
  for (let offset = 0; offset < rows.length; offset += 8) {
    const sizes = await Promise.all(rows.slice(offset, offset + 8).map(async (row) => ({
      row,
      sizeBytes: await getPrivateObjectSize(row.photoKey!),
    })));
    await Promise.all(sizes.map(({ row, sizeBytes }) => persist(row, sizeBytes)));
  }
}

export async function backfillLegacyPhotoSizes(userId: string): Promise<void> {
  const backfillAnimals = async () => {
    while (true) {
      const rows = await prisma.animal.findMany({
        where: { userId, photoKey: { not: null }, photoSizeBytes: null },
        orderBy: { id: "asc" }, take: 100,
        select: { id: true, photoKey: true },
      });
      if (!rows.length) break;
      await backfillPhotoBatch(rows, (row, sizeBytes) => prisma.animal.updateMany({
        where: { id: row.id, userId, photoKey: row.photoKey, photoSizeBytes: null },
        data: { photoSizeBytes: sizeBytes },
      }));
    }
  };
  const backfillEggs = async () => {
    while (true) {
      const rows = await prisma.egg.findMany({
        where: {
          photoKey: { not: null }, photoSizeBytes: null,
          clutch: { is: { cycle: { is: { userId } } } },
        },
        orderBy: { id: "asc" }, take: 100,
        select: { id: true, photoKey: true },
      });
      if (!rows.length) break;
      await backfillPhotoBatch(rows, (row, sizeBytes) => prisma.egg.updateMany({
        where: { id: row.id, photoKey: row.photoKey, photoSizeBytes: null },
        data: { photoSizeBytes: sizeBytes },
      }));
    }
  };
  await Promise.all([backfillAnimals(), backfillEggs()]);
}

function privateDocumentStorageWhere(userId: string) {
  return {
    userId,
    OR: [
      { deletedAt: null },
      {
        deletedAt: { not: null },
        OR: [
          { deletionJob: { is: null } },
          { deletionJob: { is: { status: { not: "completed" } } } },
        ],
      },
    ],
  };
}

async function currentPrivateStorageBytes(tx: Prisma.TransactionClient, userId: string): Promise<bigint> {
  const [documents, animalPhotos, eggPhotos] = await Promise.all([
    tx.document.aggregate({ where: privateDocumentStorageWhere(userId), _sum: { sizeBytes: true } }),
    tx.animal.aggregate({ where: { userId, photoKey: { not: null } }, _sum: { photoSizeBytes: true } }),
    tx.egg.aggregate({
      where: { photoKey: { not: null }, clutch: { is: { cycle: { is: { userId } } } } },
      _sum: { photoSizeBytes: true },
    }),
  ]);
  return (documents._sum.sizeBytes ?? 0n) +
    (animalPhotos._sum.photoSizeBytes ?? 0n) +
    (eggPhotos._sum.photoSizeBytes ?? 0n);
}

export async function getUserEntitlements(
  userId: string,
  expectedPriceIds: readonly string[] = configuredPriceIds(),
  annualPriceId = env.STRIPE_PRICE_ANNUAL_ID,
): Promise<BillingEntitlementsDto> {
  await backfillLegacyPhotoSizes(userId);
  const [user, subscription, animalsUsed, documentsUsed, documentsStorage, animalPhotoStorage, eggPhotoStorage] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { isPlatformAdmin: true } }),
    prisma.subscription.findUnique({ where: { userId }, select: subscriptionSelect }),
    // Archived animals still consume a slot because their care history is retained.
    prisma.animal.count({ where: { userId } }),
    prisma.document.count({ where: { userId, deletedAt: null } }),
    prisma.document.aggregate({ where: privateDocumentStorageWhere(userId), _sum: { sizeBytes: true } }),
    prisma.animal.aggregate({ where: { userId, photoKey: { not: null } }, _sum: { photoSizeBytes: true } }),
    prisma.egg.aggregate({
      where: { photoKey: { not: null }, clutch: { is: { cycle: { is: { userId } } } } },
      _sum: { photoSizeBytes: true },
    }),
  ]);
  const storageBytesUsed = (documentsStorage._sum.sizeBytes ?? 0n) +
    (animalPhotoStorage._sum.photoSizeBytes ?? 0n) +
    (eggPhotoStorage._sum.photoSizeBytes ?? 0n);
  return {
    ...resolveBillingEntitlements(subscription, policy(expectedPriceIds, annualPriceId), new Date(), user?.isPlatformAdmin === true),
    animalsUsed, documentsUsed, storageBytesUsed: storageBytesUsed.toString(),
  };
}

async function lockQuota(tx: Prisma.TransactionClient, userId: string) {
  // Row lock serializes all document and photo uploads for this account across replicas.
  await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
}

/** Serializes storage mutations without blocking cleanup when an account is already over quota. */
export async function lockPrivateStorageQuota(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await lockQuota(tx, userId);
}
async function transactionEntitlements(tx: Prisma.TransactionClient, userId: string) {
  const [user, subscription] = await Promise.all([
    tx.user.findUnique({ where: { id: userId }, select: { isPlatformAdmin: true } }),
    tx.subscription.findUnique({ where: { userId }, select: subscriptionSelect }),
  ]);
  return resolveBillingEntitlements(subscription, policy(), new Date(), user?.isPlatformAdmin === true);
}
function quotaError(check: () => void) {
  try { check(); } catch (error) {
    if (error instanceof PlanLimitExceededError) {
      throw new AppError(403, error.code, error.message, { ...error.details, upgradeRequired: true });
    }
    throw error;
  }
}

export async function assertAnimalCapacity(tx: Prisma.TransactionClient, userId: string, requested: number) {
  if (requested <= 0) return;
  await lockQuota(tx, userId);
  const entitlements = await transactionEntitlements(tx, userId);
  if (entitlements.maxAnimals === null) return;
  const current = await tx.animal.count({ where: { userId } });
  quotaError(() => assertQuotaWithinLimit("animals", current, requested, entitlements.maxAnimals, entitlements.plan));
}

/** Enforces the combined document + animal-photo + egg-photo storage allowance. */
export async function assertStorageCapacity(
  tx: Prisma.TransactionClient,
  userId: string,
  requestedBytes: bigint,
  replacedBytes = 0n,
) {
  await lockQuota(tx, userId);
  const entitlements = await transactionEntitlements(tx, userId);
  if (entitlements.maxStorageBytes === null) return;
  const current = await currentPrivateStorageBytes(tx, userId);
  const retained = current > replacedBytes ? current - replacedBytes : 0n;
  quotaError(() => assertStorageWithinLimit(retained, requestedBytes, entitlements.maxStorageBytes, entitlements.plan));
}

/**
 * Checks the active-document count and the combined private-storage allowance.
 * requestedDocuments defaults to one for a normal upload and can be larger for restore.
 */
export async function assertDocumentCapacity(
  tx: Prisma.TransactionClient,
  userId: string,
  requestedBytes: bigint,
  requestedDocuments = 1,
) {
  await lockQuota(tx, userId);
  const entitlements = await transactionEntitlements(tx, userId);
  if (entitlements.maxDocuments !== null) {
    const count = await tx.document.count({ where: { userId, deletedAt: null } });
    quotaError(() => assertQuotaWithinLimit("documents", count, requestedDocuments, entitlements.maxDocuments, entitlements.plan));
  }
  if (entitlements.maxStorageBytes !== null) {
    const current = await currentPrivateStorageBytes(tx, userId);
    quotaError(() => assertStorageWithinLimit(current, requestedBytes, entitlements.maxStorageBytes, entitlements.plan));
  }
}
export const isSubscriptionAccessExempt = (path: string) =>
  path.startsWith("/auth/") || path === "/account" || path.startsWith("/account/") || path === "/privacy-requests" || path.startsWith("/privacy-requests/") || path === "/collaborators" || path.startsWith("/collaborators/") ||
  path === "/billing" || path.startsWith("/billing/") || path === "/webhooks/stripe" ||
  path === "/push/public-key" || path.startsWith("/public/") ||
  // Animal-domain availability is controlled by account categories, not by a commercial tier.
  // Commercial plans still apply their quotas in the write services (e.g. assertAnimalCapacity).
  path.startsWith("/onboarding/") || path.startsWith("/animals") || path.startsWith("/care-records") ||
  path.startsWith("/feeding-sessions") || path.startsWith("/feeding-entries") || path.startsWith("/weights") ||
  path.startsWith("/sheds") || path.startsWith("/animal-notes") || path.startsWith("/health-records") ||
  path.startsWith("/reproduction") || path.startsWith("/reproduction-pairs") || path.startsWith("/species-breeding-profiles") ||
  path.startsWith("/reproduction-statistics") || path.startsWith("/incubators") || path.startsWith("/clutches") ||
  path.startsWith("/eggs") || path.startsWith("/offspring-batches") || path.startsWith("/reproductive-events") ||
  path.startsWith("/incubation-logs") || path.startsWith("/genetic-traits") ||
  path.startsWith("/aquariums") || path.startsWith("/aviaries") || path.startsWith("/companion-care") ||
  path.startsWith("/companion-reproductions") || path.startsWith("/companion-litters") ||
  path.startsWith("/companion-litter-puppies");
export const subscriptionAccessGuard: RequestHandler = async (req, res, next) => {
  if (env.BILLING_ACCESS_MODE !== "subscription_required" || isSubscriptionAccessExempt(req.path)) { next(); return; }
  const auth = res.locals.auth as AuthContext | undefined;
  if (!auth) { next(); return; } // Individual private routes still return their normal 401 response.
  if (auth.isPlatformAdmin === true) { next(); return; }
  const subscription = await prisma.subscription.findUnique({ where: { userId: auth.userId }, select: subscriptionSelect });
  const entitlements = resolveBillingEntitlements(subscription, policy());
  if (!entitlements.accessAllowed) {
    next(new AppError(402, "SUBSCRIPTION_REQUIRED", "An active subscription is required to use this feature", {
      plan: entitlements.plan, subscriptionStatus: entitlements.status,
      gracePeriodEndsAt: entitlements.gracePeriodEndsAt, billingPath: "/billing",
    }));
    return;
  }
  next();
};
