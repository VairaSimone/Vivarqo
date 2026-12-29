import { logger } from "../../logger.js";
import { captureException } from "../../middleware/observability.js";
import { prisma } from "../../db/prisma.js";
import { processQueuedAnimalImport } from "../animals/import.routes.js";
import { processQueuedCareImport } from "./care-import.routes.js";
import { processQueuedDomainImport } from "./domain-import.routes.js";
import { processQueuedSpecialistImport, specialistImportEntities } from "./specialist-import.routes.js";
import { processQueuedSnakeBeeImport } from "./snakebee-import.routes.js";
import { processQueuedExtendedImport, extendedImportEntities } from "./extended-import.routes.js";
import { processQueuedExportJob } from "./exports.routes.js";
import { deletePrivateObject } from "./private-storage.js";
import { createBrandedEmail, queueEmailMessage } from "../auth/email-outbox.js";

const POLL_INTERVAL_MS = 2_000;
const LEASE_MS = 5 * 60_000;
const HEARTBEAT_INTERVAL_MS = 60_000;
const MAX_ATTEMPTS = 3;

type ClaimedImport = { id: string; userId: string; entityType: string; attempts: number; leaseToken: string };
type ClaimedExport = { id: string; userId: string; attempts: number; leaseToken: string };
type ClaimedDocumentDeletion = { id: string; userId: string; documentId: string; storageKey: string; attempts: number; leaseToken: string };

async function queueDataJobEmail(
  userId: string,
  jobId: string,
  kind: "import_completed" | "import_failed" | "export_ready" | "export_failed",
  entityType?: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const user = await tx.user.findFirst({
      where: { id: userId, deletedAt: null, accountStatus: "active", emailVerifiedAt: { not: null } },
      select: { email: true, locale: true },
    });
    if (!user) return;
    const english = user.locale === "en";
    const titles = {
      import_completed: ["Importazione completata", "Import completed"],
      import_failed: ["Importazione non riuscita", "Import failed"],
      export_ready: ["Esportazione ZIP pronta", "ZIP export ready"],
      export_failed: ["Esportazione non riuscita", "Export failed"],
    } as const;
    const title = titles[kind][english ? 1 : 0];
    const entityLabel = entityType ? " (" + entityType + ")" : "";
    const paragraphs: Record<typeof kind, [string, string]> = {
      import_completed: [
        "L'importazione" + entityLabel + " è stata completata. Accedi a Vivarqo per verificare i dati importati.",
        "Import" + entityLabel + " has completed. Sign in to Vivarqo to review the imported data.",
      ],
      import_failed: [
        "L'importazione" + entityLabel + " non è riuscita dopo i tentativi disponibili. Apri Vivarqo per controllare il report e correggere i dati.",
        "Import" + entityLabel + " failed after the available retries. Open Vivarqo to review the report and correct the data.",
      ],
      export_ready: [
        "Il tuo archivio ZIP è pronto. Accedi a Vivarqo per scaricarlo; il collegamento è disponibile nell'area Esportazioni e scade secondo i tempi indicati nell'app.",
        "Your ZIP archive is ready. Sign in to Vivarqo to download it; the link is available in Exports and expires according to the retention period shown in the app.",
      ],
      export_failed: [
        "La creazione dell'archivio ZIP non è riuscita dopo i tentativi disponibili. Puoi controllare lo stato nell'area Esportazioni.",
        "The ZIP archive could not be created after the available retries. You can review its status in Exports.",
      ],
    };
    await queueEmailMessage(tx, {
      userId,
      to: user.email,
      deliveryKey: "data-job:" + kind + ":" + jobId,
      emailKind: "data_job_" + kind,
      requiresOptIn: true,
      preferenceCategory: "data_jobs",
      message: createBrandedEmail({
        locale: user.locale,
        title,
        paragraphs: [paragraphs[kind][english ? 1 : 0]],
        actionPath: kind.startsWith("import") ? "/imports" : "/exports",
      }),
    });
  });
}

async function claimImport(jobId?: string): Promise<ClaimedImport | null> {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - LEASE_MS);
  await prisma.importJob.updateMany({
    where: { status: "processing", processingStartedAt: { lte: staleBefore }, attempts: { gte: MAX_ATTEMPTS } },
    data: { status: "failed", processingStartedAt: null, leaseToken: null, lastErrorCode: "JOB_ATTEMPTS_EXHAUSTED" },
  });
  await prisma.importJob.updateMany({
    where: { status: "queued", expiresAt: { lte: now } },
    data: { status: "failed", processingStartedAt: null, leaseToken: null, lastErrorCode: "JOB_EXPIRED" },
  });
  await prisma.importJob.updateMany({
    where: { status: "processing", expiresAt: { lte: now }, processingStartedAt: { lte: staleBefore } },
    data: { status: "failed", processingStartedAt: null, leaseToken: null, lastErrorCode: "JOB_EXPIRED" },
  });

  // Capacity is enforced in PostgreSQL, not per worker process. Advisory transaction
  // locking makes the count + claim atomic across every running worker replica.
  const rows = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('vivarqo:global-import-capacity', 0))::text AS locked`;
    const activeJobs = await tx.importJob.count({
      where: { status: "processing", processingStartedAt: { gt: staleBefore }, expiresAt: { gt: now } },
    });
    if (activeJobs >= 2) return [];
    return tx.$queryRawUnsafe<ClaimedImport[]>(
      "WITH candidate AS (" +
      " SELECT id FROM import_jobs WHERE expires_at > $1 AND attempts < $2 " +
      " AND (status = 'queued' OR (status = 'processing' AND processing_started_at <= $3)) " +
      " AND ($4::uuid IS NULL OR id = $4::uuid) " +
      " ORDER BY created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED" +
      ") UPDATE import_jobs AS job SET status = 'processing', processing_started_at = $1, " +
      " attempts = job.attempts + 1, lease_token = gen_random_uuid(), last_error_code = NULL, updated_at = $1 " +
      " FROM candidate WHERE job.id = candidate.id " +
      " RETURNING job.id::text AS id, job.user_id::text AS \"userId\", job.entity_type AS \"entityType\", " +
      " job.attempts AS attempts, job.lease_token::text AS \"leaseToken\"",
      now, MAX_ATTEMPTS, staleBefore, jobId ?? null,
    );
  });
  return rows[0] ?? null;
}

async function claimExport(jobId?: string): Promise<ClaimedExport | null> {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - LEASE_MS);
  await prisma.exportJob.updateMany({
    where: { status: "processing", processingStartedAt: { lte: staleBefore }, attempts: { gte: MAX_ATTEMPTS } },
    data: { status: "failed", processingStartedAt: null, leaseToken: null, lastErrorCode: "JOB_ATTEMPTS_EXHAUSTED" },
  });
  await prisma.exportJob.updateMany({
    where: { status: "pending", expiresAt: { lte: now } },
    data: { status: "failed", processingStartedAt: null, leaseToken: null, lastErrorCode: "JOB_EXPIRED" },
  });
  await prisma.exportJob.updateMany({
    where: { status: "processing", expiresAt: { lte: now }, processingStartedAt: { lte: staleBefore } },
    data: { status: "failed", processingStartedAt: null, leaseToken: null, lastErrorCode: "JOB_EXPIRED" },
  });

  // A shared capacity gate prevents a fleet of worker replicas from all
  // launching expensive ZIP creation jobs at once.
  const rows = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('vivarqo:global-export-capacity', 0))::text AS locked`;
    const activeJobs = await tx.exportJob.count({
      where: { status: "processing", processingStartedAt: { gt: staleBefore }, expiresAt: { gt: now } },
    });
    if (activeJobs >= 2) return [];
    return tx.$queryRawUnsafe<ClaimedExport[]>(
      "WITH candidate AS (" +
      " SELECT id FROM export_jobs WHERE expires_at > $1 AND attempts < $2 " +
      " AND (status = 'pending' OR (status = 'processing' AND processing_started_at <= $3)) " +
      " AND ($4::uuid IS NULL OR id = $4::uuid) " +
      " ORDER BY created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED" +
      ") UPDATE export_jobs AS job SET status = 'processing', processing_started_at = $1, " +
      " attempts = job.attempts + 1, lease_token = gen_random_uuid(), last_error_code = NULL, updated_at = $1 " +
      " FROM candidate WHERE job.id = candidate.id " +
      " RETURNING job.id::text AS id, job.user_id::text AS \"userId\", job.attempts AS attempts, " +
      " job.lease_token::text AS \"leaseToken\"",
      now, MAX_ATTEMPTS, staleBefore, jobId ?? null,
    );
  });
  return rows[0] ?? null;
}

function startLeaseHeartbeat(kind: "import" | "export", job: ClaimedImport | ClaimedExport): NodeJS.Timeout {
  const timer = setInterval(() => {
    const now = new Date();
    const update = kind === "import"
      ? prisma.importJob.updateMany({
          where: { id: job.id, status: "processing", leaseToken: job.leaseToken },
          data: { processingStartedAt: now },
        })
      : prisma.exportJob.updateMany({
          where: { id: job.id, status: "processing", leaseToken: job.leaseToken },
          data: { processingStartedAt: now },
        });
    void update.catch((error: unknown) => {
      logger.warn({ jobId: job.id, kind, errorName: error instanceof Error ? error.name : "UnknownError" }, "Data job lease heartbeat failed");
    });
  }, HEARTBEAT_INTERVAL_MS);
  timer.unref();
  return timer;
}

async function failOrRetryImport(job: ClaimedImport): Promise<void> {
  const terminal = job.attempts >= MAX_ATTEMPTS;
  await prisma.importJob.updateMany({
    where: { id: job.id, userId: job.userId, status: "processing", leaseToken: job.leaseToken },
    data: {
      status: terminal ? "failed" : "queued",
      processingStartedAt: null,
      leaseToken: null,
      lastErrorCode: terminal ? "IMPORT_PROCESSING_FAILED" : "IMPORT_RETRY_SCHEDULED",
    },
  });
}

async function failOrRetryExport(job: ClaimedExport): Promise<void> {
  const terminal = job.attempts >= MAX_ATTEMPTS;
  await prisma.exportJob.updateMany({
    where: { id: job.id, userId: job.userId, status: "processing", leaseToken: job.leaseToken },
    data: {
      status: terminal ? "failed" : "pending",
      processingStartedAt: null,
      leaseToken: null,
      lastErrorCode: terminal ? "EXPORT_PROCESSING_FAILED" : "EXPORT_RETRY_SCHEDULED",
    },
  });
}

/** Atomically claims and processes one import. Optional ID is used by deterministic integration tests. */
export async function dispatchImportJob(jobId?: string): Promise<boolean> {
  const job = await claimImport(jobId);
  if (!job) return false;
  const heartbeat = startLeaseHeartbeat("import", job);
  try {
    if (job.entityType === "snakebee") await processQueuedSnakeBeeImport(job.id, job.userId, job.leaseToken);
    else if (job.entityType === "animals") await processQueuedAnimalImport(job.id, job.userId, job.leaseToken);
    else if (["weights", "sheds", "notes", "feedings"].includes(job.entityType)) {
      await processQueuedCareImport(job.id, job.userId, job.leaseToken);
    } else if (specialistImportEntities.includes(job.entityType as (typeof specialistImportEntities)[number])) {
      await processQueuedSpecialistImport(job.id, job.userId, job.leaseToken);
    } else if (extendedImportEntities.includes(job.entityType as (typeof extendedImportEntities)[number])) {
      await processQueuedExtendedImport(job.id, job.userId, job.leaseToken);
    } else {
      await processQueuedDomainImport(job.id, job.userId, job.leaseToken);
    }
    const completed = await prisma.importJob.findFirst({
      where: { id: job.id, userId: job.userId, status: "completed" },
      select: { id: true },
    });
    if (!completed) throw new Error("Import processor returned without completing the claimed job");
    await queueDataJobEmail(job.userId, job.id, "import_completed", job.entityType);
  } catch (error) {
    logger.warn({ importId: job.id, entityType: job.entityType, errorName: error instanceof Error ? error.name : "UnknownError" }, "Import job failed");
    captureException(error, { worker: "data-jobs", code: "import_failed" });
    await failOrRetryImport(job);
    const failed = await prisma.importJob.findFirst({
      where: { id: job.id, userId: job.userId, status: "failed" },
      select: { id: true },
    });
    if (failed) await queueDataJobEmail(job.userId, job.id, "import_failed", job.entityType);
  } finally {
    clearInterval(heartbeat);
  }
  return true;
}

/** Atomically claims and processes one export. Optional ID is used by deterministic integration tests. */
export async function dispatchExportJob(jobId?: string): Promise<boolean> {
  const job = await claimExport(jobId);
  if (!job) return false;
  const heartbeat = startLeaseHeartbeat("export", job);
  try {
    await processQueuedExportJob(job.id, job.userId, job.leaseToken);
    const completed = await prisma.exportJob.findFirst({
      where: { id: job.id, userId: job.userId, status: "completed" },
      select: { id: true },
    });
    if (!completed) throw new Error("Export processor returned without completing the claimed job");
    await queueDataJobEmail(job.userId, job.id, "export_ready");
  } catch (error) {
    logger.warn({ exportId: job.id, errorName: error instanceof Error ? error.name : "UnknownError" }, "Export job failed");
    captureException(error, { worker: "data-jobs", code: "export_failed" });
    await failOrRetryExport(job);
    const failed = await prisma.exportJob.findFirst({
      where: { id: job.id, userId: job.userId, status: "failed" },
      select: { id: true },
    });
    if (failed) await queueDataJobEmail(job.userId, job.id, "export_failed");
  } finally {
    clearInterval(heartbeat);
  }
  return true;
}

const DOCUMENT_DELETE_MAX_ATTEMPTS = 8;
const DOCUMENT_DELETE_LEASE_MS = 5 * 60_000;
const DOCUMENT_DELETE_RETRY_DELAYS_MS = [5_000, 15_000, 60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 2 * 60 * 60_000] as const;

async function claimDocumentDeletionJob(jobId?: string): Promise<ClaimedDocumentDeletion | null> {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - DOCUMENT_DELETE_LEASE_MS);
  await prisma.documentDeletionJob.updateMany({
    where: { status: "processing", processingStartedAt: { lte: staleBefore }, attempts: { gte: DOCUMENT_DELETE_MAX_ATTEMPTS } },
    data: { status: "failed", processingStartedAt: null, leaseToken: null, lastErrorCode: "DOCUMENT_DELETE_ATTEMPTS_EXHAUSTED" },
  });
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRawUnsafe<ClaimedDocumentDeletion[]>(
      "WITH candidate AS (" +
      " SELECT id FROM document_deletion_jobs " +
      " WHERE ((status = 'queued' AND next_attempt_at <= $1) " +
      " OR (status = 'processing' AND processing_started_at <= $2)) " +
      " AND attempts < $3 AND ($4::uuid IS NULL OR id = $4::uuid) " +
      " ORDER BY next_attempt_at ASC, created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED" +
      ") UPDATE document_deletion_jobs AS job SET status = 'processing', processing_started_at = $1, " +
      " attempts = job.attempts + 1, lease_token = gen_random_uuid(), last_error_code = NULL, updated_at = $1 " +
      " FROM candidate WHERE job.id = candidate.id " +
      " RETURNING job.id::text AS id, job.user_id::text AS \"userId\", job.document_id::text AS \"documentId\", " +
      " job.storage_key AS \"storageKey\", job.attempts AS attempts, job.lease_token::text AS \"leaseToken\"",
      now, staleBefore, DOCUMENT_DELETE_MAX_ATTEMPTS, jobId ?? null,
    );
    return rows[0] ?? null;
  });
}

function startDocumentDeletionHeartbeat(job: ClaimedDocumentDeletion): NodeJS.Timeout {
  const timer = setInterval(() => {
    void prisma.documentDeletionJob.updateMany({
      where: { id: job.id, status: "processing", leaseToken: job.leaseToken },
      data: { processingStartedAt: new Date() },
    }).catch((error: unknown) => {
      logger.warn({ deletionId: job.id, errorName: error instanceof Error ? error.name : "UnknownError" }, "Document deletion lease heartbeat failed");
    });
  }, HEARTBEAT_INTERVAL_MS);
  timer.unref();
  return timer;
}

/** Deletes storage only after the logical DB deletion and outbox row commit. */
export async function dispatchDocumentDeletionJob(jobId?: string): Promise<boolean> {
  const job = await claimDocumentDeletionJob(jobId);
  if (!job) return false;
  const heartbeat = startDocumentDeletionHeartbeat(job);
  try {
    await deletePrivateObject(job.storageKey);
    const completed = await prisma.documentDeletionJob.updateMany({
      where: { id: job.id, userId: job.userId, status: "processing", leaseToken: job.leaseToken },
      data: { status: "completed", completedAt: new Date(), processingStartedAt: null, leaseToken: null, nextAttemptAt: new Date(), lastErrorCode: null },
    });
    if (completed.count !== 1) throw new Error("Document deletion lease was lost before completion");
  } catch (error) {
    const terminal = job.attempts >= DOCUMENT_DELETE_MAX_ATTEMPTS;
    const retryDelay = DOCUMENT_DELETE_RETRY_DELAYS_MS[Math.min(job.attempts - 1, DOCUMENT_DELETE_RETRY_DELAYS_MS.length - 1)]!;
    const errorCode = error instanceof Error ? error.name.slice(0, 80) : "STORAGE_DELETE_FAILED";
    await prisma.documentDeletionJob.updateMany({
      where: { id: job.id, userId: job.userId, status: "processing", leaseToken: job.leaseToken },
      data: {
        status: terminal ? "failed" : "queued",
        nextAttemptAt: new Date(Date.now() + retryDelay),
        processingStartedAt: null,
        leaseToken: null,
        lastErrorCode: terminal ? "DOCUMENT_DELETE_FAILED" : errorCode,
      },
    });
    logger.warn({ deletionId: job.id, attempts: job.attempts, terminal, errorName: error instanceof Error ? error.name : "UnknownError" }, "Private document deletion attempt failed");
  } finally {
    clearInterval(heartbeat);
  }
  return true;
}


function addRecurringDate(date: Date, frequency: string, anchorDay: number, anchorMonth: number): Date {
  const targetYear = frequency === "yearly" ? date.getUTCFullYear() + 1 : date.getUTCFullYear() + (date.getUTCMonth() === 11 ? 1 : 0);
  const targetMonth = frequency === "yearly" ? anchorMonth - 1 : (date.getUTCMonth() + 1) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, targetMonth, Math.min(anchorDay, lastDay)));
}

/** Claims one due finance recurrence with SKIP LOCKED and creates at most 36 missed entries. */
export async function dispatchFinanceRecurrence(recurrenceId?: string): Promise<boolean> {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id::text AS id
      FROM finance_recurrences
      WHERE is_active = TRUE
        AND next_occurrence_on <= ${today}::date
        AND (end_on IS NULL OR next_occurrence_on <= end_on)
        AND (${recurrenceId ?? null}::uuid IS NULL OR id = ${recurrenceId ?? null}::uuid)
      ORDER BY next_occurrence_on ASC, created_at ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    `;
    const id = rows[0]?.id;
    if (!id) return false;
    const recurrence = await tx.financeRecurrence.findUnique({ where: { id } });
    if (!recurrence || !recurrence.isActive) return false;
    let next = recurrence.nextOccurrenceOn;
    let generated = 0;
    while (next <= today && (!recurrence.endOn || next <= recurrence.endOn) && generated < 36) {
      await tx.financeEntry.create({ data: {
        userId: recurrence.userId, entryType: recurrence.entryType, occurredOn: next,
        amountCents: recurrence.amountCents, currency: recurrence.currency,
        category: recurrence.category, description: recurrence.description,
        animalId: recurrence.animalId, documentId: recurrence.documentId, recurrenceId: recurrence.id,
      } });
      next = addRecurringDate(next, recurrence.frequency, recurrence.anchorDay, recurrence.anchorMonth);
      generated++;
    }
    await tx.financeRecurrence.update({
      where: { id },
      data: { nextOccurrenceOn: next, isActive: !recurrence.endOn || next <= recurrence.endOn },
    });
    return generated > 0;
  });
}

export async function dispatchDataJobsBatch(): Promise<{ imports: number; exports: number; documentDeletions: number; financeRecurrences: number }> {
  let imports = 0;
  let exports = 0;
  let documentDeletions = 0;
  let financeRecurrences = 0;
  if (await dispatchImportJob()) imports = 1;
  if (await dispatchExportJob()) exports = 1;
  if (await dispatchDocumentDeletionJob()) documentDeletions = 1;
  if (await dispatchFinanceRecurrence()) financeRecurrences = 1;
  return { imports, exports, documentDeletions, financeRecurrences };
}

let timer: NodeJS.Timeout | null = null;
let inFlight = false;

export function startDataJobsWorker(): () => void {
  if (timer) return () => stopDataJobsWorker();
  const run = async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      const result = await dispatchDataJobsBatch();
      if (result.imports > 0 || result.exports > 0 || result.documentDeletions > 0 || result.financeRecurrences > 0) logger.info(result, "Asynchronous import/export/document-deletion/finance-recurrence jobs processed");
    } catch (error) {
      logger.warn({ errorName: error instanceof Error ? error.name : "UnknownError" }, "Data jobs worker failed");
      captureException(error, { worker: "data-jobs" });
    } finally {
      inFlight = false;
    }
  };
  void run();
  timer = setInterval(() => void run(), POLL_INTERVAL_MS);
  timer.unref();
  return () => stopDataJobsWorker();
}

export function stopDataJobsWorker(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
