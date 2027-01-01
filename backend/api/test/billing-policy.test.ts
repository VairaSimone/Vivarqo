import { describe, expect, it } from "vitest";
import { isSubscriptionAccessExempt } from "../src/modules/domain/billing-entitlements.js";
import {
  assertQuotaWithinLimit,
  assertStorageWithinLimit,
  PlanLimitExceededError,
  resolveBillingEntitlements,
  type BillingPolicy,
} from "../src/modules/domain/billing-policy.js";

const now = new Date("2026-11-11T12:00:00.000Z");
const policy: BillingPolicy = {
  accessMode: "subscription_required",
  pastDueGraceDays: 7,
  freeMaxAnimals: 10,
  freeMaxDocuments: 25,
  freeMaxStorageBytes: 1_000_000,
  premiumMaxStorageBytes: 2 * 1024 * 1024 * 1024,
  expectedPriceId: "price_vivarqo_paid",
};

describe("billing entitlement policy", () => {
  it("grants paid access to active and trialing subscriptions until their period ends", () => {
    for (const status of ["active", "trialing"]) {
      const result = resolveBillingEntitlements({
        status, stripePriceId: policy.expectedPriceId, currentPeriodEnd: new Date("2026-12-01T00:00:00.000Z"),
      }, policy, now);
      expect(result).toMatchObject({ plan: "paid", paidSubscription: true, accessAllowed: true });
      expect(result.maxAnimals).toBeNull();
      expect(result.maxDocuments).toBeNull();
      expect(result.maxStorageBytes).toBe(2 * 1024 * 1024 * 1024);
    }
  });

  it("grants platform administrators unlimited entitlements without inventing a paid subscription", () => {
    const result = resolveBillingEntitlements(null, policy, now, true);
    expect(result).toMatchObject({
      plan: "paid",
      paidSubscription: false,
      isPlatformAdmin: true,
      accessAllowed: true,
      billingInterval: null,
      maxAnimals: null,
      maxDocuments: null,
      maxStorageBytes: null,
      features: ["platformAdmin"],
    });
    expect(() => assertQuotaWithinLimit("animals", 10_000, 10_000, result.maxAnimals, result.plan)).not.toThrow();
    expect(() => assertQuotaWithinLimit("documents", 10_000, 10_000, result.maxDocuments, result.plan)).not.toThrow();
    expect(() => assertStorageWithinLimit(100_000_000_000n, 100_000_000_000n, result.maxStorageBytes, result.plan)).not.toThrow();
  });

  it("keeps Premium storage finite while removing animal and document count quotas", () => {
    const result = resolveBillingEntitlements({
      status: "active",
      stripePriceId: policy.expectedPriceId,
      currentPeriodEnd: new Date("2026-12-01T00:00:00.000Z"),
    }, policy, now);
    expect(result).toMatchObject({
      plan: "paid",
      maxAnimals: null,
      maxDocuments: null,
      maxStorageBytes: 2 * 1024 * 1024 * 1024,
    });
    const unlimited = resolveBillingEntitlements({
      status: "active",
      stripePriceId: policy.expectedPriceId,
      currentPeriodEnd: new Date("2026-12-01T00:00:00.000Z"),
    }, { ...policy, premiumMaxStorageBytes: 0 }, now);
    expect(unlimited.maxStorageBytes).toBeNull();
  });

  it("recognizes the annual Stripe Price as Premium and reports its cadence", () => {
    const result = resolveBillingEntitlements({ status: "active", stripePriceId: "price_vivarqo_annual", currentPeriodEnd: new Date("2026-12-01T00:00:00.000Z") }, {
      ...policy, expectedPriceId: undefined, expectedPriceIds: ["price_vivarqo_monthly", "price_vivarqo_annual"], annualPriceId: "price_vivarqo_annual",
    }, now);
    expect(result).toMatchObject({ plan: "paid", paidSubscription: true, billingInterval: "annual" });
  });

  it("fails closed for active or trialing subscriptions without a synchronized period end", () => {
    for (const status of ["active", "trialing"]) {
      const result = resolveBillingEntitlements({
        status, stripePriceId: policy.expectedPriceId, currentPeriodEnd: null,
      }, policy, now);
      expect(result).toMatchObject({
        plan: "free", paidSubscription: false, accessAllowed: false,
      });
    }
  });

  it("keeps scheduled cancellation active through the paid period, then revokes access", () => {
    const active = resolveBillingEntitlements({
      status: "active", stripePriceId: policy.expectedPriceId, currentPeriodEnd: new Date("2026-11-12T00:00:00.000Z"),
    }, policy, now);
    const expired = resolveBillingEntitlements({
      status: "active", stripePriceId: policy.expectedPriceId, currentPeriodEnd: new Date("2026-11-10T00:00:00.000Z"),
    }, policy, now);
    expect(active.paidSubscription).toBe(true);
    expect(expired).toMatchObject({ plan: "free", paidSubscription: false, accessAllowed: false });
  });

  it("grants past-due grace through its inclusive deadline and revokes it afterwards", () => {
    const subscription = {
      status: "past_due",
      stripePriceId: policy.expectedPriceId,
      currentPeriodEnd: new Date("2026-11-10T12:00:00.000Z"),
    };
    const inside = resolveBillingEntitlements(subscription, policy, now);
    const after = resolveBillingEntitlements(subscription, policy, new Date("2026-11-17T12:00:00.001Z"));
    expect(inside).toMatchObject({ plan: "paid", paidSubscription: true, accessAllowed: true });
    expect(inside.gracePeriodEndsAt).toBe("2026-11-17T12:00:00.000Z");
    expect(after).toMatchObject({ plan: "free", paidSubscription: false, accessAllowed: false });
  });

  it("does not grant paid access for canceled, unpaid, paused or incomplete states", () => {
    for (const status of ["canceled", "unpaid", "paused", "incomplete", "incomplete_expired"]) {
      const result = resolveBillingEntitlements({
        status, stripePriceId: policy.expectedPriceId, currentPeriodEnd: new Date("2026-12-01T00:00:00.000Z"),
      }, policy, now);
      expect(result.paidSubscription, status).toBe(false);
      expect(result.accessAllowed, status).toBe(false);
    }
  });

  it("rejects a subscription whose Stripe price does not match the configured paid plan", () => {
    const result = resolveBillingEntitlements({
      status: "active", stripePriceId: "price_unexpected", currentPeriodEnd: new Date("2026-12-01T00:00:00.000Z"),
    }, policy, now);
    expect(result).toMatchObject({
      plan: "free", paidSubscription: false, accessAllowed: false,
      maxAnimals: 10, maxDocuments: 25, maxStorageBytes: 1_000_000,
    });
  });

  it("fails closed when the paid plan price is not configured", () => {
    const result = resolveBillingEntitlements({
      status: "active", stripePriceId: "price_anything", currentPeriodEnd: new Date("2026-12-01T00:00:00.000Z"),
    }, { ...policy, expectedPriceId: undefined }, now);
    expect(result).toMatchObject({
      plan: "free", paidSubscription: false, accessAllowed: false,
      maxAnimals: 10, maxDocuments: 25, maxStorageBytes: 1_000_000,
    });
  });

  it("treats zero limits as unlimited and supports the initial free-first access mode", () => {
    const result = resolveBillingEntitlements(null, {
      ...policy, accessMode: "unrestricted", freeMaxAnimals: 0, freeMaxDocuments: 0, freeMaxStorageBytes: 0, premiumMaxStorageBytes: 0,
    }, now);
    expect(result).toMatchObject({
      plan: "free", paidSubscription: false, accessAllowed: true,
      maxAnimals: null, maxDocuments: null, maxStorageBytes: null,
    });
  });

  it("keeps privacy requests available regardless of subscription state", () => {
    expect(isSubscriptionAccessExempt("/privacy-requests")).toBe(true);
  });

  it("keeps companion reproduction and litter APIs available without a subscription", () => {
    const exemptPaths = [
      "/companion-care",
      "/companion-reproductions",
      "/companion-reproductions/00000000-0000-4000-8000-000000000001",
      "/companion-litters",
      "/companion-litters/00000000-0000-4000-8000-000000000001",
      "/companion-litter-puppies/00000000-0000-4000-8000-000000000001",
      "/companion-litter-puppies/00000000-0000-4000-8000-000000000001/weights",
      "/companion-litter-puppies/00000000-0000-4000-8000-000000000001/events",
      "/companion-litter-puppies/00000000-0000-4000-8000-000000000001/convert",
    ];
    for (const path of exemptPaths) {
      expect(isSubscriptionAccessExempt(path), path).toBe(true);
    }
  });
});

describe("plan quotas", () => {
  it("allows writes at the limit and blocks writes that exceed it", () => {
    expect(() => assertQuotaWithinLimit("animals", 9, 1, 10, "free")).not.toThrow();
    expect(() => assertQuotaWithinLimit("animals", 10, 1, 10, "free")).toThrow(PlanLimitExceededError);
    try {
      assertQuotaWithinLimit("documents", 25, 1, 25, "free");
    } catch (error) {
      expect(error).toBeInstanceOf(PlanLimitExceededError);
      expect((error as PlanLimitExceededError).details).toMatchObject({
        resource: "documents", current: 25, requested: 1, limit: 25, plan: "free",
      });
    }
  });

  it("compares document storage using bigint without precision loss", () => {
    const current = 9_007_199_254_740_000n;
    const max = 9_007_199_254_741_000;
    expect(() => assertStorageWithinLimit(current, 1n, max, "free")).not.toThrow();
    expect(() => assertStorageWithinLimit(current, 1_001n, max, "free")).toThrow(PlanLimitExceededError);
  });

  it("treats a null limit as unlimited", () => {
    expect(() => assertQuotaWithinLimit("animals", 100, 100, null, "free")).not.toThrow();
    expect(() => assertStorageWithinLimit(99n, 100n, null, "free")).not.toThrow();
  });
});
