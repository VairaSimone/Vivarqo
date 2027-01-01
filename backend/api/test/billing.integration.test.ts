import { createHmac, randomUUID } from "node:crypto";
import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import { prisma } from "../src/db/prisma.js";
import { decryptEmailMessage } from "../src/modules/auth/email-outbox.js";
import { dispatchEmailDeliveryBatch } from "../src/modules/domain/email-delivery-worker.js";
import { dispatchBillingPastDueReminders } from "../src/modules/domain/notification-worker.js";

const enabled = process.env.RUN_DB_INTEGRATION === "true";
const origin = "http://localhost:5173";
const password = "Correct-Horse-Battery-42!";
const webhookSecret = "whsec_vivarqo_test_secret";
const fakeStripeSecret = "sk_test_vivarqo_mock";
const generatedEventIds: string[] = [];
const userIds: string[] = [];
let lastEventCreated = Math.floor(Date.now() / 1000) - 1;

function signature(rawBody: Buffer, secret: string, timestamp = Math.floor(Date.now() / 1000)): string {
  const digest = createHmac("sha256", secret).update(String(timestamp) + ".").update(rawBody).digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

describe.skipIf(!enabled)("Stripe billing lifecycle with deterministic Test Mode contracts", () => {
  let app: Express;
  const checkoutPriceIds: string[] = [];
  const qrCheckoutBodies: URLSearchParams[] = [];
  const stripeFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    expect(url.startsWith("https://api.stripe.com/v1/")).toBe(true);
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${fakeStripeSecret}`);
    if (url.endsWith("/checkout/sessions")) {
      const body = new URLSearchParams(String(init?.body ?? ""));
      if (body.get("mode") === "payment" && body.get("metadata[purchase_type]") === "qr_template") {
        qrCheckoutBodies.push(body);
        const id = "cs_test_qr_" + randomUUID();
        return new Response(JSON.stringify({ id, url: "https://checkout.stripe.com/c/pay/" + id }), { status: 200, headers: { "content-type": "application/json" } });
      }
      checkoutPriceIds.push(body.get("line_items[0][price]") ?? "");
    }
    const result = url.endsWith("/checkout/sessions")
      ? { id: "cs_test_vivarqo", url: "https://checkout.stripe.com/c/pay/cs_test_vivarqo" }
      : { id: "bps_test_vivarqo", url: "https://billing.stripe.com/p/session/bps_test_vivarqo" };
    return new Response(JSON.stringify(result), { status: 200, headers: { "content-type": "application/json" } });
  });

  beforeAll(() => {
    app = createApp({
      checkDatabase: async () => undefined,
      privacyContactEmail: "privacy@example.com",
      billing: {
        secretKey: fakeStripeSecret,
        webhookSecret,
        monthlyPriceId: "price_test_vivarqo",
        annualPriceId: "price_test_vivarqo_annual",
        appOrigin: origin,
        fetchImpl: stripeFetch as typeof fetch,
      },
    });
  });

  afterAll(async () => {
    await prisma.stripeWebhookEvent.deleteMany({ where: { stripeEventId: { in: generatedEventIds } } });
    if (userIds.length) {
      await prisma.subscription.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.$disconnect();
  });

  async function account() {
    const email = `billing-${randomUUID()}@example.com`;
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 }),
        displayName: "Stripe Integration",
        emailVerifiedAt: new Date(),
      },
    });
    userIds.push(user.id);
    const agent = request.agent(app);
    const csrf = (await agent.get("/api/v1/auth/csrf").expect(200)).body.csrfToken as string;
    await agent.post("/api/v1/auth/login").set("Origin", origin).set("X-CSRF-Token", csrf).send({ email, password }).expect(200);
    return { userId: user.id, agent, csrf };
  }

  function sendEvent(agent: ReturnType<typeof request.agent>, event: Record<string, unknown>) {
    const eventId = String(event.id);
    generatedEventIds.push(eventId);
    const created = typeof event.created === "number" ? event.created : lastEventCreated + 1;
    lastEventCreated = Math.max(lastEventCreated, created);
    const payload = { ...event, created };
    const body = Buffer.from(JSON.stringify(payload), "utf8");
    return agent.post("/api/v1/webhooks/stripe")
      .set("Content-Type", "application/json")
      .set("Stripe-Signature", signature(body, webhookSecret))
      .send(body.toString("utf8"));
  }

  it("selects the annual recurring Stripe Price for annual checkout", async () => {
    const owner = await account();
    await owner.agent.post("/api/v1/billing/checkout").set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({ plan: "annual" }).expect(200);
    expect(checkoutPriceIds.at(-1)).toBe("price_test_vivarqo_annual");
  });

  it("creates checkout and portal sessions, verifies signed events, syncs subscription states and deduplicates retries", async () => {
    const owner = await account();
    const checkout = await owner.agent.post("/api/v1/billing/checkout")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(200);
    expect(checkout.body.url).toBe("https://checkout.stripe.com/c/pay/cs_test_vivarqo");
    expect(checkoutPriceIds.at(-1)).toBe("price_test_vivarqo");

    const checkoutEvent = {
      id: `evt_vivarqo_${randomUUID()}`,
      type: "checkout.session.completed",
      data: { object: {
        id: "cs_test_vivarqo",
        object: "checkout.session",
        client_reference_id: owner.userId,
        customer: "cus_test_vivarqo",
        subscription: "sub_test_vivarqo",
        payment_status: "paid",
        metadata: { user_id: owner.userId },
      } },
    };
    const completion = await sendEvent(owner.agent, checkoutEvent);
    expect(completion.status, `Webhook returned ${completion.status}: ${completion.text}`).toBe(200);
    expect(completion.body.received).toBe(true);
    const subscription = await prisma.subscription.findUnique({ where: { userId: owner.userId } });
    expect(subscription).toMatchObject({ stripeCustomerId: "cus_test_vivarqo", stripeSubscriptionId: "sub_test_vivarqo", status: "incomplete" });
    const pendingBillingState = await owner.agent.get("/api/v1/billing/subscription").expect(200);
    expect(pendingBillingState.body.plans.premiumLimits).toMatchObject({
      maxStorageBytes: 2 * 1024 * 1024 * 1024,
      maxCollaborators: 2,
    });
    expect(pendingBillingState.body.entitlements).toMatchObject({
      paidSubscription: false,
      // The default product mode is intentionally free-first. When the
      // subscription-required mode is enabled this entitlement blocks access.
      accessAllowed: true,
      accessMode: "unrestricted",
      status: "incomplete",
    });

    const portal = await owner.agent.post("/api/v1/billing/portal")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(200);
    expect(portal.body.url).toBe("https://billing.stripe.com/p/session/bps_test_vivarqo");

    const baseTime = Math.floor(Date.now() / 1000);
    const updatedEvent = {
      id: `evt_vivarqo_${randomUUID()}`,
      // Stripe may create the subscription event before checkout.session.completed.
      // Checkout must not advance the authoritative subscription-event watermark.
      created: lastEventCreated - 1,
      type: "customer.subscription.updated",
      data: { object: {
        id: "sub_test_vivarqo",
        object: "subscription",
        customer: "cus_test_vivarqo",
        metadata: { user_id: owner.userId },
        status: "active",
        current_period_start: baseTime,
        current_period_end: baseTime + 2_592_000,
        cancel_at_period_end: true,
        items: { data: [{ price: { id: "price_test_vivarqo" } }] },
      } },
    };
    await sendEvent(owner.agent, updatedEvent).expect(200);
    const period = await prisma.subscription.findUniqueOrThrow({ where: { userId: owner.userId } });
    expect(period.stripePriceId).toBe("price_test_vivarqo");
    expect(period.cancelAtPeriodEnd).toBe(true);
    expect(period.currentPeriodEnd?.getTime()).toBe((baseTime + 2_592_000) * 1000);
    const contractHistory = await prisma.subscriptionContract.findUniqueOrThrow({
      where: { stripeSubscriptionId: "sub_test_vivarqo" },
    });
    expect(contractHistory).toMatchObject({
      userId: owner.userId,
      stripeCustomerId: "cus_test_vivarqo",
      stripeSubscriptionId: "sub_test_vivarqo",
      status: "active",
      billingInterval: "monthly",
    });
    expect(contractHistory.contractConcludedAt).toBeInstanceOf(Date);

    const recurringInvoice = {
      id: `evt_vivarqo_renewal_${randomUUID()}`,
      type: "invoice.paid",
      data: { object: {
        id: "in_test_recurring_renewal",
        customer: "cus_test_vivarqo",
        subscription: "sub_test_vivarqo",
        billing_reason: "subscription_cycle",
        amount_paid: 1499,
        currency: "eur",
        number: "INV-RENEWAL-001",
        period_start: baseTime,
        period_end: baseTime + 2_592_000,
        hosted_invoice_url: "https://invoice.stripe.com/i/test_recurring",
        invoice_pdf: "https://files.stripe.com/links/test_recurring.pdf",
        status_transitions: { paid_at: baseTime + 3 },
      } },
    };
    await sendEvent(owner.agent, recurringInvoice).expect(200);
    const recurringReceipts = await prisma.emailDeliveryAttempt.findMany({
      where: { userId: owner.userId, emailKind: "billing_recurring_payment_succeeded" },
    });
    expect(recurringReceipts).toHaveLength(1);
    const recurringReceipt = decryptEmailMessage(recurringReceipts[0]!.encryptedMessage!);
    expect(recurringReceipt.subject).toBe("Pagamento Vivarqo ricevuto");
    expect(recurringReceipt.html).toContain("Premium mensile");
    expect(recurringReceipt.html).toContain("15,00");
    expect(recurringReceipt.html).toContain("INV-RENEWAL-001");
    expect(recurringReceipt.html).toContain("https://invoice.stripe.com/i/test_recurring");
    expect(recurringReceipt.html).toContain("https://files.stripe.com/links/test_recurring.pdf");
    await sendEvent(owner.agent, recurringInvoice).expect(200);
    expect(await prisma.emailDeliveryAttempt.count({
      where: { userId: owner.userId, emailKind: "billing_recurring_payment_succeeded" },
    })).toBe(1);

    // Stripe does not guarantee event ordering. A distinct, delayed Checkout event
    // must not overwrite the active subscription data already synchronized above.
    const lateCheckoutEvent = {
      ...checkoutEvent,
      id: `evt_vivarqo_${randomUUID()}`,
    };
    await sendEvent(owner.agent, lateCheckoutEvent).expect(200);
    const afterLateCheckout = await prisma.subscription.findUniqueOrThrow({ where: { userId: owner.userId } });
    expect(afterLateCheckout.status).toBe("active");
    expect(afterLateCheckout.currentPeriodEnd?.getTime()).toBe((baseTime + 2_592_000) * 1000);

    // Invoices for an older subscription belonging to the same Stripe customer
    // must not alter the current subscription after a renewal/re-subscription.
    const staleFailedInvoice = {
      id: `evt_vivarqo_${randomUUID()}`, type: "invoice.payment_failed",
      data: { object: { id: "in_test_stale_failed", customer: "cus_test_vivarqo", subscription: "sub_old_vivarqo" } },
    };
    await sendEvent(owner.agent, staleFailedInvoice).expect(200);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { userId: owner.userId } })).status).toBe("active");

    const failedEvent = {
      id: `evt_vivarqo_${randomUUID()}`, type: "invoice.payment_failed",
      data: { object: { id: "in_test_failed", customer: "cus_test_vivarqo", subscription: "sub_test_vivarqo" } },
    };
    await sendEvent(owner.agent, failedEvent).expect(200);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { userId: owner.userId } })).status).toBe("past_due");
    const failedEventCreated = lastEventCreated;
    const pastDueSubscription = await prisma.subscription.findUniqueOrThrow({ where: { userId: owner.userId } });
    expect(pastDueSubscription.pastDueSince?.getTime()).toBe(failedEventCreated * 1000);

    const firstReminderAt = new Date(pastDueSubscription.pastDueSince!.getTime() + 3 * 86_400_000 + 1_000);
    expect(await dispatchBillingPastDueReminders(firstReminderAt, owner.userId)).toBe(1);
    const suspensionAt = new Date(
      pastDueSubscription.currentPeriodEnd!.getTime() + env.BILLING_PAST_DUE_GRACE_DAYS * 86_400_000,
    );
    const finalReminderAt = new Date(suspensionAt.getTime() - 48 * 60 * 60 * 1000 + 1_000);
    expect(await dispatchBillingPastDueReminders(finalReminderAt, owner.userId)).toBe(1);
    const queuedPastDueReminders = await prisma.emailDeliveryAttempt.findMany({
      where: { userId: owner.userId, emailKind: "billing_past_due_reminder" },
      orderBy: { createdAt: "asc" },
    });
    expect(queuedPastDueReminders).toHaveLength(2);
    expect(queuedPastDueReminders[0]!.deliveryKey).toContain(":initial:");
    expect(queuedPastDueReminders[1]!.deliveryKey).toContain(":final:");

    const stalePaidInvoiceForCurrentSubscription = {
      id: `evt_vivarqo_${randomUUID()}`,
      created: failedEventCreated - 1,
      type: "invoice.paid",
      data: { object: {
        id: "in_test_stale_paid_current",
        customer: "cus_test_vivarqo",
        subscription: "sub_test_vivarqo",
      } },
    };
    await sendEvent(owner.agent, stalePaidInvoiceForCurrentSubscription).expect(200);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { userId: owner.userId } })).status).toBe("past_due");

    // A late Checkout completion is not authoritative and must not reset past_due.
    const lateCheckoutAfterFailure = {
      ...checkoutEvent,
      id: `evt_vivarqo_${randomUUID()}`,
      created: failedEventCreated + 1,
    };
    await sendEvent(owner.agent, lateCheckoutAfterFailure).expect(200);
    const afterLateCheckoutFailure = await prisma.subscription.findUniqueOrThrow({ where: { userId: owner.userId } });
    expect(afterLateCheckoutFailure.status).toBe("past_due");
    expect(afterLateCheckoutFailure.lastStripeEventCreatedAt?.getTime()).toBe(failedEventCreated * 1000);

    // A stale active subscription snapshot must not undo a newer invoice failure.
    const staleActiveUpdate = {
      id: `evt_vivarqo_${randomUUID()}`,
      created: failedEventCreated - 1,
      type: "customer.subscription.updated",
      data: { object: {
        ...updatedEvent.data.object,
        status: "active",
      } },
    };
    await sendEvent(owner.agent, staleActiveUpdate).expect(200);
    const afterStaleActiveUpdate = await prisma.subscription.findUniqueOrThrow({ where: { userId: owner.userId } });
    expect(afterStaleActiveUpdate.status).toBe("past_due");
    expect(afterStaleActiveUpdate.lastStripeEventCreatedAt?.getTime()).toBe(failedEventCreated * 1000);

    // Also cover the newer Stripe invoice shape where subscription is nested
    // under parent.subscription_details.
    const stalePaidInvoice = {
      id: `evt_vivarqo_${randomUUID()}`, type: "invoice.paid",
      data: { object: {
        id: "in_test_stale_paid", customer: "cus_test_vivarqo",
        parent: { subscription_details: { subscription: "sub_old_vivarqo" } },
      } },
    };
    await sendEvent(owner.agent, stalePaidInvoice).expect(200);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { userId: owner.userId } })).status).toBe("past_due");

    const paidEvent = {
      id: `evt_vivarqo_${randomUUID()}`, type: "invoice.paid",
      data: { object: {
        id: "in_test_paid", customer: "cus_test_vivarqo",
        parent: { subscription_details: { subscription: "sub_test_vivarqo" } },
      } },
    };
    await sendEvent(owner.agent, paidEvent).expect(200);
    const paidAgain = await prisma.subscription.findUniqueOrThrow({ where: { userId: owner.userId } });
    expect(paidAgain.status).toBe("active");
    expect(paidAgain.cancelAtPeriodEnd).toBe(true);
    expect(paidAgain.pastDueSince).toBeNull();

    const emailSubjectsAfterRecovery: string[] = [];
    await dispatchEmailDeliveryBatch(new Date(), {
      async send(message) { emailSubjectsAfterRecovery.push(message.subject); },
    }, owner.userId);
    expect(emailSubjectsAfterRecovery).not.toContain("Promemoria pagamento: azione richiesta");
    expect(emailSubjectsAfterRecovery).not.toContain("Ultimo avviso: accesso Premium a rischio");
    const obsoletePastDueReminders = await prisma.emailDeliveryAttempt.findMany({
      where: { userId: owner.userId, emailKind: "billing_past_due_reminder" },
    });
    expect(obsoletePastDueReminders).toHaveLength(2);
    expect(obsoletePastDueReminders.every((attempt) => attempt.status === "failed")).toBe(true);

    const staleFailureAfterPaid = {
      id: `evt_vivarqo_${randomUUID()}`,
      created: failedEventCreated,
      type: "invoice.payment_failed",
      data: { object: {
        id: "in_test_stale_failure_after_paid",
        customer: "cus_test_vivarqo",
        subscription: "sub_test_vivarqo",
      } },
    };
    await sendEvent(owner.agent, staleFailureAfterPaid).expect(200);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { userId: owner.userId } })).status).toBe("active");

    const duplicate = await sendEvent(owner.agent, updatedEvent).expect(200);
    expect(duplicate.body).toMatchObject({ received: true, duplicate: true });
    const billingState = await owner.agent.get("/api/v1/billing/subscription").expect(200);
    expect(billingState.body.entitlements.paidSubscription).toBe(true);
    expect(billingState.body.entitlements.maxStorageBytes).toBe(2 * 1024 * 1024 * 1024);

    const deletedEvent = {
      id: `evt_vivarqo_${randomUUID()}`,
      type: "customer.subscription.deleted",
      data: { object: {
        id: "sub_test_vivarqo",
        customer: "cus_test_vivarqo",
        metadata: { user_id: owner.userId },
        status: "canceled",
        current_period_start: baseTime,
        current_period_end: baseTime + 2_592_000,
        cancel_at_period_end: false,
        items: { data: [{ price: { id: "price_test_vivarqo" } }] },
      } },
    };
    const staleDeletedEvent = {
      ...deletedEvent,
      id: `evt_vivarqo_${randomUUID()}`,
      data: { object: { ...deletedEvent.data.object, id: "sub_old_vivarqo" } },
    };
    await sendEvent(owner.agent, staleDeletedEvent).expect(200);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { userId: owner.userId } })).status).toBe("active");

    await sendEvent(owner.agent, deletedEvent).expect(200);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { userId: owner.userId } })).status).toBe("canceled");

    const lateFailedInvoice = {
      id: `evt_vivarqo_${randomUUID()}`,
      type: "invoice.payment_failed",
      data: { object: { id: "in_test_late_failed", customer: "cus_test_vivarqo", subscription: "sub_test_vivarqo" } },
    };
    await sendEvent(owner.agent, lateFailedInvoice).expect(200);
    const afterLateInvoice = await prisma.subscription.findUniqueOrThrow({ where: { userId: owner.userId } });
    expect(afterLateInvoice.status).toBe("canceled");

    const lateSubscriptionUpdate = {
      ...updatedEvent,
      id: `evt_vivarqo_${randomUUID()}`,
    };
    await sendEvent(owner.agent, lateSubscriptionUpdate).expect(200);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { userId: owner.userId } })).status).toBe("canceled");
    expect(stripeFetch).toHaveBeenCalledTimes(2);

    // Re-subscribing creates a new contract without overwriting the old one.
    await sendEvent(owner.agent, {
      id: `evt_vivarqo_resubscribe_checkout_${randomUUID()}`,
      type: "checkout.session.completed",
      data: { object: {
        id: "cs_test_resubscribe",
        client_reference_id: owner.userId,
        customer: "cus_test_vivarqo",
        subscription: "sub_test_vivarqo_2",
        metadata: { user_id: owner.userId, plan: "annual" },
      } },
    }).expect(200);
    await sendEvent(owner.agent, {
      id: `evt_vivarqo_resubscribe_active_${randomUUID()}`,
      type: "customer.subscription.updated",
      data: { object: {
        id: "sub_test_vivarqo_2",
        customer: "cus_test_vivarqo",
        metadata: { user_id: owner.userId, plan: "annual" },
        status: "active",
        current_period_start: baseTime,
        current_period_end: baseTime + 31_536_000,
        cancel_at_period_end: false,
        items: { data: [{ price: { id: "price_test_vivarqo_annual" } }] },
      } },
    }).expect(200);
    const contracts = await owner.agent.get("/api/v1/account/withdrawals/contracts").expect(200);
    const premiumContracts = contracts.body.contracts.filter((item: { contractType: string }) => item.contractType === "premium_subscription");
    // The scenario also delivered a delayed deletion event for an older Stripe
    // subscription. It must remain in the durable contract history without
    // replacing or reviving the current subscription.
    expect(premiumContracts).toHaveLength(3);
    expect(premiumContracts.map((item: { contractReference: string }) => item.contractReference))
      .toEqual(expect.arrayContaining(["sub_test_vivarqo", "sub_old_vivarqo", "sub_test_vivarqo_2"]));
  });

  it("replays an invoice failure delivered before checkout and subscription events", async () => {
    const owner = await account();
    const baseTime = Math.floor(Date.now() / 1000);
    const invoiceEvent = {
      id: `evt_vivarqo_${randomUUID()}`,
      created: baseTime + 20,
      type: "invoice.payment_failed",
      data: { object: {
        id: "in_test_pending_before_subscription",
        customer: "cus_pending_vivarqo",
        subscription: "sub_pending_vivarqo",
      } },
    };
    await sendEvent(owner.agent, invoiceEvent).expect(200);
    const pendingRecord = await prisma.stripeWebhookEvent.findUniqueOrThrow({
      where: { stripeEventId: invoiceEvent.id },
    });
    expect(pendingRecord.result).toBe("pending");

    await sendEvent(owner.agent, {
      id: `evt_vivarqo_${randomUUID()}`,
      created: baseTime + 21,
      type: "checkout.session.completed",
      data: { object: {
        id: "cs_pending_vivarqo",
        client_reference_id: owner.userId,
        customer: "cus_pending_vivarqo",
        subscription: "sub_pending_vivarqo",
        metadata: { user_id: owner.userId },
      } },
    }).expect(200);

    // This subscription snapshot predates the failed invoice, despite arriving later.
    await sendEvent(owner.agent, {
      id: `evt_vivarqo_${randomUUID()}`,
      created: baseTime + 19,
      type: "customer.subscription.updated",
      data: { object: {
        id: "sub_pending_vivarqo",
        customer: "cus_pending_vivarqo",
        metadata: { user_id: owner.userId },
        status: "active",
        current_period_start: baseTime,
        current_period_end: baseTime + 2_592_000,
        cancel_at_period_end: false,
        items: { data: [{ price: { id: "price_test_vivarqo" } }] },
      } },
    }).expect(200);

    const subscriptionAfterStaleSnapshot = await prisma.subscription.findUniqueOrThrow({ where: { userId: owner.userId } });
    // Checkout has established the account mapping, so the pending failure is
    // applied immediately. The older active subscription snapshot cannot revive it.
    expect(subscriptionAfterStaleSnapshot.status).toBe("incomplete");
    expect(subscriptionAfterStaleSnapshot.lastStripeEventCreatedAt?.getTime()).toBe((baseTime + 20) * 1000);

    const replayed = await prisma.stripeWebhookEvent.findUniqueOrThrow({
      where: { stripeEventId: invoiceEvent.id },
    });
    expect(replayed.result).toBe("processed");
    expect(replayed.processedAt).toBeTruthy();

    await sendEvent(owner.agent, {
      id: `evt_vivarqo_${randomUUID()}`,
      created: baseTime + 22,
      type: "customer.subscription.updated",
      data: { object: {
        id: "sub_pending_vivarqo",
        customer: "cus_pending_vivarqo",
        metadata: { user_id: owner.userId },
        status: "active",
        current_period_start: baseTime,
        current_period_end: baseTime + 2_592_000,
        cancel_at_period_end: false,
        items: { data: [{ price: { id: "price_test_vivarqo" } }] },
      } },
    }).expect(200);
    const recovered = await prisma.subscription.findUniqueOrThrow({ where: { userId: owner.userId } });
    expect(recovered.status).toBe("active");
    expect(recovered.lastStripeEventCreatedAt?.getTime()).toBe((baseTime + 22) * 1000);
  });


  it("supports QR purchases, purchase history, refunds and payment disputes", async () => {
    const owner = await account();
    const before = await owner.agent.get("/api/v1/billing/qr-templates").expect(200);
    expect(before.body.templates.find((item: { id: string }) => item.id === "minimal")).toMatchObject({ unlocked: true, priceAmount: 0 });
    expect(before.body.templates.find((item: { id: string }) => item.id === "classic")).toMatchObject({ unlocked: false, priceAmount: 149 });
    const newPremiumTemplates = [
      { id: "terracotta", priceAmount: 199 },
      { id: "aquatic", priceAmount: 229 },
      { id: "nocturne", priceAmount: 249 },
      { id: "specimen", priceAmount: 199 },
      { id: "vintage", priceAmount: 229 },
      { id: "expo", priceAmount: 499 },
    ];
    for (const template of newPremiumTemplates) {
      expect(before.body.templates.find((item: { id: string }) => item.id === template.id))
        .toMatchObject({ unlocked: false, priceAmount: template.priceAmount, currency: "EUR" });
    }

    const missingConsent = await owner.agent.post("/api/v1/billing/qr-templates/classic/checkout")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ returnPath: `/animals/${owner.userId}?qr_template_kind=public`, immediateSupplyConsent: "yes" }).expect(400);
    expect(missingConsent.body.code).toBe("INVALID_QR_TEMPLATE_CHECKOUT");

    const checkout = await owner.agent.post("/api/v1/billing/qr-templates/classic/checkout")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ returnPath: `/animals/${owner.userId}?qr_template_kind=public`, immediateSupplyConsent: true }).expect(200);
    expect(checkout.body.url).toContain("checkout.stripe.com");
    expect(checkout.body.sessionId).toBeTruthy();
    const pendingStatus = await owner.agent.get(
      "/api/v1/billing/qr-templates/checkout-status?sessionId=" + encodeURIComponent(checkout.body.sessionId),
    ).expect(200);
    expect(pendingStatus.body).toMatchObject({ templateId: "classic", status: "pending", unlockedAt: null });
    const retryCheckout = await owner.agent.post("/api/v1/billing/qr-templates/classic/checkout")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ returnPath: `/animals/${owner.userId}?qr_template_kind=public`, immediateSupplyConsent: true }).expect(200);
    expect(retryCheckout.body.sessionId).toBe(checkout.body.sessionId);
    const checkoutBody = qrCheckoutBodies.at(-1)!;
    expect(checkoutBody.get("success_url")).toContain(`/animals/${owner.userId}?qr_template_kind=public&qr_template_checkout=success&session_id={CHECKOUT_SESSION_ID}`);
    expect(checkoutBody.get("cancel_url")).toContain(`/animals/${owner.userId}?qr_template_kind=public&qr_template_checkout=cancelled`);
    expect(checkoutBody.get("payment_intent_data[receipt_email]")).toMatch(/billing-.*@example\.com/);
    expect(checkoutBody.get("mode")).toBe("payment");
    const consentedPurchase = await prisma.qrTemplatePurchase.findFirstOrThrow({ where: { userId: owner.userId, templateId: "classic" } });
    expect(consentedPurchase.immediateSupplyConsentAt).toBeInstanceOf(Date);
    expect(consentedPurchase.immediateSupplyConsentVersion).toBe("2026-12-31");
    expect(consentedPurchase.immediateSupplyConsentText).toContain("Chiedo espressamente");
    expect(checkoutBody.get("line_items[0][price_data][currency]")).toBe("eur");
    expect(checkoutBody.get("line_items[0][price_data][unit_amount]")).toBe("149");
    expect(checkoutBody.get("metadata[purchase_type]")).toBe("qr_template");
    expect(checkoutBody.get("metadata[user_id]")).toBe(owner.userId);
    expect(checkoutBody.get("metadata[template_id]")).toBe("classic");
    expect(checkoutBody.get("metadata[purchase_id]")).toMatch(/^[0-9a-f-]{36}$/i);
    expect(checkoutBody.get("payment_intent_data[metadata][purchase_id]")).toBe(checkoutBody.get("metadata[purchase_id]"));

    const paymentEvent = {
      id: `evt_vivarqo_qr_${randomUUID()}`,
      type: "checkout.session.completed",
      data: { object: {
        id: checkout.body.sessionId, mode: "payment", client_reference_id: owner.userId,
        payment_status: "paid", currency: "eur", amount_total: 149,
        payment_intent: "pi_test_qr_" + randomUUID(),
        metadata: { purchase_type: "qr_template", user_id: owner.userId, template_id: "classic" },
      } },
    };
    const wrongAmountEvent = {
      ...paymentEvent,
      id: `evt_vivarqo_qr_wrong_${randomUUID()}`,
      data: { object: { ...paymentEvent.data.object, amount_total: 148 } },
    };
    await sendEvent(owner.agent, wrongAmountEvent).expect(200);
    const stillLocked = await owner.agent.get("/api/v1/billing/qr-templates").expect(200);
    expect(stillLocked.body.templates.find((item: { id: string }) => item.id === "classic").unlocked).toBe(false);

    await sendEvent(owner.agent, paymentEvent).expect(200);
    const afterPayment = await owner.agent.get("/api/v1/billing/qr-templates").expect(200);
    expect(afterPayment.body.templates.find((item: { id: string }) => item.id === "classic")).toMatchObject({ unlocked: false, priceAmount: 149 });
    expect(afterPayment.body.purchases).toHaveLength(1);
    expect(afterPayment.body.purchases[0]).toMatchObject({
      templateId: "classic", status: "paid", amountTotal: 149, currency: "eur",
    });
    const purchaseEmails = await prisma.emailDeliveryAttempt.findMany({
      where: { userId: owner.userId, emailKind: "qr_template_purchased" },
    });
    expect(purchaseEmails).toHaveLength(1);
    expect(purchaseEmails[0]).toMatchObject({ recipientEmail: expect.stringMatching(/@example\.com$/) });
    const sentSubjects: string[] = [];
    await dispatchEmailDeliveryBatch(new Date(), { async send(message) { sentSubjects.push(message.subject); } }, owner.userId);
    expect(sentSubjects).toContain("Acquisto template QR completato");
    const unlockedAfterConfirmation = await owner.agent.get("/api/v1/billing/qr-templates").expect(200);
    expect(unlockedAfterConfirmation.body.templates.find((item: { id: string }) => item.id === "classic").unlocked).toBe(true);
    const sentPurchaseEmail = await prisma.emailDeliveryAttempt.findUniqueOrThrow({ where: { id: purchaseEmails[0]!.id } });
    expect(sentPurchaseEmail.status).toBe("sent");

    const paidStatus = await owner.agent.get(
      "/api/v1/billing/qr-templates/checkout-status?sessionId=" + encodeURIComponent(checkout.body.sessionId),
    ).expect(200);
    expect(paidStatus.body).toMatchObject({ templateId: "classic", status: "paid" });

    // A partial refund must leave the template unlocked.
    await sendEvent(owner.agent, {
      id: `evt_vivarqo_qr_partial_refund_${randomUUID()}`,
      type: "charge.refunded",
      data: { object: {
        id: "ch_test_qr_partial_" + randomUUID(),
        payment_intent: paymentEvent.data.object.payment_intent,
        amount: 149,
        amount_refunded: 25,
        refunded: false,
      } },
    }).expect(200);
    const afterPartialRefund = await owner.agent.get("/api/v1/billing/qr-templates").expect(200);
    expect(afterPartialRefund.body.templates.find((item: { id: string }) => item.id === "classic").unlocked).toBe(true);
    expect(afterPartialRefund.body.purchases[0].status).toBe("paid");

    // A full refund removes the entitlement but keeps the original transaction
    // in the account's purchase history and permits a fresh one-time purchase.
    await sendEvent(owner.agent, {
      id: `evt_vivarqo_qr_refund_${randomUUID()}`,
      type: "charge.refunded",
      data: { object: {
        id: "ch_test_qr_" + randomUUID(),
        payment_intent: paymentEvent.data.object.payment_intent,
        amount: 149,
        amount_refunded: 149,
        refunded: true,
      } },
    }).expect(200);
    const afterRefund = await owner.agent.get("/api/v1/billing/qr-templates").expect(200);
    expect(afterRefund.body.templates.find((item: { id: string }) => item.id === "classic").unlocked).toBe(false);
    expect(afterRefund.body.purchases[0]).toMatchObject({ status: "refunded" });
    // A delayed duplicate checkout event must never restore a refunded entitlement.
    await sendEvent(owner.agent, {
      ...paymentEvent,
      id: `evt_vivarqo_qr_late_completed_${randomUUID()}`,
    }).expect(200);
    const afterLateEvent = await owner.agent.get("/api/v1/billing/qr-templates").expect(200);
    expect(afterLateEvent.body.templates.find((item: { id: string }) => item.id === "classic").unlocked).toBe(false);

    const secondCheckout = await owner.agent.post("/api/v1/billing/qr-templates/classic/checkout")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({ immediateSupplyConsent: true }).expect(200);
    expect(secondCheckout.body.url).toContain("checkout.stripe.com");
    expect(secondCheckout.body.sessionId).not.toBe(checkout.body.sessionId);
    expect(qrCheckoutBodies).toHaveLength(2);

    const secondPaymentEvent = {
      id: `evt_vivarqo_qr_second_${randomUUID()}`,
      type: "checkout.session.completed",
      data: { object: {
        id: secondCheckout.body.sessionId,
        mode: "payment",
        client_reference_id: owner.userId,
        payment_status: "paid",
        currency: "eur",
        amount_total: 149,
        payment_intent: "pi_test_qr_second_" + randomUUID(),
        metadata: { purchase_type: "qr_template", user_id: owner.userId, template_id: "classic" },
      } },
    };
    await sendEvent(owner.agent, secondPaymentEvent).expect(200);

    // Disputes suspend access until Stripe reports a final outcome.
    await sendEvent(owner.agent, {
      id: `evt_vivarqo_qr_dispute_${randomUUID()}`,
      type: "charge.dispute.created",
      data: { object: {
        id: "dp_test_qr_" + randomUUID(),
        payment_intent: secondPaymentEvent.data.object.payment_intent,
        status: "needs_response",
      } },
    }).expect(200);
    const duringDispute = await owner.agent.get("/api/v1/billing/qr-templates").expect(200);
    expect(duringDispute.body.templates.find((item: { id: string }) => item.id === "classic").unlocked).toBe(false);
    expect(duringDispute.body.purchases[0]).toMatchObject({ status: "disputed" });

    await sendEvent(owner.agent, {
      id: `evt_vivarqo_qr_dispute_won_${randomUUID()}`,
      type: "charge.dispute.closed",
      data: { object: {
        id: "dp_test_qr_closed_" + randomUUID(),
        payment_intent: secondPaymentEvent.data.object.payment_intent,
        status: "won",
      } },
    }).expect(200);
    await dispatchEmailDeliveryBatch(new Date(), { async send() {} }, owner.userId);
    const afterDispute = await owner.agent.get("/api/v1/billing/qr-templates").expect(200);
    expect(afterDispute.body.templates.find((item: { id: string }) => item.id === "classic").unlocked).toBe(true);
    expect(afterDispute.body.purchases).toHaveLength(2);
    expect(afterDispute.body.purchases[0]).toMatchObject({ status: "paid" });
    expect(afterDispute.body.purchases[1]).toMatchObject({ status: "refunded" });

    await sendEvent(owner.agent, {
      id: `evt_vivarqo_qr_dispute_lost_open_${randomUUID()}`,
      type: "charge.dispute.created",
      data: { object: {
        id: "dp_test_qr_lost_" + randomUUID(),
        payment_intent: secondPaymentEvent.data.object.payment_intent,
        status: "needs_response",
      } },
    }).expect(200);
    await sendEvent(owner.agent, {
      id: `evt_vivarqo_qr_dispute_lost_close_${randomUUID()}`,
      type: "charge.dispute.closed",
      data: { object: {
        id: "dp_test_qr_lost_closed_" + randomUUID(),
        payment_intent: secondPaymentEvent.data.object.payment_intent,
        status: "lost",
      } },
    }).expect(200);
    const afterLostDispute = await owner.agent.get("/api/v1/billing/qr-templates").expect(200);
    expect(afterLostDispute.body.templates.find((item: { id: string }) => item.id === "classic").unlocked).toBe(false);
    expect(afterLostDispute.body.purchases[0].status).toBe("dispute_lost");
    await owner.agent.post("/api/v1/billing/qr-templates/classic/checkout")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({ immediateSupplyConsent: true }).expect(409);
    await sendEvent(owner.agent, secondPaymentEvent).expect(200);
    expect(qrCheckoutBodies).toHaveLength(2);

    // Consent is genuinely optional: a consumer may buy while retaining the
    // statutory withdrawal right; the database must not manufacture evidence.
    const noConsentOwner = await account();
    await noConsentOwner.agent.post("/api/v1/billing/qr-templates/registry/checkout")
      .set("Origin", origin).set("X-CSRF-Token", noConsentOwner.csrf)
      .send({}).expect(200);
    const noConsentPurchase = await prisma.qrTemplatePurchase.findFirstOrThrow({
      where: { userId: noConsentOwner.userId, templateId: "registry" },
    });
    expect(noConsentPurchase).toMatchObject({
      immediateSupplyConsentAt: null,
      immediateSupplyConsentVersion: null,
      immediateSupplyConsentText: null,
    });

    // The dedicated QR gallery is a safe Stripe return target too.
    const galleryCheckout = await owner.agent.post("/api/v1/billing/qr-templates/botanical/checkout")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ returnPath: "/qr-templates", immediateSupplyConsent: true }).expect(200);
    expect(galleryCheckout.body.url).toContain("checkout.stripe.com");
    const galleryStripeBody = qrCheckoutBodies.at(-1)!;
    expect(galleryStripeBody.get("success_url")).toBe(
      origin + "/qr-templates?qr_template_checkout=success&session_id={CHECKOUT_SESSION_ID}",
    );
    expect(galleryStripeBody.get("cancel_url")).toBe(
      origin + "/qr-templates?qr_template_checkout=cancelled",
    );
  });

  it("rejects expired and invalid webhook signatures without persisting the event", async () => {
    const owner = await account();
    const event = {
      id: `evt_vivarqo_${randomUUID()}`,
      type: "checkout.session.completed",
      data: { object: { id: "cs_test", client_reference_id: owner.userId, customer: "cus_test", subscription: "sub_test", payment_status: "paid" } },
    };
    const body = Buffer.from(JSON.stringify(event));
    await owner.agent.post("/api/v1/webhooks/stripe")
      .set("Content-Type", "application/json")
      .set("Stripe-Signature", signature(body, webhookSecret, Math.floor(Date.now() / 1000) - 600))
      .send(body).expect(400);
    await owner.agent.post("/api/v1/webhooks/stripe")
      .set("Content-Type", "application/json")
      .set("Stripe-Signature", signature(body, "wrong_secret"))
      .send(body).expect(400);
    expect(await prisma.stripeWebhookEvent.findUnique({ where: { stripeEventId: event.id } })).toBeNull();
  });
});
