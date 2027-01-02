import { logger } from "../../logger.js";
import { prisma } from "../../db/prisma.js";
import { createBrandedEmail, queueEmailMessage } from "../auth/email-outbox.js";
import { broadcastFiltersSchema, buildBroadcastRecipientWhere, type BroadcastChannel } from "../account/platform-broadcasts.service.js";

const BATCH_SIZE = 100;
const POLL_INTERVAL_MS = 5_000;
const CLAIM_LEASE_MS = 5 * 60_000;

type ClaimedBroadcast = { id: string };

export async function processNextPlatformBroadcastBatch(): Promise<boolean> {
  const now = new Date();
  const leaseExpiredAt = new Date(now.getTime() - CLAIM_LEASE_MS);
  const claimSql = [
    "WITH candidate AS (",
    "  SELECT id FROM platform_broadcasts",
    "   WHERE status = 'queued' OR (status = 'processing' AND updated_at <= $1)",
    "   ORDER BY created_at ASC, id ASC LIMIT 1 FOR UPDATE SKIP LOCKED",
    ")",
    "UPDATE platform_broadcasts AS broadcast",
    "   SET status = 'processing', started_at = COALESCE(broadcast.started_at, $2), updated_at = $2",
    "  FROM candidate WHERE broadcast.id = candidate.id",
    "RETURNING broadcast.id::text AS id",
  ].join("\n");
  const claimed = await prisma.$queryRawUnsafe<ClaimedBroadcast[]>(claimSql, leaseExpiredAt, now);
  const campaignId = claimed[0]?.id;
  if (!campaignId) return false;

  const campaign = await prisma.platformBroadcast.findUnique({ where: { id: campaignId } });
  if (!campaign) return true;

  const parsedFilters = broadcastFiltersSchema.safeParse(campaign.filters);
  if (!parsedFilters.success) {
    await prisma.platformBroadcast.update({
      where: { id: campaign.id },
      data: { status: "failed", errorCode: "invalid_stored_filters", completedAt: now },
    });
    return true;
  }

  const users = await prisma.user.findMany({
    where: {
      AND: [
        buildBroadcastRecipientWhere(
          parsedFilters.data,
          campaign.channel as BroadcastChannel,
          campaign.cursorUserId,
        ),
        // Do not add accounts created after the admin queued this campaign.
        { createdAt: { lte: campaign.createdAt } },
      ],
    },
    orderBy: { id: "asc" },
    take: BATCH_SIZE,
    select: {
      id: true,
      email: true,
      locale: true,
      emailVerifiedAt: true,
      notificationPreferences: {
        select: { serviceEmailEnabled: true, pushEnabled: true },
      },
      pushSubscriptions: { select: { id: true } },
    },
  });

  if (users.length === 0) {
    await prisma.platformBroadcast.update({
      where: { id: campaign.id },
      data: { status: "completed", completedAt: now, updatedAt: now },
    });
    return true;
  }

  let emailQueued = 0;
  let pushQueued = 0;
  await prisma.$transaction(async (tx) => {
    for (const user of users) {
      const english = user.locale === "en";
      const content = english
        ? { title: campaign.titleEn, body: campaign.bodyEn }
        : { title: campaign.titleIt, body: campaign.bodyIt };

      const emailEligible = campaign.channel !== "push"
        && Boolean(user.emailVerifiedAt)
        && user.notificationPreferences?.serviceEmailEnabled === true;
      if (emailEligible) {
        const queued = await queueEmailMessage(tx, {
          userId: user.id,
          to: user.email,
          deliveryKey: "admin-broadcast:" + campaign.id + ":email:" + user.id,
          message: createBrandedEmail({
            locale: english ? "en" : "it",
            title: content.title,
            paragraphs: [content.body],
            actionPath: "/notifications",
            actionLabel: english ? "Open Vivarqo" : "Apri Vivarqo",
          }),
          requiresOptIn: true,
          emailKind: "platform_broadcast",
        });
        if (queued) emailQueued += 1;
      }

      const pushEligible = campaign.channel !== "email"
        && user.notificationPreferences?.pushEnabled === true
        && user.pushSubscriptions.length > 0;
      if (pushEligible) {
        const notification = await tx.notification.create({
          data: {
            userId: user.id,
            category: "announcement",
            title: content.title,
            body: content.body,
            targetPath: "/notifications",
            metadata: { kind: "platform_broadcast", broadcastId: campaign.id },
          },
          select: { id: true },
        });
        const queued = await tx.pushDeliveryAttempt.createMany({
          data: user.pushSubscriptions.map((subscription) => ({
            userId: user.id,
            notificationId: notification.id,
            pushSubscriptionId: subscription.id,
            deliveryKey: "admin-broadcast:" + campaign.id + ":push:" + subscription.id,
            attemptNumber: 1,
            status: "queued",
            scheduledAt: now,
          })),
          skipDuplicates: true,
        });
        pushQueued += queued.count;
      }
    }

    await tx.platformBroadcast.update({
      where: { id: campaign.id },
      data: {
        cursorUserId: users.at(-1)!.id,
        processedUsers: { increment: users.length },
        emailQueued: { increment: emailQueued },
        pushQueued: { increment: pushQueued },
        status: users.length < BATCH_SIZE ? "completed" : "queued",
        ...(users.length < BATCH_SIZE ? { completedAt: now } : {}),
      },
    });
  });

  logger.info({
    broadcastId: campaign.id,
    processedUsers: users.length,
    emailQueued,
    pushQueued,
    completed: users.length < BATCH_SIZE,
  }, "Platform broadcast batch processed");
  return true;
}

export function startPlatformBroadcastWorker(): () => void {
  let stopping = false;
  let running = false;

  const tick = async () => {
    if (stopping || running) return;
    running = true;
    try {
      for (let page = 0; page < 5 && !stopping; page += 1) {
        const processed = await processNextPlatformBroadcastBatch();
        if (!processed) break;
      }
    } catch (error) {
      logger.error({
        errorName: error instanceof Error ? error.name : "UnknownError",
      }, "Platform broadcast worker tick failed; the campaign will be retried after its lease expires");
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(() => { void tick(); }, POLL_INTERVAL_MS);
  timer.unref();
  return () => {
    stopping = true;
    clearInterval(timer);
  };
}
