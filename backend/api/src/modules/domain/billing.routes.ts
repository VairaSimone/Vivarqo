import { Router } from "express";
import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { z } from "zod";
import { env } from "../../config/env.js";
import { AppError } from "../../errors/app-error.js";
import { prisma } from "../../db/prisma.js";
import { requireSession, type AuthContext } from "../auth/session.js";
import { createBrandedEmail, formatEmailDate, queueEmailMessage } from "../auth/email-outbox.js";
import { getUserEntitlements } from "./billing-entitlements.js";

type StripeObject = Record<string, unknown> & { id?: string; object?: string; metadata?: Record<string, unknown> };
type StripeEvent = { id: string; type: string; created: number; data: { object: StripeObject } };

const QR_TEMPLATE_CATALOG = [
  { id: "minimal", priceAmount: 0, nameIt: "Minimal", nameEn: "Minimal", descriptionIt: "QR essenziale con firma By Vivarqo.it.", descriptionEn: "Clean QR with By Vivarqo.it signature." },
  { id: "classic", priceAmount: 149, nameIt: "Classica", nameEn: "Classic", descriptionIt: "Etichetta ordinata con nome, specie e dettagli selezionati.", descriptionEn: "Clean label with name, species and selected details." },
  { id: "breeder", priceAmount: 199, nameIt: "Allevatore", nameEn: "Breeder", descriptionIt: "Stile verde bosco con scheda identificativa in evidenza.", descriptionEn: "Forest-green breeder label with a prominent identity panel." },
  { id: "botanical", priceAmount: 199, nameIt: "Botanica", nameEn: "Botanical", descriptionIt: "Stile salvia e avorio con dettagli tipografici.", descriptionEn: "Sage-and-ivory layout with editorial typography." },
  { id: "registry", priceAmount: 149, nameIt: "Registro", nameEn: "Registry", descriptionIt: "Etichetta tecnica monocromatica per archiviazione e rack.", descriptionEn: "Monochrome technical label for records and racks." },
] as const;
function qrTemplateById(value: unknown) {
  return typeof value === "string" ? QR_TEMPLATE_CATALOG.find((item) => item.id === value) ?? null : null;
}
const qrTemplateCheckoutSchema = z.object({ returnPath: z.string().max(180).optional() });

function qrTemplateReturnPath(value: unknown): string {
  if (typeof value !== "string" || value.length > 180) return "/animals";
  if (/^\/animals\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) return value;
  if (value === "/billing") return value;
  return "/animals";
}

function routeId(value: string | string[] | undefined): string {
  const id = Array.isArray(value) ? value[0] : value;
  if (!id || !z.string().uuid().safeParse(id).success) throw new AppError(400, "INVALID_ID", "Invalid subscription id");
  return id;
}
function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "P2002";
}
export interface BillingRouterOptions {
  secretKey?: string;
  webhookSecret?: string;
  monthlyPriceId?: string;
  annualPriceId?: string;
  /** @deprecated Compatibility alias for the monthly Price ID. */
  priceId?: string;
  appOrigin?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}
function configuredStripe(options: BillingRouterOptions): string {
  const key = options.secretKey ?? env.STRIPE_SECRET_KEY;
  if (!key) throw new AppError(503, "BILLING_NOT_CONFIGURED", "Subscription management is not configured");
  return key;
}
async function stripeRequest(path: string, form: URLSearchParams, idempotencyKey: string, options: BillingRouterOptions): Promise<Record<string, unknown>> {
  const key = configuredStripe(options);
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(`https://api.stripe.com/v1/${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": idempotencyKey,
      },
      body: form,
      signal: AbortSignal.timeout(15_000),
      redirect: "error",
    });
  } catch {
    throw new AppError(503, "BILLING_PROVIDER_UNAVAILABLE", "The payment provider is temporarily unavailable");
  }
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const stripeError = typeof payload.error === "object" && payload.error !== null ? (payload.error as Record<string, unknown>).type : undefined;
    throw new AppError(502, "BILLING_PROVIDER_ERROR", "The payment provider could not complete the request", { providerErrorType: typeof stripeError === "string" ? stripeError : null });
  }
  return payload;
}
function stringId(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "object" && value !== null && "id" in value && typeof (value as { id?: unknown }).id === "string") return (value as { id: string }).id;
  return null;
}
function invoiceSubscriptionId(invoice: StripeObject): string | null {
  const direct = stringId(invoice.subscription);
  if (direct) return direct;

  // Newer Stripe API versions expose the subscription under parent details.
  const parent = invoice.parent;
  if (typeof parent !== "object" || parent === null) return null;
  const details = (parent as Record<string, unknown>).subscription_details;
  if (typeof details !== "object" || details === null) return null;
  return stringId((details as Record<string, unknown>).subscription);
}
function timestamp(value: unknown): Date | null {
  return typeof value === "number" && Number.isFinite(value) ? new Date(value * 1000) : null;
}
function normalizedStatus(value: unknown): "active" | "trialing" | "past_due" | "incomplete" | "incomplete_expired" | "canceled" | "unpaid" | "paused" {
  const allowed = ["active", "trialing", "past_due", "incomplete", "incomplete_expired", "canceled", "unpaid", "paused"];
  return typeof value === "string" && allowed.includes(value) ? value as ReturnType<typeof normalizedStatus> : "incomplete";
}
function verifyStripeSignature(rawBody: Buffer, signatureHeader: string | undefined, secret: string | undefined, nowMs = Date.now()): boolean {
  if (!secret || !signatureHeader) return false;
  const parts = signatureHeader.split(",").map((part) => part.split("=", 2));
  const timestampPart = parts.find(([key]) => key === "t")?.[1];
  const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value).filter((value): value is string => Boolean(value));
  const seconds = Number(timestampPart);
  if (!timestampPart || !Number.isFinite(seconds) || Math.abs(nowMs / 1000 - seconds) > 300 || signatures.length === 0) return false;
  const expected = createHmac("sha256", secret).update(`${timestampPart}.`).update(rawBody).digest("hex");
  const expectedBytes = Buffer.from(expected, "hex");
  return signatures.some((signature) => {
    if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
    const candidate = Buffer.from(signature, "hex");
    return candidate.length === expectedBytes.length && timingSafeEqual(candidate, expectedBytes);
  });
}

type BillingTransaction = Pick<typeof prisma, "$queryRaw" | "subscription" | "stripeWebhookEvent" | "qrTemplatePurchase" | "user" | "emailDeliveryAttempt" | "notificationPreferences">;

async function queueBillingEmail(
  tx: BillingTransaction,
  userId: string,
  deliveryKey: string,
  emailKind: string,
  titleIt: string,
  titleEn: string,
  paragraphsIt: string[],
  paragraphsEn: string[],
  occurredAt: Date,
): Promise<void> {
  const account = await tx.user.findFirst({
    where: { id: userId, deletedAt: null, accountStatus: "active" },
    select: { email: true, emailVerifiedAt: true, locale: true, timezone: true },
  });
  if (!account?.emailVerifiedAt) return;
  const english = account.locale === "en";
  const date = formatEmailDate(occurredAt, account.locale, account.timezone);
  await queueEmailMessage(tx, {
    userId,
    to: account.email,
    deliveryKey,
    emailKind,
    message: createBrandedEmail({
      locale: account.locale,
      title: english ? titleEn : titleIt,
      paragraphs: [english ? paragraphsEn.join("\n") : paragraphsIt.join("\n"), (english ? "Date and time: " : "Data e ora: ") + date + "."],
      actionPath: "/billing",
    }),
  });
}
async function lockBillingUser(tx: BillingTransaction, userId: string): Promise<void> {
  // Serialize all subscription lifecycle events for an account. Stripe webhook
  // delivery is at-least-once and events are not guaranteed to arrive in order.
  await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
}
async function applyInvoiceEvent(
  tx: BillingTransaction,
  userId: string,
  customerId: string,
  subscriptionId: string,
  eventType: string,
  eventCreatedAt: Date,
  stripeEventId: string,
): Promise<void> {
  await lockBillingUser(tx, userId);
  const current = await tx.subscription.findFirst({
    where: { userId, stripeCustomerId: customerId, stripeSubscriptionId: subscriptionId },
    select: { status: true, lastStripeEventCreatedAt: true, premiumAccessLostAt: true },
  });
  if (!current) return;
  if (current.lastStripeEventCreatedAt && eventCreatedAt <= current.lastStripeEventCreatedAt) return;

  let nextStatus = current.status;
  if (eventType === "invoice.payment_failed" &&
      ["active", "trialing", "past_due"].includes(current.status)) {
    nextStatus = "past_due";
  } else if (eventType === "invoice.paid" && current.status === "past_due") {
    nextStatus = "active";
  }
  await tx.subscription.updateMany({
    where: { userId, stripeCustomerId: customerId, stripeSubscriptionId: subscriptionId, status: current.status },
    data: {
      status: nextStatus,
      lastStripeEventCreatedAt: eventCreatedAt,
      ...(eventType === "invoice.paid" && current.status === "past_due" ? { premiumAccessLostAt: null } : {}),
    },
  });
  if (eventType === "invoice.payment_failed") {
    await queueBillingEmail(
      tx, userId, "billing:payment-failed:" + stripeEventId, "billing_payment_failed",
      "Pagamento non riuscito", "Payment failed",
      ["Stripe non è riuscito a riscuotere un pagamento del tuo abbonamento Vivarqo.", "Aggiorna il metodo di pagamento per evitare la sospensione dell'accesso Premium."],
      ["Stripe could not collect a payment for your Vivarqo subscription.", "Update your payment method to avoid losing Premium access."],
      eventCreatedAt,
    );
  } else if (eventType === "invoice.paid" && current.status === "past_due") {
    await queueBillingEmail(
      tx, userId, "billing:payment-recovered:" + stripeEventId, "billing_payment_recovered",
      "Pagamento recuperato", "Payment recovered",
      ["Il pagamento del tuo abbonamento Vivarqo è stato ricevuto correttamente. L'accesso Premium è stato ripristinato.",],
      ["Your Vivarqo subscription payment was received successfully. Premium access has been restored."],
      eventCreatedAt,
    );
  }
}

async function replayPendingInvoiceEvents(
  tx: BillingTransaction,
  userId: string,
  customerId: string,
  subscriptionId: string,
): Promise<void> {
  const pending = await tx.$queryRaw<Array<{
    id: string;
    stripeEventId: string;
    eventType: string;
    stripeEventCreatedAt: Date;
  }>>`SELECT id,
            stripe_event_id AS "stripeEventId",
            event_type AS "eventType",
            stripe_event_created_at AS "stripeEventCreatedAt"
       FROM stripe_webhook_events
      WHERE result = 'pending'
        AND event_type IN ('invoice.payment_failed', 'invoice.paid')
        AND stripe_event_created_at IS NOT NULL
        AND stripe_customer_id = ${customerId}
        AND stripe_subscription_id = ${subscriptionId}
      ORDER BY stripe_event_created_at ASC, id ASC
      FOR UPDATE`;
  for (const item of pending) {
    await applyInvoiceEvent(tx, userId, customerId, subscriptionId, item.eventType, item.stripeEventCreatedAt, item.stripeEventId);
    await tx.stripeWebhookEvent.update({
      where: { id: item.id },
      data: { result: "processed", processedAt: new Date() },
    });
  }
}

async function syncStripeEvent(tx: BillingTransaction, event: StripeEvent, prices: { monthly?: string; annual?: string }): Promise<boolean> {
  const object = event.data.object;
  const eventType = event.type;
  const eventCreatedAt = timestamp(event.created);
  if (!eventCreatedAt) return false;

  if (eventType.startsWith("customer.subscription.")) {
    const stripeSubscriptionId = stringId(object.id);
    const customerId = stringId(object.customer);
    if (!stripeSubscriptionId || !customerId) return false;
    let userId = typeof object.metadata?.user_id === "string" ? object.metadata.user_id : null;
    if (userId && !z.string().uuid().safeParse(userId).success) userId = null;
    if (!userId) {
      const current = await tx.subscription.findFirst({ where: { stripeCustomerId: customerId }, select: { userId: true } });
      userId = current?.userId ?? null;
    }
    if (!userId) return false;
    const account = await tx.user.findFirst({ where: { id: userId, deletedAt: null, accountStatus: "active" }, select: { id: true } });
    if (!account) return false;
    await lockBillingUser(tx, userId);
    const current = await tx.subscription.findUnique({
      where: { userId }, select: { stripeSubscriptionId: true, status: true, cancelAtPeriodEnd: true, lastStripeEventCreatedAt: true },
    });
    // Stripe timestamps have second-level precision. Reject older or equal-time
    // events so a delayed snapshot cannot overwrite a state already applied.
    if (current?.lastStripeEventCreatedAt && eventCreatedAt <= current.lastStripeEventCreatedAt) return false;
    // Do not let a delayed event for an older subscription overwrite the account's
    // newer subscription. A newly-created subscription may replace a terminal old one.
    if (current?.stripeSubscriptionId && current.stripeSubscriptionId !== stripeSubscriptionId) {
      const previousIsTerminal = ["canceled", "unpaid", "incomplete_expired"].includes(current.status);
      if (!previousIsTerminal || eventType === "customer.subscription.deleted") return false;
    }
    // Do not let delayed update/create events revive a deleted subscription with the same ID.
    if (current?.stripeSubscriptionId === stripeSubscriptionId &&
        current.status === "canceled" && eventType !== "customer.subscription.deleted") return false;
    const price = object.items && typeof object.items === "object" && "data" in object.items && Array.isArray((object.items as { data?: unknown }).data)
      ? ((object.items as { data: Array<Record<string, unknown>> }).data[0]?.price as Record<string, unknown> | undefined)?.id
      : undefined;
    const data = {
      stripeCustomerId: customerId,
      stripeSubscriptionId,
      stripePriceId: typeof price === "string" ? price : null,
      status: eventType === "customer.subscription.deleted" ? "canceled" : normalizedStatus(object.status),
      currentPeriodStart: timestamp(object.current_period_start),
      currentPeriodEnd: timestamp(object.current_period_end),
      cancelAtPeriodEnd: object.cancel_at_period_end === true,
      ...(normalizedStatus(object.status) === "active" || normalizedStatus(object.status) === "trialing" ? { premiumAccessLostAt: null } : {}),
      lastStripeEventCreatedAt: eventCreatedAt,
    };
    await tx.subscription.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    const wasPremium = current && ["active", "trialing"].includes(current.status);
    const isPremium = ["active", "trialing"].includes(data.status);
    if (isPremium && !wasPremium) {
      await queueBillingEmail(
        tx, userId, "billing:subscription-activated:" + event.id, "billing_subscription_activated",
        "Abbonamento Vivarqo attivato", "Vivarqo subscription activated",
        ["Il tuo abbonamento Premium è attivo. Ora puoi utilizzare le funzionalità incluse nel tuo piano."],
        ["Your Premium subscription is active. You can now use the features included in your plan."],
        eventCreatedAt,
      );
    }
    if (eventType !== "customer.subscription.deleted" && data.cancelAtPeriodEnd && !current?.cancelAtPeriodEnd) {
      await queueBillingEmail(
        tx, userId, "billing:cancel-scheduled:" + event.id, "billing_cancellation_scheduled",
        "Disdetta programmata", "Cancellation scheduled",
        ["La disdetta del tuo abbonamento Vivarqo è stata programmata. Le funzionalità Premium resteranno disponibili fino alla fine del periodo già pagato."],
        ["Cancellation of your Vivarqo subscription has been scheduled. Premium features remain available until the end of the paid period."],
        eventCreatedAt,
      );
    }
    if (eventType === "customer.subscription.deleted" && current?.status !== "canceled") {
      await queueBillingEmail(
        tx, userId, "billing:subscription-canceled:" + event.id, "billing_subscription_canceled",
        "Abbonamento Vivarqo cancellato", "Vivarqo subscription canceled",
        ["Il tuo abbonamento Vivarqo risulta cancellato. Puoi consultare lo stato del piano e le opzioni disponibili nell'area Abbonamento."],
        ["Your Vivarqo subscription has been canceled. You can review your plan status and available options in the Subscription area."],
        eventCreatedAt,
      );
    }
    await replayPendingInvoiceEvents(tx, userId, customerId, stripeSubscriptionId);
    return false;
  }


  // A signed one-time Checkout event unlocks a QR layout permanently. This path
  // is kept separate from recurring subscription lifecycle synchronization.
  if (eventType.startsWith("checkout.session.") && object.metadata?.purchase_type === "qr_template") {
    const userId = typeof object.metadata.user_id === "string" ? object.metadata.user_id : null;
    const template = qrTemplateById(object.metadata.template_id);
    const sessionId = stringId(object.id);
    if (!userId || !z.string().uuid().safeParse(userId).success || !template || !sessionId) return false;
    await lockBillingUser(tx, userId);
    const purchase = await tx.qrTemplatePurchase.findUnique({
      where: { userId_templateId: { userId, templateId: template.id } },
    });
    if (!purchase || purchase.stripeCheckoutSessionId !== sessionId || purchase.status === "paid") return false;
    if (eventType === "checkout.session.expired") {
      await tx.qrTemplatePurchase.update({ where: { id: purchase.id }, data: { status: "expired", checkoutUrl: null, expiresAt: timestamp(object.expires_at) } });
      return false;
    }
    if (eventType === "checkout.session.async_payment_failed") {
      await tx.qrTemplatePurchase.update({ where: { id: purchase.id }, data: { status: "failed", checkoutUrl: null } });
      return false;
    }
    if (eventType !== "checkout.session.completed" && eventType !== "checkout.session.async_payment_succeeded") return false;
    const validPayment = object.mode === "payment" && object.payment_status === "paid"
      && object.currency === "eur" && object.amount_total === template.priceAmount;
    if (!validPayment) return false;
    await tx.qrTemplatePurchase.update({
      where: { id: purchase.id },
      data: {
        status: "paid",
        stripePaymentIntentId: stringId(object.payment_intent),
        amountTotal: template.priceAmount,
        currency: "eur",
        checkoutUrl: null,
        expiresAt: timestamp(object.expires_at) ?? purchase.expiresAt,
        unlockedAt: eventCreatedAt,
      },
    });
    return false;
  }

  if (eventType === "checkout.session.completed") {
    const userRaw = typeof object.client_reference_id === "string" ? object.client_reference_id :
      typeof object.metadata?.user_id === "string" ? object.metadata.user_id : null;
    if (!userRaw || !z.string().uuid().safeParse(userRaw).success) return false;
    const account = await tx.user.findFirst({ where: { id: userRaw, deletedAt: null, accountStatus: "active" }, select: { id: true } });
    if (!account) return false;
    const customerId = stringId(object.customer);
    const subscriptionId = stringId(object.subscription);
    if (!customerId || !subscriptionId) return false;
    await lockBillingUser(tx, userRaw);
    const current = await tx.subscription.findUnique({
      where: { userId: userRaw }, select: { stripeSubscriptionId: true, status: true },
    });
    // Checkout completion is only a correlation signal, never an authoritative
    // subscription-state event. Never overwrite any state for the same subscription.
    // A different subscription may replace only a terminal historical subscription.
    if (current?.stripeSubscriptionId) {
      if (current.stripeSubscriptionId === subscriptionId) return false;
      if (!["canceled", "unpaid", "incomplete_expired"].includes(current.status)) return false;
    }
    const data = {
      stripeCustomerId: customerId,
      stripeSubscriptionId: subscriptionId,
      stripePriceId: object.metadata?.plan === "annual" ? prices.annual ?? null : prices.monthly ?? null,
      // Checkout Session does not carry current_period_end. Keep the subscription
      // pending until customer.subscription.created/updated supplies the authoritative
      // status and paid-through date; otherwise a missing date could grant access forever.
      status: "incomplete",
      premiumAccessLostAt: null,
      lastStripeEventCreatedAt: null,
    };
    await tx.subscription.upsert({ where: { userId: userRaw }, create: { userId: userRaw, ...data }, update: data });
    await replayPendingInvoiceEvents(tx, userRaw, customerId, subscriptionId);
    return false;
  }

  if (eventType === "invoice.payment_failed" || eventType === "invoice.paid") {
    const customerId = stringId(object.customer);
    const subscriptionId = invoiceSubscriptionId(object);
    if (!customerId || !subscriptionId) return false;

    const current = await tx.subscription.findFirst({
      where: { stripeCustomerId: customerId, stripeSubscriptionId: subscriptionId },
      select: { userId: true },
    });
    if (current) {
      await applyInvoiceEvent(tx, current.userId, customerId, subscriptionId, eventType, eventCreatedAt, event.id);
      return false;
    }

    // Stripe can deliver an invoice before the subscription/checkout event that
    // establishes the local customer-to-account mapping. Keep it pending and replay
    // it once the matching subscription has been synchronized.
    const customerSubscription = await tx.subscription.findFirst({
      where: { stripeCustomerId: customerId },
      select: { stripeSubscriptionId: true, status: true },
    });
    if (!customerSubscription ||
        ["canceled", "unpaid", "incomplete_expired"].includes(customerSubscription.status)) {
      return true;
    }
    // A non-terminal current subscription with a different ID means this invoice
    // belongs to an older subscription that is no longer tracked.
    return false;
  }
  return false;
}

export function createBillingRouter(options: BillingRouterOptions = {}) {
  const router = Router();
  const secretKey = options.secretKey ?? env.STRIPE_SECRET_KEY;
  const webhookSecret = options.webhookSecret ?? env.STRIPE_WEBHOOK_SECRET;
  const monthlyPriceId = options.monthlyPriceId ?? options.priceId ?? env.STRIPE_PRICE_MONTHLY_ID ?? env.STRIPE_PRICE_ID;
  const annualPriceId = options.annualPriceId ?? env.STRIPE_PRICE_ANNUAL_ID;
  const configuredPriceIds = [monthlyPriceId, annualPriceId].filter((value): value is string => Boolean(value));
  const appOrigin = options.appOrigin ?? env.APP_ORIGIN;


  router.get("/billing/qr-templates", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const purchases = await prisma.qrTemplatePurchase.findMany({
      where: { userId: auth.userId, status: "paid" },
      select: { templateId: true, unlockedAt: true },
      orderBy: { unlockedAt: "asc" },
    });
    const unlocked = new Set(purchases.map((item) => item.templateId));
    const language = (req.get("accept-language") ?? "").toLowerCase().split(",")[0] ?? "";
    const english = language.startsWith("en");
    res.status(200).json({ templates: QR_TEMPLATE_CATALOG.map((item) => ({
      id: item.id,
      name: english ? item.nameEn : item.nameIt,
      description: english ? item.descriptionEn : item.descriptionIt,
      priceAmount: item.priceAmount,
      currency: "EUR",
      unlocked: item.priceAmount === 0 || unlocked.has(item.id),
      unlockedAt: purchases.find((purchase) => purchase.templateId === item.id)?.unlockedAt ?? null,
    })) });
  });

  router.post("/billing/qr-templates/:templateId/checkout", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const template = qrTemplateById(req.params.templateId);
    if (!template || template.priceAmount <= 0) throw new AppError(404, "QR_TEMPLATE_NOT_PURCHASABLE", "The selected QR template is not available for purchase");
    const input = qrTemplateCheckoutSchema.safeParse(req.body ?? {});
    if (!input.success) throw new AppError(400, "INVALID_QR_TEMPLATE_CHECKOUT", "The checkout request is invalid");
    const returnPath = qrTemplateReturnPath(input.data.returnPath);
    const language = (req.get("accept-language") ?? "").toLowerCase().split(",")[0] ?? "";
    const english = language.startsWith("en");
    const result = await prisma.$transaction(async (tx) => {
      await lockBillingUser(tx, auth.userId);
      let purchase = await tx.qrTemplatePurchase.findUnique({
        where: { userId_templateId: { userId: auth.userId, templateId: template.id } },
      });
      if (purchase?.status === "paid") return { alreadyUnlocked: true as const, url: null, sessionId: null };
      const now = new Date();
      if (purchase?.status === "pending" && purchase.checkoutUrl && purchase.expiresAt && purchase.expiresAt > now) {
        return { alreadyUnlocked: false as const, url: purchase.checkoutUrl, sessionId: purchase.stripeCheckoutSessionId };
      }
      const attempt = (purchase?.checkoutAttempt ?? 0) + 1;
      purchase = purchase
        ? await tx.qrTemplatePurchase.update({ where: { id: purchase.id }, data: {
            status: "pending", checkoutAttempt: attempt, stripeCheckoutSessionId: null,
            stripePaymentIntentId: null, checkoutUrl: null, expiresAt: null, unlockedAt: null,
          } })
        : await tx.qrTemplatePurchase.create({ data: {
            userId: auth.userId, templateId: template.id, status: "pending", checkoutAttempt: attempt,
          } });
      const successUrl = `${appOrigin}${returnPath}${returnPath.includes("?") ? "&" : "?"}qr_template_checkout=success&session_id={CHECKOUT_SESSION_ID}`;
      const cancelUrl = `${appOrigin}${returnPath}${returnPath.includes("?") ? "&" : "?"}qr_template_checkout=cancelled`;
      const form = new URLSearchParams();
      form.set("mode", "payment");
      form.set("success_url", successUrl);
      form.set("cancel_url", cancelUrl);
      form.set("client_reference_id", auth.userId);
      form.set("customer_email", auth.email);
      form.set("line_items[0][price_data][currency]", "eur");
      form.set("line_items[0][price_data][unit_amount]", String(template.priceAmount));
      form.set("line_items[0][price_data][product_data][name]", `Vivarqo QR — ${english ? template.nameEn : template.nameIt}`);
      form.set("line_items[0][price_data][product_data][description]", english ? template.descriptionEn : template.descriptionIt);
      form.set("line_items[0][quantity]", "1");
      form.set("metadata[purchase_type]", "qr_template");
      form.set("metadata[user_id]", auth.userId);
      form.set("metadata[template_id]", template.id);
      form.set("payment_intent_data[metadata][purchase_type]", "qr_template");
      form.set("payment_intent_data[metadata][user_id]", auth.userId);
      form.set("payment_intent_data[metadata][template_id]", template.id);
      const session = await stripeRequest("checkout/sessions", form, `vivarqo-qr-template-${purchase.id}-${attempt}`, options);
      if (typeof session.url !== "string" || typeof session.id !== "string") {
        throw new AppError(502, "BILLING_PROVIDER_ERROR", "The payment provider returned an invalid checkout session");
      }
      await tx.qrTemplatePurchase.update({ where: { id: purchase.id }, data: {
        stripeCheckoutSessionId: session.id,
        checkoutUrl: session.url,
        amountTotal: template.priceAmount,
        currency: "eur",
        expiresAt: timestamp(session.expires_at) ?? new Date(Date.now() + 23 * 60 * 60 * 1000),
      } });
      return { alreadyUnlocked: false as const, url: session.url, sessionId: session.id };
    }, { maxWait: 5_000, timeout: 25_000 });
    res.status(200).json(result);
  });

  router.post("/billing/checkout", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const checkoutSchema = z.object({ plan: z.enum(["monthly", "annual"]).default("monthly") });
    const checkoutInput = checkoutSchema.safeParse(req.body ?? {});
    if (!checkoutInput.success) throw new AppError(400, "INVALID_BILLING_PLAN", "Choose a valid subscription period");
    const selectedPriceId = checkoutInput.data.plan === "annual" ? annualPriceId : monthlyPriceId;
    if (!selectedPriceId) throw new AppError(503, "BILLING_NOT_CONFIGURED", "The selected subscription price has not been configured");
    const current = await prisma.subscription.findUnique({ where: { userId: auth.userId } });
    if (current && ["active", "trialing"].includes(current.status)) {
      throw new AppError(409, "SUBSCRIPTION_ALREADY_ACTIVE", "This account already has an active subscription");
    }
    const form = new URLSearchParams();
    form.set("mode", "subscription");
    form.set("success_url", `${appOrigin}/billing?checkout=success&session_id={CHECKOUT_SESSION_ID}`);
    form.set("cancel_url", `${appOrigin}/billing?checkout=cancelled`);
    form.set("client_reference_id", auth.userId);
    form.set("customer_email", auth.email);
    form.set("line_items[0][price]", selectedPriceId);
    form.set("line_items[0][quantity]", "1");
    form.set("metadata[user_id]", auth.userId);
    form.set("metadata[plan]", checkoutInput.data.plan);
    form.set("subscription_data[metadata][user_id]", auth.userId);
    form.set("subscription_data[metadata][plan]", checkoutInput.data.plan);
    const session = await stripeRequest("checkout/sessions", form, `vivarqo-checkout-${auth.userId}-${randomUUID()}`, options);
    if (typeof session.url !== "string") throw new AppError(502, "BILLING_PROVIDER_ERROR", "The payment provider returned no checkout URL");
    res.status(200).json({ url: session.url, sessionId: session.id ?? null });
  });

  router.post("/billing/portal", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    const subscription = await prisma.subscription.findUnique({ where: { userId: auth.userId } });
    if (!subscription?.stripeCustomerId) throw new AppError(409, "BILLING_CUSTOMER_MISSING", "No billing customer is associated with this account");
    const form = new URLSearchParams();
    form.set("customer", subscription.stripeCustomerId);
    form.set("return_url", `${appOrigin}/billing`);
    const portal = await stripeRequest("billing_portal/sessions", form, `vivarqo-portal-${auth.userId}-${randomUUID()}`, options);
    if (typeof portal.url !== "string") throw new AppError(502, "BILLING_PROVIDER_ERROR", "The payment provider returned no portal URL");
    res.status(200).json({ url: portal.url });
  });

  router.get("/billing/subscription", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    const [subscription, entitlements] = await Promise.all([
      prisma.subscription.findUnique({
        where: { userId: auth.userId },
        select: {
          id: true, status: true, stripePriceId: true, stripeCustomerId: true,
          currentPeriodStart: true, currentPeriodEnd: true, cancelAtPeriodEnd: true,
          createdAt: true, updatedAt: true,
        },
      }),
      getUserEntitlements(auth.userId, configuredPriceIds, annualPriceId),
    ]);
    const portalAvailable = Boolean(subscription?.stripeCustomerId);
    const publicSubscription = subscription
      ? {
          id: subscription.id,
          status: subscription.status,
          stripePriceId: subscription.stripePriceId,
          currentPeriodStart: subscription.currentPeriodStart,
          currentPeriodEnd: subscription.currentPeriodEnd,
          cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
          createdAt: subscription.createdAt,
          updatedAt: subscription.updatedAt,
        }
      : null;
    const freeLimits = {
      maxAnimals: env.BILLING_FREE_MAX_ANIMALS > 0 ? env.BILLING_FREE_MAX_ANIMALS : null,
      maxDocuments: env.BILLING_FREE_MAX_DOCUMENTS > 0 ? env.BILLING_FREE_MAX_DOCUMENTS : null,
      maxStorageBytes: env.BILLING_FREE_MAX_STORAGE_BYTES > 0 ? env.BILLING_FREE_MAX_STORAGE_BYTES : null,
    };
    const premiumLimits = {
      maxStorageBytes: env.BILLING_PREMIUM_MAX_STORAGE_BYTES > 0 ? env.BILLING_PREMIUM_MAX_STORAGE_BYTES : null,
      maxCollaborators: env.BILLING_PREMIUM_MAX_COLLABORATORS,
    };
    res.status(200).json({
      configured: Boolean(secretKey && monthlyPriceId && annualPriceId && webhookSecret),
      portalAvailable,
      plans: { monthly: Boolean(monthlyPriceId), annual: Boolean(annualPriceId), freeLimits, premiumLimits },
      subscription: publicSubscription,
      entitlements,
    });
  });

  router.post("/webhooks/stripe", async (req, res) => {
    if (!webhookSecret) throw new AppError(503, "BILLING_WEBHOOK_NOT_CONFIGURED", "Payment webhook verification is not configured");
    if (!Buffer.isBuffer(req.body)) throw new AppError(400, "WEBHOOK_BODY_REQUIRED", "A raw Stripe webhook payload is required");
    if (!verifyStripeSignature(req.body, req.get("stripe-signature"), webhookSecret, options.now?.() ?? Date.now())) throw new AppError(400, "WEBHOOK_SIGNATURE_INVALID", "Stripe webhook signature is invalid");
    let event: StripeEvent;
    try {
      event = JSON.parse(req.body.toString("utf8")) as StripeEvent;
    } catch {
      throw new AppError(400, "WEBHOOK_BODY_INVALID", "Stripe webhook payload is invalid JSON");
    }
    if (!event.id || typeof event.type !== "string" || !Number.isSafeInteger(event.created) || event.created < 0 || !event.data || (typeof event.data.object !== "object" || event.data.object === null)) {
      throw new AppError(400, "WEBHOOK_BODY_INVALID", "Stripe webhook payload is missing required fields");
    }
    try {
      await prisma.$transaction(async (tx) => {
        await tx.stripeWebhookEvent.create({
          data: {
            stripeEventId: event.id,
            eventType: event.type,
            stripeEventCreatedAt: timestamp(event.created),
            stripeCustomerId: event.type === "invoice.payment_failed" || event.type === "invoice.paid"
              ? stringId(event.data.object.customer)
              : null,
            stripeSubscriptionId: event.type === "invoice.payment_failed" || event.type === "invoice.paid"
              ? invoiceSubscriptionId(event.data.object)
              : null,
            result: "pending",
          },
        });
        const pending = await syncStripeEvent(tx, event, { monthly: monthlyPriceId, annual: annualPriceId });
        await tx.stripeWebhookEvent.update({
          where: { stripeEventId: event.id },
          data: pending
            ? { result: "pending", processedAt: null }
            : { result: "processed", processedAt: new Date() },
        });
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const previous = await prisma.stripeWebhookEvent.findUnique({ where: { stripeEventId: event.id } });
        if (previous?.result === "processed" || previous?.result === "ignored") {
          res.status(200).json({ received: true, duplicate: true });
          return;
        }
      }
      throw error;
    }
    res.status(200).json({ received: true });
  });

  return router;
}
