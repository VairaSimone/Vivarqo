import { describe, expect, it } from "vitest";
import { normalizeThemePreference } from "./theme-preference";

describe("normalizeThemePreference", () => {
  it("preserves an explicitly selected dark theme", () => {
    expect(normalizeThemePreference("dark")).toBe("dark");
  });

  it("preserves the explicitly selected light theme", () => {
    expect(normalizeThemePreference("light")).toBe("light");
  });

  it("uses light for the previous system default and unknown values", () => {
    expect(normalizeThemePreference("system")).toBe("light");
    expect(normalizeThemePreference(undefined)).toBe("light");
    expect(normalizeThemePreference(null)).toBe("light");
    expect(normalizeThemePreference("sepia")).toBe("light");
  });
});
