import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("support and legal publication readiness", () => {
  const help = read("src/features/HelpCenterPage.tsx");
  const feedback = read("../../backend/api/src/modules/feedback/feedback.routes.ts");
  const legal = read("src/features/LegalPage.tsx");
  const landing = read("src/features/LandingPage.tsx");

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


  it("explains CSV/XLSX import coverage and the ZIP-only specialist-data migration on the landing page", () => {
    expect(landing).toContain("registri specialistici degli acquari");
    expect(landing).toContain("registri clinici e riproduttivi specifici di cani e gatti");
    expect(landing).toContain("backup ZIP completo creato da Vivarqo");
    expect(landing).toContain("Aquarium-specific registers");
    expect(landing).toContain("dog- and cat-specific clinical and reproductive records");
    expect(landing).toContain("complete ZIP backup created by Vivarqo");
    expect(landing).not.toContain('answer: "Sì. L\'importazione guidata supporta file CSV e XLSX');
    expect(landing).not.toContain('answer: "Yes. The guided import supports CSV and XLSX files.');
  });

  it("keeps legal pages clearly marked as drafts while controller/provider details are incomplete", () => {
    expect(legal).toContain("Documento in bozza");
    expect(legal).toContain("Draft document");
    expect(legal).toContain("[RAGIONE SOCIALE / NOME E COGNOME]");
    expect(legal).toContain("[TO COMPLETE]");
  });
});
