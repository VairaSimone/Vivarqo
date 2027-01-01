import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "../../lib/api";
import { formatDate } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import type { BillingEntitlementsDto, BillingFreeLimitsDto, BillingPremiumLimitsDto, BillingSubscriptionDto } from "@vivarqo/contracts/settings";
import { translate } from "../../lib/i18n";
import { PlanUsageSummary } from "../../components/PlanUsageSummary";
import { ConsumerWithdrawalsPanel } from "./ConsumerWithdrawalsPanel";
import { useResource } from "../../hooks/useResource";
import { Alert, Badge, Button, ErrorState, LoadingState, Modal, PageHeader, Panel, PanelHeader } from "../../components/ui";
import "./BillingPage.css";

type FreeLimits = BillingFreeLimitsDto;

type BillingResponse = {
  configured: boolean;
  portalAvailable: boolean;
  plans: {
    monthly: boolean;
    annual: boolean;
    freeLimits: FreeLimits;
    premiumLimits: BillingPremiumLimitsDto;
  };
  subscription: BillingSubscriptionDto | null;
  entitlements: BillingEntitlementsDto;
};

type StripeAction =
  | { type: "checkout"; plan: "monthly" | "annual" }
  | { type: "portal" };

function quota(value: number | null, locale: Locale): string {
  return value === null
    ? (locale === "it" ? "Illimitati" : "Unlimited")
    : new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
}

function storage(value: number | null, locale: Locale): string {
  if (value === null) return locale === "it" ? "Illimitato" : "Unlimited";
  const amount = value >= 1024 ** 3 ? value / 1024 ** 3 : value / 1024 ** 2;
  const unit = value >= 1024 ** 3 ? "GiB" : "MiB";
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(amount) + " " + unit;
}

function price(value: number, locale: Locale): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value);
}

function providerMessage(reason: unknown, locale: Locale, fallback: string): string {
  if (!(reason instanceof ApiError)) return reason instanceof Error && reason.message ? reason.message : fallback;
  const messages: Record<string, { it: string; en: string }> = {
    BILLING_NOT_CONFIGURED: {
      it: "I pagamenti non sono configurati completamente. Non è stato avviato alcun addebito.",
      en: "Payments are not fully configured. No charge has been started."
    },
    BILLING_PROVIDER_UNAVAILABLE: {
      it: "Stripe non è momentaneamente raggiungibile. Controlla la connessione e riprova.",
      en: "Stripe is temporarily unavailable. Check your connection and try again."
    },
    BILLING_PROVIDER_ERROR: {
      it: "Stripe non ha completato la richiesta. Riprova oppure apri il portale più tardi.",
      en: "Stripe could not complete the request. Retry or open the portal later."
    },
    SUBSCRIPTION_ALREADY_ACTIVE: {
      it: "Hai già un abbonamento attivo. Usa il portale pagamenti per verificarne la gestione.",
      en: "You already have an active subscription. Use the billing portal to manage it."
    },
    BILLING_CUSTOMER_MISSING: {
      it: "Non risulta un profilo cliente Stripe collegato. Il portale non è disponibile per questo account.",
      en: "No Stripe customer is linked to this account. The portal is unavailable."
    }
  };
  const entry = messages[reason.code];
  return entry ? entry[locale] : reason.message || fallback;
}

export function BillingPage({ locale }: { locale: Locale }) {
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const resource = useResource<BillingResponse>("/billing/subscription");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lastAction, setLastAction] = useState<StripeAction | null>(null);
  const [pendingAction, setPendingAction] = useState<StripeAction | null>(null);
  const searchPlan = new URLSearchParams(window.location.search).get("plan");
  const requestedCheckoutPlan = searchPlan === "monthly" || searchPlan === "annual" ? searchPlan : null;
  const autoPromptedPlan = useRef(false);
  const checkout = new URLSearchParams(window.location.search).get("checkout");

  const data = resource.data;
  const subscription = data?.subscription ?? null;
  const entitlements = data?.entitlements;
  const rawStatus = entitlements?.status ?? subscription?.status ?? "none";
  const hasActiveSubscription = rawStatus === "active" || rawStatus === "trialing";
  const status = subscription?.cancelAtPeriodEnd ? "pending_cancellation" : rawStatus;
  const periodStart = subscription?.currentPeriodStart;
  const periodEnd = subscription?.currentPeriodEnd;

  const statusLabels: Record<string, string> = {
    active: t("billingStatusActive"),
    trialing: t("billingStatusTrialing"),
    incomplete: t("billingStatusIncomplete"),
    incomplete_expired: t("billingStatusExpired"),
    pending_cancellation: t("billingStatusPendingCancellation"),
    canceled: t("billingStatusCanceled"),
    paused: t("billingStatusPaused"),
    past_due: t("billingStatusPastDue"),
    unpaid: t("billingStatusUnpaid"),
    none: t("billingStatusNone")
  };

  const currentPlan = entitlements?.isPlatformAdmin
    ? (locale === "it" ? "Amministratore piattaforma" : "Platform administrator")
    : entitlements?.plan === "paid"
      ? entitlements.billingInterval === "annual" ? t("billingPremiumAnnual")
        : entitlements.billingInterval === "monthly" ? t("billingPremiumMonthly") : "Premium"
      : t("billingFree");

  const statusTone = status === "active" || status === "trialing"
    ? "success"
    : status === "past_due" || status === "unpaid" || status === "incomplete" || status === "incomplete_expired"
      ? "warning"
      : "neutral";

  async function redirectToStripe(action: StripeAction) {
    setBusy(true);
    setError("");
    setLastAction(action);
    try {
      const result = await api.post<{ url: string }>(
        action.type === "checkout" ? "/billing/checkout" : "/billing/portal",
        action.type === "checkout" ? { plan: action.plan } : {}
      );
      if (!result.url || !/^https:\/\/([a-z0-9-]+\.)*stripe\.com\//i.test(result.url)) {
        throw new Error(t("billingInvalidStripeUrl"));
      }
      window.location.assign(result.url);
    } catch (reason) {
      setError(providerMessage(reason, locale, t("operationFailed")));
      setBusy(false);
      setPendingAction(null);
    }
  }

  function retryLastAction() {
    if (lastAction) void redirectToStripe(lastAction);
  }

  const monthlyAvailable = Boolean(data?.configured && data.plans.monthly);
  const annualAvailable = Boolean(data?.configured && data.plans.annual);
  const currentFreeLimits = data?.plans.freeLimits;
  const currentPremiumLimits = data?.plans.premiumLimits;
  const monthlyActive = entitlements?.plan === "paid" && entitlements.billingInterval === "monthly";
  const annualActive = entitlements?.plan === "paid" && entitlements.billingInterval === "annual";

  useEffect(() => {
    if (!data || entitlements?.isPlatformAdmin || !requestedCheckoutPlan || autoPromptedPlan.current) return;
    autoPromptedPlan.current = true;
    const available = requestedCheckoutPlan === "monthly" ? monthlyAvailable : annualAvailable;
    if (!hasActiveSubscription && available) {
      setPendingAction({ type: "checkout", plan: requestedCheckoutPlan });
    }
    // The preference has now been consumed. Keep refreshes from reopening the
    // confirmation modal after the user deliberately dismisses it.
    const url = new URL(window.location.href);
    url.searchParams.delete("plan");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [data, entitlements?.isPlatformAdmin, requestedCheckoutPlan, hasActiveSubscription, monthlyAvailable, annualAvailable]);

  return <div className="page-stack billing-page">
    <PageHeader
      eyebrow={t("navBilling")}
      title={t("subscription")}
      description={t("billingPageDescription")}
    />

    {checkout === "success" && (
      <Alert tone="info">
        <span>{t("billingCheckoutSuccess")}</span>
        <Button size="sm" variant="secondary" onClick={resource.reload}>{t("billingRefreshStatus")}</Button>
      </Alert>
    )}
    {checkout === "cancelled" && <Alert tone="info">{t("billingCheckoutCancelled")}</Alert>}
    {error && (
      <div className="billing-error">
        <Alert tone="danger">{error}</Alert>
        {lastAction && <Button size="sm" variant="secondary" onClick={retryLastAction} disabled={busy}>{t("billingRetry")}</Button>}
      </div>
    )}

    {resource.loading && !data && <Panel><LoadingState label={t("billingLoading")} /></Panel>}
    {resource.error && !data && <Panel><ErrorState message={resource.error.message} retry={resource.reload} /></Panel>}

    {data && entitlements && <>
      <Panel className="billing-current-panel">
        <div className="billing-current-heading">
          <div>
            <span className="eyebrow">{t("billingCurrentPlan")}</span>
            <h2>{currentPlan}</h2>
          </div>
          <Badge tone={entitlements.isPlatformAdmin ? "warning" : entitlements.plan === "paid" ? "success" : "neutral"}>
            {entitlements.isPlatformAdmin ? (locale === "it" ? "Accesso admin" : "Admin access") : entitlements.plan === "paid" ? t("billingPremium") : t("billingFree")}
          </Badge>
        </div>

        {!entitlements.isPlatformAdmin && <div className="billing-current-state">
          <div>
            <span>{t("billingSubscriptionStatus")}</span>
            <strong><Badge tone={statusTone}>{statusLabels[status] ?? status}</Badge></strong>
          </div>
          {periodStart && (
            <div>
              <span>{t("billingPeriodStart")}</span>
              <strong>{formatDate(periodStart, locale)}</strong>
            </div>
          )}
          {periodEnd && (
            <div>
              <span>{subscription?.cancelAtPeriodEnd ? t("billingAccessUntil") : t("billingPeriodEnd")}</span>
              <strong>{formatDate(periodEnd, locale)}</strong>
            </div>
          )}
          {status === "past_due" && entitlements.gracePeriodEndsAt && (
            <div>
              <span>{t("billingGraceUntil")}</span>
              <strong>{formatDate(entitlements.gracePeriodEndsAt, locale)}</strong>
            </div>
          )}
          {hasActiveSubscription && (
            <div>
              <span>{t("billingRenewal")}</span>
              <strong>{subscription?.cancelAtPeriodEnd ? t("billingRenewalDisabled") : t("billingRenewalExpected")}</strong>
            </div>
          )}
        </div>}

        {entitlements.isPlatformAdmin && <Alert tone="success">{locale === "it"
          ? "Il tuo account amministratore non richiede un abbonamento: animali, documenti e spazio sono illimitati e tutti i modelli QR sono sbloccati."
          : "Your administrator account does not require a subscription: animals, documents and storage are unlimited, and every QR layout is unlocked."}</Alert>}

        {!entitlements.isPlatformAdmin && subscription?.cancelAtPeriodEnd && periodEnd && (
          <Alert tone="warning">{t("billingCancellationEffect").replace("{date}", formatDate(periodEnd, locale))}</Alert>
        )}
        {!entitlements.isPlatformAdmin && status === "past_due" && (
          <Alert tone="warning">{t("billingPastDueHint")}</Alert>
        )}
        {!entitlements.isPlatformAdmin && !subscription && (
          <p className="billing-current-note">{t("billingNoSubscriptionHint")}</p>
        )}
        {!entitlements.isPlatformAdmin && subscription && !hasActiveSubscription && status !== "past_due" && (
          <p className="billing-current-note">{t("billingInactiveHint")}</p>
        )}
      </Panel>

      <PlanUsageSummary locale={locale} />

      {!entitlements.isPlatformAdmin && <section className="billing-offers">
        <div className="billing-section-heading">
          <div>
            <span className="eyebrow">{t("billingAvailablePlans")}</span>
            <h2>{t("billingCompareTitle")}</h2>
          </div>
        </div>

        <div className="billing-plans billing-plan-cards">
          <article className={"billing-plan-card" + (entitlements.plan === "free" ? " is-current" : "")}>
            <div className="billing-plan-card-top">
              <span className="eyebrow">{t("billingFree")}</span>
              {entitlements.plan === "free" && <Badge tone="success">{t("billingCurrent")}</Badge>}
            </div>
            <div className="billing-plan-price"><strong>0 €</strong><span>{t("billingNoRecurringCharge")}</span></div>
            <p>{t("billingFreeDescription")}</p>
            <ul>
              <li>{t("billingQuotaAnimals")}: <strong>{quota(currentFreeLimits?.maxAnimals ?? null, locale)}</strong></li>
              <li>{t("billingQuotaDocuments")}: <strong>{quota(currentFreeLimits?.maxDocuments ?? null, locale)}</strong></li>
              <li>{t("billingQuotaStorage")}: <strong>{storage(currentFreeLimits?.maxStorageBytes ?? null, locale)}</strong></li>
              <li>{t("billingCoreFeatures")}</li>
            </ul>
            <div className="billing-plan-card-footer">
              <span>{entitlements.plan === "free" ? t("billingYourCurrentPlan") : t("billingFreeRemainsAvailable")}</span>
            </div>
          </article>

          <article className={"billing-plan-card billing-premium-card billing-premium-monthly-card" + (monthlyActive ? " is-current" : "")}>
            <div className="billing-plan-card-top">
              <span className="eyebrow">{t("billingPremiumMonthly")}</span>
              {monthlyActive && <Badge tone="success">{t("billingCurrent")}</Badge>}
            </div>
            <div className="billing-plan-price billing-plan-price-prominent"><strong>{price(4.99, locale)}</strong><span>{t("billingPerMonth")}</span></div>
            <p>{t("billingPremiumDescription")}</p>
            <ul>
              <li>{t("billingUnlimitedAnimals")}</li>
              <li>{t("billingUnlimitedDocuments")}</li>
              <li>{t("billingPremiumStorage")}: <strong>{storage(currentPremiumLimits?.maxStorageBytes ?? null, locale)}</strong></li>
              <li>{t("billingPremiumCollaborators")}: <strong>{quota(currentPremiumLimits?.maxCollaborators ?? 2, locale)}</strong></li>
              <li>{t("billingRecurringMonthly")}</li>
            </ul>
            <div className="billing-plan-card-footer">
              <Button
                onClick={() => setPendingAction({ type: "checkout", plan: "monthly" })}
                disabled={busy || hasActiveSubscription || !monthlyAvailable || monthlyActive}
              >
                {monthlyActive ? t("billingPlanActive") : t("billingUpgradeMonthly")}
              </Button>
              {!monthlyAvailable && <small>{t("billingPlanNotConfigured")}</small>}
            </div>
          </article>

          <article className={"billing-plan-card billing-premium-card billing-premium-annual-card" + (annualActive ? " is-current" : "")}>
            <div className="billing-plan-card-top">
              <span className="eyebrow">{t("billingPremiumAnnual")}</span>
              {annualActive && <Badge tone="success">{t("billingCurrent")}</Badge>}
            </div>
            <div className="billing-plan-savings"><span>{t("billingAnnualSaving")}</span></div>
            <div className="billing-plan-price billing-plan-price-prominent"><strong>{price(49.99, locale)}</strong><span>{t("billingPerYear")}</span></div>
            <p className="billing-annual-equivalent">{t("billingAnnualEquivalent", { price: price(49.99 / 12, locale) })}</p>
            <p>{t("billingPremiumDescription")}</p>
            <ul>
              <li>{t("billingUnlimitedAnimals")}</li>
              <li>{t("billingUnlimitedDocuments")}</li>
              <li>{t("billingPremiumStorage")}: <strong>{storage(currentPremiumLimits?.maxStorageBytes ?? null, locale)}</strong></li>
              <li>{t("billingPremiumCollaborators")}: <strong>{quota(currentPremiumLimits?.maxCollaborators ?? 2, locale)}</strong></li>
              <li>{t("billingRecurringAnnual")}</li>
            </ul>
            <div className="billing-plan-card-footer">
              <Button
                onClick={() => setPendingAction({ type: "checkout", plan: "annual" })}
                disabled={busy || hasActiveSubscription || !annualAvailable || annualActive}
              >
                {annualActive ? t("billingPlanActive") : t("billingUpgradeAnnual")}
              </Button>
              {!annualAvailable && <small>{t("billingPlanNotConfigured")}</small>}
            </div>
          </article>
        </div>

        {!data.configured && (
          <Alert tone="warning">{t("billingCheckoutUnavailable")}</Alert>
        )}
        <p className="billing-price-disclaimer">{t("billingPriceDisclaimer")}</p>
      </section>}

      <Panel className="billing-downgrade-panel">
        <PanelHeader title={t("billingDowngradeTitle")} />
        <p>{t("billingDowngradeDescription")}</p>
      </Panel>

      {!entitlements.isPlatformAdmin && data.portalAvailable && (
        <Panel className="billing-payments-panel">
          <PanelHeader
            title={t("billingPaymentsTitle")}
            description={t("billingPaymentsDescription")}
          />
          <div className="billing-payments-content">
            <div>
              <span>{t("billingPaymentStatus")}</span>
              <strong><Badge tone={statusTone}>{statusLabels[status] ?? status}</Badge></strong>
              <p>{t("billingPaymentProviderNote")}</p>
            </div>
            <Button variant="secondary" onClick={() => setPendingAction({ type: "portal" })} disabled={busy}>
              {t("billingOpenPortal")}
            </Button>
          </div>
          <p className="billing-portal-hint">{t("billingPortalScope")}</p>
        </Panel>
      )}
    </>}

    <ConsumerWithdrawalsPanel locale={locale} />

    <div className="billing-legal-links">
      <a href="/legal/terms">{t("billingTermsLink")}</a>
      
    </div>

    {pendingAction && (
      <Modal
        title={pendingAction.type === "checkout" ? t("billingStripeCheckoutTitle") : t("billingStripePortalTitle")}
        onClose={() => setPendingAction(null)}
      >
        <div className="billing-stripe-confirmation">
          {pendingAction.type === "checkout" ? (
            <>
              <p>{t("billingStripeCheckoutHint")}</p>
              <div className="billing-stripe-order">
                <strong>{pendingAction.plan === "monthly" ? t("billingPremiumMonthly") : t("billingPremiumAnnual")}</strong>
                <span>{price(pendingAction.plan === "monthly" ? 4.99 : 49.99, locale)} / {pendingAction.plan === "monthly" ? t("billingPerMonth") : t("billingPerYear")}</span>
              </div>
              <p>{t("billingStripePriceCheck")}</p>
            </>
          ) : (
            <p>{t("billingStripePortalHint")}</p>
          )}
        </div>
        <div className="modal-actions">
          <Button variant="secondary" onClick={() => setPendingAction(null)} disabled={busy}>{t("cancel")}</Button>
          <Button onClick={() => void redirectToStripe(pendingAction)} disabled={busy}>
            {busy ? t("billingRedirecting") : pendingAction.type === "checkout" ? t("billingContinueToStripe") : t("billingOpenStripePortal")}
          </Button>
        </div>
      </Modal>
    )}
  </div>;
}
