const FIRST_VISIT_OVERLAY_TIMEOUT_MS = 15_000;

/**
 * Close first-visit overlays in their visual stacking order.
 *
 * The onboarding tour is rendered above the cookie notice. Trying to click
 * the cookie notice first is blocked by the onboarding backdrop, causing
 * every authenticated browser flow to time out before it can start.
 */
export async function dismissFirstVisitOverlays(page) {
  const onboardingBackdrop = page.locator(".onboarding-backdrop");
  const onboardingCompleted = await page.evaluate(() => {
    try {
      return window.localStorage.getItem("vivarqo:onboarding:v2") === "completed";
    } catch {
      return false;
    }
  });

  if (!onboardingCompleted) {
    // The test fixtures always enable at least one animal category. Wait for
    // AppShell to finish loading them and render the first-visit tour.
    await onboardingBackdrop.waitFor({
      state: "visible",
      timeout: FIRST_VISIT_OVERLAY_TIMEOUT_MS,
    });
    await page.getByRole("button", {
      name: /^(Salta il tutorial|Skip tutorial)$/,
    }).click();
    await onboardingBackdrop.waitFor({
      state: "hidden",
      timeout: FIRST_VISIT_OVERLAY_TIMEOUT_MS,
    });
  }

  const cookieNotice = page.getByRole("region", {
    name: /^(Informativa sui cookie|Cookie notice)$/,
  });
  if (await cookieNotice.isVisible()) {
    // Keep browser tests privacy-safe: reject optional analytics/marketing
    // cookies instead of granting consent as a side effect of signing in.
    // Older configurations with no optional services expose only an
    // acknowledgement button, which remains a valid fallback.
    await cookieNotice.getByRole("button", {
      name: /^(Rifiuta facoltativi|Reject optional|Ho capito|Got it)$/,
    }).click();
    await cookieNotice.waitFor({
      state: "hidden",
      timeout: FIRST_VISIT_OVERLAY_TIMEOUT_MS,
    });
  }
}
