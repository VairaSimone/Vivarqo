import { prisma } from "../../db/prisma.js";
import { env } from "../../config/env.js";
import { logger } from "../../logger.js";
import { captureException } from "../../middleware/observability.js";
import { createBrandedEmail, formatEmailDate, queueEmailMessage } from "../auth/email-outbox.js";

type DueTask = {
  id: string;
  userId: string;
  title: string;
  category: string;
  dueAt: Date;
  locale: string;
  emailVerifiedAt: Date | null;
};

type DigestItem = { id: string; title: string; animalName: string | null };
type CareDigestGroup = {
  userId: string;
  taskCategory: string;
  locale: string;
  emailVerifiedAt: Date | null;
  dayKey: string;
  taskCount: number;
  items: DigestItem[];
};

const DIGEST_CATEGORIES = ["feeding", "weighing", "shed_check", "cleaning"] as const;

export interface ReminderDispatchSummary {
  scanned: number;
  created: number;
  pushAttempted: number;
  pushQueued: number;
  emailQueued: number;
  pushSent: number;
  pushFailed: number;
}

type ReminderNotificationCategory = "task_due" | "reproduction" | "health" | "care";

function notificationCategoryForTask(category: string): ReminderNotificationCategory {
  if (category === "reproduction" || category === "incubation") return "reproduction";
  if (category === "health") return "health";
  if (["feeding", "weighing", "shed_check", "cleaning"].includes(category)) return "care";
  return "task_due";
}

function careTaskLabel(category: string, english: boolean, count: number): string {
  const labels: Record<string, { one: [string, string]; many: [string, string] }> = {
    feeding: { one: ["alimentazione", "feeding"], many: ["alimentazioni", "feedings"] },
    weighing: { one: ["pesatura", "weigh-in"], many: ["pesature", "weigh-ins"] },
    shed_check: { one: ["muta da verificare", "shed to check"], many: ["mute da verificare", "sheds to check"] },
    cleaning: { one: ["pulizia", "cleaning task"], many: ["pulizie", "cleaning tasks"] },
  };
  const entry = labels[category];
  if (!entry) return english ? (count === 1 ? "care task" : "care tasks") : (count === 1 ? "attività di cura" : "attività di cura");
  return (count === 1 ? entry.one : entry.many)[english ? 1 : 0];
}

function digestPreview(items: DigestItem[], taskCount: number, english: boolean): string {
  const preview = items.slice(0, 5).map((item) =>
    (item.animalName ? item.animalName + " — " : "") + item.title
  );
  const remaining = Math.max(0, taskCount - preview.length);
  if (remaining > 0) preview.push(english ? "and " + remaining + " more…" : "e altre " + remaining + "…");
  return preview.join("\n");
}

async function createDueNotification(task: DueTask, now: Date): Promise<{ id: string; queuedCount: number; emailQueued: number } | null> {
  return prisma.$transaction(async (tx) => {
    const locks = await tx.$queryRaw<Array<{ locked: boolean }>>`
      SELECT pg_try_advisory_xact_lock(hashtextextended(${"vivarqo:task-due:" + task.id}, 0)) AS locked
    `;
    if (!locks[0]?.locked) return null;

    const path = "/tasks/" + task.id;
    const notificationCategory = notificationCategoryForTask(task.category);
    const existing = await tx.notification.findFirst({
      where: { userId: task.userId, category: notificationCategory, targetPath: path },
      select: { id: true },
    });
    if (existing) return null;

    const preferences = await tx.notificationPreferences.findUnique({
      where: { userId: task.userId },
      select: { inAppEnabled: true, pushEnabled: true, emailEnabled: true, emailEnabledAt: true, reminderMode: true, categories: true },
    });
    if (DIGEST_CATEGORIES.includes(task.category as typeof DIGEST_CATEGORIES[number]) && (preferences?.reminderMode ?? "digest") !== "individual") {
      return null;
    }
    const inAppEnabled = preferences?.inAppEnabled ?? true;
    const pushEnabled = preferences?.pushEnabled ?? false;
    const emailEnabled = preferences?.emailEnabled ?? false;
    const emailEligible = Boolean(
      emailEnabled &&
      task.emailVerifiedAt &&
      preferences?.emailEnabledAt &&
      task.dueAt.getTime() >= preferences.emailEnabledAt.getTime()
    );
    const categories = preferences?.categories as Record<string, unknown> | null;
    if ((!inAppEnabled && !pushEnabled && !emailEligible) || categories?.[notificationCategory] === false) return null;

    const english = task.locale === "en";
    const lateness = Math.max(0, now.getTime() - task.dueAt.getTime());
    const dueText = english
      ? (lateness < 60_000 ? "It is due now." : "It is overdue.")
      : (lateness < 60_000 ? "È in scadenza." : "È scaduta.");
    const notification = await tx.notification.create({
      data: {
        userId: task.userId,
        category: notificationCategory,
        title: (english ? "Task to complete: " + task.title : "Attività da completare: " + task.title).slice(0, 160),
        body: dueText,
        targetPath: path,
      },
      select: { id: true },
    });

    let queuedCount = 0;
    let emailQueued = 0;
    if (pushEnabled && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT) {
      const subscriptions = await tx.pushSubscription.findMany({ where: { userId: task.userId }, select: { id: true } });
      if (subscriptions.length) {
        const queued = await tx.pushDeliveryAttempt.createMany({
          data: subscriptions.map((subscription) => ({
            userId: task.userId,
            notificationId: notification.id,
            pushSubscriptionId: subscription.id,
            deliveryKey: notification.id + ":" + subscription.id,
            attemptNumber: 1,
            status: "queued",
            scheduledAt: now,
          })),
          skipDuplicates: true,
        });
        queuedCount = queued.count;
      }
    }
    if (emailEligible) {
      const queued = await tx.emailDeliveryAttempt.createMany({
        data: [{
          userId: task.userId,
          notificationId: notification.id,
          deliveryKey: notification.id,
          attemptNumber: 1,
          status: "queued",
          scheduledAt: now,
        }],
        skipDuplicates: true,
      });
      emailQueued = queued.count;
    }
    return { id: notification.id, queuedCount, emailQueued };
  });
}

async function createCareDigest(group: CareDigestGroup, now: Date): Promise<{ queuedCount: number; emailQueued: number } | null> {
  return prisma.$transaction(async (tx) => {
    const path = "/tasks?status=open&category=" + encodeURIComponent(group.taskCategory) + "&reminderSummary=" + group.dayKey;
    const lockKey = "vivarqo:care-digest:" + group.userId + ":" + group.taskCategory + ":" + group.dayKey;
    const locks = await tx.$queryRaw<Array<{ locked: boolean }>>`
      SELECT pg_try_advisory_xact_lock(hashtextextended(${lockKey}, 0)) AS locked
    `;
    if (!locks[0]?.locked) return null;

    const existing = await tx.notification.findFirst({
      where: { userId: group.userId, category: "care", targetPath: path },
      select: { id: true },
    });
    if (existing) return null;

    const [preferences, user] = await Promise.all([
      tx.notificationPreferences.findUnique({
        where: { userId: group.userId },
        select: { inAppEnabled: true, pushEnabled: true, emailEnabled: true, emailEnabledAt: true, reminderMode: true, categories: true },
      }),
      tx.user.findUnique({
        where: { id: group.userId },
        select: { emailVerifiedAt: true, accountStatus: true, deletedAt: true },
      }),
    ]);
    if (!user || user.deletedAt !== null || user.accountStatus !== "active") return null;
    if ((preferences?.reminderMode ?? "digest") !== "digest") return null;
    const categories = preferences?.categories as Record<string, unknown> | null;
    if (categories?.care === false) return null;

    const inAppEnabled = preferences?.inAppEnabled ?? true;
    const pushEnabled = preferences?.pushEnabled ?? false;
    const emailEligible = Boolean(preferences?.emailEnabled && preferences.emailEnabledAt && user.emailVerifiedAt);
    if (!inAppEnabled && !pushEnabled && !emailEligible) return null;

    const english = group.locale === "en";
    const label = careTaskLabel(group.taskCategory, english, group.taskCount);
    const title = english
      ? "Daily summary: " + group.taskCount + " " + label
      : "Riepilogo giornaliero: " + group.taskCount + " " + label;
    const body = english
      ? group.taskCount + " " + label + " to manage.\n" + digestPreview(group.items, group.taskCount, true)
      : "Hai " + group.taskCount + " " + label + " da gestire.\n" + digestPreview(group.items, group.taskCount, false);
    const notification = await tx.notification.create({
      data: {
        userId: group.userId,
        category: "care",
        title: title.slice(0, 160),
        body,
        targetPath: path,
        metadata: {
          kind: "task_digest",
          taskCategory: group.taskCategory,
          digestDate: group.dayKey,
          taskCount: group.taskCount,
          taskIds: group.items.map((item) => item.id),
        },
      },
      select: { id: true },
    });

    let queuedCount = 0;
    let emailQueued = 0;
    if (pushEnabled && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT) {
      const subscriptions = await tx.pushSubscription.findMany({ where: { userId: group.userId }, select: { id: true } });
      if (subscriptions.length) {
        const queued = await tx.pushDeliveryAttempt.createMany({
          data: subscriptions.map((subscription) => ({
            userId: group.userId,
            notificationId: notification.id,
            pushSubscriptionId: subscription.id,
            deliveryKey: notification.id + ":" + subscription.id,
            attemptNumber: 1,
            status: "queued",
            scheduledAt: now,
          })),
          skipDuplicates: true,
        });
        queuedCount = queued.count;
      }
    }
    if (emailEligible) {
      const queued = await tx.emailDeliveryAttempt.createMany({
        data: [{
          userId: group.userId,
          notificationId: notification.id,
          deliveryKey: notification.id,
          attemptNumber: 1,
          status: "queued",
          scheduledAt: now,
        }],
        skipDuplicates: true,
      });
      emailQueued = queued.count;
    }
    return { queuedCount, emailQueued };
  });
}

/**
 * The daily care digest runs after 08:00 in the account timezone. It groups
 * open care tasks by account, task type and local date. Tasks already included
 * in a previous reminder are not repeated. Health and reproduction remain
 * immediate, and accounts can opt back into individual care reminders.
 */
export async function dispatchDueTaskNotifications(now = new Date(), userId?: string): Promise<ReminderDispatchSummary> {
  const tasks = await prisma.$queryRaw<DueTask[]>`
    SELECT t.id::text AS "id", t.user_id::text AS "userId", t.title, t.category, t.due_at AS "dueAt",
      u.locale AS "locale", u.email_verified_at AS "emailVerifiedAt"
    FROM tasks t
    JOIN users u ON u.id = t.user_id
    LEFT JOIN notification_preferences p ON p.user_id = t.user_id
    WHERE t.status = 'open'
      AND t.due_at <= ${now}
      AND u.deleted_at IS NULL
      AND u.account_status = 'active'
      AND (${userId ?? null}::uuid IS NULL OR t.user_id = ${userId ?? null}::uuid)
      AND (
        t.category NOT IN ('feeding', 'weighing', 'shed_check', 'cleaning')
        OR COALESCE(p.reminder_mode, 'digest') = 'individual'
      )
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = t.user_id
          AND (
            n.target_path = '/tasks/' || t.id::text
            OR jsonb_exists(n.metadata -> 'taskIds', t.id::text)
          )
      )
      AND NOT EXISTS (
        SELECT 1 FROM notification_preferences prefs
        WHERE prefs.user_id = t.user_id
          AND (
            (NOT prefs.in_app_enabled AND NOT prefs.push_enabled AND NOT (
              prefs.email_enabled
              AND prefs.email_enabled_at IS NOT NULL
              AND t.due_at >= prefs.email_enabled_at
              AND u.email_verified_at IS NOT NULL
            ))
            OR COALESCE(
              prefs.categories -> CASE
                WHEN t.category IN ('reproduction', 'incubation') THEN 'reproduction'
                WHEN t.category = 'health' THEN 'health'
                WHEN t.category IN ('feeding', 'weighing', 'shed_check', 'cleaning') THEN 'care'
                ELSE 'task_due'
              END,
              'true'::jsonb
            ) = 'false'::jsonb
          )
      )
    ORDER BY t.due_at ASC, t.id ASC
    LIMIT 100
  `;

  const digests = await prisma.$queryRaw<CareDigestGroup[]>`
    SELECT
      t.user_id::text AS "userId",
      t.category AS "taskCategory",
      u.locale AS "locale",
      u.email_verified_at AS "emailVerifiedAt",
      to_char(${now} AT TIME ZONE u.timezone, 'YYYY-MM-DD') AS "dayKey",
      COUNT(*)::int AS "taskCount",
      jsonb_agg(
        jsonb_build_object('id', t.id::text, 'title', t.title, 'animalName', a.name)
        ORDER BY t.due_at ASC, t.id ASC
      ) AS items
    FROM tasks t
    JOIN users u ON u.id = t.user_id
    LEFT JOIN animals a ON a.id = t.animal_id AND a.user_id = t.user_id
    LEFT JOIN notification_preferences p ON p.user_id = t.user_id
    WHERE t.status = 'open'
      AND t.category IN ('feeding', 'weighing', 'shed_check', 'cleaning')
      AND u.deleted_at IS NULL
      AND u.account_status = 'active'
      AND (${userId ?? null}::uuid IS NULL OR t.user_id = ${userId ?? null}::uuid)
      AND COALESCE(p.reminder_mode, 'digest') = 'digest'
      AND (${now} AT TIME ZONE u.timezone)::time >= TIME '08:00'
      AND t.due_at < (
        (date_trunc('day', ${now} AT TIME ZONE u.timezone) + interval '1 day')
        AT TIME ZONE u.timezone
      )
      AND (
        COALESCE(p.in_app_enabled, TRUE)
        OR COALESCE(p.push_enabled, FALSE)
        OR (COALESCE(p.email_enabled, FALSE) AND p.email_enabled_at IS NOT NULL AND u.email_verified_at IS NOT NULL)
      )
      AND COALESCE(p.categories -> 'care', 'true'::jsonb) <> 'false'::jsonb
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = t.user_id
          AND n.target_path = '/tasks?status=open&category=' || t.category
            || '&reminderSummary=' || to_char(${now} AT TIME ZONE u.timezone, 'YYYY-MM-DD')
      )
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = t.user_id
          AND (
            n.target_path = '/tasks/' || t.id::text
            OR jsonb_exists(n.metadata -> 'taskIds', t.id::text)
          )
      )
    GROUP BY t.user_id, t.category, u.locale, u.email_verified_at, u.timezone
    ORDER BY t.user_id, t.category
  `;

  const summary: ReminderDispatchSummary = {
    scanned: tasks.length + digests.reduce((total, group) => total + group.taskCount, 0),
    created: 0,
    pushAttempted: 0,
    pushQueued: 0,
    emailQueued: 0,
    pushSent: 0,
    pushFailed: 0,
  };
  for (const task of tasks) {
    const created = await createDueNotification(task, now);
    if (!created) continue;
    summary.created += 1;
    summary.pushQueued += created.queuedCount;
    summary.pushAttempted += created.queuedCount;
    summary.emailQueued += created.emailQueued;
  }
  for (const group of digests) {
    const created = await createCareDigest(group, now);
    if (!created) continue;
    summary.created += 1;
    summary.pushQueued += created.queuedCount;
    summary.pushAttempted += created.queuedCount;
    summary.emailQueued += created.emailQueued;
  }
  return summary;
}


/**
 * Sends a first dunning reminder after three days and a final reminder within
 * 48 hours of Premium suspension. A persistent past_due_since timestamp keeps
 * the schedule stable across repeated Stripe subscription updates.
 */
export async function dispatchBillingPastDueReminders(now = new Date(), userId?: string): Promise<number> {
  const firstReminderThreshold = new Date(now.getTime() - 3 * 86_400_000);
  const finalReminderThreshold = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  return prisma.$transaction(async (tx) => {
    const candidates = await tx.$queryRaw<Array<{
      id: string;
      userId: string;
      email: string;
      locale: string;
      timezone: string;
      pastDueSince: Date;
      currentPeriodEnd: Date;
    }>>`
      SELECT s.id::text AS "id", s.user_id::text AS "userId",
        u.email, u.locale, u.timezone,
        s.past_due_since AS "pastDueSince",
        s.current_period_end AS "currentPeriodEnd"
      FROM subscriptions s
      JOIN users u ON u.id = s.user_id
      WHERE s.status = 'past_due'
        AND s.premium_access_lost_at IS NULL
        AND s.past_due_since IS NOT NULL
        AND s.current_period_end IS NOT NULL
        AND s.current_period_end + make_interval(days => ${env.BILLING_PAST_DUE_GRACE_DAYS}) > ${now}
        AND (
          s.past_due_since <= ${firstReminderThreshold}
          OR s.current_period_end + make_interval(days => ${env.BILLING_PAST_DUE_GRACE_DAYS}) <= ${finalReminderThreshold}
        )
        AND u.deleted_at IS NULL
        AND u.account_status = 'active'
        AND u.email_verified_at IS NOT NULL
        AND (${userId ?? null}::uuid IS NULL OR s.user_id = ${userId ?? null}::uuid)
      ORDER BY s.past_due_since ASC, s.id ASC
      LIMIT 100
      FOR UPDATE OF s SKIP LOCKED
    `;
    let queued = 0;
    for (const subscription of candidates) {
      const suspensionAt = new Date(
        subscription.currentPeriodEnd.getTime() + env.BILLING_PAST_DUE_GRACE_DAYS * 86_400_000,
      );
      const finalReminder = suspensionAt.getTime() <= finalReminderThreshold.getTime();
      const stage = finalReminder ? "final" : "initial";
      const english = subscription.locale === "en";
      const suspensionLabel = formatEmailDate(suspensionAt, subscription.locale, subscription.timezone);
      const nowLabel = formatEmailDate(now, subscription.locale, subscription.timezone);
      const message = createBrandedEmail({
        locale: subscription.locale,
        title: english
          ? (finalReminder ? "Final reminder: Premium access at risk" : "Payment reminder: action required")
          : (finalReminder ? "Ultimo avviso: accesso Premium a rischio" : "Promemoria pagamento: azione richiesta"),
        paragraphs: english
          ? (finalReminder
              ? [
                  "Your Vivarqo subscription payment is still overdue.",
                  "Premium access will be suspended on " + suspensionLabel + " unless the outstanding payment is completed.",
                  "Open Billing to update your payment method and settle the payment. This reminder was generated on " + nowLabel + ".",
                ]
              : [
                  "Your Vivarqo subscription payment has been overdue for at least three days.",
                  "Update your payment method to avoid Premium suspension, currently scheduled for " + suspensionLabel + ".",
                  "Open Billing to review the outstanding payment. This reminder was generated on " + nowLabel + ".",
                ])
          : (finalReminder
              ? [
                  "Il pagamento del tuo abbonamento Vivarqo risulta ancora insoluto.",
                  "L'accesso Premium verrà sospeso il " + suspensionLabel + " se il pagamento non viene regolarizzato.",
                  "Apri la sezione Abbonamento per aggiornare il metodo di pagamento e saldare l'importo. Questo avviso è stato generato il " + nowLabel + ".",
                ]
              : [
                  "Il pagamento del tuo abbonamento Vivarqo risulta insoluto da almeno tre giorni.",
                  "Aggiorna il metodo di pagamento per evitare la sospensione dell'accesso Premium, attualmente prevista per il " + suspensionLabel + ".",
                  "Apri la sezione Abbonamento per controllare il pagamento in sospeso. Questo promemoria è stato generato il " + nowLabel + ".",
                ]),
        actionPath: "/billing",
      });
      const created = await queueEmailMessage(tx, {
        userId: subscription.userId,
        to: subscription.email,
        deliveryKey: "billing:past-due-reminder:" + stage + ":" + subscription.id + ":" + subscription.pastDueSince.getTime(),
        emailKind: "billing_past_due_reminder",
        message,
      });
      if (created) queued += 1;
    }
    return queued;
  });
}

/**
 * Detects the exact moment when a subscription stops granting Premium access.
 * The row lock and timestamp make this idempotent across worker replicas.
 */
export async function dispatchPremiumAccessLossEmails(now = new Date()): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const candidates = await tx.$queryRaw<Array<{
      id: string;
      userId: string;
      email: string;
      locale: string;
      timezone: string;
      status: string;
    }>>`
      SELECT s.id::text AS "id", s.user_id::text AS "userId",
        u.email, u.locale, u.timezone, s.status
      FROM subscriptions s
      JOIN users u ON u.id = s.user_id
      WHERE s.premium_access_lost_at IS NULL
        AND u.deleted_at IS NULL
        AND u.account_status = 'active'
        AND u.email_verified_at IS NOT NULL
        AND (
          (s.status = 'past_due'
            AND s.current_period_end IS NOT NULL
            AND s.current_period_end + make_interval(days => ${env.BILLING_PAST_DUE_GRACE_DAYS}) <= ${now})
          OR s.status IN ('unpaid', 'incomplete_expired')
        )
      ORDER BY s.updated_at ASC, s.id ASC
      LIMIT 100
      FOR UPDATE OF s SKIP LOCKED
    `;
    let queued = 0;
    for (const subscription of candidates) {
      const updated = await tx.subscription.updateMany({
        where: { id: subscription.id, premiumAccessLostAt: null },
        data: { premiumAccessLostAt: now },
      });
      if (updated.count !== 1) continue;
      const english = subscription.locale === "en";
      const occurredAt = formatEmailDate(now, subscription.locale, subscription.timezone);
      const message = createBrandedEmail({
        locale: subscription.locale,
        title: english ? "Premium access has ended" : "L'accesso Premium è terminato",
        paragraphs: english
          ? ["Your Vivarqo subscription no longer grants Premium access.", "Date and time: " + occurredAt + ".", "You can review your subscription and restore Premium access from the Billing area."]
          : ["Il tuo abbonamento Vivarqo non concede più l'accesso Premium.", "Data e ora: " + occurredAt + ".", "Puoi consultare l'abbonamento e ripristinare l'accesso Premium dalla sezione Abbonamento."],
        actionPath: "/billing",
      });
      await queueEmailMessage(tx, {
        userId: subscription.userId,
        to: subscription.email,
        deliveryKey: "billing:premium-access-lost:" + subscription.id,
        emailKind: "billing_premium_access_lost",
        message,
      });
      queued += 1;
    }
    return queued;
  });
}

type InventoryAlert = { userId: string; locale: string; title: string; body: string; targetPath: string };

export async function dispatchInventoryNotifications(now = new Date()): Promise<{ scanned: number; created: number; pushQueued: number }> {
  const dayKey = now.toISOString().slice(0, 10);
  const [lowStock, lots] = await Promise.all([
    prisma.$queryRaw<Array<{ user_id: string; locale: string; id: string; name: string; quantity_on_hand: string; minimum_quantity: string; unit: string }>>`
      SELECT i.user_id::text, u.locale, i.id::text, i.name, i.quantity_on_hand::text,
        i.minimum_quantity::text, i.unit
      FROM inventory_items i JOIN users u ON u.id = i.user_id
      WHERE i.is_active = TRUE AND i.minimum_quantity IS NOT NULL
        AND i.quantity_on_hand <= i.minimum_quantity
        AND u.deleted_at IS NULL AND u.account_status = 'active'
        AND NOT EXISTS (
          SELECT 1 FROM notifications n WHERE n.user_id = i.user_id AND n.category = 'inventory'
            AND n.target_path = '/inventory?alert=low-stock&item=' || i.id::text || '&day=' || ${dayKey}
        )
      ORDER BY i.user_id, i.id LIMIT 500
    `,
    prisma.$queryRaw<Array<{ user_id: string; locale: string; id: string; item_name: string; lot_code: string | null; expires_at: Date; quantity_remaining: string; unit: string }>>`
      SELECT i.user_id::text, u.locale, l.id::text, i.name AS item_name, l.lot_code,
        l.expires_at, l.quantity_remaining::text, i.unit
      FROM inventory_lots l JOIN inventory_items i ON i.id = l.item_id
      JOIN users u ON u.id = i.user_id
      WHERE l.quantity_remaining > 0 AND l.expires_at IS NOT NULL
        AND l.expires_at <= ${new Date(now.getTime() + 30 * 86400000)}
        AND u.deleted_at IS NULL AND u.account_status = 'active'
        AND NOT EXISTS (
          SELECT 1 FROM notifications n WHERE n.user_id = i.user_id AND n.category = 'inventory'
            AND n.target_path = '/inventory?alert=expiry&lot=' || l.id::text || '&day=' || ${dayKey}
        )
      ORDER BY i.user_id, l.expires_at, l.id LIMIT 500
    `,
  ]);
  const alerts: InventoryAlert[] = [
    ...lowStock.map((item) => ({
      userId: item.user_id, locale: item.locale,
      title: item.locale === "en" ? "Low inventory stock" : "Scorta inventario bassa",
      body: item.locale === "en"
        ? `${item.name}: ${item.quantity_on_hand} ${item.unit} remaining (minimum ${item.minimum_quantity}).`
        : `${item.name}: restano ${item.quantity_on_hand} ${item.unit} (minimo ${item.minimum_quantity}).`,
      targetPath: `/inventory?alert=low-stock&item=${item.id}&day=${dayKey}`,
    })),
    ...lots.map((lot) => {
      const expired = lot.expires_at.getTime() < Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
      const date = lot.expires_at.toISOString().slice(0, 10);
      return {
        userId: lot.user_id, locale: lot.locale,
        title: expired
          ? (lot.locale === "en" ? "Expired inventory lot" : "Lotto inventario scaduto")
          : (lot.locale === "en" ? "Inventory lot expiring soon" : "Lotto inventario in scadenza"),
        body: lot.locale === "en"
          ? `${lot.item_name}${lot.lot_code ? " · " + lot.lot_code : ""}: ${lot.quantity_remaining} ${lot.unit}, expiry ${date}.`
          : `${lot.item_name}${lot.lot_code ? " · " + lot.lot_code : ""}: ${lot.quantity_remaining} ${lot.unit}, scadenza ${date}.`,
        targetPath: `/inventory?alert=expiry&lot=${lot.id}&day=${dayKey}`,
      };
    }),
  ];
  let created = 0, pushQueued = 0;
  const emailGroups = new Map<string, InventoryAlert[]>();
  for (const alert of alerts) {
    const result = await prisma.$transaction(async (tx) => {
      const lock = await tx.$queryRaw<Array<{ locked: boolean }>>`
        SELECT pg_try_advisory_xact_lock(hashtextextended(${"vivarqo:inventory-alert:" + alert.targetPath}, 0)) AS locked
      `;
      if (!lock[0]?.locked) return null;
      const prefs = await tx.notificationPreferences.findUnique({
        where: { userId: alert.userId },
        select: { inAppEnabled: true, pushEnabled: true, serviceEmailEnabled: true, categories: true },
      });
      const categories = prefs?.categories as Record<string, unknown> | null;
      const inApp = prefs?.inAppEnabled ?? true, push = prefs?.pushEnabled ?? false;
      const emailEnabled = prefs?.serviceEmailEnabled ?? false;
      if ((!inApp && !push && !emailEnabled) || categories?.inventory === false) return null;
      const existing = await tx.notification.findFirst({
        where: { userId: alert.userId, category: "inventory", targetPath: alert.targetPath }, select: { id: true },
      });
      if (existing) return null;
      const notification = await tx.notification.create({ data: {
        userId: alert.userId, category: "inventory", title: alert.title.slice(0, 160),
        body: alert.body, targetPath: alert.targetPath,
      }, select: { id: true } });
      let queued = 0;
      if (push && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT) {
        const subscriptions = await tx.pushSubscription.findMany({ where: { userId: alert.userId }, select: { id: true } });
        if (subscriptions.length) {
          const batch = await tx.pushDeliveryAttempt.createMany({
            data: subscriptions.map((subscription) => ({
              userId: alert.userId, notificationId: notification.id, pushSubscriptionId: subscription.id,
              deliveryKey: `${notification.id}:${subscription.id}`, attemptNumber: 1, status: "queued", scheduledAt: now,
            })), skipDuplicates: true,
          });
          queued = batch.count;
        }
      }
      return { queued, emailEnabled };
    });
    if (result !== null) {
      created += 1;
      pushQueued += result.queued;
      if (result.emailEnabled) {
        const group = emailGroups.get(alert.userId) ?? [];
        group.push(alert);
        emailGroups.set(alert.userId, group);
      }
    }
  }

  for (const [userId, userAlerts] of emailGroups) {
    await prisma.$transaction(async (tx) => {
      const account = await tx.user.findFirst({
        where: { id: userId, deletedAt: null, accountStatus: "active", emailVerifiedAt: { not: null } },
        select: { email: true, locale: true, timezone: true },
      });
      if (!account) return;
      const english = account.locale === "en";
      const dateParts = new Intl.DateTimeFormat("en-GB", {
        timeZone: account.timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(now);
      const datePart = (type: string) => dateParts.find((part) => part.type === type)?.value ?? "00";
      const localDayKey = datePart("year") + "-" + datePart("month") + "-" + datePart("day");
      const lines = userAlerts.slice(0, 20).map((alert) => "• " + alert.title + " — " + alert.body);
      if (userAlerts.length > lines.length) lines.push(english ? "and " + (userAlerts.length - lines.length) + " more…" : "e altri " + (userAlerts.length - lines.length) + "…");
      await queueEmailMessage(tx, {
        userId,
        to: account.email,
        deliveryKey: "inventory:digest:" + userId + ":" + localDayKey,
        emailKind: "inventory_daily_digest",
        requiresOptIn: true,
        preferenceCategory: "inventory",
        message: createBrandedEmail({
          locale: account.locale,
          title: english ? "Daily inventory summary" : "Riepilogo giornaliero inventario",
          paragraphs: [
            english ? "New inventory alerts were recorded in Vivarqo:" : "In Vivarqo sono stati registrati nuovi avvisi di inventario:",
            lines.join("\n"),
          ],
          actionPath: "/inventory",
        }),
        scheduledAt: now,
      });
    });
  }
  return { scanned: alerts.length, created, pushQueued };
}

let workerTimer: NodeJS.Timeout | null = null;
let workerInFlight = false;

export function startNotificationWorker(intervalMs = 60_000): () => void {
  if (workerTimer) return () => stopNotificationWorker();
  const run = async () => {
    if (workerInFlight) return;
    workerInFlight = true;
    try {
      const result = await dispatchDueTaskNotifications();
      const inventory = await dispatchInventoryNotifications();
      const billingPastDueReminders = await dispatchBillingPastDueReminders();
      const premiumAccessLossEmails = await dispatchPremiumAccessLossEmails();
      if (result.created || result.pushFailed || inventory.created || billingPastDueReminders || premiumAccessLossEmails) {
        logger.info({ tasks: result, inventory, billingPastDueReminders, premiumAccessLossEmails }, "Notification worker finished");
      }
    } catch (error) {
      logger.warn({ errorName: error instanceof Error ? error.name : "UnknownError" }, "Task reminder notification worker failed");
      captureException(error, { worker: "notifications" });
    } finally {
      workerInFlight = false;
    }
  };
  void run();
  workerTimer = setInterval(() => void run(), intervalMs);
  workerTimer.unref();
  return () => stopNotificationWorker();
}

export function stopNotificationWorker(): void {
  if (workerTimer) clearInterval(workerTimer);
  workerTimer = null;
}
