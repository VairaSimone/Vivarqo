import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

function contrast(foreground: string, background: string): number {
  const values = [relativeLuminance(foreground), relativeLuminance(background)].sort((a, b) => b - a);
  return (values[0]! + 0.05) / (values[1]! + 0.05);
}

function parseTokens(block: string): Record<string, string> {
  return Object.fromEntries(
    [...block.matchAll(/^\s*--([\w-]+):\s*(#[\da-fA-F]{6})\s*;/gm)].map((match) => [match[1]!, match[2]!])
  );
}

describe("WCAG AA theme contrast", () => {
  const theme = readFileSync(resolve(process.cwd(), "src/theme.css"), "utf8");
  const styles = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
  const lightMatch = theme.match(/(^|\n):root\s*\{([^}]*)\}/);
  const darkMatch = theme.match(/(^|\n):root\[data-theme="dark"\]\s*\{([^}]*)\}/);
  if (!lightMatch || !darkMatch) throw new Error("Canonical light/dark theme tokens are missing.");
  const light = parseTokens(lightMatch[2]!);
  const dark = { ...light, ...parseTokens(darkMatch[2]!) };

  const check = (tokens: Record<string, string>, foreground: string, background: string, minimum = 4.5) => {
    const ratio = contrast(tokens[foreground]!, tokens[background]!);
    expect(
      ratio,
      `${foreground} on ${background} must meet ${minimum}:1; actual ${ratio.toFixed(2)}:1`
    ).toBeGreaterThanOrEqual(minimum);
  };

  it("uses one canonical token block per theme and no competing palette in component styles", () => {
    expect([...theme.matchAll(/(^|\n):root\s*\{/g)]).toHaveLength(1);
    expect([...theme.matchAll(/(^|\n):root\[data-theme="dark"\]\s*\{/g)]).toHaveLength(1);
    expect(styles).not.toMatch(/(^|\n):root\s*\{/);
    expect(styles).not.toMatch(/(^|\n):root\[data-theme="dark"\]\s*\{/);
  });

  it("keeps primary, secondary and accent text readable on light surfaces", () => {
    check(light, "text", "paper");
    check(light, "muted", "paper");
    check(light, "muted", "surface");
    check(light, "muted", "surface-soft");
    check(light, "forest-2", "paper");
    check(light, "terracotta", "paper");
  });

  it("keeps semantic status text readable on light status backgrounds", () => {
    check(light, "success", "success-bg");
    check(light, "warning", "warning-bg");
    check(light, "danger", "danger-bg");
    check(light, "info", "info-bg");
  });

  it("keeps dark theme text and status colors readable on the effective dark palette", () => {
    check(dark, "text", "paper");
    check(dark, "muted", "paper");
    check(dark, "muted", "surface");
    check(dark, "muted", "surface-soft");
    check(dark, "forest-2", "paper");
    check(dark, "terracotta", "paper");
    check(dark, "success", "success-bg");
    check(dark, "warning", "warning-bg");
    check(dark, "danger", "danger-bg");
    check(dark, "info", "info-bg");
  });

  it("keeps primary buttons readable in normal and hover states for both themes", () => {
    for (const tokens of [light, dark]) {
      check(tokens, "on-forest-fill", "forest-fill");
      check(tokens, "on-forest-fill", "forest-fill-hover");
    }
    expect(styles).toContain(".btn-primary { background: var(--forest-fill); color: var(--on-forest-fill); }");
    expect(styles).toContain(".btn-primary:hover { background: var(--forest-fill-hover); color: var(--on-forest-fill); }");
    expect(styles).toContain(".modal-actions .btn-primary");
  });

  it("keeps the app brand mark and notification count readable on their fills", () => {
    for (const tokens of [light, dark]) {
      check(tokens, "on-forest-fill", "forest-fill");
      check(tokens, "on-status-fill", "attention-fill");
    }
    expect(styles).toContain(".brand-mark {");
    expect(styles).toContain("background: var(--forest-fill)");
    expect(styles).toContain("background: var(--attention-fill)");
    expect(styles).toContain("font-size: 12px");
  });

  it("keeps dashboard status banners readable on their actual semantic fills", () => {
    for (const tokens of [light, dark]) {
      check(tokens, "on-status-fill", "attention-fill");
      check(tokens, "on-status-fill", "critical-fill");
    }
    expect(styles).toContain("background:var(--attention-fill)");
    expect(styles).toContain("background:var(--critical-fill)");
  });

  it("uses visible control outlines independently from decorative separators", () => {
    check(light, "control-border", "surface", 3);
    check(light, "control-border", "surface-soft", 3);
    check(dark, "control-border", "surface", 3);
    check(dark, "control-border", "surface-soft", 3);
    expect(styles).toContain("border-color: var(--control-border)");
  });
});
