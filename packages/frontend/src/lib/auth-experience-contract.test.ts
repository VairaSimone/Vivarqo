import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readGlobalStyles } from "./readGlobalStyles";

const read = (path: string) => path === "src/styles.css" ? readGlobalStyles() : readFileSync(resolve(process.cwd(), path), "utf8");

describe("authentication experience contract", () => {
  const auth = read("src/features/AuthPage.tsx");
  const styles = read("src/styles.css");
  const i18n = read("src/lib/i18n.ts");
  const landing = read("src/features/LandingPage.tsx");
  const app = read("src/app/App.tsx");
  const billing = read("src/features/settings/BillingPage.tsx");
  const help = read("src/features/HelpCenterPage.tsx");
  const legal = read("src/features/LegalPage.tsx");

  it("keeps all six auth routes in one stateful flow and preserves the email", () => {
    for (const mode of ["login", "register", "forgot", "reset", "verify", "resend"]) {
      expect(auth).toContain('"' + mode + '"');
    }
    expect(auth).toContain('const [email, setEmail] = useState("");');
    expect(auth).toContain("navigate(path)");
    expect(auth).toContain('setPassword("");');
    expect(auth).toContain('autoComplete="email"');
  });

  it("distinguishes invalid credentials from an unverified email without leaking recovery eligibility", () => {
    expect(auth).toContain('reason.code === "INVALID_CREDENTIALS"');
    expect(auth).toContain('reason.code === "EMAIL_NOT_VERIFIED"');
    expect(auth).toContain('setNotice(t("genericEmailNotice"))');
    expect(i18n).toContain('invalidCredentials: "Email o password non corretti."');
    expect(i18n).toContain('emailNotVerifiedLogin:');
  });

  it("keeps successful reset and verification feedback visible and moves focus to the status", () => {
    expect(auth).toContain('setNotice(t("passwordReset"))');
    expect(auth).toContain('setNotice(t("emailVerified"))');
    expect(auth).toContain("feedbackRef.current?.focus()");
    expect(auth).not.toContain('navigate("/login")');
  });

  it("places the operation title and compact brand before a single responsive form surface", () => {
    expect(auth).toContain('<h1 id="auth-title">{title}</h1>');
    expect(auth).toContain('className="auth-brand auth-brand-compact"');
    expect(auth).toContain('className="auth-card"');
    expect(styles).toContain("grid-template-columns: minmax(0, 1fr) minmax(520px, 1fr)");
    expect(styles).toContain(".auth-brand-compact { display: none; }");
    expect(styles).toContain(".auth-visual {\n    display: none;");
  });

  it("keeps mobile controls and legal links usable without sticky overlays", () => {
    expect(styles).toContain("min-height: 48px");
    expect(styles).toContain("flex-wrap: wrap");
    expect(styles).toContain("padding: 20px 16px max(20px, env(safe-area-inset-bottom))");
    expect(styles).toContain("text-decoration: underline");
    expect(styles).not.toContain(".auth-card { position: sticky");
  });

  it("preserves the selected Premium interval from the landing page through account setup", () => {
    expect(landing).toContain("/register?plan=monthly");
    expect(landing).toContain("/register?plan=annual");
    expect(auth).toContain("premiumBillingInterval: requestedPlan");
    expect(auth).toContain("vivarqo:pending-billing-plan");
    expect(app).toContain('navigate("/billing?plan=" + selectedPlan)');
    expect(app).toContain('navigate(selectedPlan ? "/setup?plan=" + selectedPlan : "/setup")');
    expect(billing).toContain("requestedCheckoutPlan");
    expect(billing).toContain('setPendingAction({ type: "checkout", plan: requestedCheckoutPlan })');
  });

  it("uses the backend-required Terms version so a stale frontend still shows the acceptance gate", () => {
    const authRoutes = read("../../backend/api/src/modules/auth/auth.routes.ts");
    expect(authRoutes).toContain("requiredTermsVersion: CURRENT_TERMS_VERSION");
    expect(app).toContain("requiredTermsVersion?: string | null");
    expect(app).toContain("function hasAcceptedCurrentTerms(user: User): boolean");
    expect(app).toContain("user.requiredTermsVersion ?? CURRENT_TERMS_VERSION");
    expect(app).toContain("!hasAcceptedCurrentTerms(result.user)");
  });

  it("keeps the help centre reachable for visitors and signed-in users", () => {
    expect(landing).toContain('href={english ? "/en/help/" : "/help/"}');
    expect(app).toContain('routeOnly(path) === "/help"');
    expect(app).toContain("publicMode={!user}");
    expect(app).toContain("The help page is indexable in both locales.");
    expect(app).toContain('navigate("/en/help/" + query)');
    expect(help).toContain("publicMode = false");
    expect(help).toContain('api.post("/feedback/public"');
    expect(help).toContain('api.post("/feedback", payload)');
    expect(help).toContain('navigate(publicMode ? "/register?plan=free" : item.path)');
  });

  it("keeps cross-document and app-entry links localized in legal pages", () => {
    expect(legal).toContain('href={(it ? "" : "/en") + document.path + "/"}');
    expect(legal).toContain('<a className="btn btn-secondary btn-sm" href={it ? "/login" : "/en/login"}>');
  });
});
