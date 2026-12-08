export type ThemePreference = "light" | "dark";

/**
 * Resolves the saved account theme. Legacy or unknown values (including
 * the former "system" setting) intentionally fall back to the light theme.
 */
export function normalizeThemePreference(value: unknown): ThemePreference {
  return value === "dark" ? "dark" : "light";
}
