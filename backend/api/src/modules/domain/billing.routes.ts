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
  { id: "terracotta", priceAmount: 199, nameIt: "Terra", nameEn: "Terracotta", descriptionIt: "Toni caldi e cornice editoriale per schede dal carattere artigianale.", descriptionEn: "Warm tones and an editorial frame for handcrafted specimen labels." },
  { id: "aquatic", priceAmount: 229, nameIt: "Abissi", nameEn: "Aquatic", descriptionIt: "Palette oceanica e dettagli ispirati all'acqua, ideale per pesci.", descriptionEn: "Ocean palette and water-inspired details, ideal for fish." },
  { id: "nocturne", priceAmount: 249, nameIt: "Notturno", nameEn: "Nocturne", descriptionIt: "Etichetta scura con dettagli eleganti e pannello QR ad alto contrasto.", descriptionEn: "Dark premium label with elegant details and a high-contrast QR panel." },
  { id: "specimen", priceAmount: 199, nameIt: "Specimen", nameEn: "Specimen", descriptionIt: "Scheda scientifica con griglia tecnica e spaziatura da archivio.", descriptionEn: "Scientific specimen card with a technical grid and archival spacing." },
  { id: "vintage", priceAmount: 229, nameIt: "Archivio vintage", nameEn: "Vintage archive", descriptionIt: "Carta avorio e doppia cornice ispirata alle etichette d'archivio.", descriptionEn: "Ivory paper and double frame inspired by classic archive labels." },
  { id: "expo", priceAmount: 499, nameIt: "Fiera / Expo", nameEn: "Fair / Expo", descriptionIt: "Scheda A4/A3 a pagina intera con foto pubblica, descrizione, dettagli selezionati e QR grande per gli stand in fiera.", descriptionEn: "Full-page A4/A3 exhibition flyer with public photo, description, selected animal details and a large QR for fair stands." },
] as const;
function qrTemplateById(value: unknown) {
  return typeof value === "string" ? QR_TEMPLATE_CATALOG.find((item) => item.id === value) ?? null : null;
}
const QR_IMMEDIATE_SUPPLY_CONSENT_VERSION = "2026-12-31";
function qrImmediateSupplyConsentText(english: boolean): string {
  return english
    ? "I expressly request that supply of the selected digital QR layout begin immediately, before the end of the withdrawal period. I acknowledge that, when supply begins after the contract confirmation and this declaration have been sent to me on a durable medium, I will lose my right of withdrawal for this digital content under Article 59(1)(o) of the Italian Consumer Code."
    : "Chiedo espressamente che la fornitura del modello QR digitale selezionato inizi immediatamente, prima della scadenza del periodo di recesso. Riconosco che, quando la fornitura inizierà dopo l'invio della conferma del contratto e della presente dichiarazione su supporto durevole, perderò il diritto di recesso relativo a questo contenuto digitale ai sensi dell'art. 59, comma 1, lettera o), del Codice del consumo.";
}
const qrTemplateCheckoutSchema = z.object({
  returnPath: z.string().max(180).optional(),
  immediateSupplyConsent: z.boolean().optional().default(false),
}).strict();
const qrTemplateCheckoutStatusSchema = z.object({
  sessionId: z.string().min(10).max(128).regex(/^cs_[A-Za-z0-9_-]+$/),
});
function qrTemplateName(templateId: string, english: boolean): string {
  const template = qrTemplateById(templateId);
  return template ? (english ? template.nameEn : template.nameIt) : templateId;
}
function qrTemplateAmount(amount: number, currency = "EUR", english = false): string {
  return new Intl.NumberFormat(english ? "en-GB" : "it-IT", {
    style: "currency", currency: currency.toUpperCase(),
  }).format(amount / 100);
}

function qrTemplateReturnPath(value: unknown): string {
  if (typeof value !== "string" || value.length > 180) return "/animals";
  if (/^\/animals\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(?:\?qr_template_kind=public)?$/i.test(value)) return value;
  if (value === "/billing" || value === "/qr-templates") return value;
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

type BillingTransaction = Pick<typeof prisma, "$queryRaw" | "subscription" | "subscriptionContract" | "stripeWebhookEvent" | "qrTemplatePurchase" | "user" | "emailDeliveryAttempt" | "notificationPreferences">;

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
  links: Array<{ label: string; url: string }> = [],
): Promise<boolean> {
  const account = await tx.user.findFirst({
    where: { id: userId, deletedAt: null, accountStatus: "active" },
    select: { email: true, emailVerifiedAt: true, locale: true, timezone: true },
  });
  if (!account?.emailVerifiedAt) return false;
  const english = account.locale === "en";
  const date = formatEmailDate(occurredAt, account.locale, account.timezone);
  return queueEmailMessage(tx, {
    userId,
    to: account.email,
    deliveryKey,
    emailKind,
    message: createBrandedEmail({
      locale: account.locale,
      title: english ? titleEn : titleIt,
      paragraphs: [english ? paragraphsEn.join("\n") : paragraphsIt.join("\n"), (english ? "Date and time: " : "Data e ora: ") + date + "."],
      actionPath: "/billing",
      links,
    }),
  });
}
function formatBillingDate(date: Date, locale: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "it-IT", {
      dateStyle: "long",
      timeZone,
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}
async function queueRecurringPaymentConfirmation(
  tx: BillingTransaction,
  userId: string,
  subscriptionId: string,
  invoice: StripeObject,
  eventCreatedAt: Date,
): Promise<boolean> {
  const invoiceId = stringId(invoice.id);
  if (!invoiceId) return false;
  const [contract, account] = await Promise.all([
    tx.subscriptionContract.findUnique({
      where: { stripeSubscriptionId: subscriptionId },
      select: { billingInterval: true, stripePriceId: true, currentPeriodStart: true, currentPeriodEnd: true },
    }),
    tx.user.findFirst({
      where: { id: userId, deletedAt: null, accountStatus: "active" },
      select: { email: true, emailVerifiedAt: true, locale: true, timezone: true },
    }),
  ]);
  if (!account?.emailVerifiedAt) return false;

  const english = account.locale === "en";
  const billingInterval = contract?.billingInterval ??
    (contract?.stripePriceId === env.STRIPE_PRICE_ANNUAL_ID ? "annual" :
      contract?.stripePriceId === env.STRIPE_PRICE_MONTHLY_ID ? "monthly" : null);
  const planIt = billingInterval === "annual" ? "Premium annuale" :
    billingInterval === "monthly" ? "Premium mensile" : "Premium";
  const planEn = billingInterval === "annual" ? "Annual Premium" :
    billingInterval === "monthly" ? "Monthly Premium" : "Premium";

  const lines = typeof invoice.lines === "object" && invoice.lines !== null &&
    "data" in invoice.lines && Array.isArray((invoice.lines as { data?: unknown }).data)
    ? (invoice.lines as { data: Array<Record<string, unknown>> }).data
    : [];
  const firstLinePeriod = lines.map((line) => line.period)
    .find((period) => typeof period === "object" && period !== null) as Record<string, unknown> | undefined;
  const periodStart = timestamp(invoice.period_start) ??
    timestamp(firstLinePeriod?.start) ?? contract?.currentPeriodStart ?? null;
  const periodEnd = timestamp(invoice.period_end) ??
    timestamp(firstLinePeriod?.end) ?? contract?.currentPeriodEnd ?? null;
  const reference = typeof invoice.number === "string" && invoice.number.trim()
    ? invoice.number.trim()
    : invoiceId;
  const amountPaid = typeof invoice.amount_paid === "number" && Number.isFinite(invoice.amount_paid)
    ? invoice.amount_paid
    : null;
  const currency = typeof invoice.currency === "string" && /^[a-z]{3}$/i.test(invoice.currency)
    ? invoice.currency.toUpperCase()
    : "EUR";
  const amountLabel = amountPaid === null ? null : qrTemplateAmount(amountPaid, currency, english);
  const periodLabel = periodStart && periodEnd
    ? formatBillingDate(periodStart, account.locale, account.timezone) + " – " +
      formatBillingDate(periodEnd, account.locale, account.timezone)
    : null;

  const paragraphsIt = [
    "Abbiamo ricevuto il pagamento ricorrente del tuo abbonamento Vivarqo.",
    "Piano: " + planIt,
    ...(amountLabel ? ["Importo pagato: " + amountLabel] : []),
    ...(periodLabel ? ["Periodo coperto: " + periodLabel] : []),
    "Riferimento pagamento: " + reference,
  ];
  const paragraphsEn = [
    "We have successfully received the recurring payment for your Vivarqo subscription.",
    "Plan: " + planEn,
    ...(amountLabel ? ["Amount paid: " + amountLabel] : []),
    ...(periodLabel ? ["Covered period: " + periodLabel] : []),
    "Payment reference: " + reference,
  ];
  const links: Array<{ label: string; url: string }> = [];
  if (typeof invoice.hosted_invoice_url === "string") {
    links.push({ label: english ? "View invoice" : "Apri fattura", url: invoice.hosted_invoice_url });
  }
  if (typeof invoice.invoice_pdf === "string") {
    links.push({ label: english ? "Download invoice PDF" : "Scarica fattura PDF", url: invoice.invoice_pdf });
  }
  const transitions = typeof invoice.status_transitions === "object" && invoice.status_transitions !== null
    ? invoice.status_transitions as Record<string, unknown>
    : null;
  const paidAt = timestamp(transitions?.paid_at) ?? eventCreatedAt;
  return queueBillingEmail(
    tx,
    userId,
    "billing:recurring-payment:" + invoiceId,
    "billing_recurring_payment_succeeded",
    "Pagamento Vivarqo ricevuto",
    "Vivarqo payment received",
    paragraphsIt,
    paragraphsEn,
    paidAt,
    links,
  );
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
  invoice?: StripeObject,
): Promise<void> {
  await lockBillingUser(tx, userId);
  const current = await tx.subscription.findFirst({
    where: { userId, stripeCustomerId: customerId, stripeSubscriptionId: subscriptionId },
    select: { status: true, lastStripeEventCreatedAt: true, premiumAccessLostAt: true, pastDueSince: true },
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
      ...(eventType === "invoice.payment_failed" && nextStatus === "past_due"
        ? { pastDueSince: current.status === "past_due" ? current.pastDueSince ?? eventCreatedAt : eventCreatedAt }
        : {}),
      ...(eventType === "invoice.paid" && current.status === "past_due"
        ? { premiumAccessLostAt: null, pastDueSince: null }
        : {}),
    },
  });
  if (eventType === "invoice.payment_failed" && nextStatus === "past_due") {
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
      ["Il pagamento del tuo abbonamento Vivarqo è stato ricevuto correttamente. L'accesso Premium è stato ripristinato."],
      ["Your Vivarqo subscription payment was received successfully. Premium access has been restored."],
      eventCreatedAt,
    );
  } else if (
    eventType === "invoice.paid" &&
    current.status !== "past_due" &&
    invoice?.billing_reason === "subscription_cycle"
  ) {
    await queueRecurringPaymentConfirmation(tx, userId, subscriptionId, invoice, eventCreatedAt);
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
      const historicalContract = await tx.subscriptionContract.findUnique({
        where: { stripeSubscriptionId },
        select: { userId: true },
      });
      if (historicalContract?.userId) userId = historicalContract.userId;
    }
    if (!userId) {
      const currentSubscription = await tx.subscription.findFirst({
        where: { stripeCustomerId: customerId },
        select: { userId: true },
      });
      userId = currentSubscription?.userId ?? null;
    }
    if (!userId) return false;
    const account = await tx.user.findFirst({ where: { id: userId, deletedAt: null, accountStatus: "active" }, select: { id: true } });
    if (!account) return false;
    await lockBillingUser(tx, userId);

    const price = object.items && typeof object.items === "object" && "data" in object.items && Array.isArray((object.items as { data?: unknown }).data)
      ? ((object.items as { data: Array<Record<string, unknown>> }).data[0]?.price as Record<string, unknown> | undefined)?.id
      : undefined;
    const stripePriceId = typeof price === "string" ? price : null;
    const billingInterval = object.metadata?.plan === "annual" || stripePriceId === prices.annual
      ? "annual"
      : object.metadata?.plan === "monthly" || stripePriceId === prices.monthly
        ? "monthly"
        : null;
    const contractStatus = eventType === "customer.subscription.deleted" ? "canceled" : normalizedStatus(object.status);
    const contractWatermark = await tx.subscriptionContract.findUnique({
      where: { stripeSubscriptionId },
      select: { lastStripeEventCreatedAt: true, status: true },
    });
    // A deleted Stripe subscription is terminal. Do not let a delayed update
    // event revive its historical contract, even if its timestamp is later.
    if (contractWatermark?.status === "canceled" && eventType !== "customer.subscription.deleted") return false;
    // Preserve a durable, one-row-per-Stripe-contract history even when this is
    // no longer the account's current subscription. Events are ordered per
    // contract, not just against the single entitlement row.
    if (!contractWatermark?.lastStripeEventCreatedAt || eventCreatedAt > contractWatermark.lastStripeEventCreatedAt) {
      await tx.subscriptionContract.upsert({
        where: { stripeSubscriptionId },
        create: {
          userId,
          stripeCustomerId: customerId,
          stripeSubscriptionId,
          stripePriceId,
          billingInterval,
          status: contractStatus,
          contractConcludedAt: eventCreatedAt,
          currentPeriodStart: timestamp(object.current_period_start),
          currentPeriodEnd: timestamp(object.current_period_end),
          cancelAtPeriodEnd: object.cancel_at_period_end === true,
          lastStripeEventCreatedAt: eventCreatedAt,
        },
        update: {
          userId,
          stripeCustomerId: customerId,
          stripePriceId,
          ...(billingInterval ? { billingInterval } : {}),
          status: contractStatus,
          currentPeriodStart: timestamp(object.current_period_start),
          currentPeriodEnd: timestamp(object.current_period_end),
          cancelAtPeriodEnd: object.cancel_at_period_end === true,
          lastStripeEventCreatedAt: eventCreatedAt,
        },
      });
    }

    const current = await tx.subscription.findUnique({
      where: { userId }, select: {
        stripeSubscriptionId: true, status: true, cancelAtPeriodEnd: true,
        lastStripeEventCreatedAt: true, pastDueSince: true,
      },
    });
    // The account-level entitlement row is still protected from stale events,
    // including events for a previously replaced subscription.
    if (current?.lastStripeEventCreatedAt && eventCreatedAt <= current.lastStripeEventCreatedAt) return false;
    if (current?.stripeSubscriptionId && current.stripeSubscriptionId !== stripeSubscriptionId) {
      const previousIsTerminal = ["canceled", "unpaid", "incomplete_expired"].includes(current.status);
      if (!previousIsTerminal || eventType === "customer.subscription.deleted") return false;
    }
    if (current?.stripeSubscriptionId === stripeSubscriptionId &&
        current.status === "canceled" && eventType !== "customer.subscription.deleted") return false;
    const data = {
      stripeCustomerId: customerId,
      stripeSubscriptionId,
      stripePriceId,
      status: contractStatus,
      currentPeriodStart: timestamp(object.current_period_start),
      currentPeriodEnd: timestamp(object.current_period_end),
      cancelAtPeriodEnd: object.cancel_at_period_end === true,
      ...(normalizedStatus(object.status) === "active" || normalizedStatus(object.status) === "trialing" ? { premiumAccessLostAt: null } : {}),
      pastDueSince: contractStatus === "past_due"
        ? (current?.stripeSubscriptionId === stripeSubscriptionId && current.status === "past_due"
            ? current.pastDueSince ?? current.lastStripeEventCreatedAt ?? eventCreatedAt
            : eventCreatedAt)
        : null,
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


  // One-time QR purchases are independent from subscription lifecycle events.
  // The committed reservation ID is copied into Stripe metadata so an early
  // webhook can correlate the exact row even before the Checkout session ID
  // has been written back to PostgreSQL.
  if (eventType.startsWith("checkout.session.") && object.metadata?.purchase_type === "qr_template") {
    const userId = typeof object.metadata.user_id === "string" ? object.metadata.user_id : null;
    const template = qrTemplateById(object.metadata.template_id);
    const sessionId = stringId(object.id);
    if (!userId || !z.string().uuid().safeParse(userId).success || !template || !sessionId) return false;

    const purchaseId = typeof object.metadata.purchase_id === "string" ? object.metadata.purchase_id : null;
    if (purchaseId && !z.string().uuid().safeParse(purchaseId).success) return false;
    const clientReferenceId = typeof object.client_reference_id === "string" ? object.client_reference_id : null;
    if (clientReferenceId && clientReferenceId !== userId) return false;

    let purchase = await tx.qrTemplatePurchase.findUnique({
      where: { stripeCheckoutSessionId: sessionId },
    });
    if (!purchase && purchaseId) {
      purchase = await tx.qrTemplatePurchase.findUnique({ where: { id: purchaseId } });
    }
    if (!purchase) {
      // Compatibility fallback for Checkout sessions created before purchase_id
      // metadata was added. New sessions always correlate to their exact row.
      purchase = await tx.qrTemplatePurchase.findFirst({
        where: { userId, templateId: template.id, status: "creating" },
        orderBy: { createdAt: "desc" },
      });
    }
    if (!purchase) return false;
    if (purchase.userId !== userId || purchase.templateId !== template.id) return false;
    if (purchase.stripeCheckoutSessionId && purchase.stripeCheckoutSessionId !== sessionId) return false;
    await lockBillingUser(tx, userId);
    if (!purchase.stripeCheckoutSessionId) {
      await tx.qrTemplatePurchase.update({
        where: { id: purchase.id },
        data: { stripeCheckoutSessionId: sessionId },
      });
      purchase = { ...purchase, stripeCheckoutSessionId: sessionId };
    }

    if (purchase.userId !== userId || purchase.templateId !== template.id) return false;
    if (["paid", "refunded", "disputed", "dispute_lost"].includes(purchase.status)) return false;

    if (eventType === "checkout.session.expired") {
      await tx.qrTemplatePurchase.update({
        where: { id: purchase.id },
        data: { status: "expired", checkoutUrl: null, expiresAt: timestamp(object.expires_at) ?? purchase.expiresAt },
      });
      return false;
    }
    if (eventType === "checkout.session.async_payment_failed") {
      await tx.qrTemplatePurchase.update({
        where: { id: purchase.id },
        data: { status: "failed", checkoutUrl: null, expiresAt: timestamp(object.expires_at) ?? purchase.expiresAt },
      });
      return false;
    }
    if (eventType !== "checkout.session.completed" && eventType !== "checkout.session.async_payment_succeeded") return false;

    // "completed" can still be unpaid for delayed payment methods. Do not unlock
    // until Stripe emits a paid status / async_payment_succeeded event.
    if (object.payment_status !== "paid") {
      await tx.qrTemplatePurchase.update({
        where: { id: purchase.id },
        data: {
          status: "pending",
          checkoutUrl: null,
          expiresAt: timestamp(object.expires_at) ?? purchase.expiresAt,
        },
      });
      return false;
    }

    const validPayment = object.mode === "payment"
      && object.currency === "eur"
      && object.amount_total === template.priceAmount;
    if (!validPayment) return false;

    const paymentIntentId = stringId(object.payment_intent);
    await tx.qrTemplatePurchase.update({
      where: { id: purchase.id },
      data: {
        status: "paid",
        stripePaymentIntentId: paymentIntentId,
        amountTotal: template.priceAmount,
        currency: "eur",
        paidAt: eventCreatedAt,
        checkoutUrl: null,
        expiresAt: timestamp(object.expires_at) ?? purchase.expiresAt,
        // Payment and entitlement are separate states: the entitlement is granted
        // only after the durable-medium purchase confirmation has been accepted
        // by the configured email provider.
        unlockedAt: null,
      },
    });
    const paymentReference = paymentIntentId ?? sessionId;
    const amountIt = qrTemplateAmount(template.priceAmount, "EUR", false);
    const amountEn = qrTemplateAmount(template.priceAmount, "EUR", true);
    const confirmationQueued = await queueBillingEmail(
      tx,
      userId,
      "qr-template:purchased:" + purchase.id,
      "qr_template_purchased",
      "Acquisto template QR completato",
      "QR template purchase completed",
      [
        "Hai acquistato il modello " + template.nameIt + " per " + amountIt + ".",
        "Riferimento pagamento: " + paymentReference + ". Questa email conferma il contratto su supporto durevole; il modello sarà sbloccato subito dopo l’invio confermato della comunicazione.",
        purchase.immediateSupplyConsentAt && purchase.immediateSupplyConsentText
          ? "Consenso espresso all'avvio immediato registrato il " + purchase.immediateSupplyConsentAt.toISOString() + ": " + purchase.immediateSupplyConsentText
          : "Per questo acquisto non risulta registrato un consenso espresso all'avvio immediato: non si presume la perdita del diritto di recesso.",
        "Questa email conferma il contratto digitale, il contenuto acquistato, il prezzo, il pagamento e l'eventuale dichiarazione di consenso conservata da Vivarqo.",
      ],
      [
        "You purchased the " + template.nameEn + " layout for " + amountEn + ".",
        "Payment reference: " + paymentReference + ". This email confirms the contract on a durable medium; the template will be unlocked immediately after the message is accepted for sending.",
        purchase.immediateSupplyConsentAt && purchase.immediateSupplyConsentText
          ? "Express consent to immediate supply recorded at " + purchase.immediateSupplyConsentAt.toISOString() + ": " + purchase.immediateSupplyConsentText
          : "No express consent to immediate supply is recorded for this purchase; no loss of the withdrawal right is presumed.",
        "This email confirms the digital contract, the content purchased, the price, the payment and any consent declaration retained by Vivarqo.",
      ],
      eventCreatedAt,
    );
    if (!confirmationQueued) {
      throw new AppError(503, "QR_PURCHASE_CONFIRMATION_NOT_QUEUED", "The purchase confirmation could not be queued; Stripe will retry the webhook");
    }
    return false;
  }

  // Full refunds revoke the corresponding entitlement. Partial refunds do not.
  if (eventType === "charge.refunded") {
    const paymentIntentId = stringId(object.payment_intent);
    if (!paymentIntentId) return false;
    const purchase = await tx.qrTemplatePurchase.findUnique({
      where: { stripePaymentIntentId: paymentIntentId },
    });
    if (!purchase || purchase.status === "refunded") return false;
    const amount = typeof object.amount === "number" ? object.amount : null;
    const amountRefunded = typeof object.amount_refunded === "number" ? object.amount_refunded : null;
    const fullyRefunded = object.refunded === true || (amount !== null && amount > 0 && amountRefunded !== null && amountRefunded >= amount);
    if (!fullyRefunded || !["paid", "disputed"].includes(purchase.status)) return false;
    if (purchase.userId) await lockBillingUser(tx, purchase.userId);
    await tx.qrTemplatePurchase.update({
      where: { id: purchase.id },
      data: { status: "refunded", unlockedAt: null, checkoutUrl: null },
    });
    const template = qrTemplateById(purchase.templateId);
    if (template && purchase.userId) {
      const reference = paymentIntentId;
      await queueBillingEmail(
        tx,
        purchase.userId,
        "qr-template:refunded:" + event.id,
        "qr_template_refunded",
        "Rimborso template QR",
        "QR template refund",
        [
          "Il pagamento del modello " + template.nameIt + " è stato rimborsato integralmente. Lo sblocco è stato revocato.",
          "Riferimento pagamento: " + reference + ". Puoi acquistare nuovamente il modello in qualsiasi momento.",
        ],
        [
          "The payment for the " + template.nameEn + " layout was fully refunded. Its unlock has been revoked.",
          "Payment reference: " + reference + ". You can purchase the template again at any time.",
        ],
        eventCreatedAt,
      );
    }
    return false;
  }

  if (eventType === "charge.dispute.created" || eventType === "charge.dispute.closed") {
    const paymentIntentId = stringId(object.payment_intent);
    if (!paymentIntentId) return false;
    const purchase = await tx.qrTemplatePurchase.findUnique({
      where: { stripePaymentIntentId: paymentIntentId },
    });
    if (!purchase) return false;
    const disputeStatus = typeof object.status === "string" ? object.status : "";
    if (eventType === "charge.dispute.created") {
      if (purchase.status !== "paid") return false;
      if (purchase.userId) await lockBillingUser(tx, purchase.userId);
      await tx.qrTemplatePurchase.update({
        where: { id: purchase.id },
        data: { status: "disputed", unlockedAt: null },
      });
      const template = qrTemplateById(purchase.templateId);
      if (template && purchase.userId) {
        await queueBillingEmail(
          tx,
          purchase.userId,
          "qr-template:dispute-opened:" + event.id,
          "qr_template_disputed",
          "Contestazione pagamento aperta",
          "Payment dispute opened",
          [
            "È stata aperta una contestazione sul pagamento del modello " + template.nameIt + ". Lo sblocco è temporaneamente sospeso fino alla risoluzione.",
            "Riferimento pagamento: " + paymentIntentId + ".",
          ],
          [
            "A dispute was opened for the " + template.nameEn + " layout payment. Access is temporarily suspended until the dispute is resolved.",
            "Payment reference: " + paymentIntentId + ".",
          ],
          eventCreatedAt,
        );
      }
      return false;
    }
    if (purchase.status !== "disputed" || !["won", "lost"].includes(disputeStatus)) return false;
    if (purchase.userId) await lockBillingUser(tx, purchase.userId);
    const restored = disputeStatus === "won";
    await tx.qrTemplatePurchase.update({
      where: { id: purchase.id },
      data: {
        status: restored ? "paid" : "dispute_lost",
        // Never grant the digital entitlement merely because a dispute was won.
        // Preserve only an entitlement that was already released after confirmation.
        unlockedAt: restored ? purchase.unlockedAt : null,
      },
    });
    const template = qrTemplateById(purchase.templateId);
    if (template && purchase.userId) {
      await queueBillingEmail(
        tx,
        purchase.userId,
        "qr-template:dispute-closed:" + event.id,
        "qr_template_dispute_closed",
        restored ? "Contestazione chiusa: accesso ripristinato" : "Contestazione chiusa: sblocco revocato",
        restored ? "Dispute closed: access restored" : "Dispute closed: unlock revoked",
        restored
          ? ["La contestazione sul modello " + template.nameIt + " si è conclusa a tuo favore. Lo sblocco è stato ripristinato."]
          : ["La contestazione sul modello " + template.nameIt + " si è conclusa senza esito favorevole. Lo sblocco è stato revocato."],
        restored
          ? ["The dispute for the " + template.nameEn + " layout was resolved in your favour. Access has been restored."]
          : ["The dispute for the " + template.nameEn + " layout was resolved in the merchant's favour. Access has been revoked."],
        eventCreatedAt,
      );
    }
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
    const checkoutPriceId = object.metadata?.plan === "annual" ? prices.annual ?? null : prices.monthly ?? null;
    await tx.subscriptionContract.upsert({
      where: { stripeSubscriptionId: subscriptionId },
      create: {
        userId: userRaw,
        stripeCustomerId: customerId,
        stripeSubscriptionId: subscriptionId,
        stripePriceId: checkoutPriceId,
        billingInterval: object.metadata?.plan === "annual" || object.metadata?.plan === "monthly" ? object.metadata.plan : null,
        status: "incomplete",
        contractConcludedAt: eventCreatedAt,
      },
      // A subscription.created/updated webhook may have arrived before checkout.session.completed.
      // Never let the later checkout correlation event downgrade that authoritative record.
      update: {},
    });
    const data = {
      stripeCustomerId: customerId,
      stripeSubscriptionId: subscriptionId,
      stripePriceId: checkoutPriceId,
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
      await applyInvoiceEvent(tx, current.userId, customerId, subscriptionId, eventType, eventCreatedAt, event.id, object);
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
      where: { userId: auth.userId },
      select: {
        id: true, templateId: true, status: true, amountTotal: true, currency: true,
        stripePaymentIntentId: true, stripeCheckoutSessionId: true, paidAt: true, unlockedAt: true, createdAt: true,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    const paidByTemplate = new Map<string, typeof purchases[number]>();
    for (const purchase of purchases) {
      if (purchase.status === "paid" && purchase.unlockedAt && !paidByTemplate.has(purchase.templateId)) {
        paidByTemplate.set(purchase.templateId, purchase);
      }
    }
    const language = (req.get("accept-language") ?? "").toLowerCase().split(",")[0] ?? "";
    const english = language.startsWith("en");
    res.status(200).json({
      templates: QR_TEMPLATE_CATALOG.map((item) => {
        const paidPurchase = paidByTemplate.get(item.id);
        return {
          id: item.id,
          name: english ? item.nameEn : item.nameIt,
          description: english ? item.descriptionEn : item.descriptionIt,
          priceAmount: item.priceAmount,
          currency: "EUR",
          unlocked: auth.isPlatformAdmin === true || item.priceAmount === 0 || Boolean(paidPurchase),
          unlockedAt: paidPurchase?.unlockedAt ?? null,
        };
      }),
      purchases: purchases.map((purchase) => ({
        id: purchase.id,
        templateId: purchase.templateId,
        templateName: qrTemplateName(purchase.templateId, english),
        status: purchase.status,
        amountTotal: purchase.amountTotal,
        currency: purchase.currency,
        createdAt: purchase.createdAt,
        paidAt: purchase.paidAt,
        unlockedAt: purchase.unlockedAt,
        paymentReference: purchase.stripePaymentIntentId?.slice(-10) ?? purchase.stripeCheckoutSessionId?.slice(-10) ?? null,
      })),
    });
  });

  router.get("/billing/qr-templates/checkout-status", requireSession, async (req, res) => {
    const parsed = qrTemplateCheckoutStatusSchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(400, "INVALID_QR_TEMPLATE_SESSION", "The Checkout session reference is invalid");
    const auth = res.locals.auth as AuthContext;
    const purchase = await prisma.qrTemplatePurchase.findFirst({
      where: { userId: auth.userId, stripeCheckoutSessionId: parsed.data.sessionId },
      select: { templateId: true, status: true, updatedAt: true, unlockedAt: true },
    });
    if (!purchase) throw new AppError(404, "QR_TEMPLATE_PURCHASE_NOT_FOUND", "The QR template purchase was not found");
    res.status(200).json({
      templateId: purchase.templateId,
      status: purchase.status,
      updatedAt: purchase.updatedAt,
      unlockedAt: purchase.unlockedAt,
    });
  });

  router.post("/billing/qr-templates/:templateId/checkout", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const template = qrTemplateById(req.params.templateId);
    if (!template || template.priceAmount <= 0) throw new AppError(404, "QR_TEMPLATE_NOT_PURCHASABLE", "The selected QR template is not available for purchase");
    if (auth.isPlatformAdmin === true) {
      res.status(200).json({ alreadyUnlocked: true, url: null, sessionId: null });
      return;
    }
    const input = qrTemplateCheckoutSchema.safeParse(req.body ?? {});
    if (!input.success) throw new AppError(400, "INVALID_QR_TEMPLATE_CHECKOUT", "The checkout request is invalid");
    const returnPath = qrTemplateReturnPath(input.data.returnPath);
    const language = (req.get("accept-language") ?? "").toLowerCase().split(",")[0] ?? "";
    const english = language.startsWith("en");
    const consentAt = input.data.immediateSupplyConsent ? new Date() : null;
    const consentText = consentAt ? qrImmediateSupplyConsentText(english) : null;

    // Reserve the attempt and release PostgreSQL before making the Stripe call.
    // The row lock serializes concurrent requests without holding a transaction
    // open while waiting on the network.
    const reservation = await prisma.$transaction(async (tx) => {
      await lockBillingUser(tx, auth.userId);
      const paidPurchase = await tx.qrTemplatePurchase.findFirst({
        where: { userId: auth.userId, templateId: template.id, status: "paid" },
        select: { id: true, unlockedAt: true, stripeCheckoutSessionId: true },
      });
      if (paidPurchase?.unlockedAt) return { kind: "unlocked" as const };
      if (paidPurchase) return { kind: "pending-confirmation" as const, sessionId: paidPurchase.stripeCheckoutSessionId };
      const latest = await tx.qrTemplatePurchase.findFirst({
        where: { userId: auth.userId, templateId: template.id },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      if (latest?.status === "disputed" || latest?.status === "dispute_lost") {
        throw new AppError(409, "QR_TEMPLATE_PAYMENT_DISPUTED", "This template purchase is under payment dispute and cannot be purchased again");
      }
      const now = new Date();
      if (latest?.status === "pending") {
        if (latest.checkoutUrl && latest.expiresAt && latest.expiresAt > now) {
          // Re-confirming the request is stored before returning the existing
          // Checkout URL; no digital content is supplied until Stripe confirms payment.
          await tx.qrTemplatePurchase.update({
            where: { id: latest.id },
            data: {
              immediateSupplyConsentAt: consentAt,
              immediateSupplyConsentVersion: consentAt ? QR_IMMEDIATE_SUPPLY_CONSENT_VERSION : null,
              immediateSupplyConsentText: consentText,
            },
          });
          return { kind: "checkout" as const, url: latest.checkoutUrl, sessionId: latest.stripeCheckoutSessionId };
        }
        if (latest.checkoutUrl && latest.expiresAt && latest.expiresAt <= now) {
          await tx.qrTemplatePurchase.update({
            where: { id: latest.id },
            data: { status: "expired", checkoutUrl: null },
          });
        } else {
          throw new AppError(409, "QR_TEMPLATE_PAYMENT_PENDING", "A payment is still awaiting confirmation. Do not start another purchase");
        }
      }
      if (latest?.status === "creating") {
        if (now.getTime() - latest.createdAt.getTime() < 23 * 60 * 60 * 1000) {
          // Reissue the exact same Stripe request using the stable purchase ID
          // and stored return path. Stripe's idempotency key returns the same
          // session if the original response was lost on the network.
          await tx.qrTemplatePurchase.update({
            where: { id: latest.id },
            data: {
              immediateSupplyConsentAt: consentAt,
              immediateSupplyConsentVersion: consentAt ? QR_IMMEDIATE_SUPPLY_CONSENT_VERSION : null,
              immediateSupplyConsentText: consentText,
            },
          });
          return {
            kind: "create" as const,
            purchaseId: latest.id,
            returnPath: latest.checkoutReturnPath ?? returnPath,
          };
        }
        await tx.qrTemplatePurchase.update({
          where: { id: latest.id },
          data: { status: "failed", checkoutUrl: null },
        });
      }
      const purchase = await tx.qrTemplatePurchase.create({
        data: {
          userId: auth.userId,
          templateId: template.id,
          status: "creating",
          checkoutAttempt: 1,
          checkoutReturnPath: returnPath,
          immediateSupplyConsentAt: consentAt,
          immediateSupplyConsentVersion: consentAt ? QR_IMMEDIATE_SUPPLY_CONSENT_VERSION : null,
          immediateSupplyConsentText: consentText,
          amountTotal: template.priceAmount,
          currency: "eur",
        },
        select: { id: true },
      });
      return { kind: "create" as const, purchaseId: purchase.id, returnPath };
    }, { maxWait: 5_000, timeout: 10_000 });

    if (reservation.kind === "unlocked") {
      res.status(200).json({ alreadyUnlocked: true, url: null, sessionId: null });
      return;
    }
    if (reservation.kind === "pending-confirmation") {
      res.status(202).json({ alreadyUnlocked: false, pendingConfirmation: true, url: null, sessionId: reservation.sessionId });
      return;
    }
    if (reservation.kind === "checkout") {
      res.status(200).json({ alreadyUnlocked: false, url: reservation.url, sessionId: reservation.sessionId });
      return;
    }

    const checkoutReturnPath = reservation.returnPath;
    const successUrl = `${appOrigin}${checkoutReturnPath}${checkoutReturnPath.includes("?") ? "&" : "?"}qr_template_checkout=success&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${appOrigin}${checkoutReturnPath}${checkoutReturnPath.includes("?") ? "&" : "?"}qr_template_checkout=cancelled`;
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
    form.set("metadata[purchase_id]", reservation.purchaseId);
    form.set("payment_intent_data[metadata][purchase_type]", "qr_template");
    form.set("payment_intent_data[metadata][user_id]", auth.userId);
    form.set("payment_intent_data[metadata][template_id]", template.id);
    form.set("payment_intent_data[metadata][purchase_id]", reservation.purchaseId);
    // Stripe sends the receipt only when successful-payment receipts are enabled
    // in the account's customer-email settings.
    form.set("payment_intent_data[receipt_email]", auth.email);

    const session = await stripeRequest(
      "checkout/sessions",
      form,
      `vivarqo-qr-template-${reservation.purchaseId}-1`,
      options,
    );
    if (typeof session.url !== "string" || typeof session.id !== "string") {
      await prisma.qrTemplatePurchase.updateMany({
        where: { id: reservation.purchaseId, status: "creating" },
        data: { status: "failed", checkoutUrl: null },
      });
      throw new AppError(502, "BILLING_PROVIDER_ERROR", "The payment provider returned an invalid checkout session");
    }

    const expiresAt = timestamp(session.expires_at) ?? new Date(Date.now() + 23 * 60 * 60 * 1000);
    await prisma.$transaction(async (tx) => {
      await lockBillingUser(tx, auth.userId);
      await tx.qrTemplatePurchase.updateMany({
        where: { id: reservation.purchaseId, status: "creating" },
        data: {
          status: "pending",
          stripeCheckoutSessionId: session.id as string,
          checkoutUrl: session.url as string,
          expiresAt,
        },
      });
    }, { maxWait: 5_000, timeout: 10_000 });

    const persisted = await prisma.qrTemplatePurchase.findUnique({ where: { id: reservation.purchaseId } });
    if (!persisted) throw new AppError(500, "QR_TEMPLATE_PURCHASE_MISSING", "The QR template purchase could not be saved");
    const unlocked = persisted.status === "paid" && persisted.unlockedAt !== null;
    const awaitingConfirmation = persisted.status === "paid" && persisted.unlockedAt === null;
    res.status(awaitingConfirmation ? 202 : 200).json({
      alreadyUnlocked: unlocked,
      pendingConfirmation: awaitingConfirmation,
      url: persisted.status === "paid" ? null : session.url,
      sessionId: session.id,
    });
  });

  router.post("/billing/checkout", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    if (auth.isPlatformAdmin === true) {
      throw new AppError(403, "PLATFORM_ADMIN_BILLING_DISABLED", "Platform administrators do not need a subscription");
    }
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
    if (auth.isPlatformAdmin === true) {
      throw new AppError(403, "PLATFORM_ADMIN_BILLING_DISABLED", "Platform administrators do not need a subscription");
    }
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
