import { dismissFirstVisitOverlays } from "./session-helpers.mjs";

const { test, expect } = await import(process.env.PLAYWRIGHT_TEST_MODULE);

const owner = { email: "e2e-owner@vivarqo.test", password: "Vivarqo-E2E-Only-2026!" };

async function signIn(page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  const loginResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    new URL(response.url()).pathname === "/api/v1/auth/login"
  );
  await page.getByRole("button", { name: "Accedi" }).click();
  const response = await loginResponse;
  expect(response.status(), `E2E login failed: ${await response.text()}`).toBe(200);
  await page.waitForURL(/\/today(?:\?.*)?$/);
  await dismissFirstVisitOverlays(page);
  await expect(page.getByRole("heading", { name: "Oggi", exact: true })).toBeVisible();
}

async function expectNoViewportOverflow(page, route, width) {
  const measurements = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const rect = (selector) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const bounds = element.getBoundingClientRect();
      return { left: bounds.left, right: bounds.right, width: bounds.width, bottom: bounds.bottom };
    };
    return {
      viewport,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      topbar: rect(".topbar"),
      bottomNavigation: rect(".mobile-bottom-nav"),
    };
  });

  expect(
    Math.max(measurements.document, measurements.body),
    `${route} causes horizontal page overflow at ${width}px: ${JSON.stringify(measurements)}`
  ).toBeLessThanOrEqual(measurements.viewport + 1);

  for (const [name, bounds] of Object.entries({
    topbar: measurements.topbar,
    bottomNavigation: measurements.bottomNavigation,
  })) {
    if (!bounds) continue;
    expect(bounds.left, `${route} ${name} starts outside the viewport at ${width}px`).toBeGreaterThanOrEqual(-1);
    expect(bounds.right, `${route} ${name} ends outside the viewport at ${width}px`).toBeLessThanOrEqual(measurements.viewport + 1);
  }
}

test("mobile layouts stay within the viewport across narrow phones and primary routes", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page);

  const routesAtEveryWidth = ["/today", "/animals", "/feeding", "/tasks", "/calendar"];
  for (const width of [320, 360, 390, 430, 760]) {
    await page.setViewportSize({ width, height: 844 });
    for (const route of routesAtEveryWidth) {
      await page.goto(route);
      await expect(page.locator("#main-content")).toBeVisible();
      await expectNoViewportOverflow(page, route, width);
      await expect(page.locator(".mobile-bottom-nav")).toBeVisible();
      await expect(page.locator(".mobile-menu-button")).toBeHidden();
    }
  }

  // Wide phone landscape falls back to the compact tablet rail, not a clipped drawer.
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/today");
  await expect(page.locator("#main-content")).toBeVisible();
  await expect(page.locator("#application-sidebar")).toBeVisible();
  await expectNoViewportOverflow(page, "/today (landscape)", 844);

  // Cover feature pages that use denser forms, data tables, tabs and summaries.
  await page.setViewportSize({ width: 390, height: 844 });
  const additionalRoutes = [
    "/reproduction",
    "/clutches",
    "/inventory",
    "/documents",
    "/finance",
    "/settings",
    "/settings/collaborators",
    "/settings/notifications",
    "/notifications",
    "/billing",
    "/imports",
    "/exports",
  ];
  for (const route of additionalRoutes) {
    await page.goto(route);
    await expect(page.locator("#main-content")).toBeVisible();
    await expectNoViewportOverflow(page, route, 390);
  }
});

test("mobile navigation opens from More and the top-bar trigger is not exposed", async ({ page }) => {
  await signIn(page);
  await page.setViewportSize({ width: 390, height: 844 });

  const topTrigger = page.locator(".mobile-menu-button");
  await expect(topTrigger).toBeHidden();

  const moreTrigger = page.locator(".mobile-bottom-nav").getByRole("button", { name: "Altro" });
  await expect(moreTrigger).toBeVisible();
  await moreTrigger.click();

  const sidebarDialog = page.locator("#application-sidebar");
  await expect(sidebarDialog).toHaveAttribute("role", "dialog");
  await expect(sidebarDialog.getByRole("button").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sidebarDialog).not.toHaveAttribute("role", "dialog");
  await expect(moreTrigger).toBeFocused();
});
