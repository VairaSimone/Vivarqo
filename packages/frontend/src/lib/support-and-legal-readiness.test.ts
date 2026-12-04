import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("support and legal publication readiness", () => {
  const help = read("src/features/HelpCenterPage.tsx");
  const legal = read("src/features/LegalPage.tsx");
  const env = read("../.env.example");

  it("shows a monitored support mailbox only when the build-time address is valid", () => {
    expect(help).toContain("VITE_SUPPORT_EMAIL");
    expect(help).toContain("const supportEmail =");
    expect(help).toContain('href={"mailto:" + supportEmail}');
    expect(help).toContain("contactUnavailable");
    expect(env).toContain("VITE_SUPPORT_EMAIL=");
  });

  it("keeps legal pages clearly marked as drafts while controller/provider details are incomplete", () => {
    expect(legal).toContain("Documento in bozza");
    expect(legal).toContain("Draft document");
    expect(legal).toContain("[RAGIONE SOCIALE / NOME E COGNOME]");
    expect(legal).toContain("[TO COMPLETE]");
  });
});
