import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("frontend readability baseline", () => {
  const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
  const theme = readFileSync(resolve(process.cwd(), "src/theme.css"), "utf8");
  const baselineStart = css.lastIndexOf("/* Accessibility release baseline:");

  it("keeps operational copy at or above 12px and controls at readable sizes", () => {
    expect(baselineStart).toBeGreaterThanOrEqual(0);
    const baseline = css.slice(baselineStart);
    expect(baseline).toContain("font-size: max(12px, .75rem) !important");
    expect(baseline).toContain(".field-label");
    expect(baseline).toContain(".badge");
    expect(baseline).toContain("table, th, td");
    expect(baseline).toContain(".mobile-bottom-nav button");
    expect(theme).toContain("--font-action-size: 14px");
    expect(baseline).toContain("font-size: var(--font-action-size) !important");
    expect(theme).toContain("--font-control-size: 16px");
    expect(baseline).toContain("font-size: var(--font-control-size) !important");
  });

  it("does not let compact table preferences shrink readable row targets", () => {
    const baseline = css.slice(baselineStart);
    expect(baseline).toMatch(/data-compact-tables="true"\] th\s*\{\s*padding-block:\s*8px/s);
    expect(baseline).toMatch(/data-compact-tables="true"\] td\s*\{\s*min-height:\s*40px;\s*padding-block:\s*8px/s);
    expect(baseline).toContain(".table-wrap");
  });

  it("provides a visible keyboard skip-link focus state", () => {
    const baseline = css.slice(baselineStart);
    expect(baseline).toContain(".skip-link:focus");
    expect(baseline).toContain("#main-content");
  });
});


describe("Vivarqo type scale", () => {
  const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
  const theme = readFileSync(resolve(process.cwd(), "src/theme.css"), "utf8");

  it("defines the approved body, label, help, metadata and control sizes", () => {
    expect(theme).toContain("--font-body-size: 16px");
    expect(theme).toContain("--font-label-size: 14px");
    expect(theme).toContain("--font-secondary-size: 13px");
    expect(theme).toContain("--font-meta-size: 12px");
    expect(theme).toContain("--font-control-size: 16px");
    expect(theme).toContain("--font-action-size: 14px");
    expect(theme).toContain("--font-section-size: 22px");
    expect(theme).toContain("--font-h1-size: 32px");
    expect(theme).toContain("--font-h2-size: 22px");
    expect(theme).toContain("--font-h3-size: 17px");
  });

  it("applies the reading scale globally and tabular figures to values", () => {
    expect(css).toContain("font-family: var(--font-body-family)");
    expect(css).toContain("font-family: var(--font-heading-family)");
    expect(css).toContain("font-size: clamp(26px, 2.5vw, 32px) !important");
    expect(css).toContain("font-size: var(--font-secondary-size) !important");
    expect(css).toContain("font-size: var(--font-label-size) !important");
    expect(css).toContain("font-variant-numeric: tabular-nums");
    expect(css).toContain(".mobile-bottom-nav button {");
    expect(css).toContain("font-size: var(--font-action-size) !important;");
    expect(css).toContain(".detail-field strong {");
    expect(css).toContain("font-size: 15px !important;");
    expect(css).toContain("font-size: 15px !important");
  });
});
