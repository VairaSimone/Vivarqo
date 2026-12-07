import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("support and legal publication readiness", () => {
  const help = read("src/features/HelpCenterPage.tsx");
  const feedback = read("../../backend/api/src/modules/feedback/feedback.routes.ts");
  const legal = read("src/features/LegalPage.tsx");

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

  it("keeps legal pages clearly marked as drafts while controller/provider details are incomplete", () => {
    expect(legal).toContain("Documento in bozza");
    expect(legal).toContain("Draft document");
    expect(legal).toContain("[RAGIONE SOCIALE / NOME E COGNOME]");
    expect(legal).toContain("[TO COMPLETE]");
  });
});
