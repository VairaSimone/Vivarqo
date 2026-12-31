import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../src/db/prisma.js";
import type { EmailSender } from "../src/modules/auth/email-sender.js";
import { dispatchEmailDeliveryBatch } from "../src/modules/domain/email-delivery-worker.js";
import { queueEmailMessage } from "../src/modules/auth/email-outbox.js";
import { createOpaqueToken, hashOpaqueToken } from "../src/modules/auth/token-utils.js";

const enabled = process.env.RUN_DB_INTEGRATION === "true";
const userIds: string[] = [];

describe.skipIf(!enabled)("Email notification delivery worker", () => {
  afterAll(async () => {
    if (userIds.length) {
      await prisma.emailDeliveryAttempt.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.qrTemplatePurchase.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.notificationPreferences.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.$disconnect();
  });

  async function createUser() {
    const user = await prisma.user.create({
      data: {
        email: "email-notification-" + randomUUID() + "@example.com",
        passwordHash: await argon2.hash("Test-Password-42!", {
          type: argon2.argon2id,
          memoryCost: 19_456,
          timeCost: 2,
          parallelism: 1,
        }),
        displayName: "Email Notification Worker",
        emailVerifiedAt: new Date(),
        locale: "en",
      },
    });
    userIds.push(user.id);
    return user;
  }

  it("delivers encrypted transactional outbox messages without requiring reminder opt-in", async () => {
    const user = await createUser();
    const now = new Date();
    await prisma.$transaction((tx) => queueEmailMessage(tx, {
      userId: user.id,
      to: user.email,
      deliveryKey: "test:transactional:" + user.id,
      emailKind: "security_password_changed",
      scheduledAt: new Date(Date.now() - 1_000),
      message: { subject: "Password changed", html: "<p>Security notice</p>" },
    }));
    const attempt = await prisma.emailDeliveryAttempt.findFirstOrThrow({
      where: { userId: user.id, emailKind: "security_password_changed" },
    });
    expect(attempt.encryptedMessage).toBeTruthy();
    expect(attempt.encryptedMessage).not.toContain("Password changed");
    expect(attempt.encryptedMessage).not.toContain("Security notice");
    expect(attempt.recipientEmail).toBe(user.email);

    const messages: Array<{ to: string; subject: string; html: string }> = [];
    const sender: EmailSender = { async send(message) { messages.push(message); } };
    const result = await dispatchEmailDeliveryBatch(now, sender, user.id);

    expect(result).toEqual({ processed: 1, sent: 1, retried: 0, failed: 0 });
    expect(messages).toEqual([{
      to: user.email,
      subject: "Password changed",
      html: "<p>Security notice</p>",
    }]);
    expect((await prisma.emailDeliveryAttempt.findUniqueOrThrow({ where: { id: attempt.id } })).status).toBe("sent");
  });

  it("grants a paid QR template only after its durable-medium confirmation email is accepted", async () => {
    const user = await createUser();
    const purchase = await prisma.qrTemplatePurchase.create({
      data: { userId: user.id, templateId: "classic", status: "paid", amountTotal: 149, currency: "eur" },
    });
    await prisma.$transaction((tx) => queueEmailMessage(tx, {
      userId: user.id,
      to: user.email,
      deliveryKey: "qr-template:purchased:" + purchase.id,
      emailKind: "qr_template_purchased",
      message: { subject: "QR purchase confirmation", html: "<p>Contract confirmation</p>" },
    }));
    expect((await prisma.qrTemplatePurchase.findUniqueOrThrow({ where: { id: purchase.id } })).unlockedAt).toBeNull();
    const sent: string[] = [];
    const result = await dispatchEmailDeliveryBatch(new Date(), { async send(message) { sent.push(message.subject); } }, user.id);
    expect(result).toEqual({ processed: 1, sent: 1, retried: 0, failed: 0 });
    expect(sent).toEqual(["QR purchase confirmation"]);
    const unlocked = await prisma.qrTemplatePurchase.findUniqueOrThrow({ where: { id: purchase.id } });
    expect(unlocked.unlockedAt).toBeInstanceOf(Date);
    const attempt = await prisma.emailDeliveryAttempt.findFirstOrThrow({ where: { userId: user.id, emailKind: "qr_template_purchased" } });
    expect(attempt.status).toBe("sent");
  });

  it("keeps a paid QR template locked when the durable-medium email provider fails", async () => {
    const user = await createUser();
    const purchase = await prisma.qrTemplatePurchase.create({
      data: { userId: user.id, templateId: "botanical", status: "paid", amountTotal: 199, currency: "eur" },
    });
    await prisma.$transaction((tx) => queueEmailMessage(tx, {
      userId: user.id,
      to: user.email,
      deliveryKey: "qr-template:purchased:" + purchase.id,
      emailKind: "qr_template_purchased",
      message: { subject: "QR purchase confirmation", html: "<p>Contract confirmation</p>" },
    }));
    const result = await dispatchEmailDeliveryBatch(new Date(), { async send() { throw new Error("provider unavailable"); } }, user.id);
    expect(result).toEqual({ processed: 1, sent: 0, retried: 1, failed: 0 });
    const stillLocked = await prisma.qrTemplatePurchase.findUniqueOrThrow({ where: { id: purchase.id } });
    expect(stillLocked.unlockedAt).toBeNull();
    const original = await prisma.emailDeliveryAttempt.findFirstOrThrow({ where: { userId: user.id, deliveryKey: "qr-template:purchased:" + purchase.id, attemptNumber: 1 } });
    expect(original.status).toBe("retry_scheduled");
  });
  it("suppresses optional service emails after the operational email preference is disabled", async () => {
    const user = await createUser();
    await prisma.notificationPreferences.create({
      data: { userId: user.id, serviceEmailEnabled: true },
    });
    await prisma.$transaction((tx) => queueEmailMessage(tx, {
      userId: user.id,
      to: user.email,
      deliveryKey: "test:optional-service:" + user.id,
      emailKind: "inventory_daily_digest",
      requiresOptIn: true,
      preferenceCategory: "inventory",
      message: { subject: "Inventory", html: "<p>Stock alert</p>" },
    }));
    await prisma.notificationPreferences.update({
      where: { userId: user.id },
      data: { serviceEmailEnabled: false },
    });
    let sent = 0;
    const result = await dispatchEmailDeliveryBatch(new Date(), { async send() { sent += 1; } }, user.id);

    expect(result).toEqual({ processed: 1, sent: 0, retried: 0, failed: 1 });
    expect(sent).toBe(0);
    const attempt = await prisma.emailDeliveryAttempt.findFirstOrThrow({
      where: { userId: user.id, emailKind: "inventory_daily_digest" },
    });
    expect(attempt.errorCode).toBe("service_email_disabled");
  });

  it("does not deliver one-time auth links after their token has been consumed", async () => {
    const user = await createUser();
    const rawToken = createOpaqueToken();
    const token = await prisma.authToken.create({
      data: {
        userId: user.id,
        tokenHash: hashOpaqueToken(rawToken),
        tokenType: "reset_password",
        expiresAt: new Date(Date.now() + 60 * 60_000),
      },
    });
    await prisma.$transaction((tx) => queueEmailMessage(tx, {
      userId: user.id,
      to: user.email,
      deliveryKey: "test:auth-token:" + user.id,
      authTokenId: token.id,
      emailKind: "auth_password_reset",
      message: { subject: "Reset password", html: "<p>One-time link</p>" },
    }));
    await prisma.authToken.update({ where: { id: token.id }, data: { consumedAt: new Date() } });
    let sent = 0;
    const result = await dispatchEmailDeliveryBatch(new Date(), { async send() { sent += 1; } }, user.id);

    expect(result).toEqual({ processed: 1, sent: 0, retried: 0, failed: 1 });
    expect(sent).toBe(0);
    const attempt = await prisma.emailDeliveryAttempt.findFirstOrThrow({
      where: { userId: user.id, emailKind: "auth_password_reset" },
    });
    expect(attempt.errorCode).toBe("auth_token_inactive");
  });

  it("sends a queued reminder email to the verified account address", async () => {
    const user = await createUser();
    const now = new Date();
    const enabledAt = new Date(now.getTime() - 5 * 60_000);
    await prisma.notificationPreferences.create({
      data: { userId: user.id, emailEnabled: true, emailEnabledAt: enabledAt },
    });
    const notification = await prisma.notification.create({
      data: {
        userId: user.id,
        category: "care",
        title: "Feeding reminder",
        body: "It is overdue.",
        targetPath: "/tasks/" + randomUUID(),
        createdAt: new Date(now.getTime() - 60_000),
      },
    });
    const attempt = await prisma.emailDeliveryAttempt.create({
      data: {
        userId: user.id,
        notificationId: notification.id,
        deliveryKey: notification.id,
        attemptNumber: 1,
        status: "queued",
        scheduledAt: new Date(now.getTime() - 1_000),
      },
    });
    const messages: Array<{ to: string; subject: string; html: string }> = [];
    const sender: EmailSender = {
      async send(message) {
        messages.push(message);
      },
    };

    const result = await dispatchEmailDeliveryBatch(now, sender, user.id);

    expect(result).toEqual({ processed: 1, sent: 1, retried: 0, failed: 0 });
    expect(messages).toHaveLength(1);
    expect(messages[0]?.to).toBe(user.email);
    expect(messages[0]?.subject).toContain("Feeding reminder");
    expect(messages[0]?.html).toContain("Open Vivarqo");
    const delivered = await prisma.emailDeliveryAttempt.findUniqueOrThrow({ where: { id: attempt.id } });
    expect(delivered.status).toBe("sent");
    expect(delivered.sentAt).toBeInstanceOf(Date);
  });


  it("filters daily digest emails to tasks that became due after email opt-in", async () => {
    const user = await createUser();
    const now = new Date();
    const enabledAt = new Date(now.getTime() - 5 * 60_000);
    await prisma.notificationPreferences.create({
      data: { userId: user.id, emailEnabled: true, emailEnabledAt: enabledAt },
    });
    const oldTask = await prisma.task.create({
      data: {
        userId: user.id,
        title: "Old feeding task",
        category: "feeding",
        dueAt: new Date(enabledAt.getTime() - 60_000),
      },
    });
    const newTask = await prisma.task.create({
      data: {
        userId: user.id,
        title: "New feeding task",
        category: "feeding",
        dueAt: new Date(enabledAt.getTime() + 60_000),
      },
    });
    const notification = await prisma.notification.create({
      data: {
        userId: user.id,
        category: "care",
        title: "Today: 2 feedings",
        body: "Old and new task",
        targetPath: "/tasks?status=open&category=feeding&reminderSummary=2026-12-29",
        metadata: {
          kind: "task_digest",
          taskCategory: "feeding",
          digestDate: "2026-12-29",
          taskCount: 2,
          taskIds: [oldTask.id, newTask.id],
        },
        createdAt: new Date(enabledAt.getTime() + 30_000),
      },
    });
    const attempt = await prisma.emailDeliveryAttempt.create({
      data: {
        userId: user.id,
        notificationId: notification.id,
        deliveryKey: notification.id,
        attemptNumber: 1,
        status: "queued",
        scheduledAt: now,
      },
    });
    const messages: Array<{ to: string; subject: string; html: string }> = [];
    const sender: EmailSender = { async send(message) { messages.push(message); } };

    const result = await dispatchEmailDeliveryBatch(now, sender, user.id);

    expect(result).toEqual({ processed: 1, sent: 1, retried: 0, failed: 0 });
    expect(messages).toHaveLength(1);
    expect(messages[0]?.subject).toContain("1 feeding");
    expect(messages[0]?.html).toContain("New feeding task");
    expect(messages[0]?.html).not.toContain("Old feeding task");
    expect((await prisma.emailDeliveryAttempt.findUniqueOrThrow({ where: { id: attempt.id } })).status).toBe("sent");
  });

  it("suppresses queued emails after the user disables the email channel", async () => {
    const user = await createUser();
    const enabledAt = new Date(Date.now() - 10 * 60_000);
    await prisma.notificationPreferences.create({
      data: { userId: user.id, emailEnabled: false, emailEnabledAt: null },
    });
    const notification = await prisma.notification.create({
      data: {
        userId: user.id,
        category: "care",
        title: "Queued before opt-out",
        body: "This must not be sent.",
        targetPath: "/tasks/" + randomUUID(),
        createdAt: enabledAt,
      },
    });
    const attempt = await prisma.emailDeliveryAttempt.create({
      data: {
        userId: user.id,
        notificationId: notification.id,
        deliveryKey: notification.id,
        attemptNumber: 1,
        status: "queued",
        scheduledAt: new Date(Date.now() - 1_000),
      },
    });
    let sent = 0;
    const sender: EmailSender = {
      async send() {
        sent += 1;
      },
    };

    const result = await dispatchEmailDeliveryBatch(new Date(), sender, user.id);

    expect(result).toEqual({ processed: 1, sent: 0, retried: 0, failed: 1 });
    expect(sent).toBe(0);
    const suppressed = await prisma.emailDeliveryAttempt.findUniqueOrThrow({ where: { id: attempt.id } });
    expect(suppressed.status).toBe("failed");
    expect(suppressed.errorCode).toBe("notifications_disabled");
  });

  it("schedules a bounded retry when the email provider fails", async () => {
    const user = await createUser();
    const now = new Date();
    await prisma.notificationPreferences.create({
      data: { userId: user.id, emailEnabled: true, emailEnabledAt: new Date(now.getTime() - 60_000) },
    });
    const notification = await prisma.notification.create({
      data: {
        userId: user.id,
        category: "care",
        title: "Retry reminder",
        body: "Temporary provider failure.",
        targetPath: "/tasks/" + randomUUID(),
        createdAt: new Date(now.getTime() - 30_000),
      },
    });
    const attempt = await prisma.emailDeliveryAttempt.create({
      data: {
        userId: user.id,
        notificationId: notification.id,
        deliveryKey: notification.id,
        attemptNumber: 1,
        status: "queued",
        scheduledAt: new Date(now.getTime() - 1_000),
      },
    });
    const sender: EmailSender = {
      async send() {
        throw new Error("provider unavailable");
      },
    };

    const result = await dispatchEmailDeliveryBatch(now, sender, user.id);

    expect(result).toEqual({ processed: 1, sent: 0, retried: 1, failed: 0 });
    const original = await prisma.emailDeliveryAttempt.findUniqueOrThrow({ where: { id: attempt.id } });
    expect(original.status).toBe("retry_scheduled");
    expect(original.errorCode).toBe("email_provider_error");
    const retry = await prisma.emailDeliveryAttempt.findFirstOrThrow({
      where: { userId: user.id, deliveryKey: notification.id, attemptNumber: 2 },
    });
    expect(retry.status).toBe("queued");
    expect(retry.scheduledAt.getTime()).toBe(now.getTime() + 60_000);
  });
});
