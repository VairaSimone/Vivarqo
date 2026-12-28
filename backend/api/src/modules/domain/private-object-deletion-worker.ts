import { prisma } from "../../db/prisma.js";
import { logger } from "../../logger.js";
import { deletePrivateObject } from "./private-storage.js";

const CLAIM_BATCH_SIZE = 25;
const LEASE_TIMEOUT_MS = 5 * 60 * 1000;
const BASE_RETRY_DELAY_MS = 15 * 1000;
const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;

type ClaimedDeletion = {
  id: string;
  storageKey: string;
  leaseToken: string;
  attempts: number;
};

export type PrivateObjectDeletionSummary = {
  claimed: number;
  deleted: number;
  failed: number;
};

/**
 * Drains the post-commit storage deletion outbox. Claims are atomic across
 * replicas; a crashed worker's lease is reclaimed after five minutes. Every
 * delete is idempotent and failures are retried with capped exponential backoff.
 */
export async function dispatchPrivateObjectDeletionJobs(jobId?: string, now = new Date()): Promise<PrivateObjectDeletionSummary> {
  const staleLeaseBefore = new Date(now.getTime() - LEASE_TIMEOUT_MS);
  const jobs = await prisma.$transaction((tx) => tx.$queryRaw<ClaimedDeletion[]>`
    WITH candidates AS (
      SELECT id
      FROM private_object_deletion_jobs
      WHERE (
        (status = 'queued' AND next_attempt_at <= ${now})
        OR (status = 'processing' AND (processing_started_at IS NULL OR processing_started_at <= ${staleLeaseBefore}))
      )
        AND (${jobId ?? null}::uuid IS NULL OR id = ${jobId ?? null}::uuid)
      ORDER BY created_at ASC, id ASC
      LIMIT ${CLAIM_BATCH_SIZE}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE private_object_deletion_jobs AS job
       SET status = 'processing',
           attempts = job.attempts + 1,
           processing_started_at = ${now},
           lease_token = gen_random_uuid(),
           updated_at = ${now}
      FROM candidates
     WHERE job.id = candidates.id
    RETURNING job.id::text AS id,
              job.storage_key AS "storageKey",
              job.lease_token::text AS "leaseToken",
              job.attempts
  `);

  const summary: PrivateObjectDeletionSummary = {
    claimed: jobs.length,
    deleted: 0,
    failed: 0,
  };

  for (const job of jobs) {
    try {
      await deletePrivateObject(job.storageKey);
      const completed = await prisma.privateObjectDeletionJob.updateMany({
        where: { id: job.id, status: "processing", leaseToken: job.leaseToken },
        data: {
          status: "completed",
          completedAt: now,
          processingStartedAt: null,
          leaseToken: null,
          lastErrorCode: null,
        },
      });
      if (completed.count === 1) summary.deleted += 1;
      else logger.warn({ deletionJobId: job.id }, "Private object was deleted after its lease changed; the new lease will safely retry");
    } catch (error) {
      const exponent = Math.min(Math.max(job.attempts - 1, 0), 8);
      const retryDelayMs = Math.min(MAX_RETRY_DELAY_MS, BASE_RETRY_DELAY_MS * (2 ** exponent));
      const errorCode = error instanceof Error ? error.name.slice(0, 80) : "STORAGE_DELETE_FAILED";
      await prisma.privateObjectDeletionJob.updateMany({
        where: { id: job.id, status: "processing", leaseToken: job.leaseToken },
        data: {
          status: "queued",
          nextAttemptAt: new Date(now.getTime() + retryDelayMs),
          processingStartedAt: null,
          leaseToken: null,
          lastErrorCode: errorCode,
        },
      });
      summary.failed += 1;
      logger.warn({
        deletionJobId: job.id,
        attempts: job.attempts,
        retryDelayMs,
        errorName: error instanceof Error ? error.name : "UnknownError",
      }, "Private object deletion failed and was scheduled for retry");
    }
  }

  return summary;
}

let workerTimer: NodeJS.Timeout | null = null;
let workerInFlight = false;

/** Polls the shared outbox frequently so removed photos/documents are cleaned promptly. */
export function startPrivateObjectDeletionWorker(intervalMs = 15_000): () => void {
  if (workerTimer) return () => stopPrivateObjectDeletionWorker();
  const run = async () => {
    if (workerInFlight) return;
    workerInFlight = true;
    try {
      const summary = await dispatchPrivateObjectDeletionJobs();
      if (summary.deleted || summary.failed) {
        logger.info(summary, "Private object deletion worker completed a batch");
      }
    } catch (error) {
      logger.error({
        errorName: error instanceof Error ? error.name : "UnknownError",
      }, "Private object deletion worker failed");
    } finally {
      workerInFlight = false;
    }
  };
  void run();
  workerTimer = setInterval(() => void run(), intervalMs);
  workerTimer.unref();
  return () => stopPrivateObjectDeletionWorker();
}

export function stopPrivateObjectDeletionWorker(): void {
  if (workerTimer) clearInterval(workerTimer);
  workerTimer = null;
}
