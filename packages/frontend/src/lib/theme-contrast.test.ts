import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readGlobalStyles } from "./readGlobalStyles";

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
  const styles = readGlobalStyles();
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

  it("covers every reusable accent and sidebar foreground/background pair", () => {
    const pairs = [
      ["accent-blue", "accent-blue-bg"],
      ["accent-clay", "accent-clay-bg"],
      ["accent-amber", "accent-amber-bg"],
      ["accent-plum", "accent-plum-bg"],
      ["accent-teal", "accent-teal-bg"]
    ] as const;
    for (const tokens of [light, dark]) {
      for (const [foreground, background] of pairs) check(tokens, foreground, background);
      check(tokens, "sidebar-text", "sidebar");
      check(tokens, "forest-2", "surface-soft");
      check(tokens, "terracotta", "surface");
      check(tokens, "on-status-fill", "attention-fill");
    }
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

  it("keeps ghost button hover text readable on light and dark surfaces", () => {
    for (const tokens of [light, dark]) {
      check(tokens, "forest-700", "surface-soft");
    }
    const hoverRule = styles.match(/\.btn-ghost:hover:not\(:disabled\)\s*\{([^}]*)\}/);
    expect(hoverRule?.[1]).toContain("color: var(--forest-700);");
    expect(hoverRule?.[1]).not.toContain("forest-900");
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
    expect(styles).toContain("background: var(--warning-bg)");
    expect(styles).toContain("color: var(--warning)");
    expect(styles).toContain("font-size: 12px");
  });

  it("keeps semantic dashboard tones independent from the brand palette", () => {
    for (const tokens of [light, dark]) {
      check(tokens, "warning", "warning-bg");
      check(tokens, "danger", "danger-bg");
    }
    expect(styles).toContain(".dashboard-intro-attention");
    expect(styles).toContain("background: var(--warning-bg)");
    expect(styles).toContain(".dashboard-intro-critical");
    expect(styles).toContain("background: var(--danger-bg)");
  });

  it("uses visible control outlines independently from decorative separators", () => {
    for (const tokens of [light, dark]) {
      check(tokens, "control-border", "paper", 3);
      check(tokens, "control-border", "surface", 3);
      check(tokens, "control-border", "surface-soft", 3);
    }
    expect(styles).toContain("border-color: var(--control-border)");
  });

  it("matches the approved light and dark semantic palette", () => {
    expect(light["forest-900"]).toBe("#1e4033");
    expect(light["forest-800"]).toBe("#244b3c");
    expect(light["forest-700"]).toBe("#37634f");
    expect(light["sage-500"]).toBe("#a8bca7");
    expect(light["sage-100"]).toBe("#e6eee5");
    expect(light["clay-700"]).toBe("#8b4b34");
    expect(light["success"]).toBe("#246b45");
    expect(light["warning"]).toBe("#80500e");
    expect(light["danger"]).toBe("#a3332b");
    expect(light["info"]).toBe("#315d70");
    expect(dark["paper"]).toBe("#171f1a");
    expect(dark["surface"]).toBe("#222d26");
    expect(dark["surface-soft"]).toBe("#2b382f");
    expect(dark["forest-fill"]).toBe("#244b3c");
    expect(dark["forest-fill-hover"]).toBe("#37634f");
    expect(dark["on-forest-fill"]).toBe("#f4f6ef");
    expect(dark["success"]).toBe("#83c49a");
    expect(dark["warning"]).toBe("#e0b477");
    expect(dark["danger"]).toBe("#e38f85");
    expect(dark["info"]).toBe("#8db8cf");
  });
});
