import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("support and legal publication readiness", () => {
  const help = read("src/features/HelpCenterPage.tsx");
  const feedback = read("../../backend/api/src/modules/feedback/feedback.routes.ts");
  const legal = read("src/features/LegalPage.tsx");
  const landing = read("src/features/LandingPage.tsx");

  it("does not show an obsolete draft warning next to the official billing terms", () => {
    const billingPage = read("src/features/settings/BillingPage.tsx");
    const translations = read("src/lib/i18n.ts");

    expect(billingPage).not.toContain("billingTermsDraftNotice");
    expect(translations).not.toContain("billingTermsDraftNotice");
  });

  it("offers a public support form without requiring an account", () => {
    expect(help).toContain('api.get<{ enabled: boolean }>("/feedback/status")');
    expect(help).toContain('api.post("/feedback/public"');
    expect(help).toContain('id="contatti" className="help-v2-feedback"');
    expect(help).toContain("feedbackName");
    expect(help).toContain("feedbackEmail");
    expect(help).not.toContain("VITE_SUPPORT_EMAIL");
    expect(help).not.toContain('href={"mailto:" + supportEmail}');
  });

  it("validates public requests, limits abuse and allows the team to reply by email", () => {
    expect(feedback).toContain('router.post("/public", persistentRateLimit(3, "public-feedback-submit")');
    expect(feedback).toContain("publicFeedbackSchema");
    expect(feedback).toContain("replyTo: input.email");
  });

  it("publishes the configured privacy contact in the legal notice and privacy center", () => {
    const privacyPage = read("src/features/settings/PrivacyCenterPage.tsx");
    const privacyContact = read("src/components/PrivacyContact.tsx");
    const privacyRoute = read("../../backend/api/src/modules/account/privacy-requests.routes.ts");
    const environment = read("../../backend/api/src/config/env.ts");
    const productionEnvironment = read("../../.env.production.example");

    expect(privacyPage).toContain("<PrivacyContact locale={locale} />");
    expect(legal).toContain("<PrivacyContact locale={locale} />");
    expect(legal).not.toContain("[EMAIL PRIVACY]");
    expect(legal).not.toContain("[PRIVACY EMAIL TO COMPLETE]");
    expect(privacyContact).toContain('api.get<{ email: string | null }>("/privacy-requests/contact")');
    expect(privacyRoute).toContain('router.get("/contact"');
    expect(environment).toContain("PRIVACY_CONTACT_EMAIL");
    expect(productionEnvironment).toContain("PRIVACY_CONTACT_EMAIL=simonevairavs@gmail.com");
  });

  it("provides an authenticated privacy request form and account-scoped status tracking", () => {
    const privacyPage = read("src/features/settings/PrivacyCenterPage.tsx");
    const privacyRoute = read("../../backend/api/src/modules/account/privacy-requests.routes.ts");
    expect(privacyPage).toContain('api.post<{ request: PrivacyRequestDto }>("/privacy-requests"');
    expect(privacyPage).toContain('api.get<{ requests: PrivacyRequestDto[] }>("/privacy-requests")');
    expect(privacyPage).toContain("privacyRequests.map");
    expect(privacyPage).not.toContain("Canale formale non ancora configurato");
    expect(privacyRoute).toContain("requireSession");
    expect(privacyRoute).toContain("where: { userId: auth.userId }");
    expect(privacyRoute).toContain('persistentRateLimit(5, "privacy-request-submit")');
  });


  it("provides an allowlisted privacy backoffice with assignment, status history and requester-visible replies", () => {
    const privacyPage = read("src/features/settings/PrivacyCenterPage.tsx");
    const privacyAdminPage = read("src/features/settings/PrivacyRequestsAdminPage.tsx");
    const privacyRoute = read("../../backend/api/src/modules/account/privacy-requests.routes.ts");
    const environment = read("../../backend/api/src/config/env.ts");
    const migration = read("../../backend/prisma/migrations/20261207200000_privacy_request_workflow/migration.sql");

    expect(privacyPage).toContain('api.get<{ isPrivacyAdmin: boolean }>("/privacy-requests/admin/access")');
    expect(privacyPage).toContain('navigate("/admin/privacy-requests")');
    expect(privacyPage).toContain("privacy-request-public-history");
    expect(privacyAdminPage).toContain('"/privacy-requests/admin?status="');
    expect(privacyAdminPage).toContain('"/privacy-requests/admin/"');
    expect(privacyAdminPage).toContain("internalNote");
    expect(privacyAdminPage).toContain("Prendi in carico");
    expect(privacyRoute).toContain('router.get("/admin/access", requireSession');
    expect(privacyRoute).toContain('router.get("/admin", requireSession, requirePrivacyAdmin');
    expect(privacyRoute).toContain('router.patch("/admin/:id", requireSession, requirePrivacyAdmin');
    expect(privacyRoute).toContain("adminEmails.has(auth.email.toLowerCase())");
    expect(privacyRoute).toContain("PRIVACY_REQUEST_ASSIGNMENT_REQUIRED");
    expect(privacyRoute).toContain('eventType: "public_response"');
    expect(privacyRoute).toContain('eventType: "internal_note"');
    expect(environment).toContain("PRIVACY_ADMIN_EMAILS");
    expect(migration).toContain('CREATE TABLE "privacy_request_events"');
    expect(migration).toContain('"assigned_to_user_id"');
  });

  it("shows all four animal categories with clearly distinguished real captures and interface previews", () => {
    const gallery = read("src/features/LandingPage.tsx");
    const screenshotCaptureE2E = read("e2e/domain-management.spec.mjs");
    const previews = [
      "gestione-animali.svg",
      "acquari.svg",
      "voliere.svg",
      "cani-gatti.svg",
      "genetica.svg",
    ];

    for (const asset of previews) {
      expect(gallery).toContain("/product/" + asset);
      expect(read("public/product/" + asset)).toContain("ANTEPRIMA INTERFACCIA");
    }
    expect(gallery).toContain("preview: true");
    expect(gallery).toContain("non screenshot di produzione");
    expect(screenshotCaptureE2E).toContain('captureProductScreenshot(page, "gestione-animali.jpg")');
    expect(screenshotCaptureE2E).toContain('captureProductScreenshot(page, "acquari.jpg")');
    expect(screenshotCaptureE2E).toContain('captureProductScreenshot(page, "voliere.jpg")');
    expect(screenshotCaptureE2E).toContain('captureProductScreenshot(page, "cani-gatti.jpg")');
    expect(screenshotCaptureE2E).toContain('captureProductScreenshot(page, "genetica.jpg")');
  });

  it("explains CSV/XLSX import coverage and the ZIP-only media migration on the landing page", () => {
    expect(landing).toContain("specialist aquarium registers, aviaries and bird records");
    expect(landing).toContain("dedicated dog and cat clinical and reproductive registers");
    expect(landing).toContain("including litters and individual puppies");
    expect(landing).toContain("maps columns, validates rows and lets you review the result before confirming");
    expect(landing).toContain("Related animals, aquariums and aviaries must already exist in the same account");
    expect(landing).toContain("Imports create new records rather than updating existing ones");
    expect(landing).toContain("photos, binary documents and full-workspace migration are handled through a Vivarqo ZIP backup");
    expect(landing).toContain("Vivarqo detects common column headers automatically; unmatched columns can be mapped manually");
    expect(landing).toContain("each register is imported separately with its own preview and confirmation");
    expect(landing).not.toContain("Aquarium-specific registers are not included");
    expect(landing).not.toContain("dog- and cat-specific clinical and reproductive records are not included");
  });


  it("publishes the privacy notice as a final document with controller identity and IONOS hosting", () => {
    const privacyNotice = read("../../docs/legal/PRIVACY-NOTICE-IT.md");
    expect(legal).toContain('privacy: "1.1"');
    expect(legal).toContain("Simone Vaira");
    expect(legal).toContain("13308020018");
    expect(legal).toContain("simonevaira@postecertifica.it");
    expect(legal).toContain("IONOS SE");
    expect(legal).not.toContain("legal-draft-notice");
    expect(legal).not.toContain("In revisione · non efficace");
    expect(privacyNotice).toContain("**Versione:** 1.1");
    expect(privacyNotice).not.toContain("bozza");
    expect(privacyNotice).toContain("IONOS SE");
    expect(privacyNotice).toContain("Stripe Checkout");
    expect(privacyNotice).toContain("Brevo");
    expect(privacyNotice).toContain("365 giorni");
    expect(privacyNotice).toContain("PaymentIntent");
    expect(privacyNotice).toContain("acquisti una tantum");
  });


  it("publishes final Terms in Italian and English and records their current acceptance version", () => {
    const termsIt = read("../../docs/legal/TERMS-AND-CONDITIONS-IT.md");
    const termsEn = read("../../docs/legal/TERMS-AND-CONDITIONS-EN.md");
    const authPage = read("src/features/AuthPage.tsx");
    const authSchema = read("../../backend/api/src/modules/auth/auth.schemas.ts");
    const termsReacceptanceApp = read("src/app/App.tsx");
    const termsSection = legal.split("    terms: [")[1]?.split("    accessibility: [")[0] ?? "";

    expect(legal).toContain('terms: "1.2"');
    expect(legal).not.toContain("legal-draft-notice");
    expect(termsSection).not.toMatch(/bozza|draft|review|in revisione|non efficace|under review/i);
    expect(termsIt).toContain("**Versione:** 1.2");
    expect(termsIt).toContain("Simone Vaira");
    expect(termsIt).toContain("13308020018");
    expect(termsIt).toContain("4,99 €/mese");
    expect(termsIt).toContain("49,99 €/anno");
    expect(termsIt).toContain("diritto di recesso");
    expect(termsIt).toContain("Allevatore, Botanica, Terra e Specimen costano 1,99 € ciascuno");
    expect(termsIt).toContain("Notturno costa 2,49 €");
    expect(termsIt).toContain("Fiera / Expo costa 4,99 €");
    expect(termsIt).toContain("pagamento una tantum");
    expect(termsIt).toContain("consenso all'avvio immediato");
    expect(termsIt).toContain("Conferma recesso");
    expect(termsEn).toContain("Breeder, Botanical, Terracotta and Specimen cost €1.99 each");
    expect(termsEn).toContain("Nocturne costs €2.49");
    expect(termsEn).toContain("Fair / Expo costs €4.99");
    expect(termsIt).not.toMatch(/bozza|draft|review|in revisione|non efficace/i);
    expect(termsEn).toContain("**Version:** 1.2");
    expect(termsEn).toContain("Simone Vaira");
    expect(termsEn).toContain("right of withdrawal");
    expect(termsEn).not.toMatch(/draft|review|under review|not effective/i);
    expect(termsReacceptanceApp).toContain("versione 1.2 dei Termini e condizioni");
    expect(termsReacceptanceApp).toContain("accept version 1.2 of the Terms and Conditions");
    expect(authPage).toContain('termsVersion: "2026-12-31-v1.2"');
    expect(authSchema).toContain("termsVersion: z.literal(CURRENT_TERMS_VERSION)");
    expect(authSchema).toContain('CURRENT_TERMS_VERSION = "2026-12-31-v1.2"');
  });

  it("publishes all public legal documents without draft banners or review states", () => {
    const cookieNoticeIt = read("../../docs/legal/COOKIE-NOTICE-IT.md");
    const cookieNoticeEn = read("../../docs/legal/COOKIE-NOTICE-EN.md");
    const consent = read("src/lib/cookieConsent.ts");

    const accessibilityIt = read("../../docs/legal/ACCESSIBILITY-STATEMENT-IT.md");
    const accessibilityEn = read("../../docs/legal/ACCESSIBILITY-STATEMENT-EN.md");
    const legalCss = read("src/styles/10-legal-and-public-pages.css");
    const accessibilitySection = legal.split("    accessibility: [")[1]?.split("  };")[0] ?? "";

    expect(legal).not.toContain("legal-draft-notice");
    expect(legalCss).not.toContain("legal-draft-notice");
    expect(legal).not.toContain("const draftNotice");
    expect(legal).not.toContain("In revisione · non efficace");
    expect(legal).not.toContain("Under review · not effective");
    expect(accessibilitySection).not.toMatch(/bozza|draft|review|in revisione|non efficace|under review/i);
    expect(legal).toContain('privacy: "1.1"');
    expect(legal).toContain('terms: "1.2"');
    expect(legal).toContain('accessibility: "1.0"');
    expect(legal).toContain('cookies: "1.2"');
    expect(legal).toContain("Dichiarazione del gestore sulle caratteristiche di accessibilità");

    expect(accessibilityIt).toContain("# Dichiarazione di accessibilità — Vivarqo");
    expect(accessibilityIt).toContain("**Versione:** 1.0");
    expect(accessibilityIt).toContain("Simone Vaira");
    expect(accessibilityIt).toContain("13308020018");
    expect(accessibilityIt).toContain("Playwright e axe");
    expect(accessibilityIt).toContain("simonevaira@postecertifica.it");
    expect(accessibilityIt).not.toMatch(/bozza|draft|review|in revisione|non efficace|under review/i);

    expect(accessibilityEn).toContain("# Accessibility Statement — Vivarqo");
    expect(accessibilityEn).toContain("**Version:** 1.0");
    expect(accessibilityEn).toContain("Simone Vaira");
    expect(accessibilityEn).toContain("Playwright and axe");
    expect(accessibilityEn).toContain("simonevaira@postecertifica.it");
    expect(accessibilityEn).not.toMatch(/draft|review|under review|not effective/i);

    expect(cookieNoticeIt).toContain("# Informativa sui cookie e tecnologie simili");
    expect(cookieNoticeIt).toContain("**Versione:** 1.2");
    expect(cookieNoticeIt).toContain("Umami");
    expect(cookieNoticeIt).toContain("revocare");
    expect(cookieNoticeIt).toContain("Non vengono inviati nome, email");
    expect(cookieNoticeIt).not.toContain("OPTIONAL_COOKIE_SERVICES");
    expect(cookieNoticeIt).not.toContain("__Host-vivarqo_session");
    expect(cookieNoticeIt).not.toContain("X-CSRF-Token");
    expect(cookieNoticeIt).not.toContain("repository");
    expect(cookieNoticeIt).not.toContain("service worker");

    expect(cookieNoticeEn).toContain("# Cookies and similar technologies notice");
    expect(cookieNoticeEn).toContain("**Version:** 1.2");
    expect(cookieNoticeEn).toContain("Umami");
    expect(cookieNoticeEn).toContain("does not automatically delete data already collected");
    expect(legal).toContain("365 giorni");
    expect(legal).not.toContain("non è impostata una cancellazione automatica");
    expect(cookieNoticeEn).not.toContain("OPTIONAL_COOKIE_SERVICES");
    expect(cookieNoticeEn).not.toContain("__Host-vivarqo_session");
    expect(cookieNoticeEn).not.toContain("X-CSRF-Token");
    expect(consent).toContain('COOKIE_POLICY_VERSION = "1.2"');
    expect(consent).toContain('id: "umami-analytics"');
    expect(consent).toContain("COOKIE_PREFERENCES_CHANGED_EVENT");
  });
});
