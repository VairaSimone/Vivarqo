import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import { api, ApiError, clearCsrfCache, setApiLocale, setUnauthorizedHandler } from "../lib/api";
import { invalidateAllResourceCache } from "../lib/resourceCache";
import { AppShell } from "../layouts/AppShell";
import { RouteErrorBoundary } from "../components/RouteErrorBoundary";
import { CookieConsentBanner } from "../components/CookieConsentBanner";
import { COOKIE_PREFERENCES_CHANGED_EVENT } from "../lib/cookieConsent";
import { syncUmamiPageview, trackUmamiEvent } from "../lib/analytics";
import { DialogHost } from "../components/GlobalDialogHost";
const AccountCategoriesPage = lazy(() => import("../features/AccountCategoriesPage").then((module) => ({ default: module.AccountCategoriesPage })));
const EcosystemsPage = lazy(() => import("../features/EcosystemsPage").then((module) => ({ default: module.EcosystemsPage })));
const CompanionCarePage = lazy(() => import("../features/CompanionCarePage").then((module) => ({ default: module.CompanionCarePage })));
const AuthPage = lazy(() => import("../features/AuthPage").then((module) => ({ default: module.AuthPage })));
const LandingPage = lazy(() => import("../features/LandingPage").then((module) => ({ default: module.LandingPage })));
const DashboardPage = lazy(() => import("../features/DashboardPage").then((module) => ({ default: module.DashboardPage })));
const AnimalsPage = lazy(() => import("../features/AnimalsPage").then((module) => ({ default: module.AnimalsPage })));
const ReptileSpacesPage = lazy(() => import("../features/animals/ReptileSpacesPage").then((module) => ({ default: module.ReptileSpacesPage })));
const CarePage = lazy(() => import("../features/CarePage").then((module) => ({ default: module.CarePage })));
const OperationsPage = lazy(() => import("../features/OperationsPage").then((module) => ({ default: module.OperationsPage })));
const ReproductionPage = lazy(() => import("../features/ReproductionPage").then((module) => ({ default: module.ReproductionPage })));
const GeneticsPage = lazy(() => import("../features/GeneticsPage").then((module) => ({ default: module.GeneticsPage })));
const InventoryDocumentsPage = lazy(() => import("../features/InventoryDocumentsPage").then((module) => ({ default: module.InventoryDocumentsPage })));
const QrTemplatesPage = lazy(() => import("../features/QrTemplatesPage").then((module) => ({ default: module.QrTemplatesPage })));
const FinancePage = lazy(() => import("../features/FinancePage").then((module) => ({ default: module.FinancePage })));
const SettingsPage = lazy(() => import("../features/SettingsPage").then((module) => ({ default: module.SettingsPage })));
const HelpCenterPage = lazy(() => import("../features/HelpCenterPage").then((module) => ({ default: module.HelpCenterPage })));
const DataTransferPage = lazy(() => import("../features/DataTransferPage").then((module) => ({ default: module.DataTransferPage })));
const PublicAnimalPage = lazy(() => import("../features/PublicAnimalPage").then((module) => ({ default: module.PublicAnimalPage })));
const CompanionReproductionPage = lazy(() => import("../features/CompanionReproductionPage").then((module) => ({ default: module.CompanionReproductionPage })));
const LegalPage = lazy(() => import("../features/LegalPage").then((module) => ({ default: module.LegalPage })));
const PrivacyRequestsAdminPage = lazy(() => import("../features/settings/PrivacyRequestsAdminPage").then((module) => ({ default: module.PrivacyRequestsAdminPage })));
const PlatformAdminPage = lazy(() => import("../features/PlatformAdminPage").then((module) => ({ default: module.PlatformAdminPage })));
const ConsumerWithdrawalsPanel = lazy(() => import("../features/settings/ConsumerWithdrawalsPanel").then((module) => ({ default: module.ConsumerWithdrawalsPanel })));
import type { DisplayPreferences, Locale, WeightUnit, TemperatureUnit, DateFormat } from "../lib/domain";
import { setDisplayPreferences as applyDisplayPreferences } from "../lib/domain";
import { translate } from "../lib/i18n";
import { applyPublicMetadata, localeFromPathname } from "../lib/public-metadata";
import { getString } from "../lib/domain";
import { normalizeThemePreference, type ThemePreference } from "../lib/theme-preference";
import { useResource } from "../hooks/useResource";
import { Alert, Button, Icon, LoadingState, NotFoundState } from "../components/ui";

const CURRENT_TERMS_VERSION = "2026-12-31-v1.2";

type User = { id: string; displayName: string; email: string; locale: Locale; timezone: string; emailVerifiedAt: string | null; isPlatformAdmin?: boolean; termsVersion?: string | null; requiredTermsVersion?: string | null };

function hasAcceptedCurrentTerms(user: User): boolean {
  return user.termsVersion === (user.requiredTermsVersion ?? CURRENT_TERMS_VERSION);
}
type AccountPreferences = { preferences: Record<string, unknown> };
const pendingBillingPlanKey = "vivarqo:pending-billing-plan";

function readPendingBillingPlan(fallback?: string | null): "monthly" | "annual" | null {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(pendingBillingPlanKey);
  } catch {
    // The verification link also carries the selected plan as a URL fallback.
  }
  const value = stored ?? fallback;
  return value === "monthly" || value === "annual" ? value : null;
}

function consumePendingBillingPlan(fallback?: string | null): "monthly" | "annual" | null {
  const selected = readPendingBillingPlan(fallback);
  try {
    window.localStorage.removeItem(pendingBillingPlanKey);
  } catch {
    // The URL fallback keeps the selected interval available when storage is disabled.
  }
  return selected;
}

function currentPath(): string {
  return window.location.pathname + window.location.search;
}
function routeOnly(path: string): string {
  const pathname = path.split(/[?#]/, 1)[0] || "/";
  const withoutLocale = pathname.replace(/^\/(?:it|en)(?=\/|$)/, "");
  const normalized = withoutLocale.length > 1 ? withoutLocale.replace(/\/$/, "") : withoutLocale;
  return normalized || "/";
}
function initialLocale(): Locale {
  const pathname = window.location.pathname;
  if (/^\/en(?:\/|$)/.test(pathname)) return "en";
  if (/^\/it(?:\/|$)/.test(pathname)) return "it";
  const queryLocale = new URLSearchParams(window.location.search).get("locale");
  if (queryLocale === "en" || queryLocale === "it") return queryLocale;
  return "it";
}
function isPublicPath(path: string): boolean {
  const route = routeOnly(path);
  return route.startsWith("/public/animals/") || ["/legal/privacy", "/legal/cookies", "/legal/terms", "/legal/accessibility"].includes(route);
}
function authMode(path: string): "login" | "register" | "forgot" | "reset" | "verify" | "resend" | null {
  const route = routeOnly(path);
  if (route === "/login") return "login";
  if (route === "/register") return "register";
  if (route === "/forgot-password") return "forgot";
  if (route === "/reset-password") return "reset";
  if (route === "/verify-email") return "verify";
  if (route === "/resend-verification") return "resend";
  return null;
}

export function App() {
  const [path, setPath] = useState(currentPath);
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsBusy, setTermsBusy] = useState(false);
  const [termsError, setTermsError] = useState("");
  const [online, setOnline] = useState(navigator.onLine);
  const [themePreference, setThemePreference] = useState<ThemePreference>("light");
  const [displayPreferences, setDisplayPreferencesState] = useState<DisplayPreferences>({
    weightUnit: "g", temperatureUnit: "c", dateFormat: "locale", compactTables: false, timezone: "Europe/Rome"
  });
  const t = (key: string) => translate(locale, key);
  const withCookieBanner = (content: ReactNode) => <>{content}<CookieConsentBanner locale={locale} /></>;
  const isPublic = isPublicPath(path);
  const authRoute = authMode(path);
  const timezone = user?.timezone || "Europe/Rome";
  const termsAcceptanceRequired = Boolean(user && !hasAcceptedCurrentTerms(user));
  const accountPrefs = useResource<AccountPreferences>(user && !termsAcceptanceRequired ? "/account/preferences" : null);
  const notifications = useResource<{ unreadCount: number }>(user && !termsAcceptanceRequired ? "/notifications?page=1&pageSize=1&unreadOnly=true" : null);

  const navigate = useCallback((nextPath: string) => {
    if (!nextPath.startsWith("/")) return;
    window.history.pushState({}, "", nextPath);
    setPath(currentPath());
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearCsrfCache();
      setUser(null);
      setDisplayPreferencesState({ weightUnit: "g", temperatureUnit: "c", dateFormat: "locale", compactTables: false, timezone: "Europe/Rome" });
      setAuthError("");
      navigate("/login");
    });
    return () => setUnauthorizedHandler(null);
  }, [navigate]);

  useEffect(() => {
    const handlePopState = () => setPath(currentPath());
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("popstate", handlePopState);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    setApiLocale(locale);
    applyPublicMetadata(locale, document, path, Boolean(user));
  }, [locale, path, user]);

  useEffect(() => {
    if (routeOnly(path) !== "/help") return;

    // The help page is indexable in both locales. Its URL language must win
    // over the signed-in profile preference so content and canonical stay aligned.
    const pathLocale = localeFromPathname(path);
    if (pathLocale) {
      if (locale !== pathLocale) setLocale(pathLocale);
      return;
    }

    const preferredLocale: Locale = user?.locale === "en" ? "en" : "it";
    if (preferredLocale === "en") {
      if (locale !== "en") setLocale("en");
      const queryIndex = path.indexOf("?");
      const query = queryIndex >= 0 ? path.slice(queryIndex) : "";
      navigate("/en/help/" + query);
    } else if (locale !== "it") {
      setLocale("it");
    }
  }, [path, user, locale, navigate]);

  useEffect(() => {
    const sync = () => syncUmamiPageview(path);
    sync();
    window.addEventListener(COOKIE_PREFERENCES_CHANGED_EVENT, sync);
    return () => window.removeEventListener(COOKIE_PREFERENCES_CHANGED_EVENT, sync);
  }, [path]);

  useEffect(() => {
    if (!authRoute || !user) return;
    let active = true;
    const fallbackPlan = new URLSearchParams(window.location.search).get("plan");
    api.get<{ user: User }>("/auth/me").then(async (result) => {
      if (!active) return;
      setUser(result.user);
      if (!hasAcceptedCurrentTerms(result.user)) return;
      const configuration = await api.get<{ categories: string[]; configuredAt: string | null }>("/onboarding/configuration");
      if (!active) return;
      const selectedPlan = readPendingBillingPlan(fallbackPlan);
      if (selectedPlan) {
        navigate(configuration.configuredAt ? "/billing?plan=" + selectedPlan : "/setup?plan=" + selectedPlan);
      } else {
        navigate(configuration.configuredAt ? "/today" : "/setup");
      }
    }).catch((reason: unknown) => {
      if (!active) return;
      if (reason instanceof ApiError && reason.status === 401) {
        clearCsrfCache();
        setUser(null);
      } else {
        setAuthError(reason instanceof ApiError ? reason.message : t("operationFailed"));
        const selectedPlan = readPendingBillingPlan(fallbackPlan);
        navigate(selectedPlan ? "/setup?plan=" + selectedPlan : "/setup");
      }
    });
    return () => { active = false; };
  }, [authRoute, user, navigate]);

  useEffect(() => {
    if (isPublic) {
      setAuthReady(true);
      return;
    }
    let active = true;
    setAuthReady(false);
    api.get<{ user: User }>("/auth/me").then(async (result) => {
      if (!active) return;
      setUser(result.user);
      setLocale(result.user.locale === "en" ? "en" : "it");
      setAuthError("");
      setTermsError("");
      if (!hasAcceptedCurrentTerms(result.user)) return;
      try {
        const configuration = await api.get<{ categories: string[]; configuredAt: string | null }>("/onboarding/configuration");
        if (!active) return;
        if (!configuration.configuredAt && window.location.pathname !== "/setup") navigate("/setup");
        else if (configuration.configuredAt && window.location.pathname === "/setup") navigate("/today");
      } catch (reason) {
        if (!active) return;
        setAuthError(reason instanceof ApiError ? reason.message : t("operationFailed"));
        navigate("/setup");
      }
    }).catch((reason: unknown) => {
      if (!active) return;
      setUser(null);
      if (reason instanceof ApiError && reason.status !== 401) setAuthError(reason.message);
    }).finally(() => {
      if (active) setAuthReady(true);
    });
    return () => { active = false; };
  }, [isPublic, navigate]);

  async function acceptUpdatedTerms() {
    if (!user || !termsAccepted || termsBusy) return;
    setTermsBusy(true);
    setTermsError("");
    try {
      await api.post("/account/terms-acceptance", {
        accepted: true,
        termsVersion: user.requiredTermsVersion ?? CURRENT_TERMS_VERSION,
      });
      const result = await api.get<{ user: User }>("/auth/me");
      setUser(result.user);
      setTermsAccepted(false);
      const configuration = await api.get<{ categories: string[]; configuredAt: string | null }>("/onboarding/configuration");
      const selectedPlan = consumePendingBillingPlan(new URLSearchParams(window.location.search).get("plan"));
      if (selectedPlan) {
        navigate(configuration.configuredAt ? "/billing?plan=" + selectedPlan : "/setup?plan=" + selectedPlan);
      } else {
        navigate(configuration.configuredAt ? "/today" : "/setup");
      }
    } catch (reason) {
      setTermsError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally {
      setTermsBusy(false);
    }
  }

  useEffect(() => {
    const value = accountPrefs.data?.preferences ?? {};
    const weight = getString(value, "weightUnit", "g");
    const temperature = getString(value, "temperatureUnit", "c");
    const date = getString(value, "dateFormat", "locale");
    setDisplayPreferencesState({
      weightUnit: (["g", "kg", "oz", "lb"].includes(weight) ? weight : "g") as WeightUnit,
      temperatureUnit: (["c", "f"].includes(temperature) ? temperature : "c") as TemperatureUnit,
      dateFormat: (["locale", "dd/MM/yyyy", "yyyy-MM-dd"].includes(date) ? date : "locale") as DateFormat,
      compactTables: Boolean(value.compactTables),
      timezone
    });
    const storedTheme = getString(value, "theme", "light");
    setThemePreference(normalizeThemePreference(storedTheme));
  }, [accountPrefs.data, timezone]);

  useEffect(() => {
    applyDisplayPreferences(displayPreferences);
    document.documentElement.dataset.compactTables = String(displayPreferences.compactTables);
  }, [displayPreferences]);

  useEffect(() => {
    document.documentElement.dataset.theme = themePreference;
  }, [themePreference]);

  async function changeLocale(nextLocale: Locale, options: { persist?: boolean } = {}) {
    setLocale(nextLocale);
    setApiLocale(nextLocale);
    if (!user || options.persist === false) return;
    try {
      const result = await api.patch<{ user?: User }>("/account", { locale: nextLocale });
      if (result.user) setUser((current) => current ? { ...current, ...result.user } : current);
      else {
        const latest = await api.get<{ user: User }>("/auth/me");
        setUser(latest.user);
      }
    } catch (reason) {
      setAuthError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    }
  }

  async function signOut() {
    try { await api.post("/auth/logout"); }
    catch { /* The local session view is cleared when the server session has already expired. */ }
    clearCsrfCache();
    invalidateAllResourceCache();
    setUser(null);
    setDisplayPreferencesState({ weightUnit: "g", temperatureUnit: "c", dateFormat: "locale", compactTables: false, timezone: "Europe/Rome" });
    navigate("/login");
  }

  function navigateAfterSetup() {
    const selectedPlan = consumePendingBillingPlan(new URLSearchParams(window.location.search).get("plan"));
    navigate(selectedPlan ? "/billing?plan=" + selectedPlan : "/today");
  }

  async function loginSuccess() {
    setAuthError("");
    try {
      const result = await api.get<{ user: User }>("/auth/me");
      setUser(result.user);
      setLocale(result.user.locale === "en" ? "en" : "it");
      if (!hasAcceptedCurrentTerms(result.user)) {
        setTermsAccepted(false);
        setTermsError("");
        return;
      }
      const selectedPlan = consumePendingBillingPlan(new URLSearchParams(window.location.search).get("plan"));
      const configuration = await api.get<{ categories: string[]; configuredAt: string | null }>("/onboarding/configuration");
      if (!configuration.configuredAt) {
        navigate(selectedPlan ? "/setup?plan=" + selectedPlan : "/setup");
        return;
      }
      const inviteToken = new URLSearchParams(window.location.hash.slice(1)).get("invite");
      const preferenceResult = await api.get<AccountPreferences>("/account/preferences").catch(() => null);
      if (inviteToken && routeOnly(window.location.pathname) === "/settings/collaborators") {
        navigate("/settings/collaborators#invite=" + encodeURIComponent(inviteToken));
        return;
      }
      if (selectedPlan) {
        navigate("/billing?plan=" + selectedPlan);
        return;
      }
      const landing = getString(preferenceResult?.preferences, "defaultLandingPage", "today");
      navigate(landing === "animals" || landing === "calendar" ? "/" + landing : "/today");
    } catch (reason) {
      setAuthError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    }
  }

  if (user && termsAcceptanceRequired && routeOnly(path) === "/withdrawal") {
    return withCookieBanner(
      <div className="app-boot terms-reacceptance-page">
        <section className="terms-reacceptance-card" aria-labelledby="withdrawal-before-terms-title">
          <h1 id="withdrawal-before-terms-title">{locale === "it" ? "Diritto di recesso" : "Right of withdrawal"}</h1>
          <p>{locale === "it"
            ? "Puoi esercitare i diritti relativi a un contratto già concluso anche prima di accettare i Termini aggiornati."
            : "You can exercise rights relating to an existing contract even before accepting the updated Terms."}</p>
          <Suspense fallback={<div role="status"><LoadingState /></div>}>
            <ConsumerWithdrawalsPanel locale={locale} />
          </Suspense>
          <div className="inline-actions">
            <Button variant="secondary" onClick={() => navigate("/terms-reacceptance")}>
              {locale === "it" ? "Torna ai Termini aggiornati" : "Back to updated Terms"}
            </Button>
          </div>
        </section>
      </div>
    );
  }

  if (user && termsAcceptanceRequired) {
    return withCookieBanner(
      <div className="app-boot terms-reacceptance-page">
        <section className="auth-card terms-reacceptance-card" aria-labelledby="terms-reacceptance-title">
          <span className="brand-mark" aria-hidden="true"><Icon name="leaf" /></span>
          <p className="eyebrow">VIVARQO · DOCUMENTAZIONE LEGALE</p>
          <h1 id="terms-reacceptance-title">{locale === "it" ? "Termini e condizioni aggiornati" : "Updated Terms and Conditions"}</h1>
          <p>{locale === "it"
            ? "Per continuare a utilizzare Vivarqo devi leggere e accettare la versione 1.2 dei Termini e condizioni. Le funzioni dell'account resteranno bloccate fino alla registrazione della nuova accettazione."
            : "To continue using Vivarqo, you must read and accept version 1.2 of the Terms and Conditions. Account features remain blocked until your renewed acceptance is recorded."}</p>
          <p><a href="/legal/terms" target="_blank" rel="noreferrer">{locale === "it" ? "Leggi i Termini e condizioni" : "Read the Terms and Conditions"}</a></p>
          <p>
            <button type="button" className="text-link" onClick={() => navigate("/withdrawal")}>
              {locale === "it" ? "Devi esercitare il recesso da un contratto già concluso?" : "Need to withdraw from an existing contract?"}
            </button>
          </p>
          <label className="legal-acceptance">
            <input type="checkbox" checked={termsAccepted} onChange={(event) => setTermsAccepted(event.target.checked)} />
            <span>{locale === "it"
              ? "Dichiaro di aver letto e accetto i Termini e condizioni aggiornati."
              : "I confirm that I have read and accept the updated Terms and Conditions."}</span>
          </label>
          {termsError && <Alert tone="danger">{termsError}</Alert>}
          <div className="inline-actions">
            <Button onClick={() => void acceptUpdatedTerms()} disabled={!termsAccepted || termsBusy}>
              {termsBusy
                ? (locale === "it" ? "Registrazione in corso…" : "Recording acceptance…")
                : (locale === "it" ? "Accetta e continua" : "Accept and continue")}
            </Button>
            <Button variant="secondary" onClick={() => void signOut()} disabled={termsBusy}>
              {locale === "it" ? "Esci" : "Sign out"}
            </Button>
          </div>
        </section>
      </div>
    );
  }

  if (isPublic) {
    const route = routeOnly(path);
    if (route.startsWith("/legal/")) return withCookieBanner(<Suspense fallback={<div className="app-boot" role="status"><LoadingState /></div>}><LegalPage path={route} locale={locale} navigate={navigate} /></Suspense>);
    if (route === "/help") return withCookieBanner(<Suspense fallback={<div className="app-boot" role="status"><LoadingState /></div>}><HelpCenterPage locale={locale} navigate={navigate} publicMode /></Suspense>);
    const slug = route.split("/").filter(Boolean).at(-1) ?? "";
    return withCookieBanner(<Suspense fallback={<div className="app-boot" role="status"><LoadingState /></div>}><PublicAnimalPage slug={slug} locale={locale} /></Suspense>);
  }

  if (authRoute && !user) {
    return withCookieBanner(<Suspense fallback={<div className="app-boot" role="status"><LoadingState /></div>}><AuthPage mode={authRoute} locale={locale} onSuccess={() => void loginSuccess()} navigate={navigate} onLocaleChange={setLocale} /></Suspense>);
  }

  if (!authReady) return <div className="app-boot"><span className="brand-mark"><Icon name="leaf" /></span><LoadingState /></div>;

  if (routeOnly(path) === "/help") {
    return withCookieBanner(<Suspense fallback={<div className="app-boot" role="status"><LoadingState /></div>}>
      <HelpCenterPage locale={locale} navigate={navigate} publicMode={!user} />
    </Suspense>);
  }

  if (!user && routeOnly(path) === "/") {
    return withCookieBanner(<Suspense fallback={<div className="app-boot" role="status"><LoadingState /></div>}>
      <LandingPage
        locale={locale}
        onNavigate={(target) => {
          if (target.startsWith("/register")) {
            const requested = new URLSearchParams(target.split("?")[1] ?? "").get("plan");
            const plan = requested === "monthly" || requested === "annual" ? requested : "free";
            trackUmamiEvent("signup_cta_clicked", { plan });
          }
          const [targetPath, targetQuery = ""] = target.split("?");
          const params = new URLSearchParams(targetQuery);
          if (locale === "en") params.set("locale", "en");
          else params.delete("locale");
          const query = params.toString();
          navigate(query ? targetPath + "?" + query : targetPath);
        }}
        onLocaleChange={(nextLocale) => {
          setLocale(nextLocale);
          navigate(nextLocale === "en" ? "/en/" : "/");
        }}
      />
    </Suspense>);
  }

  if (!user && ["/setup", "/settings/categories", "/settings/collaborators"].includes(routeOnly(path))) {
    return withCookieBanner(<Suspense fallback={<div className="app-boot" role="status"><LoadingState /></div>}><AuthPage mode="login" locale={locale} onSuccess={() => void loginSuccess()} navigate={navigate} onLocaleChange={setLocale} /></Suspense>);
  }

  if (!user) {
    return withCookieBanner(<div className="auth-fallback"><Alert tone="danger">{authError || t("networkOffline")}</Alert><div className="inline-actions"><Button onClick={() => navigate("/login")}>{t("signIn")}</Button><Button variant="secondary" onClick={() => window.location.reload()}>{t("retry")}</Button></div></div>);
  }

  const route = routeOnly(path);
  const matches = (base: string) => route === base || route.startsWith(base + "/");
  if (route === "/setup") {
    return withCookieBanner(<Suspense fallback={<div className="app-boot" role="status"><LoadingState /></div>}>
      <AccountCategoriesPage locale={locale} mode="setup" onComplete={navigateAfterSetup} />
    </Suspense>);
  }
  let page;
  if (route === "/today" || route === "/") page = <DashboardPage locale={locale} timezone={timezone} navigate={navigate} />;
  else if (matches("/spaces")) page = <ReptileSpacesPage locale={locale} navigate={navigate} />;
  else if (matches("/animals")) page = <AnimalsPage locale={locale} path={path} navigate={navigate} />;
  else if (matches("/aquariums") || matches("/aviaries")) page = <EcosystemsPage locale={locale} path={path} navigate={navigate} />;
  else if (matches("/companion-care")) page = <CompanionCarePage locale={locale} path={path} navigate={navigate} />;
  else if (matches("/companion-reproduction")) page = <CompanionReproductionPage locale={locale} />;
  else if (matches("/feeding")) page = <CarePage locale={locale} path={path} timezone={timezone} />;
  else if (matches("/tasks") || matches("/calendar")) page = <OperationsPage locale={locale} path={path} timezone={timezone} navigate={navigate} />;
  else if (matches("/reproduction") || matches("/reproduction-cycles") || matches("/clutches")) page = <ReproductionPage locale={locale} path={path} navigate={navigate} />;
  else if (matches("/genetics")) page = <GeneticsPage locale={locale} navigate={navigate} />;
  else if (matches("/inventory") || matches("/documents")) page = <InventoryDocumentsPage locale={locale} path={path} navigate={navigate} />;
  else if (matches("/finance")) page = <FinancePage locale={locale} path={path} />;
  else if (matches("/qr-templates")) page = <QrTemplatesPage locale={locale} path={path} navigate={navigate} />;
  else if (matches("/help")) page = <HelpCenterPage locale={locale} navigate={navigate} />;
  else if (matches("/imports")) page = <DataTransferPage locale={locale} mode="import" />;
  else if (matches("/exports")) page = <DataTransferPage locale={locale} mode="export" account={{ displayName: user.displayName, email: user.email }} />;
  else if (matches("/admin/users") && user.isPlatformAdmin) page = <PlatformAdminPage locale={locale} />;
  else if (matches("/admin/privacy-requests")) page = <PrivacyRequestsAdminPage locale={locale} navigate={navigate} />;
  else if (matches("/settings/categories")) page = <AccountCategoriesPage locale={locale} mode="settings" onComplete={() => navigate("/settings")} />;
  else if (matches("/notifications") || matches("/settings") || matches("/billing")) page = <SettingsPage locale={locale} path={path} user={user} onLocaleChange={changeLocale} onUserUpdated={(nextUser) => setUser((current) => current ? { ...current, ...nextUser } : current)} onThemeChange={setThemePreference}
      onDisplayPreferencesChange={(next) => setDisplayPreferencesState((current) => ({ ...current, ...next, timezone: next.timezone ?? timezone }))}
      navigate={navigate} />;
  else page = <NotFoundState locale={locale} requestedPath={route} onNavigate={navigate} />;

  return withCookieBanner(<>
    <AppShell path={path} user={user} locale={locale} onNavigate={navigate} onLocaleChange={changeLocale} onSignOut={() => void signOut()} unreadCount={notifications.data?.unreadCount ?? 0}>
    {!online && <div className="offline-banner" role="status"><Icon name="alert" size={15} /><span><strong>{t("networkOffline")}</strong><small>{t("offlineAppShellOnly")}</small></span></div>}
    {authError && <div className="global-alert"><Alert tone="danger">{authError}</Alert><button onClick={() => setAuthError("")}>{t("close")}</button></div>}
    <RouteErrorBoundary key={route} locale={locale}><Suspense fallback={<div className="app-boot" role="status"><LoadingState /></div>}>{page}</Suspense></RouteErrorBoundary>
    </AppShell>
    <DialogHost />
  </>);
}
