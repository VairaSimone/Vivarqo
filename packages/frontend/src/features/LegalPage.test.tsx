import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LegalPage } from "./LegalPage";

describe("LegalPage localized navigation", () => {
  it("keeps English legal links and the app entry point under /en", () => {
    const html = renderToStaticMarkup(createElement(LegalPage, {
      path: "/legal/privacy/",
      locale: "en",
      navigate: () => undefined,
    }));

    expect(html).toContain('href="/en/legal/privacy/"');
    expect(html).toContain('href="/en/legal/cookies/"');
    expect(html).toContain('href="/en/legal/terms/"');
    expect(html).toContain('href="/en/legal/accessibility/"');
    expect(html).toContain('href="/en/login"');
    expect(html).toContain("Back to app");
  });

  it("keeps Italian legal links and the app entry point at the root", () => {
    const html = renderToStaticMarkup(createElement(LegalPage, {
      path: "/legal/privacy/",
      locale: "it",
      navigate: () => undefined,
    }));

    expect(html).toContain('href="/legal/privacy/"');
    expect(html).toContain('href="/legal/cookies/"');
    expect(html).toContain('href="/legal/terms/"');
    expect(html).toContain('href="/legal/accessibility/"');
    expect(html).toContain('href="/login"');
    expect(html).toContain("Torna all&#x27;app");
  });
});
