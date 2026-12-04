import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readGlobalStyles } from "./readGlobalStyles";

const read = (path: string) => path === "src/styles.css" ? readGlobalStyles() : readFileSync(resolve(process.cwd(), path), "utf8");

describe("animal QR resolution experience contract", () => {
  const page = read("src/features/AnimalsPage.tsx");
  const styles = read("src/styles.css");

  it("recognizes the QR route before the private animal-id route and validates the whole token", () => {
    expect(page).toContain('pathname === "/animals/qr" || pathname.startsWith("/animals/qr/")');
    expect(page).toContain('pathname.match(/^\\/animals\\/qr\\/([^/]+)\\/?$/)?.[1]');
    expect(page).toContain('/^[A-Za-z0-9_-]{32}$/.test(token)');
    expect(page.indexOf("if (isQrRoute) {")).toBeLessThan(page.indexOf("const animalId = pathname.match"));
  });

  it("coalesces in-flight requests and guards navigation after effect cleanup", () => {
    expect(page).toContain("new Map<string, Promise<AnimalQrResolution>>()");
    expect(page).toContain("pendingAnimalQrResolutions.get(token)");
    expect(page).toContain("pendingAnimalQrResolutions.delete(token)");
    expect(page).toContain("let active = true;");
    expect(page).toContain("if (!active) return;");
    expect(page).toContain("if (active) setQrErrorToken(qrToken);");
  });

  it("keeps lookup failures neutral and never renders backend error details", () => {
    expect(page).toContain("expired, unknown, forbidden or offline");
    expect(page).toContain("Scheda non disponibile");
    expect(page).toContain("Il codice QR potrebbe non essere valido o non essere più disponibile");
    expect(page).toContain("Torna agli animali");
    expect(page).not.toContain("reason.message");
    expect(page).not.toContain("ApiError");
  });

  it("shows a branded loading state and a dedicated accessible error state", () => {
    expect(page).toContain("Sto aprendo la scheda…");
    expect(page).toContain('className="qr-resolution-brand"');
    expect(page).toContain('className="qr-resolution-spinner"');
    expect(page).toContain('role="status"');
    expect(page).toContain('className="qr-resolution-error-icon"');
    expect(page).toContain('role="alert"');
  });

  it("keeps the resolver usable on narrow screens with a large return action", () => {
    expect(styles).toContain(".qr-resolution-screen");
    expect(styles).toContain("@media (max-width: 390px)");
    expect(styles).toContain(".qr-resolution-copy p { font-size: 13px; }");
    expect(styles).toContain(".qr-resolution-card > .btn");
    expect(styles).toContain("min-height: 46px");
    expect(styles).toContain("@media (prefers-reduced-motion: reduce)");
  });
});
