import { env } from "../../config/env.js";
import { prisma } from "../../db/prisma.js";
import { logger } from "../../logger.js";
import { captureException } from "../../middleware/observability.js";
import { createConfiguredEmailSender, type EmailSender } from "../auth/email-sender.js";
import { decryptEmailMessage } from "../auth/email-outbox.js";

const MAX_ATTEMPTS = 5;
const BATCH_SIZE = 10;
const POLL_INTERVAL_MS = 5_000;
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000] as const;
const CLAIM_LEASE_MS = 2 * 60_000;

type ClaimedAttempt = { id: string };

type AttemptContext = {
  id: string;
  userId: string;
  notificationId: string | null;
  deliveryKey: string;
  attemptNumber: number;
  recipientEmail: string | null;
  encryptedMessage: string | null;
  requiresOptIn: boolean;
  preferenceCategory: string | null;
  emailKind: string | null;
  authTokenId: string | null;
};

export interface EmailDeliverySummary {
  processed: number;
  sent: number;
  retried: number;
  failed: number;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildReminderEmail(input: {
  locale: string;
  title: string;
  body: string;
  targetPath: string | null;
}): { subject: string; html: string } {
  const english = input.locale === "en";
  const safePath = input.targetPath?.startsWith("/") && !input.targetPath.startsWith("//")
    ? input.targetPath
    : "/notifications";
  const actionUrl = new URL(safePath, env.APP_ORIGIN).toString();
  const heading = english ? "Vivarqo reminder" : "Promemoria Vivarqo";
  const action = english ? "Open Vivarqo" : "Apri Vivarqo";
  const title = escapeHtml(input.title);
  const body = escapeHtml(input.body).replace(/\r?\n/g, "<br>");
  const link = escapeHtml(actionUrl);
  const subjectTitle = input.title.replace(/[\r\n\x00-\x1f\x7f]+/g, " ").slice(0, 140);
  return {
    subject: (english ? "Vivarqo reminder: " : "Promemoria Vivarqo: ") + subjectTitle,
    html: [
      '<!doctype html><html lang="' + (english ? "en" : "it") + '"><body style="margin:0;padding:24px;background:#f4f6f2;font-family:Arial,sans-serif;color:#24342b">',
      '<main style="max-width:560px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #dfe6df;border-radius:12px">',
      '<p style="margin:0 0 16px;font-size:13px;font-weight:700;letter-spacing:.04em;color:#52735b">VIVARQO</p>',
      '<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3">' + heading + '</h1>',
      '<p style="margin:0 0 10px;font-size:16px;font-weight:700">' + title + '</p>',
      '<p style="margin:0 0 24px;font-size:15px;line-height:1.6">' + body + '</p>',
      '<a href="' + link + '" style="display:inline-block;padding:12px 18px;border-radius:8px;background:#315b43;color:#ffffff;text-decoration:none;font-weight:700">' + action + '</a>',
      '<p style="margin:28px 0 0;font-size:12px;line-height:1.5;color:#68756b">' +
        (english ? "You receive this email because email reminders are enabled in your Vivarqo notification settings." : "Ricevi questa email perché hai attivato i promemoria via email nelle impostazioni di notifica di Vivarqo.") +
      '</p></main></body></html>',
    ].join(""),
  };
}

async function claimAttempt(now: Date, userId?: string): Promise<string | null> {
  const claimed = await prisma.$queryRaw<ClaimedAttempt[]>`
    WITH candidate AS (
      SELECT id FROM email_delivery_attempts
      WHERE (
        (status = 'queued' AND scheduled_at <= ${now})
        OR (status = 'processing' AND attempted_at <= ${new Date(now.getTime() - CLAIM_LEASE_MS)})
      )
        AND (${userId ?? null}::uuid IS NULL OR user_id = ${userId ?? null}::uuid)
        AND (
          email_kind IS DISTINCT FROM 'qr_template_purchased'
          OR EXISTS (
            SELECT 1
              FROM qr_template_purchases AS purchase
             WHERE purchase.id::text = split_part(email_delivery_attempts.delivery_key, ':', 3)
               AND purchase.user_id = email_delivery_attempts.user_id
               AND purchase.status <> 'disputed'
          )
        )
      ORDER BY scheduled_at ASC, created_at ASC
      LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE email_delivery_attempts AS attempt
    SET status = 'processing', attempted_at = ${now}, updated_at = ${now}
    FROM candidate
    WHERE attempt.id = candidate.id
    RETURNING attempt.id::text AS id
  `;
  return claimed[0]?.id ?? null;
}

async function markFailed(id: string, errorCode: string): Promise<void> {
  await prisma.emailDeliveryAttempt.updateMany({
    where: { id, status: "processing" },
    data: { status: "failed", errorCode, nextAttemptAt: null },
  });
}

async function scheduleRetry(
  attempt: AttemptContext,
  now: Date,
  errorCode: string,
): Promise<"retried" | "failed"> {
  const durableContractConfirmation = attempt.emailKind === "qr_template_purchased"
    || attempt.emailKind === "consumer_withdrawal_receipt";
  if (!durableContractConfirmation && attempt.attemptNumber >= MAX_ATTEMPTS) {
    await markFailed(attempt.id, errorCode);
    return "failed";
  }
  const nextNumber = attempt.attemptNumber + 1;
  // Contract confirmations are durable evidence, not optional notifications.
  // Keep retrying these messages with a bounded six-hour interval rather than
  // silently exhausting the generic notification retry budget.
  const retryDelay = RETRY_DELAYS_MS[attempt.attemptNumber - 1] ?? (durableContractConfirmation ? 6 * 60 * 60_000 : RETRY_DELAYS_MS.at(-1)!);
  const nextAttemptAt = new Date(now.getTime() + retryDelay);
  const changed = await prisma.$transaction(async (tx) => {
    const updated = await tx.emailDeliveryAttempt.updateMany({
      where: { id: attempt.id, status: "processing" },
      data: { status: "retry_scheduled", errorCode, nextAttemptAt },
    });
    if (updated.count !== 1) return false;
    await tx.emailDeliveryAttempt.createMany({
      data: [{
        userId: attempt.userId,
        notificationId: attempt.notificationId,
        deliveryKey: attempt.deliveryKey,
        attemptNumber: nextNumber,
        status: "queued",
        scheduledAt: nextAttemptAt,
        recipientEmail: attempt.recipientEmail,
        encryptedMessage: attempt.encryptedMessage,
        requiresOptIn: attempt.requiresOptIn,
        preferenceCategory: attempt.preferenceCategory,
        emailKind: attempt.emailKind,
        authTokenId: attempt.authTokenId,
      }],
      skipDuplicates: true,
    });
    return true;
  });
  return changed ? "retried" : "failed";
}

async function processOne(now: Date, sender: EmailSender, userId?: string): Promise<"sent" | "retried" | "failed" | null> {
  const id = await claimAttempt(now, userId);
  if (!id) return null;

  const attempt = await prisma.emailDeliveryAttempt.findUnique({
    where: { id },
    include: {
      notification: true,
      user: {
        select: {
          email: true,
          emailVerifiedAt: true,
          locale: true,
          deletedAt: true,
          accountStatus: true,
        },
      },
    },
  });
  if (!attempt) return "failed";

  const context: AttemptContext = {
    id: attempt.id,
    userId: attempt.userId,
    notificationId: attempt.notificationId,
    deliveryKey: attempt.deliveryKey,
    attemptNumber: attempt.attemptNumber,
    recipientEmail: attempt.recipientEmail,
    encryptedMessage: attempt.encryptedMessage,
    requiresOptIn: attempt.requiresOptIn,
    preferenceCategory: attempt.preferenceCategory,
    emailKind: attempt.emailKind,
    authTokenId: attempt.authTokenId,
  };

  const isAccountDeletionConfirmation = Boolean(
    attempt.user &&
    attempt.emailKind === "account_deletion_completed" &&
    attempt.deliveryKey === "account-deletion:completed:" + attempt.userId &&
    attempt.user.deletedAt !== null &&
    attempt.user.accountStatus === "deleted" &&
    attempt.recipientEmail &&
    attempt.recipientEmail.toLowerCase() !== attempt.user.email.toLowerCase()
  );
  if (!attempt.user || ((attempt.user.deletedAt !== null || attempt.user.accountStatus !== "active") && !isAccountDeletionConfirmation)) {
    await markFailed(id, "account_inactive");
    return "failed";
  }

  const qrPurchasePrefix = "qr-template:purchased:";
  const qrPurchaseId = attempt.emailKind === "qr_template_purchased" && attempt.deliveryKey.startsWith(qrPurchasePrefix)
    ? attempt.deliveryKey.slice(qrPurchasePrefix.length)
    : null;
  if (attempt.emailKind === "qr_template_purchased") {
    if (!qrPurchaseId || !/^[0-9a-f-]{36}$/i.test(qrPurchaseId)) {
      await markFailed(id, "qr_purchase_reference_invalid");
      return "failed";
    }
    const eligiblePurchase = await prisma.qrTemplatePurchase.findFirst({
      where: { id: qrPurchaseId, userId: attempt.userId },
      select: { id: true, status: true },
    });
    if (eligiblePurchase?.status === "disputed") {
      await prisma.emailDeliveryAttempt.updateMany({
        where: { id, status: "processing" },
        data: { status: "queued", scheduledAt: new Date(now.getTime() + 60_000), attemptedAt: null, errorCode: "qr_purchase_disputed" },
      });
      return "retried";
    }
    if (!eligiblePurchase || eligiblePurchase.status !== "paid") {
      await markFailed(id, "qr_purchase_not_payable");
      return "failed";
    }
  }

  let message: { subject: string; html: string };
  let recipientEmail = attempt.recipientEmail ?? attempt.user.email;

  if (attempt.notification) {
    if (!attempt.user.emailVerifiedAt) {
      await markFailed(id, "email_not_verified");
      return "failed";
    }
    const preferences = await prisma.notificationPreferences.findUnique({
      where: { userId: attempt.userId },
      select: { emailEnabled: true, emailEnabledAt: true, categories: true },
    });
    const categoryEnabled = (preferences?.categories as Record<string, unknown> | null)?.[attempt.notification.category];
    if (
      !preferences?.emailEnabled ||
      !preferences.emailEnabledAt ||
      attempt.notification.createdAt < preferences.emailEnabledAt ||
      categoryEnabled === false
    ) {
      await markFailed(id, "notifications_disabled");
      return "failed";
    }

    let emailTitle = attempt.notification.title;
    let emailBody = attempt.notification.body;
    const metadata = attempt.notification.metadata as Record<string, unknown> | null;
    if (metadata?.kind === "task_digest") {
      const taskIds = Array.isArray(metadata.taskIds)
        ? metadata.taskIds.filter((value): value is string => typeof value === "string")
        : [];
      const taskCategory = typeof metadata.taskCategory === "string" ? metadata.taskCategory : "feeding";
      const digestTasks = taskIds.length
        ? await prisma.task.findMany({
            where: {
              userId: attempt.userId,
              id: { in: taskIds },
              category: taskCategory,
              status: "open",
              dueAt: { gte: preferences.emailEnabledAt },
            },
            include: { animal: { select: { name: true } } },
            orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }],
          })
        : [];
      if (!digestTasks.length) {
        await markFailed(id, "digest_no_eligible_tasks");
        return "failed";
      }

      const english = attempt.user.locale === "en";
      const count = digestTasks.length;
      const labels: Record<string, { one: [string, string]; many: [string, string] }> = {
        feeding: { one: ["alimentazione", "feeding"], many: ["alimentazioni", "feedings"] },
        weighing: { one: ["pesatura", "weigh-in"], many: ["pesature", "weigh-ins"] },
        shed_check: { one: ["muta da verificare", "shed to check"], many: ["mute da verificare", "sheds to check"] },
        cleaning: { one: ["pulizia", "cleaning task"], many: ["pulizie", "cleaning tasks"] },
      };
      const entry = labels[taskCategory];
      const label = entry
        ? (count === 1 ? entry.one : entry.many)[english ? 1 : 0]
        : (english ? (count === 1 ? "care task" : "care tasks") : "attività di cura");
      emailTitle = english ? "Daily summary: " + count + " " + label : "Riepilogo giornaliero: " + count + " " + label;
      const lines = digestTasks.slice(0, 10).map((task) =>
        (task.animal?.name ? task.animal.name + " — " : "") + task.title
      );
      if (count > lines.length) lines.push(english ? "and " + (count - lines.length) + " more…" : "e altre " + (count - lines.length) + "…");
      emailBody = (english
        ? count + " " + label + " to manage.\n"
        : "Hai " + count + " " + label + " da gestire.\n") + lines.join("\n");
    }

    message = buildReminderEmail({
      locale: attempt.user.locale,
      title: emailTitle,
      body: emailBody,
      targetPath: attempt.notification.targetPath,
    });
  } else {
    if (!attempt.encryptedMessage) {
      await markFailed(id, "related_record_missing");
      return "failed";
    }
    if (attempt.emailKind === "auth_verification" || attempt.emailKind === "auth_email_verification" || attempt.emailKind === "auth_password_reset") {
      const activeToken = attempt.authTokenId
        ? await prisma.authToken.findFirst({
            where: { id: attempt.authTokenId, consumedAt: null, expiresAt: { gt: now } },
            select: { id: true },
          })
        : null;
      if (!activeToken) {
        await markFailed(id, "auth_token_inactive");
        return "failed";
      }
    }
    if (attempt.emailKind === "billing_premium_access_lost") {
      const subscriptionId = attempt.deliveryKey.split(":").at(-1);
      const subscription = subscriptionId
        ? await prisma.subscription.findUnique({
            where: { id: subscriptionId },
            select: { status: true, premiumAccessLostAt: true },
          })
        : null;
      if (
        !subscription ||
        subscription.premiumAccessLostAt === null ||
        ["active", "trialing"].includes(subscription.status)
      ) {
        await markFailed(id, "premium_access_restored");
        return "failed";
      }
    }
    if (attempt.emailKind === "billing_past_due_reminder") {
      const keyParts = attempt.deliveryKey.split(":");
      const stage = keyParts[2];
      const subscriptionId = keyParts[3];
      const pastDueSinceMs = Number(keyParts[4]);
      const subscription = subscriptionId && Number.isSafeInteger(pastDueSinceMs)
        ? await prisma.subscription.findUnique({
            where: { id: subscriptionId },
            select: { status: true, premiumAccessLostAt: true, pastDueSince: true, currentPeriodEnd: true },
          })
        : null;
      const suspensionAt = subscription?.currentPeriodEnd
        ? new Date(subscription.currentPeriodEnd.getTime() + env.BILLING_PAST_DUE_GRACE_DAYS * 86_400_000)
        : null;
      const withinFinalWindow = suspensionAt !== null && suspensionAt.getTime() > now.getTime() &&
        suspensionAt.getTime() <= now.getTime() + 48 * 60 * 60 * 1000;
      const expectedStage = withinFinalWindow ? "final" : "initial";
      if (
        !subscription ||
        subscription.status !== "past_due" ||
        subscription.premiumAccessLostAt !== null ||
        !subscription.pastDueSince ||
        subscription.pastDueSince.getTime() !== pastDueSinceMs ||
        !suspensionAt ||
        suspensionAt.getTime() <= now.getTime() ||
        stage !== expectedStage
      ) {
        await markFailed(id, "billing_past_due_reminder_obsolete");
        return "failed";
      }
    }
    if (attempt.requiresOptIn) {
      const preferences = await prisma.notificationPreferences.findUnique({
        where: { userId: attempt.userId },
        select: { serviceEmailEnabled: true, categories: true },
      });
      const categories = preferences?.categories as Record<string, unknown> | null;
      if (!attempt.user.emailVerifiedAt || preferences?.serviceEmailEnabled !== true) {
        await markFailed(id, "service_email_disabled");
        return "failed";
      }
      if (attempt.preferenceCategory && categories?.[attempt.preferenceCategory] === false) {
        await markFailed(id, "notification_category_disabled");
        return "failed";
      }
    }
    try {
      message = decryptEmailMessage(attempt.encryptedMessage);
    } catch {
      await markFailed(id, "invalid_encrypted_payload");
      return "failed";
    }
  }

  if (!recipientEmail || !message.subject || !message.html) {
    await markFailed(id, "invalid_email_message");
    return "failed";
  }

  try {
    await sender.send({ to: recipientEmail, subject: message.subject, html: message.html });
    const sentAt = new Date();
    if (qrPurchaseId) {
      // A paid digital purchase is not downloadable until its contract
      // confirmation has been accepted by the configured email provider.
      // Commit the entitlement and outbox completion atomically after send().
      const completed = await prisma.$transaction(async (tx) => {
        const eligible = await tx.qrTemplatePurchase.findFirst({
          where: { id: qrPurchaseId, userId: attempt.userId, status: "paid" },
          select: { id: true, unlockedAt: true },
        });
        if (!eligible) return false;
        if (!eligible.unlockedAt) {
          const unlocked = await tx.qrTemplatePurchase.updateMany({
            where: { id: qrPurchaseId, userId: attempt.userId, status: "paid", unlockedAt: null },
            data: { unlockedAt: sentAt },
          });
          if (unlocked.count !== 1) return false;
        }
        const markedSent = await tx.emailDeliveryAttempt.updateMany({
          where: { id, status: "processing" },
          data: { status: "sent", sentAt, errorCode: null, nextAttemptAt: null },
        });
        return markedSent.count === 1;
      });
      if (!completed) {
        await markFailed(id, "qr_purchase_no_longer_eligible");
        return "failed";
      }
    } else {
      await prisma.emailDeliveryAttempt.updateMany({
        where: { id, status: "processing" },
        data: {
          status: "sent",
          sentAt,
          errorCode: null,
          nextAttemptAt: null,
          ...(attempt.emailKind === "account_deletion_completed"
            ? { recipientEmail: null, encryptedMessage: null }
            : {}),
        },
      });
    }
    return "sent";
  } catch {
    return scheduleRetry(context, now, "email_provider_error");
  }
}

/**
 * Sends queued reminder emails with at-least-once delivery semantics.
 * Preferences and verified account status are rechecked immediately before
 * delivery, so queued messages are suppressed after opt-out.
 */
export async function dispatchEmailDeliveryBatch(
  now = new Date(),
  sender: EmailSender = createConfiguredEmailSender(),
  userId?: string,
): Promise<EmailDeliverySummary> {
  const summary: EmailDeliverySummary = { processed: 0, sent: 0, retried: 0, failed: 0 };
  for (let index = 0; index < BATCH_SIZE; index += 1) {
    const result = await processOne(now, sender, userId);
    if (!result) break;
    summary.processed += 1;
    summary[result] += 1;
  }
  return summary;
}

let timer: NodeJS.Timeout | null = null;
let inFlight = false;

export function startEmailDeliveryWorker(intervalMs = POLL_INTERVAL_MS): () => void {
  if (timer) return () => stopEmailDeliveryWorker();
  const run = async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      const result = await dispatchEmailDeliveryBatch();
      if (result.processed > 0) logger.info(result, "Email notification delivery batch finished");
    } catch (error) {
      logger.warn({ errorName: error instanceof Error ? error.name : "UnknownError" }, "Email notification delivery worker failed");
      captureException(error, { worker: "email-notifications" });
    } finally {
      inFlight = false;
    }
  };
  void run();
  timer = setInterval(() => void run(), intervalMs);
  timer.unref();
  return () => stopEmailDeliveryWorker();
}

export function stopEmailDeliveryWorker(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
