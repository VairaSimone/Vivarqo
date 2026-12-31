import { prisma } from "../../db/prisma.js";
import { logger } from "../../logger.js";
import { captureException } from "../../middleware/observability.js";
import { deletePrivateObject } from "./private-storage.js";
import { dispatchPrivateObjectDeletionJobs } from "./private-object-deletion-worker.js";

const DEFAULT_RETENTION_INTERVAL_MS = 60 * 60 * 1000;
const DB_CLEANUP_BATCH_SIZE = 500;
const MAX_DB_CLEANUP_BATCHES_PER_RUN = 5;
const MAX_EXPORT_CLEANUPS_PER_RUN = 25;

export interface RetentionCleanupSummary {
  expiredSessions: number;
  expiredTokens: number;
  expiredImports: number;
  expiredExports: number;
  expiredRateLimitBuckets: number;
  failedExportDeletes: number;
  oldPushAttempts: number;
  expiredQrPurchases: number;
  expiredTermsAcceptances: number;
  expiredConsumerWithdrawals: number;
  expiredSubscriptionContracts: number;
  privateObjectDeletes: number;
  failedPrivateObjectDeletes: number;
}

const expiredOrDeletedUser = (now: Date) => ({
  OR: [
    { expiresAt: { lte: now } },
    { user: { is: { deletedAt: { not: null } } } },
  ],
});

async function deleteExpiredSessions(now: Date): Promise<number> {
  let removedTotal = 0;
  for (let batch = 0; batch < MAX_DB_CLEANUP_BATCHES_PER_RUN; batch += 1) {
    const candidates = await prisma.userSession.findMany({
      where: expiredOrDeletedUser(now),
      select: { id: true },
      orderBy: { expiresAt: "asc" },
      take: DB_CLEANUP_BATCH_SIZE,
    });
    if (candidates.length === 0) break;
    const removed = await prisma.userSession.deleteMany({
      where: {
        id: { in: candidates.map((row) => row.id) },
        ...expiredOrDeletedUser(now),
      },
    });
    removedTotal += removed.count;
  }
  return removedTotal;
}

async function deleteExpiredTokens(now: Date): Promise<number> {
  let removedTotal = 0;
  for (let batch = 0; batch < MAX_DB_CLEANUP_BATCHES_PER_RUN; batch += 1) {
    const where = {
      OR: [
        { expiresAt: { lte: now } },
        { consumedAt: { not: null } },
        { user: { is: { deletedAt: { not: null } } } },
      ],
    };
    const candidates = await prisma.authToken.findMany({
      where,
      select: { id: true },
      orderBy: { expiresAt: "asc" },
      take: DB_CLEANUP_BATCH_SIZE,
    });
    if (candidates.length === 0) break;
    const removed = await prisma.authToken.deleteMany({
      where: { id: { in: candidates.map((row) => row.id) }, ...where },
    });
    removedTotal += removed.count;
  }
  return removedTotal;
}

async function deleteExpiredImports(now: Date): Promise<number> {
  let removedTotal = 0;
  for (let batch = 0; batch < MAX_DB_CLEANUP_BATCHES_PER_RUN; batch += 1) {
    const where = { expiresAt: { lte: now }, status: { not: "processing" } };
    const candidates = await prisma.importJob.findMany({
      where,
      select: { id: true },
      orderBy: { expiresAt: "asc" },
      take: DB_CLEANUP_BATCH_SIZE,
    });
    if (candidates.length === 0) break;
    const removed = await prisma.importJob.deleteMany({
      where: { id: { in: candidates.map((row) => row.id) }, ...where },
    });
    removedTotal += removed.count;
  }
  return removedTotal;
}

async function deleteExpiredRateLimitBuckets(now: Date): Promise<number> {
  let removedTotal = 0;
  for (let batch = 0; batch < MAX_DB_CLEANUP_BATCHES_PER_RUN; batch += 1) {
    const candidates = await prisma.apiRateLimitBucket.findMany({
      where: { resetAt: { lte: now } },
      select: { namespace: true, keyHash: true },
      orderBy: { resetAt: "asc" },
      take: DB_CLEANUP_BATCH_SIZE,
    });
    if (candidates.length === 0) break;
    const removed = await prisma.apiRateLimitBucket.deleteMany({
      where: {
        resetAt: { lte: now },
        OR: candidates.map((row) => ({ namespace: row.namespace, keyHash: row.keyHash })),
      },
    });
    removedTotal += removed.count;
  }
  return removedTotal;
}

async function deleteExpiredCommercialEvidence(now: Date): Promise<{
  expiredQrPurchases: number;
  expiredTermsAcceptances: number;
  expiredConsumerWithdrawals: number;
  expiredSubscriptionContracts: number;
}> {
  const result = {
    expiredQrPurchases: 0,
    expiredTermsAcceptances: 0,
    expiredConsumerWithdrawals: 0,
    expiredSubscriptionContracts: 0,
  };

  // Keep the purchase row while an online withdrawal declaration is still
  // awaiting operator handling. Use one DELETE statement with NOT EXISTS so a
  // concurrent declaration cannot be inserted between candidate selection and
  // deletion of its underlying commercial evidence.
  for (let batch = 0; batch < MAX_DB_CLEANUP_BATCHES_PER_RUN; batch += 1) {
    const removed = await prisma.$executeRaw`
      DELETE FROM qr_template_purchases AS purchase
      WHERE purchase.id IN (
        SELECT candidate.id
          FROM qr_template_purchases AS candidate
         WHERE candidate.user_id IS NULL
           AND candidate.retention_expires_at <= ${now}
           AND candidate.status NOT IN ('creating', 'pending', 'disputed', 'withdrawal_requested')
           AND NOT EXISTS (
             SELECT 1
               FROM consumer_withdrawals AS withdrawal
              WHERE withdrawal.contract_type = 'qr_template'
                AND withdrawal.contract_reference = candidate.id::text
                AND withdrawal.status IN ('received', 'processing')
           )
         ORDER BY candidate.retention_expires_at ASC, candidate.id ASC
         LIMIT ${DB_CLEANUP_BATCH_SIZE}
      )
        AND purchase.user_id IS NULL
        AND purchase.retention_expires_at <= ${now}
        AND purchase.status NOT IN ('creating', 'pending', 'disputed', 'withdrawal_requested')
        AND NOT EXISTS (
          SELECT 1
            FROM consumer_withdrawals AS withdrawal
           WHERE withdrawal.contract_type = 'qr_template'
             AND withdrawal.contract_reference = purchase.id::text
             AND withdrawal.status IN ('received', 'processing')
        )
    `;
    result.expiredQrPurchases += removed;
    if (removed < DB_CLEANUP_BATCH_SIZE) break;
  }

  const termsWhere = { userId: null, retentionExpiresAt: { lte: now } };
  for (let batch = 0; batch < MAX_DB_CLEANUP_BATCHES_PER_RUN; batch += 1) {
    const candidates = await prisma.termsAcceptance.findMany({
      where: termsWhere,
      select: { id: true },
      orderBy: { retentionExpiresAt: "asc" },
      take: DB_CLEANUP_BATCH_SIZE,
    });
    if (candidates.length === 0) break;
    const removed = await prisma.termsAcceptance.deleteMany({
      where: { id: { in: candidates.map((row) => row.id) }, ...termsWhere },
    });
    result.expiredTermsAcceptances += removed.count;
  }

  // A received declaration is also still outstanding: only terminally
  // handled declarations may expire. Processing is protected for the same
  // reason while an operator is working on it.
  const withdrawalWhere = {
    userId: null,
    retentionExpiresAt: { lte: now },
    status: { notIn: ["received", "processing"] },
  };
  for (let batch = 0; batch < MAX_DB_CLEANUP_BATCHES_PER_RUN; batch += 1) {
    const candidates = await prisma.consumerWithdrawal.findMany({
      where: withdrawalWhere,
      select: { id: true },
      orderBy: { retentionExpiresAt: "asc" },
      take: DB_CLEANUP_BATCH_SIZE,
    });
    if (candidates.length === 0) break;
    const removed = await prisma.consumerWithdrawal.deleteMany({
      where: { id: { in: candidates.map((row) => row.id) }, ...withdrawalWhere },
    });
    result.expiredConsumerWithdrawals += removed.count;
  }

  // Preserve the subscription contract row while its withdrawal declaration
  // remains open. As above, the NOT EXISTS guard is part of the DELETE statement
  // itself to avoid a select-then-delete race.
  for (let batch = 0; batch < MAX_DB_CLEANUP_BATCHES_PER_RUN; batch += 1) {
    const removed = await prisma.$executeRaw`
      DELETE FROM subscription_contracts AS contract
      WHERE contract.id IN (
        SELECT candidate.id
          FROM subscription_contracts AS candidate
         WHERE candidate.user_id IS NULL
           AND candidate.retention_expires_at <= ${now}
           AND NOT EXISTS (
             SELECT 1
               FROM consumer_withdrawals AS withdrawal
              WHERE withdrawal.contract_type = 'premium_subscription'
                AND withdrawal.contract_reference = candidate.stripe_subscription_id
                AND withdrawal.status IN ('received', 'processing')
           )
         ORDER BY candidate.retention_expires_at ASC, candidate.id ASC
         LIMIT ${DB_CLEANUP_BATCH_SIZE}
      )
        AND contract.user_id IS NULL
        AND contract.retention_expires_at <= ${now}
        AND NOT EXISTS (
          SELECT 1
            FROM consumer_withdrawals AS withdrawal
           WHERE withdrawal.contract_type = 'premium_subscription'
             AND withdrawal.contract_reference = contract.stripe_subscription_id
             AND withdrawal.status IN ('received', 'processing')
        )
    `;
    result.expiredSubscriptionContracts += removed;
    if (removed < DB_CLEANUP_BATCH_SIZE) break;
  }
  return result;
}

/**
 * Removes expired transient records in bounded batches. Expired export objects
 * are claimed before deletion; failed deletions remain retryable and a completed
 * download is not left pointing to an object that cleanup has already removed.
 */
export async function cleanupExpiredPrivateData(now = new Date()): Promise<RetentionCleanupSummary> {
  const [expiredSessions, expiredTokens, expiredImports, expiredRateLimitBuckets] = await Promise.all([
    deleteExpiredSessions(now),
    deleteExpiredTokens(now),
    deleteExpiredImports(now),
    deleteExpiredRateLimitBuckets(now),
  ]);

  const summary: RetentionCleanupSummary = {
    expiredSessions,
    expiredTokens,
    expiredImports,
    expiredExports: 0,
    expiredRateLimitBuckets,
    failedExportDeletes: 0,
    oldPushAttempts: 0,
    expiredQrPurchases: 0,
    expiredTermsAcceptances: 0,
    expiredConsumerWithdrawals: 0,
    expiredSubscriptionContracts: 0,
    privateObjectDeletes: 0,
    failedPrivateObjectDeletes: 0,
  };

  // Delivery history is retained for 90 days and pruned in bounded batches.
  const pushHistoryCutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
  for (let batch = 0; batch < MAX_DB_CLEANUP_BATCHES_PER_RUN; batch += 1) {
    const candidates = await prisma.pushDeliveryAttempt.findMany({
      where: { createdAt: { lt: pushHistoryCutoff }, status: { in: ["sent", "failed", "subscription_gone"] } },
      select: { id: true },
      orderBy: { createdAt: "asc" },
      take: DB_CLEANUP_BATCH_SIZE,
    });
    if (candidates.length === 0) break;
    const removed = await prisma.pushDeliveryAttempt.deleteMany({
      where: { id: { in: candidates.map((row) => row.id) }, createdAt: { lt: pushHistoryCutoff }, status: { in: ["sent", "failed", "subscription_gone"] } },
    });
    summary.oldPushAttempts += removed.count;
  }

  const expiredExports = await prisma.exportJob.findMany({
    // The data worker owns active processing jobs. Only clean them after it
    // has marked an expired/stale lease as failed.
    where: { expiresAt: { lte: now }, status: { notIn: ["expired", "processing"] } },
    select: { id: true, userId: true, status: true, storageKey: true },
    orderBy: { expiresAt: "asc" },
    take: MAX_EXPORT_CLEANUPS_PER_RUN,
  });

  for (const job of expiredExports) {
    if (!job.storageKey) {
      const deleted = await prisma.exportJob.deleteMany({
        where: {
          id: job.id,
          userId: job.userId,
          status: job.status,
          storageKey: null,
          expiresAt: { lte: now },
        },
      });
      summary.expiredExports += deleted.count;
      continue;
    }

    if (job.status !== "cleanup_pending") {
      const claimed = await prisma.exportJob.updateMany({
        where: {
          id: job.id,
          userId: job.userId,
          status: job.status,
          storageKey: job.storageKey,
          expiresAt: { lte: now },
        },
        data: { status: "cleanup_pending" },
      });
      if (claimed.count !== 1) continue;
    }

    try {
      await deletePrivateObject(job.storageKey);
      const expired = await prisma.exportJob.updateMany({
        where: {
          id: job.id,
          userId: job.userId,
          status: "cleanup_pending",
          storageKey: job.storageKey,
          expiresAt: { lte: now },
        },
        data: { status: "expired", storageKey: null },
      });
      summary.expiredExports += expired.count;
    } catch (error) {
      summary.failedExportDeletes += 1;
      logger.warn({
        exportId: job.id,
        errorName: error instanceof Error ? error.name : "UnknownError",
      }, "Expired export cleanup failed; it will be retried");
    }
  }

  // Generic private-object outbox is used by photo replacement/deletion,
  // animal/egg/clutch deletion and account erasure. It is independent of the
  // owning rows so a committed deletion cannot orphan its cleanup job.
  const privateObjectCleanup = await dispatchPrivateObjectDeletionJobs(undefined, now);
  summary.privateObjectDeletes = privateObjectCleanup.deleted;
  summary.failedPrivateObjectDeletes = privateObjectCleanup.failed;

  // Completed outbox rows are retained briefly for operational diagnosis.
  const completedPrivateObjectJobsCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  await prisma.privateObjectDeletionJob.deleteMany({
    where: { status: "completed", completedAt: { lt: completedPrivateObjectJobsCutoff } },
  });

  const commercialEvidence = await deleteExpiredCommercialEvidence(now);
  summary.expiredQrPurchases = commercialEvidence.expiredQrPurchases;
  summary.expiredTermsAcceptances = commercialEvidence.expiredTermsAcceptances;
  summary.expiredConsumerWithdrawals = commercialEvidence.expiredConsumerWithdrawals;
  summary.expiredSubscriptionContracts = commercialEvidence.expiredSubscriptionContracts;

  return summary;
}

let retentionTimer: NodeJS.Timeout | null = null;
let retentionInFlight = false;

export function startRetentionWorker(intervalMs = DEFAULT_RETENTION_INTERVAL_MS): () => void {
  if (retentionTimer) return () => stopRetentionWorker();

  const run = async () => {
    if (retentionInFlight) return;
    retentionInFlight = true;
    try {
      const summary = await cleanupExpiredPrivateData();
      if (Object.values(summary).some((count) => count > 0)) {
        logger.info(summary, "Private data retention cleanup completed");
      }
    } catch (error) {
      logger.warn({
        errorName: error instanceof Error ? error.name : "UnknownError",
      }, "Private data retention cleanup failed");
      captureException(error, { worker: "retention" });
    } finally {
      retentionInFlight = false;
    }
  };

  void run();
  retentionTimer = setInterval(() => void run(), intervalMs);
  retentionTimer.unref();
  return () => stopRetentionWorker();
}

export function stopRetentionWorker(): void {
  if (retentionTimer) clearInterval(retentionTimer);
  retentionTimer = null;
}
