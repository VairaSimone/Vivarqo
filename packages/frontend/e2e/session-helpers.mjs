const FIRST_VISIT_OVERLAY_TIMEOUT_MS = 5_000;

/**
 * Close first-visit overlays in their visual stacking order.
 *
 * The onboarding tour is rendered above the cookie notice. Trying to click
 * the cookie notice first is blocked by the onboarding backdrop, causing
 * every authenticated browser flow to time out before it can start.
 */
export async function dismissFirstVisitOverlays(page) {
  const onboardingBackdrop = page.locator(".onboarding-backdrop");

  try {
    await onboardingBackdrop.waitFor({
      state: "visible",
      timeout: FIRST_VISIT_OVERLAY_TIMEOUT_MS,
    });
  } catch (error) {
    // Returning users may already have completed the tour in this context.
    if (error?.name !== "TimeoutError") throw error;
  }

  if (await onboardingBackdrop.isVisible()) {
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
    await cookieNotice.getByRole("button", {
      name: /^(Ho capito|Got it)$/,
    }).click();
    await cookieNotice.waitFor({
      state: "hidden",
      timeout: FIRST_VISIT_OVERLAY_TIMEOUT_MS,
    });
  }
}
