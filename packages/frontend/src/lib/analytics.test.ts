import { describe, expect, it } from "vitest";
import { isUmamiTrackableRoute } from "./analytics";

describe("Umami public route allowlist", () => {
  it.each([
    "/",
    "/help",
    "/login",
    "/register",
    "/register?plan=monthly&utm_source=instagram",
    "/legal/privacy",
    "/legal/cookies",
    "/legal/terms",
    "/legal/accessibility",
  ])("allows public route %s", (path) => {
    expect(isUmamiTrackableRoute(path)).toBe(true);
  });

  it.each([
    "/today",
    "/animals",
    "/calendar",
    "/billing",
    "/settings/account",
    "/admin/privacy-requests",
    "/public/animals/qr-token",
    "/verify-email?token=secret",
    "/reset-password?token=secret",
    "/register?token=secret&email=private@example.com",
    "/legal/cookies/anything",
  ])("blocks private, tokenized or unknown route %s", (path) => {
    expect(isUmamiTrackableRoute(path)).toBe(false);
  });
});
