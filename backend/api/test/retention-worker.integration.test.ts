import { createHash, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../src/db/prisma.js";
import { cleanupExpiredPrivateData } from "../src/modules/domain/retention-worker.js";
import { PostgresRateLimitStore } from "../src/middleware/postgres-rate-limit-store.js";

const enabled = process.env.RUN_DB_INTEGRATION === "true";
const userIds: string[] = [];
const retainedCommercialIds: string[] = [];
const retainedSubscriptionContractIds: string[] = [];

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

describe.skipIf(!enabled)("Privacy retention and shared authentication rate limits", () => {
  afterAll(async () => {
    await prisma.apiRateLimitBucket.deleteMany({
      where: { namespace: { in: ["test-retention", "test-shared-auth"] } },
    });
    if (retainedCommercialIds.length) {
      await prisma.qrTemplatePurchase.deleteMany({ where: { id: { in: retainedCommercialIds } } });
      await prisma.termsAcceptance.deleteMany({ where: { id: { in: retainedCommercialIds } } });
      await prisma.consumerWithdrawal.deleteMany({ where: { id: { in: retainedCommercialIds } } });
    }
    if (retainedSubscriptionContractIds.length) {
      await prisma.subscriptionContract.deleteMany({ where: { id: { in: retainedSubscriptionContractIds } } });
    }
    if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it("removes expired authentication material, import reports and export metadata", async () => {
    const user = await prisma.user.create({
      data: {
        email: `retention-${randomUUID()}@example.com`,
        passwordHash: "test-only-placeholder",
        displayName: "Retention test",
        emailVerifiedAt: new Date(),
      },
    });
    userIds.push(user.id);
    const now = new Date();
    const past = new Date(now.getTime() - 60_000);
    const future = new Date(now.getTime() + 60 * 60_000);

    await prisma.userSession.createMany({
      data: [
        { userId: user.id, tokenHash: hash(randomUUID()), expiresAt: past, userAgent: "old-client", ipHash: hash("old-ip") },
        { userId: user.id, tokenHash: hash(randomUUID()), expiresAt: future, userAgent: "active-client" },
      ],
    });
    await prisma.authToken.createMany({
      data: [
        { userId: user.id, tokenHash: hash(randomUUID()), tokenType: "verify_email", expiresAt: past },
        { userId: user.id, tokenHash: hash(randomUUID()), tokenType: "reset_password", expiresAt: future, consumedAt: now },
        { userId: user.id, tokenHash: hash(randomUUID()), tokenType: "reset_password", expiresAt: future },
      ],
    });
    await prisma.importJob.createMany({
      data: [
        { userId: user.id, entityType: "notes", storageKey: "database-preview-report", status: "preview", report: { notes: "expired private preview" }, expiresAt: past },
        { userId: user.id, entityType: "notes", storageKey: "database-preview-report", status: "preview", report: { notes: "active preview" }, expiresAt: future },
      ],
    });
    const activeExportLease = randomUUID();
    await prisma.exportJob.createMany({
      data: [
        { userId: user.id, status: "completed", storageKey: null, expiresAt: past },
        { userId: user.id, status: "completed", storageKey: null, expiresAt: future },
        {
          userId: user.id, status: "processing", storageKey: null, leaseToken: activeExportLease,
          processingStartedAt: now, attempts: 1, expiresAt: past,
        },
      ],
    });
    await prisma.apiRateLimitBucket.createMany({
      data: [
        { namespace: "test-retention", keyHash: hash(randomUUID()), hits: 3, resetAt: past },
        { namespace: "test-retention", keyHash: hash(randomUUID()), hits: 1, resetAt: future },
      ],
    });

    const summary = await cleanupExpiredPrivateData(now);
    expect(summary.expiredSessions).toBe(1);
    expect(summary.expiredTokens).toBe(2);
    expect(summary.expiredImports).toBe(1);
    expect(summary.expiredExports).toBe(1);
    expect(summary.expiredRateLimitBuckets).toBe(1);

    expect(await prisma.userSession.count({ where: { userId: user.id } })).toBe(1);
    expect(await prisma.authToken.count({ where: { userId: user.id } })).toBe(1);
    expect(await prisma.importJob.count({ where: { userId: user.id } })).toBe(1);
    expect(await prisma.exportJob.count({ where: { userId: user.id } })).toBe(2);
    const activeExport = await prisma.exportJob.findFirstOrThrow({
      where: { userId: user.id, leaseToken: activeExportLease },
    });
    expect(activeExport.status).toBe("processing");
    expect(activeExport.leaseToken).toBe(activeExportLease);
    expect(await prisma.apiRateLimitBucket.count({ where: { namespace: "test-retention" } })).toBe(1);
  });

  it("purges expired detached commercial evidence but preserves unresolved payment disputes", async () => {
    const now = new Date();
    const past = new Date(now.getTime() - 60_000);
    const purchase = await prisma.qrTemplatePurchase.create({
      data: {
        userId: null,
        templateId: "classic",
        status: "paid",
        amountTotal: 149,
        currency: "eur",
        retentionExpiresAt: past,
      },
      select: { id: true },
    });
    retainedCommercialIds.push(purchase.id);
    const disputed = await prisma.qrTemplatePurchase.create({
      data: {
        userId: null,
        templateId: "breeder",
        status: "disputed",
        amountTotal: 199,
        currency: "eur",
        retentionExpiresAt: past,
      },
      select: { id: true },
    });
    retainedCommercialIds.push(disputed.id);
    const acceptance = await prisma.termsAcceptance.create({
      data: {
        userId: null,
        termsVersion: "2026-12-31-v1.2",
        source: "existing_account_reacceptance",
        acceptedAt: past,
        retentionExpiresAt: past,
      },
      select: { id: true },
    });
    retainedCommercialIds.push(acceptance.id);
    const withdrawal = await prisma.consumerWithdrawal.create({
      data: {
        userId: null,
        contractType: "qr_template",
        contractReference: randomUUID(),
        contractDescription: "Classic QR layout",
        contractConcludedAt: past,
        requesterName: "Retention fixture",
        confirmationEmail: "retention-fixture@example.com",
        declarationText: "Withdrawal retention fixture",
        submittedAt: past,
        retentionExpiresAt: past,
        status: "completed",
      },
      select: { id: true },
    });
    retainedCommercialIds.push(withdrawal.id);

    const heldQrPurchase = await prisma.qrTemplatePurchase.create({
      data: {
        userId: null,
        templateId: "botanical",
        status: "paid",
        amountTotal: 199,
        currency: "eur",
        retentionExpiresAt: past,
      },
      select: { id: true },
    });
    retainedCommercialIds.push(heldQrPurchase.id);
    const openQrWithdrawal = await prisma.consumerWithdrawal.create({
      data: {
        userId: null,
        contractType: "qr_template",
        contractReference: heldQrPurchase.id,
        contractDescription: "Botanical QR layout",
        contractConcludedAt: past,
        requesterName: "Pending withdrawal fixture",
        confirmationEmail: "pending-withdrawal@example.com",
        declarationText: "I exercise my right of withdrawal.",
        submittedAt: past,
        retentionExpiresAt: past,
        status: "received",
      },
      select: { id: true },
    });
    retainedCommercialIds.push(openQrWithdrawal.id);

    // A terminally handled withdrawal must no longer hold its QR purchase past retention.
    const completedQrPurchase = await prisma.qrTemplatePurchase.create({
      data: {
        userId: null,
        templateId: "registry",
        status: "withdrawal_requested",
        amountTotal: 149,
        currency: "eur",
        retentionExpiresAt: past,
      },
      select: { id: true },
    });
    retainedCommercialIds.push(completedQrPurchase.id);
    const completedQrWithdrawal = await prisma.consumerWithdrawal.create({
      data: {
        userId: null,
        contractType: "qr_template",
        contractReference: completedQrPurchase.id,
        contractDescription: "Registry QR layout",
        contractConcludedAt: past,
        requesterName: "Completed withdrawal fixture",
        confirmationEmail: "completed-withdrawal@example.com",
        declarationText: "I exercise my right of withdrawal.",
        submittedAt: past,
        retentionExpiresAt: past,
        status: "completed",
      },
      select: { id: true },
    });
    retainedCommercialIds.push(completedQrWithdrawal.id);

    const subscriptionContract = await prisma.subscriptionContract.create({
      data: {
        userId: null,
        stripeCustomerId: "cus_retention_" + randomUUID(),
        stripeSubscriptionId: "sub_retention_" + randomUUID(),
        status: "canceled",
        contractConcludedAt: past,
        retentionExpiresAt: past,
      },
      select: { id: true },
    });
    retainedSubscriptionContractIds.push(subscriptionContract.id);

    const heldSubscriptionContract = await prisma.subscriptionContract.create({
      data: {
        userId: null,
        stripeCustomerId: "cus_pending_withdrawal_" + randomUUID(),
        stripeSubscriptionId: "sub_pending_withdrawal_" + randomUUID(),
        status: "canceled",
        contractConcludedAt: past,
        retentionExpiresAt: past,
      },
      select: { id: true, stripeSubscriptionId: true },
    });
    retainedSubscriptionContractIds.push(heldSubscriptionContract.id);
    const processingPremiumWithdrawal = await prisma.consumerWithdrawal.create({
      data: {
        userId: null,
        contractType: "premium_subscription",
        contractReference: heldSubscriptionContract.stripeSubscriptionId,
        contractDescription: "Vivarqo Premium subscription",
        contractConcludedAt: past,
        requesterName: "Processing withdrawal fixture",
        confirmationEmail: "processing-withdrawal@example.com",
        declarationText: "I exercise my right of withdrawal.",
        submittedAt: past,
        retentionExpiresAt: past,
        status: "processing",
      },
      select: { id: true },
    });
    retainedCommercialIds.push(processingPremiumWithdrawal.id);

    const summary = await cleanupExpiredPrivateData(now);
    expect(summary.expiredQrPurchases).toBe(2);
    expect(summary.expiredTermsAcceptances).toBe(1);
    expect(summary.expiredConsumerWithdrawals).toBe(2);
    expect(summary.expiredSubscriptionContracts).toBe(1);
    expect(await prisma.qrTemplatePurchase.findUnique({ where: { id: purchase.id } })).toBeNull();
    expect(await prisma.termsAcceptance.findUnique({ where: { id: acceptance.id } })).toBeNull();
    expect(await prisma.consumerWithdrawal.findUnique({ where: { id: withdrawal.id } })).toBeNull();
    expect(await prisma.subscriptionContract.findUnique({ where: { id: subscriptionContract.id } })).toBeNull();
    expect(await prisma.qrTemplatePurchase.findUniqueOrThrow({ where: { id: disputed.id } })).toMatchObject({ status: "disputed" });
    expect(await prisma.qrTemplatePurchase.findUnique({ where: { id: completedQrPurchase.id } })).toBeNull();
    expect(await prisma.consumerWithdrawal.findUnique({ where: { id: completedQrWithdrawal.id } })).toBeNull();

    // A received QR withdrawal keeps both its declaration and its underlying purchase.
    expect(await prisma.consumerWithdrawal.findUniqueOrThrow({ where: { id: openQrWithdrawal.id } })).toMatchObject({ status: "received" });
    expect(await prisma.qrTemplatePurchase.findUniqueOrThrow({ where: { id: heldQrPurchase.id } })).toMatchObject({ status: "paid" });

    // A withdrawal being processed also keeps its Premium declaration and contract.
    expect(await prisma.consumerWithdrawal.findUniqueOrThrow({ where: { id: processingPremiumWithdrawal.id } })).toMatchObject({ status: "processing" });
    expect(await prisma.subscriptionContract.findUniqueOrThrow({ where: { id: heldSubscriptionContract.id } })).toMatchObject({ status: "canceled" });
  });

  it("shares authentication counters between independent API-store instances", async () => {
    const key = `integration-test-${randomUUID()}`;
    const first = new PostgresRateLimitStore("test-shared-auth");
    const second = new PostgresRateLimitStore("test-shared-auth");
    try {
      await first.resetKey(key);
      expect((await first.increment(key)).totalHits).toBe(1);
      expect((await second.increment(key)).totalHits).toBe(2);
      expect((await first.get(key))?.totalHits).toBe(2);
      await second.decrement(key);
      expect((await first.get(key))?.totalHits).toBe(1);
    } finally {
      await first.resetKey(key);
    }
  });
});
