import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import type { Locale } from "../lib/domain";
import { translate } from "../lib/i18n";
import { trackUmamiEvent } from "../lib/analytics";
import { Alert, Button, Field, Input, Icon } from "../components/ui";

type AuthMode = "login" | "register" | "forgot" | "reset" | "verify" | "resend";

export function AuthPage({ mode, locale, onSuccess, navigate, onLocaleChange }: {
  mode: AuthMode; locale: Locale; onSuccess: () => void; navigate: (path: string) => void;
  onLocaleChange?: (locale: Locale) => void;
}) {
  const t = (key: string) => translate(locale, key);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [noticeTone, setNoticeTone] = useState<"success" | "warning">("success");
  const [error, setError] = useState("");
  const [displayName, setDisplayName] = useState("");
  // Keep the address above the route mode so it survives transitions between auth screens.
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const searchParams = new URLSearchParams(window.location.search);
  const token = searchParams.get("token") ?? "";
  const requestedPlan = searchParams.get("plan") === "monthly" || searchParams.get("plan") === "annual"
    ? searchParams.get("plan") as "monthly" | "annual"
    : null;
  const requestedPlanLabel = requestedPlan === "annual"
    ? (locale === "it" ? "Premium annuale" : "Premium annual")
    : (locale === "it" ? "Premium mensile" : "Premium monthly");
  const premiumNextStep = locale === "it"
    ? "La registrazione crea prima un account Free. Dopo la verifica email e la configurazione iniziale, Vivarqo aprirà Abbonamento con il periodo scelto già selezionato. Nessun pagamento parte dalla registrazione: il checkout Stripe richiede la tua conferma."
    : "Registration first creates a Free account. After email verification and initial setup, Vivarqo will open Subscription with your selected billing period ready. Registration does not charge you: Stripe checkout requires your confirmation.";

  useEffect(() => {
    if (notice || error) feedbackRef.current?.focus();
  }, [notice, error]);

  // A verification link can be opened in a different browser from the one
  // used for registration. Rehydrate the selected plan from that link.
  useEffect(() => {
    if (mode !== "verify" || !requestedPlan) return;
    try {
      window.localStorage.setItem("vivarqo:pending-billing-plan", requestedPlan);
    } catch {
      // The verification link still carries the plan and the login link below
      // forwards it when browser storage is unavailable.
    }
  }, [mode, requestedPlan]);

  function goToAuth(path: string) {
    // Preserve the email for the next step, but never keep a password in a different flow.
    setPassword("");
    setError("");
    setNotice("");
    setNoticeTone("success");
    navigate(path);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    setNoticeTone("success");

    try {
      if (mode === "login") {
        await api.post("/auth/login", { email, password });
        onSuccess();
        return;
      }

      if (mode === "register") {
        if (!acceptedTerms) {
          throw new Error(locale === "it"
            ? "Devi accettare i Termini e condizioni per creare l’account."
            : "You must accept the Terms to create an account.");
        }
        await api.post("/auth/register", {
          displayName, email, password, locale, termsAccepted: true, termsVersion: "2026-12-31-v1.2",
          ...(requestedPlan ? { premiumBillingInterval: requestedPlan } : {})
        });
        // Only the selected plan is sent to analytics; account and form data stay local to Vivarqo. 
        trackUmamiEvent("registration_submitted", { plan: requestedPlan ?? "free" });
        if (requestedPlan) {
          try {
            window.localStorage.setItem("vivarqo:pending-billing-plan", requestedPlan);
          } catch {
            // The verification email also carries the selected plan.
          }
        }
        setPassword("");
        setNotice(t("registrationSent"));
      } else if (mode === "forgot") {
        await api.post("/auth/forgot-password", { email });
        // Keep this response identical for known and unknown addresses.
        setNotice(t("genericEmailNotice"));
      } else if (mode === "resend") {
        await api.post("/auth/resend-verification", { email });
        setNotice(t("genericEmailNotice"));
      } else if (mode === "reset") {
        if (!token) throw new Error(t("invalidResetLink"));
        await api.post("/auth/reset-password", { token, password });
        setPassword("");
        setNotice(t("passwordReset"));
      } else if (mode === "verify") {
        if (!token) throw new Error(t("invalidVerificationLink"));
        await api.post("/auth/verify-email", { token });
        setNotice(t("emailVerified"));
      }
    } catch (reason) {
      if (mode === "login" && reason instanceof ApiError && reason.code === "INVALID_CREDENTIALS") {
        // The API intentionally does not disclose whether the address or password was wrong.
        setError(t("invalidCredentials"));
      } else if (mode === "login" && reason instanceof ApiError && reason.code === "EMAIL_NOT_VERIFIED") {
        setNoticeTone("warning");
        setNotice(t("emailNotVerifiedLogin"));
      } else {
        setError(reason instanceof ApiError
          ? reason.message
          : reason instanceof Error ? reason.message : t("operationFailed"));
      }
    } finally {
      setBusy(false);
    }
  }

  const title = mode === "login" ? t("loginTitle")
    : mode === "register" ? t("registerTitle")
    : mode === "forgot" ? t("forgotTitle")
    : mode === "resend" ? t("resendVerification")
    : mode === "reset" ? t("resetTitle")
    : t("verifyEmail");

  const subtitle = mode === "login" ? t("loginSubtitle")
    : mode === "register" ? t("registerSubtitle")
    : mode === "forgot" ? t("forgotSubtitle")
    : mode === "resend" ? t("resendVerificationHint")
    : mode === "reset" ? t("resetSubtitle")
    : t("emailVerificationHint");

  const needsEmail = mode === "login" || mode === "register" || mode === "forgot" || mode === "resend";
  const needsPassword = mode === "login" || mode === "register" || mode === "reset";
  const tokenIssue = (mode === "reset" && !token)
    ? t("invalidResetLink")
    : (mode === "verify" && !token) ? t("invalidVerificationLink") : "";
  const completedTokenAction = Boolean(notice && (mode === "reset" || mode === "verify"));
  const showForm = !tokenIssue && !completedTokenAction;

  return <div className="auth-page">
    <aside className="auth-visual" aria-label="Vivarqo">
      <div className="auth-brand">
        <span className="brand-mark"><Icon name="brand" size={23} /></span>
        <strong>Vivarqo</strong>
      </div>
      <div className="auth-visual-copy">
        <p>{locale === "it" ? "Meno fogli. Più controllo." : "Less paperwork. More control."}</p>
      </div>
      <div className="auth-orbit orbit-one" aria-hidden="true" />
      <div className="auth-orbit orbit-two" aria-hidden="true" />
    </aside>

    <main className="auth-form-side">
      <div className="auth-top">
        <div className="auth-brand auth-brand-compact">
          <span className="brand-mark"><Icon name="brand" size={21} /></span>
          <strong>Vivarqo</strong>
        </div>
        <button
          type="button"
          onClick={() => onLocaleChange?.(locale === "it" ? "en" : "it")}
          aria-label={locale === "it" ? "Switch to English" : "Passa all'italiano"}
        >
          {locale === "it" ? "Italiano" : "English"} · <b>{locale === "it" ? "Switch to English" : "Passa all'italiano"}</b>
        </button>
      </div>

      <section className="auth-card" aria-labelledby="auth-title">
        <h1 id="auth-title">{title}</h1>
        <p className="auth-subtitle">{subtitle}</p>

        {(error || notice) && <div className="auth-feedback" ref={feedbackRef} tabIndex={-1}>
          {error
            ? <Alert tone="danger">{error}</Alert>
            : <Alert tone={noticeTone}>{notice}</Alert>}
          {!error && notice && mode === "register" && requestedPlan && (
            <p className="auth-plan-next-step">
              {locale === "it"
                ? "Hai scelto " + requestedPlanLabel + ". " + premiumNextStep
                : "You selected " + requestedPlanLabel + ". " + premiumNextStep}
            </p>
          )}
        </div>}

        {tokenIssue && <div className="auth-feedback auth-token-issue">
          <Alert tone="danger">{tokenIssue}</Alert>
        </div>}

        {mode === "register" && requestedPlan && (
          <Alert tone="info">
            {locale === "it"
              ? "Hai scelto " + requestedPlanLabel + ". " + premiumNextStep
              : "You selected " + requestedPlanLabel + ". " + premiumNextStep}
          </Alert>
        )}

        {showForm && <form onSubmit={submit} className="form-stack">
          {mode === "register" && <Field label={t("displayName")}>
            <Input required autoComplete="name" maxLength={120} value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
          </Field>}

          {needsEmail && <Field label={t("email")}>
            <Input required type="email" autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
          </Field>}

          {needsPassword && <Field label={t("password")} hint={mode !== "login" ? t("passwordPolicy") : undefined}>
            <Input
              required
              type="password"
              minLength={mode === "login" ? 1 : 12}
              maxLength={128}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>}

          {mode === "register" && <label className="legal-acceptance">
            <input type="checkbox" checked={acceptedTerms} onChange={(event) => setAcceptedTerms(event.target.checked)} required />
            <span>{locale === "it"
              ? <>Dichiaro di aver letto e accetto i <a href="/legal/terms" target="_blank" rel="noreferrer">Termini e condizioni</a>. Ho preso visione dell’<a href="/legal/privacy" target="_blank" rel="noreferrer">Informativa privacy</a>.</>
              : <>I have read and accept the <a href="/legal/terms" target="_blank" rel="noreferrer">Terms and conditions</a>. I acknowledge the <a href="/legal/privacy" target="_blank" rel="noreferrer">Privacy notice</a>.</>}</span>
          </label>}

          <Button type="submit" size="lg" disabled={busy}>
            {busy ? t("loading")
              : mode === "login" ? t("signIn")
              : mode === "register" ? t("createAccount")
              : mode === "forgot" ? t("sendLink")
              : mode === "resend" ? t("resendVerification")
              : mode === "reset" ? t("resetPassword")
              : t("verifyEmail")}
            <Icon name="arrow" size={16} />
          </Button>
        </form>}

        <div className="auth-links">
          {mode === "login" && <div className="auth-link-stack">
            <button type="button" onClick={() => goToAuth("/forgot-password")}>{t("forgotPassword")}</button>
            <button type="button" onClick={() => goToAuth("/resend-verification")}>{t("resendVerification")}</button>
          </div>}
          {mode === "login" && <button type="button"
            onClick={() => goToAuth(requestedPlan ? "/register?plan=" + requestedPlan : "/register")}>
            {t("noAccount")} · {t("createAccount")}
          </button>}
          {mode === "register" && <button type="button"
            onClick={() => goToAuth(requestedPlan ? "/login?plan=" + requestedPlan : "/login")}>
            {t("haveAccount")}
          </button>}
          {mode !== "login" && mode !== "register" && <button type="button"
            onClick={() => goToAuth(mode === "verify" && requestedPlan ? "/login?plan=" + requestedPlan : "/login")}>
            {t("signIn")}
          </button>}
        </div>
      </section>

      <footer className="auth-legal">
        <span>Vivarqo · {new Date().getFullYear()}</span>
        <nav aria-label={locale === "it" ? "Informazioni e risorse" : "Information and resources"}>
          <a href="/help">{locale === "it" ? "Centro assistenza" : "Help centre"}</a>
          <a href="/help#contatti">{locale === "it" ? "Contatti" : "Contact"}</a>
          <a href="/legal/privacy">{locale === "it" ? "Privacy" : "Privacy"}</a>
          <a href="/legal/cookies">{locale === "it" ? "Cookie" : "Cookies"}</a>
          <a href="/legal/terms">{locale === "it" ? "Termini" : "Terms"}</a>
          <a href="/legal/accessibility">{locale === "it" ? "Accessibilità" : "Accessibility"}</a>
        </nav>
      </footer>
    </main>
  </div>;
}
