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
  const tutorialState = await page.evaluate(async () => {
    try {
      const response = await fetch("/api/v1/onboarding/tutorial", { credentials: "include" });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  });

  if (tutorialState && ["not_started", "in_progress", "interrupted"].includes(tutorialState.status)) {
    // The account-scoped API is now authoritative; browser localStorage must
    // not decide whether a tutorial appears for another user on this device.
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
