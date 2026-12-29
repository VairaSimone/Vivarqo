import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../src/db/prisma.js";
import { dispatchDueTaskNotifications } from "../src/modules/domain/notification-worker.js";
import { dispatchPushDeliveryBatch } from "../src/modules/domain/push-delivery-worker.js";

const enabled = process.env.RUN_DB_INTEGRATION === "true";
const userIds: string[] = [];

describe.skipIf(!enabled)("Due-task notification worker", () => {
  afterAll(async () => {
    if (userIds.length) {
      await prisma.pushDeliveryAttempt.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.emailDeliveryAttempt.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.pushSubscription.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.notificationPreferences.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.task.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.$disconnect();
  });

  it("defers queued push during quiet hours and suppresses it after push is disabled", async () => {
    const user = await prisma.user.create({
      data: {
        email: "notification-quiet-hours-" + randomUUID() + "@example.com",
        passwordHash: await argon2.hash("Test-Password-42!", { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 }),
        displayName: "Quiet Hours Worker",
        emailVerifiedAt: new Date(),
        timezone: "Europe/Rome",
      },
    });
    userIds.push(user.id);
    const subscription = await prisma.pushSubscription.create({
      data: {
        userId: user.id,
        endpoint: "https://fcm.googleapis.com/wp/" + randomUUID(),
        p256dh: Buffer.alloc(65, 1).toString("base64url"),
        authSecret: Buffer.alloc(16, 2).toString("base64url"),
      },
    });
    const notification = await prisma.notification.create({
      data: { userId: user.id, category: "task_due", title: "Reminder", body: "Due", targetPath: "/tasks/" + randomUUID() },
    });
    const quietStart = new Date("1970-01-01T22:00:00.000Z");
    const quietEnd = new Date("1970-01-01T07:00:00.000Z");
    await prisma.notificationPreferences.create({
      data: { userId: user.id, pushEnabled: true, quietHoursStart: quietStart, quietHoursEnd: quietEnd },
    });
    const quietNow = new Date("2026-01-15T22:30:00+01:00");
    const attempt = await prisma.pushDeliveryAttempt.create({
      data: {
        userId: user.id,
        notificationId: notification.id,
        pushSubscriptionId: subscription.id,
        deliveryKey: notification.id + ":" + subscription.id,
        attemptNumber: 1,
        status: "queued",
        scheduledAt: quietNow,
      },
    });

    await dispatchPushDeliveryBatch(quietNow);
    const deferred = await prisma.pushDeliveryAttempt.findUniqueOrThrow({ where: { id: attempt.id } });
    expect(deferred.status).toBe("queued");
    expect(deferred.errorCode).toBe("quiet_hours");
    expect(deferred.scheduledAt.getTime()).toBe(quietNow.getTime() + 15 * 60_000);

    await prisma.notificationPreferences.update({
      where: { userId: user.id },
      data: { pushEnabled: false },
    });
    await dispatchPushDeliveryBatch(new Date("2026-01-16T10:00:00+01:00"));
    const suppressed = await prisma.pushDeliveryAttempt.findUniqueOrThrow({ where: { id: attempt.id } });
    expect(suppressed.status).toBe("failed");
    expect(suppressed.errorCode).toBe("notifications_disabled");
  });

  it("creates one in-app alert for an overdue task and remains idempotent across repeated runs", async () => {
    const user = await prisma.user.create({
      data: {
        email: "notification-worker-" + randomUUID() + "@example.com",
        passwordHash: await argon2.hash("Test-Password-42!", { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 }),
        displayName: "Notification Worker",
        emailVerifiedAt: new Date(),
      },
    });
    userIds.push(user.id);
    const task = await prisma.task.create({
      data: {
        userId: user.id,
        title: "Check incubator",
        category: "reproduction",
        dueAt: new Date(Date.now() - 10 * 60_000),
      },
    });

    const first = await dispatchDueTaskNotifications(new Date(), user.id);
    expect(first.created).toBe(1);
    const alert = await prisma.notification.findFirstOrThrow({
      where: { userId: user.id, category: "reproduction", targetPath: "/tasks/" + task.id },
    });
    expect(alert.title).toContain("Check incubator");
    expect(alert.body).toBe("È scaduta.");

    const second = await dispatchDueTaskNotifications(new Date(), user.id);
    expect(second.created).toBe(0);
    expect(await prisma.notification.count({ where: { userId: user.id, category: "reproduction" } })).toBe(1);
  });


  it("creates one daily digest for many feeding tasks by default", async () => {
    const user = await prisma.user.create({
      data: {
        email: "notification-digest-" + randomUUID() + "@example.com",
        passwordHash: await argon2.hash("Test-Password-42!", { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 }),
        displayName: "Daily Digest Worker",
        emailVerifiedAt: new Date(),
        timezone: "Europe/Rome",
      },
    });
    userIds.push(user.id);
    const enabledAt = new Date("2026-12-29T06:00:00.000Z");
    const now = new Date("2026-12-29T09:10:00.000Z");
    await prisma.notificationPreferences.create({
      data: { userId: user.id, emailEnabled: true, emailEnabledAt: enabledAt },
    });
    await prisma.task.createMany({
      data: Array.from({ length: 30 }, (_, index) => ({
        userId: user.id,
        title: "Feeding animal " + String(index + 1).padStart(2, "0"),
        category: "feeding",
        dueAt: new Date("2026-12-29T07:00:00.000Z"),
      })),
    });

    const first = await dispatchDueTaskNotifications(now, user.id);
    expect(first.created).toBe(1);
    expect(first.emailQueued).toBe(1);
    const digest = await prisma.notification.findFirstOrThrow({
      where: {
        userId: user.id,
        category: "care",
        targetPath: { startsWith: "/tasks?status=open&category=feeding&reminderSummary=2026-12-29" },
      },
    });
    expect(digest.title).toContain("30 alimentazioni");
    expect(digest.body).toContain("Feeding animal 01");
    const metadata = digest.metadata as { taskIds: string[]; taskCount: number };
    expect(metadata.taskCount).toBe(30);
    expect(metadata.taskIds).toHaveLength(30);
    const second = await dispatchDueTaskNotifications(now, user.id);
    expect(second.created).toBe(0);
    expect(await prisma.notification.count({ where: { userId: user.id, category: "care" } })).toBe(1);
    expect(await prisma.emailDeliveryAttempt.count({ where: { userId: user.id, notificationId: digest.id } })).toBe(1);
  });

  it("only queues reminder emails for task due dates on or after email opt-in", async () => {
    const user = await prisma.user.create({
      data: {
        email: "notification-email-opt-in-" + randomUUID() + "@example.com",
        passwordHash: await argon2.hash("Test-Password-42!", { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 }),
        displayName: "Email Opt-in Worker",
        emailVerifiedAt: new Date(),
      },
    });
    userIds.push(user.id);
    const enabledAt = new Date("2026-12-29T09:00:00.000Z");
    const now = new Date("2026-12-29T09:10:00.000Z");
    await prisma.notificationPreferences.create({
      data: {
        userId: user.id,
        inAppEnabled: false,
        pushEnabled: false,
        emailEnabled: true,
        emailEnabledAt: enabledAt,
      },
    });
    const oldTask = await prisma.task.create({
      data: {
        userId: user.id,
        title: "Reminder from before opt-in",
        category: "feeding",
        dueAt: new Date(enabledAt.getTime() - 24 * 60 * 60_000),
      },
    });
    const newTask = await prisma.task.create({
      data: {
        userId: user.id,
        title: "Reminder after opt-in",
        category: "feeding",
        dueAt: new Date(enabledAt.getTime() + 60_000),
      },
    });

    const result = await dispatchDueTaskNotifications(now, user.id);

    expect(result.created).toBe(1);
    expect(result.emailQueued).toBe(1);
    const digest = await prisma.notification.findFirstOrThrow({
      where: {
        userId: user.id,
        category: "care",
        targetPath: { startsWith: "/tasks?status=open&category=feeding&reminderSummary=" },
      },
    });
    const metadata = digest.metadata as { taskIds: string[] };
    expect(metadata.taskIds).toEqual(expect.arrayContaining([oldTask.id, newTask.id]));
    expect(await prisma.emailDeliveryAttempt.count({
      where: { userId: user.id, notificationId: digest.id },
    })).toBe(1);
  });

  it("creates due-task notifications in the account language", async () => {
    const user = await prisma.user.create({
      data: {
        email: "notification-worker-en-" + randomUUID() + "@example.com",
        passwordHash: await argon2.hash("Test-Password-42!", { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 }),
        displayName: "English Notification Worker",
        emailVerifiedAt: new Date(),
        locale: "en",
      },
    });
    userIds.push(user.id);
    const task = await prisma.task.create({
      data: {
        userId: user.id,
        title: "Check incubator",
        category: "reproduction",
        dueAt: new Date(Date.now() - 10 * 60_000),
      },
    });

    const result = await dispatchDueTaskNotifications(new Date(), user.id);
    expect(result.created).toBe(1);
    const alert = await prisma.notification.findFirstOrThrow({
      where: { userId: user.id, category: "reproduction", targetPath: "/tasks/" + task.id },
    });
    expect(alert.title).toBe("Task to complete: Check incubator");
    expect(alert.body).toBe("It is overdue.");
  });

  it.each([
    { taskCategory: "health", notificationCategory: "health" },
    { taskCategory: "feeding", notificationCategory: "care" },
    { taskCategory: "weighing", notificationCategory: "care" },
    { taskCategory: "incubation", notificationCategory: "reproduction" },
  ] as const)("maps $taskCategory reminders to the $notificationCategory notification category", async ({ taskCategory, notificationCategory }) => {
    const user = await prisma.user.create({
      data: {
        email: "notification-category-" + randomUUID() + "@example.com",
        passwordHash: await argon2.hash("Test-Password-42!", { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 }),
        displayName: "Notification Category Worker",
        emailVerifiedAt: new Date(),
      },
    });
    userIds.push(user.id);
    await prisma.notificationPreferences.create({
      data: { userId: user.id, reminderMode: "individual" },
    });
    const task = await prisma.task.create({
      data: {
        userId: user.id,
        title: "Category mapping check",
        category: taskCategory,
        dueAt: new Date(Date.now() - 10 * 60_000),
      },
    });

    await dispatchDueTaskNotifications(new Date(), user.id);
    const alert = await prisma.notification.findFirstOrThrow({
      where: { userId: user.id, category: notificationCategory, targetPath: "/tasks/" + task.id },
    });
    expect(alert.title).toContain("Category mapping check");
  });
});
