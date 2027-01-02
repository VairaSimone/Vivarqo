import { logger } from "../../logger.js";
import { captureException } from "../../middleware/observability.js";
import { prisma } from "../../db/prisma.js";
import { getVapidCredentials, isWithinQuietHours, sendWebPush } from "./web-push.js";

const MAX_ATTEMPTS = 5;
const BATCH_SIZE = 20;
const POLL_INTERVAL_MS = 5_000;
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000] as const;
const CLAIM_LEASE_MS = 2 * 60_000;

type ClaimedAttempt = { id: string };

async function claimAttempt(now: Date): Promise<string | null> {
  const claimed = await prisma.$queryRaw<ClaimedAttempt[]>`
    WITH candidate AS (
      SELECT id FROM push_delivery_attempts
      WHERE (status = 'queued' AND scheduled_at <= ${now})
         OR (status = 'processing' AND attempted_at <= ${new Date(now.getTime() - CLAIM_LEASE_MS)})
      ORDER BY scheduled_at ASC, created_at ASC
      LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE push_delivery_attempts AS attempt
    SET status = 'processing', attempted_at = ${now}, updated_at = ${now}
    FROM candidate
    WHERE attempt.id = candidate.id
    RETURNING attempt.id::text AS id
  `;
  return claimed[0]?.id ?? null;
}

type AttemptContext = {
  id: string; userId: string; deliveryKey: string; attemptNumber: number;
  pushSubscriptionId: string | null; notificationId: string | null;
};

async function scheduleRetry(
  attempt: AttemptContext,
  now: Date,
  details: { httpStatus: number | null; errorCode: string },
): Promise<void> {
  if (attempt.attemptNumber >= MAX_ATTEMPTS) {
    await prisma.pushDeliveryAttempt.updateMany({
      where: { id: attempt.id, status: "processing" },
      data: { status: "failed", httpStatus: details.httpStatus, errorCode: details.errorCode, nextAttemptAt: null },
    });
    return;
  }
  const nextNumber = attempt.attemptNumber + 1;
  const nextAttemptAt = new Date(now.getTime() + RETRY_DELAYS_MS[attempt.attemptNumber - 1]!);
  await prisma.$transaction(async (tx) => {
    const changed = await tx.pushDeliveryAttempt.updateMany({
      where: { id: attempt.id, status: "processing" },
      data: { status: "retry_scheduled", httpStatus: details.httpStatus, errorCode: details.errorCode, nextAttemptAt },
    });
    if (changed.count !== 1) return;
    await tx.pushDeliveryAttempt.createMany({
      data: [{
        userId: attempt.userId,
        notificationId: attempt.notificationId,
        pushSubscriptionId: attempt.pushSubscriptionId,
        deliveryKey: attempt.deliveryKey,
        attemptNumber: nextNumber,
        status: "queued",
        scheduledAt: nextAttemptAt,
      }],
      skipDuplicates: true,
    });
  });
}

function digestPushBody(metadata: unknown, english: boolean): string | null {
  if (!metadata || typeof metadata !== "object") return null;
  const value = metadata as Record<string, unknown>;
  if (value.kind !== "task_digest") return null;
  const count = typeof value.taskCount === "number" ? value.taskCount : 0;
  const category = typeof value.taskCategory === "string" ? value.taskCategory : "care";
  const labels: Record<string, { one: [string, string]; many: [string, string] }> = {
    feeding: { one: ["alimentazione", "feeding"], many: ["alimentazioni", "feedings"] },
    weighing: { one: ["pesatura", "weigh-in"], many: ["pesature", "weigh-ins"] },
    shed_check: { one: ["muta da verificare", "shed to check"], many: ["mute da verificare", "sheds to check"] },
    cleaning: { one: ["pulizia", "cleaning task"], many: ["pulizie", "cleaning tasks"] },
  };
  const entry = labels[category];
  const label = entry
    ? (count === 1 ? entry.one : entry.many)[english ? 1 : 0]
    : (english ? (count === 1 ? "care task" : "care tasks") : "attività di cura");
  return english
    ? count + " " + label + " to manage."
    : "Hai " + count + " " + label + " da gestire.";
}

async function processOne(now: Date): Promise<boolean> {
  const id = await claimAttempt(now);
  if (!id) return false;
  const attempt = await prisma.pushDeliveryAttempt.findUnique({
    where: { id },
    include: { pushSubscription: true, notification: true },
  });
  if (!attempt) return true;
  const context: AttemptContext = {
    id: attempt.id, userId: attempt.userId, deliveryKey: attempt.deliveryKey,
    attemptNumber: attempt.attemptNumber, pushSubscriptionId: attempt.pushSubscriptionId,
    notificationId: attempt.notificationId,
  };
  if (!attempt.pushSubscription || !attempt.notification) {
    await prisma.pushDeliveryAttempt.updateMany({
      where: { id, status: "processing" },
      data: { status: "failed", errorCode: "related_record_missing" },
    });
    return true;
  }

  // Preferences are checked at dispatch time as well as enqueue time. A queued
  // notification must not bypass a later opt-out or quiet-hours change.
  const [preferences, user] = await Promise.all([
    prisma.notificationPreferences.findUnique({
      where: { userId: attempt.userId },
      select: { pushEnabled: true, categories: true, quietHoursStart: true, quietHoursEnd: true },
    }),
    prisma.user.findUnique({
      where: { id: attempt.userId },
      select: { timezone: true, locale: true, accountStatus: true, deletedAt: true },
    }),
  ]);
  if (!user || user.deletedAt !== null || user.accountStatus !== "active") {
    await prisma.pushDeliveryAttempt.updateMany({
      where: { id, status: "processing" },
      data: { status: "failed", errorCode: "account_inactive" },
    });
    return true;
  }
  const categoryEnabled = (preferences?.categories as Record<string, unknown> | null)?.[attempt.notification.category];
  if (!preferences?.pushEnabled || categoryEnabled === false) {
    await prisma.pushDeliveryAttempt.updateMany({
      where: { id, status: "processing" },
      data: { status: "failed", errorCode: "notifications_disabled" },
    });
    return true;
  }
  if (isWithinQuietHours(now, user.timezone, preferences.quietHoursStart, preferences.quietHoursEnd)) {
    // Keep the same logical attempt and retry counter; this is a deferral, not
    // a provider failure. Recheck periodically until quiet hours have ended.
    await prisma.pushDeliveryAttempt.updateMany({
      where: { id, status: "processing" },
      data: {
        status: "queued",
        scheduledAt: new Date(now.getTime() + 15 * 60_000),
        attemptedAt: null,
        nextAttemptAt: null,
        errorCode: "quiet_hours",
      },
    });
    return true;
  }

  try {
    const english = user.locale === "en";
    const response = await sendWebPush({
      endpoint: attempt.pushSubscription.endpoint,
      p256dh: attempt.pushSubscription.p256dh,
      authSecret: attempt.pushSubscription.authSecret,
    }, {
      // Push alerts may appear on a locked device. Never expose user-entered task
      // titles, animal names, medication details or inventory quantities there.
      title: attempt.notification.category === "announcement"
        ? attempt.notification.title
        : attempt.notification.category === "task_due"
        ? (english ? "Vivarqo reminder" : "Promemoria Vivarqo")
        : attempt.notification.category === "reproduction"
          ? (english ? "Breeding reminder" : "Promemoria riproduzione")
          : attempt.notification.category === "health"
            ? (english ? "Health reminder" : "Promemoria sanitario")
            : attempt.notification.category === "care"
              ? (attempt.notification.metadata && (attempt.notification.metadata as Record<string, unknown>).kind === "task_digest"
                  ? (english ? "Daily care summary" : "Riepilogo cura")
                  : (english ? "Care reminder" : "Promemoria cura"))
              : attempt.notification.category === "inventory"
                ? (english ? "Inventory alert" : "Avviso inventario")
                : "Vivarqo",
      // Keep category-specific details inside the authenticated in-app centre.
      body: attempt.notification.category === "announcement"
        ? attempt.notification.body
        : attempt.notification.category === "inventory"
        ? (english ? "Check your stock levels and expiry dates." : "Controlla le scorte e le date di scadenza.")
        : attempt.notification.category === "reproduction"
          ? (english ? "Check your breeding and incubation tasks." : "Controlla le attività di riproduzione e incubazione.")
          : attempt.notification.category === "health"
            ? (english ? "Check your animal healthcare tasks." : "Controlla le attività sanitarie dei tuoi animali.")
            : attempt.notification.category === "care"
              ? (digestPushBody(attempt.notification.metadata, english)
                  ?? (english ? "Check your feeding and care tasks." : "Controlla le attività di alimentazione e cura."))
              : attempt.notification.category === "task_due"
                ? (english ? "You have a task that needs attention." : "Hai un'attività che richiede attenzione.")
                : attempt.notification.body,
      url: attempt.notification.targetPath ?? "/",
      category: attempt.notification.category,
    }, getVapidCredentials());
    const status = response.status;
    await response.body?.cancel().catch(() => undefined);
    if (status >= 200 && status < 300) {
      await prisma.$transaction(async (tx) => {
        await tx.pushDeliveryAttempt.updateMany({
          where: { id, status: "processing" },
          data: { status: "sent", httpStatus: status, sentAt: new Date(), nextAttemptAt: null, errorCode: null },
        });
        await tx.pushSubscription.updateMany({
          where: { id: attempt.pushSubscriptionId!, userId: attempt.userId },
          data: { lastSuccessAt: new Date() },
        });
      });
    } else if (status === 404 || status === 410) {
      await prisma.$transaction(async (tx) => {
        await tx.pushDeliveryAttempt.updateMany({
          where: { id, status: "processing" },
          data: { status: "subscription_gone", httpStatus: status, errorCode: "subscription_expired" },
        });
        await tx.pushSubscription.deleteMany({ where: { id: attempt.pushSubscriptionId!, userId: attempt.userId } });
      });
    } else if (status === 408 || status === 425 || status === 429 || status >= 500) {
      await scheduleRetry(context, now, { httpStatus: status, errorCode: "push_provider_retryable" });
    } else {
      await prisma.pushDeliveryAttempt.updateMany({
        where: { id, status: "processing" },
        data: { status: "failed", httpStatus: status, errorCode: "push_provider_rejected" },
      });
    }
  } catch (error) {
    await scheduleRetry(context, now, {
      httpStatus: null,
      errorCode: error instanceof Error ? error.name.slice(0, 80) : "network_error",
    });
  }
  return true;
}

let timer: NodeJS.Timeout | null = null;
let inFlight = false;

export async function dispatchPushDeliveryBatch(now = new Date()): Promise<number> {
  let processed = 0;
  for (let index = 0; index < BATCH_SIZE; index += 1) {
    if (!await processOne(now)) break;
    processed += 1;
  }
  return processed;
}

export function startPushDeliveryWorker(): () => void {
  if (timer) return () => stopPushDeliveryWorker();
  const run = async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      const processed = await dispatchPushDeliveryBatch();
      if (processed > 0) logger.info({ processed }, "Push delivery worker processed attempts");
    } catch (error) {
      logger.warn({ errorName: error instanceof Error ? error.name : "UnknownError" }, "Push delivery worker failed");
      captureException(error, { worker: "push-delivery" });
    } finally {
      inFlight = false;
    }
  };
  void run();
  timer = setInterval(() => void run(), POLL_INTERVAL_MS);
  timer.unref();
  return () => stopPushDeliveryWorker();
}

export function stopPushDeliveryWorker(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
