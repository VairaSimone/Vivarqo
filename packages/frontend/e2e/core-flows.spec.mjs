import { dismissFirstVisitOverlays } from "./session-helpers.mjs";
import { enableAllAnimalCategories } from "./category-helpers.mjs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

const { test, expect } = await import(process.env.PLAYWRIGHT_TEST_MODULE);
const { AxeBuilder } = await import(process.env.AXE_PLAYWRIGHT_MODULE);

const owner = { email: "e2e-owner@vivarqo.test", password: "Vivarqo-E2E-Only-2026!" };
const other = { email: "e2e-other@vivarqo.test", password: "Vivarqo-E2E-Only-2026!" };

function isExpectedMissingVapidConfiguration(response) {
  return response.status() === 503 &&
    new URL(response.url()).pathname === "/api/v1/push/public-key";
}

async function signIn(page, account) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password").fill(account.password);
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



// The editor is a three-step wizard. Most API-focused flows still create a real
// animal through the UI, but intentionally skip optional housing and details.
async function completeNewAnimalWizard(page, dialog) {
  await dialog.getByRole("button", { name: "Continua", exact: true }).click();
  await dialog.getByRole("button", { name: "Salta gestione", exact: true }).click();
  const responsePromise = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    new URL(response.url()).pathname === "/api/v1/animals"
  );
  await dialog.getByRole("button", { name: "Salta dettagli e salva", exact: true }).click();
  const response = await responsePromise;
  expect(response.status(), "Animal creation failed: " + await response.text()).toBe(201);
  return response;
}

async function createReptileThroughWizard(page, { name, sex = "unknown" }) {
  await page.locator(".page-header .page-actions")
    .getByRole("button", { name: "Nuovo animale", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Nuovo animale" });
  await expect(dialog).toBeVisible();
  await dialog.locator(".animal-editor input[required]").first().fill(name);
  await dialog.getByRole("combobox", { name: /^Specie/ }).fill("Python regius");
  await dialog.getByRole("combobox", { name: "Sesso", exact: true }).selectOption(sex);
  const response = await completeNewAnimalWizard(page, dialog);
  const animal = (await response.json()).animal;
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  return { animal, response };
}


async function expectNoA11yViolations(page, context) {
  // Theme changes trigger brief CSS color transitions. Axe must sample the
  // final rendered palette, not an intermediate foreground/background pair.
  await page.addStyleTag({
    content: "*, *::before, *::after { transition: none !important; }"
  });
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const violations = results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    help: violation.help,
    nodes: violation.nodes.map((node) => ({
      target: node.target,
      failureSummary: node.failureSummary,
      any: node.any.map((check) => ({ message: check.message, data: check.data }))
    }))
  }));
  expect(violations, `WCAG 2.2 AA axe scan failed on ${context}: ${JSON.stringify(violations)}`).toEqual([]);
}

test("account shows verified email status and personal workspace exposes Finance navigation", async ({ page }) => {
  await signIn(page, owner);

  await page.goto("/settings");
  const emailStatus = page.locator(".account-email-status");
  await expect(emailStatus).toContainText("Email verificata");
  await expect(emailStatus).not.toContainText("Stato non disponibile");

  await expect(page.getByRole("button", { name: "Registro economico", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Registro economico", exact: true }).click();
  await expect(page).toHaveURL(/\/finance(?:\?.*)?$/);
  await expect(page.locator("#main-content")).toBeVisible();
});

test("daily dashboard exposes actionable metrics and the seven-day activity chart", async ({ page }) => {
  await signIn(page, owner);
  await expect(page.locator(".dashboard-operations-metric")).toHaveCount(4);
  await expect(page.getByRole("heading", { name: "Attività ultimi 7 giorni", exact: true })).toBeVisible();
  await expect(page.locator(".dashboard-operations-day")).toHaveCount(7);

  await page.locator(".dashboard-operations-metric.metric-overdue").click();
  await expect(page.locator("#dashboard-priorities .dashboard-task-filter.is-active")).toContainText("Scadute");
  await page.locator(".dashboard-operations-metric.metric-today").click();
  await expect(page.locator("#dashboard-priorities .dashboard-task-filter.is-active")).toContainText("Oggi");
});

test("WCAG 2.2 AA automated accessibility and keyboard interaction baseline", async ({ page }) => {
  await signIn(page, owner);

  // Keyboard users must reach the main landmark before the application navigation.
  await page.keyboard.press("Tab");
  await expect(page.locator(".skip-link")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();

  test.setTimeout(300_000);
  // Audit each principal application route in both light and dark themes using
  // the WCAG 2.0/2.1/2.2 A and AA axe rule sets.
  const auditedRoutes = [
    "/today", "/animals", "/feeding", "/tasks", "/calendar",
    "/reproduction", "/clutches", "/inventory", "/documents",
    "/finance", "/settings", "/settings/notifications",
    "/notifications", "/billing", "/imports", "/exports"
  ];
  for (const route of auditedRoutes) {
    await page.goto(route);
    await expect(page.locator("#main-content")).toBeVisible();
    for (const theme of ["light", "dark"]) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const effectivePalette = await page.evaluate(() => ({
        paper: getComputedStyle(document.documentElement).getPropertyValue("--paper").trim(),
        surface: getComputedStyle(document.documentElement).getPropertyValue("--surface").trim()
      }));
      expect(effectivePalette.paper, route + " applied " + theme + " paper token")
        .toBe(theme === "dark" ? "#171f1a" : "#f5f3eb");
      expect(effectivePalette.surface, route + " applied " + theme + " surface token")
        .toBe(theme === "dark" ? "#222d26" : "#fffefa");
      await expectNoA11yViolations(page, route + " (" + theme + ")");
    }
  }

  // The reproduction tablist supports roving focus and the expected arrow/Home keys.
  await page.goto("/reproduction");
  const cyclesTab = page.getByRole("tab", { name: "Cicli" });
  const offspringTab = page.getByRole("tab", { name: "Gruppi di nati" });
  await cyclesTab.focus();
  await page.keyboard.press("ArrowRight");
  await expect(offspringTab).toHaveAttribute("aria-selected", "true");
  await expect(offspringTab).toBeFocused();
  await page.keyboard.press("Home");
  await expect(cyclesTab).toHaveAttribute("aria-selected", "true");
  await expect(cyclesTab).toBeFocused();

  // On mobile the drawer has a single entry point in the bottom navigation.
  await page.setViewportSize({ width: 390, height: 844 });
  const topMenuTrigger = page.locator(".mobile-menu-button");
  await expect(topMenuTrigger).toBeHidden();
  const menuTrigger = page.locator(".mobile-bottom-nav").getByRole("button", { name: "Altro" });
  await expect(menuTrigger).toBeVisible();
  await menuTrigger.click();
  const sidebarDialog = page.locator("#application-sidebar");
  await expect(sidebarDialog).toHaveAttribute("role", "dialog");
  await expect(sidebarDialog.getByRole("button").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sidebarDialog).not.toHaveAttribute("role", "dialog");
  await expect(menuTrigger).toBeFocused();

  // Modal naming, focus wrapping, Escape handling and focus restoration.
  await page.goto("/animals");
  const createAnimalTrigger = page.locator(".page-header .page-actions").getByRole("button", { name: "Nuovo animale" });
  await createAnimalTrigger.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expectNoA11yViolations(page, "animal creation dialog");
  const focusable = dialog.locator('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
  await focusable.last().focus();
  await page.keyboard.press("Tab");
  await expect(focusable.first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(createAnimalTrigger).toBeFocused();

  // Verify the live computed sizes, not only the CSS source declarations.
  const sizes = await page.evaluate(() => {
    const read = (selector) => [...document.querySelectorAll(selector)]
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => ({ selector, size: Number.parseFloat(getComputedStyle(element).fontSize) }));
    return [
      ...read(".field-label, .field-hint, .field-error, .badge, th, td, .nav-caption, .mobile-bottom-nav button"),
      ...read(".btn, .btn-sm").map((item) => ({ ...item, minimum: 14 })),
      ...read(".control").map((item) => ({ ...item, minimum: 16 }))
    ];
  });
  expect(sizes.length, "the audited page must contain real UI text").toBeGreaterThan(0);
  expect(sizes.filter((item) => item.size < (item.minimum ?? 12))).toEqual([]);
});

test("primary action contrast follows the effective light and dark theme in normal and hover states", async ({ page }) => {
  await signIn(page, owner);
  await page.goto("/animals");
  const primary = page.locator(".page-header .page-actions .btn-primary").first();
  await expect(primary).toBeVisible();

  const readContrast = () => primary.evaluate((element) => {
    const foreground = getComputedStyle(element).color.match(/[\d.]+/g)?.slice(0, 3).map(Number);
    const background = getComputedStyle(element).backgroundColor.match(/[\d.]+/g)?.slice(0, 3).map(Number);
    if (!foreground || !background || foreground.length !== 3 || background.length !== 3) return 0;
    const luminance = (channels) => {
      const [r, g, b] = channels.map((value) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    return (lighter + 0.05) / (darker + 0.05);
  });

  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await page.mouse.move(0, 0);
    expect(await readContrast(), theme + " primary action default contrast").toBeGreaterThanOrEqual(4.5);
    await primary.hover();
    expect(await readContrast(), theme + " primary action hover contrast").toBeGreaterThanOrEqual(4.5);
  }
});

test("ghost action hover contrast remains accessible in light and dark themes", async ({ page }) => {
  await signIn(page, owner);
  await page.goto("/feeding");

  const ghost = page.locator(".btn-ghost:visible").first();
  await expect(ghost).toBeVisible();

  const readHoverContrast = () => ghost.evaluate((element) => {
    const foreground = getComputedStyle(element).color.match(/[0-9.]+/g)?.slice(0, 3).map(Number);
    const background = getComputedStyle(element).backgroundColor.match(/[0-9.]+/g)?.slice(0, 3).map(Number);
    if (!foreground || !background || foreground.length !== 3 || background.length !== 3) return 0;
    const luminance = (channels) => {
      const [r, g, b] = channels.map((value) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    return (lighter + 0.05) / (darker + 0.05);
  });

  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await page.mouse.move(0, 0);
    await ghost.hover();
    // Theme changes animate the foreground color. Poll until the CSS transition
    // settles, while still failing if the final computed contrast is below AA.
    await expect.poll(
      readHoverContrast,
      { message: theme + " ghost action hover contrast after transition", timeout: 2_000 }
    ).toBeGreaterThanOrEqual(4.5);
  }
});

test("real API authentication, CSRF, animal persistence, account isolation and responsive smoke", async ({ browser, page }) => {
  const pageErrors = [];
  const unexpectedServerErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 500 && !isExpectedMissingVapidConfiguration(response)) {
      unexpectedServerErrors.push(response.url() + " " + response.status());
    }
  });

  await page.goto("/login");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Accedi" }).click();
  await expect(page.getByRole("alert")).toBeVisible();

  await signIn(page, owner);
  await expect(page.getByRole("heading", { name: "Da fare" })).toBeVisible();
  await expect(page.locator(".dashboard-task-filters").getByRole("button", { name: "Scadute" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Prossimi 7 giorni" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Registra pasti" })).toBeVisible();

  // Create a real task due in two days and verify that the dashboard surfaces
  // it in the upcoming section and opens its own task detail when selected.
  await page.goto("/tasks?create=1");
  await page.getByLabel("Titolo attività").fill("E2E dashboard upcoming task");
  const upcomingDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  const upcomingDateTime = new Date(upcomingDate.getTime() - upcomingDate.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  await page.getByLabel("Scadenza").fill(upcomingDateTime);
  const upcomingTaskCreated = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    response.url().endsWith("/api/v1/tasks") &&
    response.status() === 201
  );
  await page.getByRole("button", { name: "Salva modifiche" }).click();
  await upcomingTaskCreated;
  await page.goto("/today");
  const upcomingGroup = page.locator(".dashboard-future-tasks");
  await expect(upcomingGroup).toBeVisible();
  await upcomingGroup.locator("summary").click();
  const upcomingTask = page.getByRole("button", { name: "Apri attività: E2E dashboard upcoming task" });
  await expect(upcomingTask).toBeVisible();
  await upcomingTask.click();
  await expect(page.getByRole("dialog")).toContainText("E2E dashboard upcoming task");
  await page.getByRole("button", { name: "Chiudi" }).click();
  await page.goto("/today");

  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(manifestHref).toBeTruthy();
  const manifestResponse = await page.request.get(new URL(manifestHref, page.url()).toString());
  expect(manifestResponse.ok(), "PWA manifest must load").toBe(true);
  const manifest = await manifestResponse.json();
  expect(manifest.start_url).toBe("/today");
  expect(manifest.scope).toBe("/");
  expect(manifest.display).toBe("standalone");
  expect(manifest.icons?.length).toBeGreaterThanOrEqual(2);
  expect(manifest.icons.map((icon) => icon.sizes)).toEqual(expect.arrayContaining(["any"]));
  expect(manifest.icons.filter((icon) => icon.type === "image/png").map((icon) => icon.sizes))
    .toEqual(expect.arrayContaining(["192x192", "512x512"]));
  const iconResults = await Promise.all(manifest.icons.map(async (icon) => {
    const response = await page.request.get(new URL(icon.src, page.url()).toString());
    return { source: icon.src, ok: response.ok(), contentType: response.headers()["content-type"] ?? "" };
  }));
  expect(iconResults.every((icon) => icon.ok), JSON.stringify(iconResults)).toBe(true);
  expect(iconResults.filter((icon) => icon.contentType.includes("image/png"))).toHaveLength(2);
  const appleIconHref = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  expect(appleIconHref).toBeTruthy();
  expect((await page.request.get(new URL(appleIconHref, page.url()).toString())).ok()).toBe(true);

  const serviceWorkerScope = await page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) throw new Error("Service Workers are not supported by this browser");
    const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    return registration.scope;
  });
  expect(serviceWorkerScope).toContain("127.0.0.1:4173");
  await expect.poll(async () => page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration("/");
    return registration?.active?.state ?? registration?.installing?.state ?? registration?.waiting?.state ?? "missing";
  }), { timeout: 20_000, intervals: [250, 500, 1000] }).toBe("activated");
  const workerDiagnostics = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration("/");
    return {
      scope: registration?.scope ?? null,
      active: registration?.active?.state ?? null,
      installing: registration?.installing?.state ?? null,
      waiting: registration?.waiting?.state ?? null
    };
  });
  expect(workerDiagnostics.active, JSON.stringify(workerDiagnostics)).toBe("activated");
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 15_000 });

  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.enable");
  const appManifest = await cdp.send("Page.getAppManifest");
  expect(appManifest.errors).toEqual([]);
  const installability = await cdp.send("Page.getInstallabilityErrors");
  expect(installability.installabilityErrors).toEqual([]);
  await cdp.detach();

  await page.goto("/settings/notifications");
  await page.context().grantPermissions(["notifications"], { origin: new URL(page.url()).origin });
  const permissionBeforePushSetup = await page.evaluate(() => Notification.permission);
  expect(["default", "denied", "granted"]).toContain(permissionBeforePushSetup);
  const pushToggle = page.getByRole("checkbox", { name: "Notifiche push", exact: true });
  // The channel preference is enabled by default, but this test environment
  // intentionally has no VAPID credentials and cannot register a real device.
  await expect(pushToggle).toBeChecked();
  await expect(page.getByText("Nessun browser registrato", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Collega questo browser", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Web Push non è configurato sul server.");
  await expect(pushToggle).toBeChecked();
  expect(await page.evaluate(() => Notification.permission)).toBe(permissionBeforePushSetup);

  await page.goto("/today");
  await expect(page.getByRole("heading", { name: "Oggi", exact: true })).toBeVisible();
  // Keep the authenticated SPA mounted: reloading offline intentionally loses
  // the uncached private session and redirects to sign-in. This assertion is
  // specifically about reacting to the browser's offline event.
  await page.context().setOffline(true);
  await expect(page.getByText(/Sei offline/)).toBeVisible();
  const apiOfflineResult = await page.evaluate(async () => {
    try {
      await fetch("/api/v1/animals", { credentials: "include" });
      return "unexpected-response";
    } catch {
      return "network-error";
    }
  });
  expect(apiOfflineResult).toBe("network-error");
  await page.context().setOffline(false);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Oggi", exact: true })).toBeVisible();

  const animalName = "E2E Python Regius";
  await page.goto("/animals");
  const createAnimalButton = page.locator(".page-header .page-actions").getByRole("button", { name: "Nuovo animale" });
  await createAnimalButton.click();
  const identityDialog = page.getByRole("dialog", { name: "Nuovo animale" });
  const closeDialogButton = identityDialog.getByRole("button", { name: "Chiudi" });
  const continueAnimalButton = identityDialog.getByRole("button", { name: "Continua", exact: true });
  await expect(identityDialog).toBeVisible();
  await expect(closeDialogButton).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(continueAnimalButton).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(closeDialogButton).toBeFocused();
  await identityDialog.locator(".animal-editor input[required]").first().fill(animalName);
  await identityDialog.getByRole("combobox", { name: /^Specie/ }).fill("Python regius");
  await completeNewAnimalWizard(page, identityDialog);
  await expect(page.getByText(animalName, { exact: true })).toBeVisible();

  const ownListResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/animals?page=1&pageSize=25&status=active");
  expect(ownListResponse.status()).toBe(200);
  const ownList = await ownListResponse.json();
  const created = ownList.animals.find((animal) => animal.name === animalName);
  expect(created?.id).toBeTruthy();

  await page.reload();
  await expect(page.getByRole("button", { name: new RegExp(animalName) })).toBeVisible();

  const csrfStatus = await page.evaluate(async () => {
    const response = await fetch("/api/v1/animals", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "CSRF bypass attempt", species: "Python regius" })
    });
    return response.status;
  });
  expect(csrfStatus).toBe(403);

  const otherContext = await browser.newContext();
  const otherPage = await otherContext.newPage();
  try {
    await signIn(otherPage, other);
    const otherListResponse = await otherContext.request.get("http://127.0.0.1:4173/api/v1/animals?page=1&pageSize=25&status=all");
    expect(otherListResponse.status()).toBe(200);
    const otherList = await otherListResponse.json();
    expect(otherList.animals.some((animal) => animal.id === created.id)).toBe(false);
    const foreignDetail = await otherContext.request.get("http://127.0.0.1:4173/api/v1/animals/" + created.id);
    expect(foreignDetail.status()).toBe(404);
  } finally {
    await otherContext.close();
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Esci" }).click();
  await page.waitForURL((url) => url.pathname === "/login");
  await expect(page.getByRole("heading", { name: "Bentornato" })).toBeVisible();

  expect(pageErrors, "uncaught browser JavaScript errors").toEqual([]);
  expect(unexpectedServerErrors, "unexpected HTTP 5xx responses").toEqual([]);
});

test("responsive fixture: create an animal for detail-route coverage", async ({ page }) => {
  test.setTimeout(300_000);
  const pageErrors = [];
  const unexpectedServerErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 500 && !isExpectedMissingVapidConfiguration(response)) {
      unexpectedServerErrors.push(response.url() + " " + response.status());
    }
  });

  await signIn(page, owner);
  const animalName = "E2E Responsive Python Regius";
  await page.goto("/animals");
  await createReptileThroughWizard(page, { name: animalName });

  const listResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/animals?page=1&pageSize=25&status=active");
  expect(listResponse.status()).toBe(200);
  const list = await listResponse.json();
  const created = list.animals.find((animal) => animal.name === animalName);
  expect(created?.id).toBeTruthy();

  await page.getByRole("button", { name: new RegExp(animalName) }).click();
  await expect(page).toHaveURL(new RegExp("/animals/" + created.id));
  await expect(page.getByRole("heading", { name: animalName, exact: true })).toBeVisible();
  await expect(page.getByText("Identificativo non inserito")).toBeVisible();
  await expect(page.getByText("Nessun pasto registrato", { exact: true })).toBeVisible();
  await page.locator(".animal-section-tabs").getByRole("button", { name: "Alimentazione e crescita", exact: true }).click();
  await expect(page.getByRole("button", { name: "Registra peso" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Registra alimentazione" })).toBeVisible();

  expect(pageErrors, "uncaught browser JavaScript errors").toEqual([]);
  expect(unexpectedServerErrors, "unexpected HTTP 5xx responses").toEqual([]);
});

test("animal CSV import preview, confirmation and persisted result", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, owner);
  await enableAllAnimalCategories(page);
  await page.goto("/imports");

  // The starter workbook is generated in the browser and must be readable by the real XLSX parser.
  const templateDownloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Scarica modello Excel", exact: true }).click();
  const templateDownload = await templateDownloadPromise;
  expect(templateDownload.suggestedFilename()).toBe("vivarqo-modello-importazione.xlsx");
  const templatePath = path.join("test-results", "exports", templateDownload.suggestedFilename());
  await mkdir(path.dirname(templatePath), { recursive: true });
  await templateDownload.saveAs(templatePath);
  const templateBytes = await readFile(templatePath);
  expect(templateBytes.subarray(0, 4).toString("hex")).toBe("504b0304");

  // Capture this large workbook-analysis response through Playwright's API request
  // layer instead of Chromium's DevTools response cache, which can evict it during
  // the full browser suite.
  let templateAnalysis;
  const captureTemplateAnalysis = async (route) => {
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    templateAnalysis = await response.json();
    await route.fulfill({ response });
  };
  await page.route("**/api/v1/imports/analyze", captureTemplateAnalysis);
  await page.getByLabel("Scegli CSV o XLSX").setInputFiles(templatePath);
  await page.getByRole("button", { name: "Anteprima", exact: true }).click();
  await expect.poll(() => templateAnalysis?.sheets?.length ?? 0).toBe(8);
  await page.unroute("**/api/v1/imports/analyze", captureTemplateAnalysis);
  expect(templateAnalysis.sheets.map((sheet) => sheet.sheet)).toEqual([
    "Animali", "Pesate", "Mute", "Alimentazioni", "Note", "Finanze", "Inventario", "Cicli riproduttivi"
  ]);
  expect(templateAnalysis.sheets.every((sheet) => sheet.rowCount === 0)).toBe(true);
  const animalTemplate = templateAnalysis.sheets.find((sheet) => sheet.sheet === "Animali");
  const animalTemplateCandidate = animalTemplate.candidates.find((candidate) => candidate.entityType === "animals");
  expect(animalTemplateCandidate.mappedHeaders.geneticsNotes).toBe("Note genetiche");
  expect(animalTemplateCandidate.mappedHeaders.locationLabel).toBe("Ubicazione");

  // Analysing the empty starter workbook correctly advances the UI to the
  // recognition step. Return to the upload step before selecting the CSV fixture.
  await page.getByRole("button", { name: "Cambia file", exact: true }).click();
  await expect(page.getByLabel("Scegli CSV o XLSX")).toBeVisible();
  await page.getByLabel("Scegli CSV o XLSX").setInputFiles({
    name: "vivarqo-e2e-animals.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("name,species,category,animalType,sex,morph\nE2E Imported Python,Python regius,reptiles,,unknown,Normal\nE2E Imported Cat,,dogs_cats,cat,female,\n", "utf8")
  });

  const detectionResponsePromise = page.waitForResponse((response) =>
    response.url().includes("/api/v1/imports/analyze") && response.request().method() === "POST"
  );
  const previewResponsePromise = page.waitForResponse((response) =>
    response.url().includes("/api/v1/imports?entity=animals") && response.request().method() === "POST"
  );
  await page.getByRole("button", { name: "Anteprima", exact: true }).click();
  const detectionResponse = await detectionResponsePromise;
  expect(detectionResponse.status()).toBe(200);
  const detected = await detectionResponse.json();
  expect(detected.sheets[0].candidates[0].entityType).toBe("animals");
  const previewResponse = await previewResponsePromise;
  expect(previewResponse.status()).toBe(201);
  const preview = await previewResponse.json();
  expect(preview.validRows).toBe(2);
  expect(preview.invalidRows).toBe(0);
  expect(preview.importId).toBeTruthy();
  // The import flow first verifies the field mapping, then displays the parsed rows.
  await page.getByRole("button", { name: "Continua", exact: true }).click();
  const importPreviewTable = page.locator(".import-review-panel .import-preview-table-wrap");
  await expect(importPreviewTable.getByRole("cell", { name: "E2E Imported Python", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Continua", exact: true }).click();

  const confirmResponsePromise = page.waitForResponse((response) =>
    response.url().includes("/api/v1/imports/" + preview.importId + "/confirm") && response.request().method() === "POST"
  );
  await page.getByRole("button", { name: "Conferma importazione" }).click();
  const confirmResponse = await confirmResponsePromise;
  expect(confirmResponse.status()).toBe(202);

  await expect.poll(async () => {
    const response = await page.context().request.get("http://127.0.0.1:4173/api/v1/imports/" + preview.importId + "?statusOnly=true");
    expect(response.status()).toBe(200);
    return (await response.json()).status;
  }, { timeout: 90_000, intervals: [1000, 2000, 3000] }).toBe("completed");

  await page.goto("/animals");
  await expect(page.getByText("E2E Imported Python", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("E2E Imported Cat", { exact: true }).first()).toBeVisible();
});


test("domain CSV imports preview and persist inventory and finance records", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, owner);
  await page.goto("/imports");

  const imports = [
    {
      entity: "inventory",
      filename: "vivarqo-e2e-inventory.csv",
      csv: "name,category,unit,quantityOnHand,minimumQuantity\nE2E Imported Decimal Stock,food,unit,1.005,0.250\n",
      expectedRows: 1,
    },
    {
      entity: "finance",
      filename: "vivarqo-e2e-finance.csv",
      csv: "entryType,occurredOn,amountEUR,category,description\nexpense," + new Date().toISOString().slice(0, 10) + ",9.99,Import E2E,E2E imported expense\n",
      expectedRows: 1,
    },
  ];

  for (const item of imports) {
    await page.goto("/imports");
    await page.getByLabel("Scegli CSV o XLSX").setInputFiles({
      name: item.filename,
      mimeType: "text/csv",
      buffer: Buffer.from(item.csv, "utf8"),
    });

    const detectionPromise = page.waitForResponse((response) =>
      response.url().includes("/api/v1/imports/analyze") && response.request().method() === "POST"
    );
    const previewPromise = page.waitForResponse((response) =>
      response.url().includes("/api/v1/imports?entity=" + item.entity) &&
      response.request().method() === "POST"
    );
    await page.getByRole("button", { name: "Anteprima", exact: true }).click();
    const detectionResponse = await detectionPromise;
    expect(detectionResponse.status()).toBe(200);
    const detection = await detectionResponse.json();
    expect(detection.sheets[0].candidates[0].entityType).toBe(item.entity);
    const previewResponse = await previewPromise;
    expect(previewResponse.status()).toBe(201);
    const preview = await previewResponse.json();
    expect(preview.validRows).toBe(item.expectedRows);
    expect(preview.invalidRows).toBe(0);
    expect(preview.missingFields).toEqual([]);

    await page.getByRole("button", { name: "Continua", exact: true }).click();
    await page.getByRole("button", { name: "Continua", exact: true }).click();

    const confirmPromise = page.waitForResponse((response) =>
      response.url().includes("/api/v1/imports/" + preview.importId + "/confirm") &&
      response.request().method() === "POST"
    );
    await page.getByRole("button", { name: "Conferma importazione" }).click();
    expect((await confirmPromise).status()).toBe(202);

    await expect.poll(async () => {
      const response = await page.context().request.get(
        "http://127.0.0.1:4173/api/v1/imports/" + preview.importId + "?statusOnly=true"
      );
      expect(response.status()).toBe(200);
      return (await response.json()).status;
    }, { timeout: 90_000, intervals: [1000, 2000, 3000] }).toBe("completed");
  }

  const inventoryResponse = await page.context().request.get(
    "http://127.0.0.1:4173/api/v1/inventory/items?page=1&pageSize=25&active=true&q=E2E%20Imported%20Decimal%20Stock"
  );
  expect(inventoryResponse.status()).toBe(200);
  expect((await inventoryResponse.json()).items.some((item) =>
    item.name === "E2E Imported Decimal Stock" && Number(item.quantityOnHand) === 1.005
  )).toBe(true);

  const financeResponse = await page.context().request.get(
    "http://127.0.0.1:4173/api/v1/finance/entries?page=1&pageSize=25&q=E2E%20imported%20expense"
  );
  expect(financeResponse.status()).toBe(200);
  expect((await financeResponse.json()).entries.some((entry) =>
    entry.description === "E2E imported expense" && entry.amountCents === "999"
  )).toBe(true);
});

test("notification preferences persist and empty quiet hours are sent as null", async ({ page }) => {
  await signIn(page, owner);
  await page.goto("/settings/notifications");

  const quietHours = page.locator('input[type="time"]');
  await expect(quietHours).toHaveCount(2);
  await quietHours.nth(0).fill("22:00");
  await quietHours.nth(1).fill("07:00");
  const inAppToggle = page.locator(".notification-switch").first();
  await inAppToggle.uncheck();

  const savePromise = page.waitForResponse((response) =>
    response.url().endsWith("/api/v1/notification-preferences") &&
    response.request().method() === "PATCH"
  );
  await page.getByRole("button", { name: "Salva preferenze", exact: true }).click();
  expect((await savePromise).status()).toBe(200);

  const saved = await page.context().request.get("http://127.0.0.1:4173/api/v1/notification-preferences");
  expect(saved.status()).toBe(200);
  expect((await saved.json()).preferences).toMatchObject({
    inAppEnabled: false,
    quietHoursStart: "22:00",
    quietHoursEnd: "07:00",
  });

  await inAppToggle.check();
  await quietHours.nth(0).fill("");
  await quietHours.nth(1).fill("");
  const resetPromise = page.waitForResponse((response) =>
    response.url().endsWith("/api/v1/notification-preferences") &&
    response.request().method() === "PATCH"
  );
  await page.getByRole("button", { name: "Salva preferenze", exact: true }).click();
  expect((await resetPromise).status()).toBe(200);

  const reset = await page.context().request.get("http://127.0.0.1:4173/api/v1/notification-preferences");
  expect((await reset.json()).preferences).toMatchObject({
    inAppEnabled: true,
    quietHoursStart: null,
    quietHoursEnd: null,
  });
});

test("background export job produces a downloadable ZIP", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, owner);
  await page.goto("/exports");
  await page.getByRole("button", { name: "Crea archivio ZIP", exact: true }).click();
  const downloadButton = page.getByRole("button", { name: "Scarica" });
  await expect(downloadButton).toBeVisible({ timeout: 90_000 });

  const downloadPromise = page.waitForEvent("download");
  await downloadButton.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^vivarqo-export-[0-9a-f-]+\.zip$/i);

  const folder = path.join("test-results", "exports");
  await mkdir(folder, { recursive: true });
  const archivePath = path.join(folder, download.suggestedFilename());
  await download.saveAs(archivePath);
  const archive = await readFile(archivePath);
  expect(archive.subarray(0, 2).toString("ascii")).toBe("PK");
  expect(archive.length).toBeGreaterThan(100);
});

test("care, tasks, finance and inventory mutations persist through the live API", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, owner);

  const animalName = "E2E Domain Python Regius";
  await page.goto("/animals");
  await createReptileThroughWizard(page, { name: animalName });
  const animalsResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/animals?page=1&pageSize=25&status=active");
  expect(animalsResponse.status()).toBe(200);
  const animalsBody = await animalsResponse.json();
  const animal = animalsBody.animals.find((item) => item.name === animalName);
  expect(animal?.id).toBeTruthy();

  await page.goto("/feeding");
  await page.getByRole("button", { name: "Registra sessione" }).first().click();
  const feedingDialog = page.getByRole("dialog");
  await expect(feedingDialog).toBeVisible();
  await feedingDialog.getByRole("checkbox", { name: new RegExp(animalName) }).check();
  await feedingDialog.getByLabel("Esito").selectOption("ate");
  await feedingDialog.getByRole("textbox", { name: "Alimento" }).fill("Rat");
  const feedingCreatedResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" && response.url().includes("/api/v1/feeding-sessions") && response.status() === 201
  );
  await feedingDialog.getByRole("button", { name: "Registra sessione" }).click();
  await feedingCreatedResponse;
  const feedingResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/feeding-sessions?page=1&pageSize=25");
  expect(feedingResponse.status()).toBe(200);
  const feedingBody = await feedingResponse.json();
  const feedingEntry = feedingBody.sessions.flatMap((session) => session.entries).find((entry) => entry.animal?.name === animalName && entry.outcome === "ate" && entry.foodType === "Rat");
  expect(feedingEntry?.outcome).toBe("ate");
  expect(feedingEntry?.foodType).toBe("Rat");

  await page.getByRole("button", { name: "Modifica" }).click();
  const feedingEditDialog = page.getByRole("dialog");
  await feedingEditDialog.getByLabel("Esito").selectOption("refused");
  const feedingUpdatedResponse = page.waitForResponse((response) =>
    response.request().method() === "PATCH" &&
    response.url().includes("/api/v1/feeding-entries/" + feedingEntry.id) &&
    response.status() === 200
  );
  await feedingEditDialog.getByRole("button", { name: "Salva modifiche" }).click();
  await feedingUpdatedResponse;
  const editedFeedings = await page.context().request.get("http://127.0.0.1:4173/api/v1/feeding-sessions?page=1&pageSize=25");
  const editedEntry = (await editedFeedings.json()).sessions.flatMap((session) => session.entries).find((entry) => entry.id === feedingEntry?.id);
  expect(editedEntry?.outcome).toBe("refused");

  const feedingDeleteDialog = page.getByRole("dialog", { name: "Elimina registrazione alimentazione" });
  const feedingDeletedResponse = page.waitForResponse((response) =>
    response.request().method() === "DELETE" &&
    response.url().includes("/api/v1/feeding-entries/" + feedingEntry.id)
  );
  await page.getByRole("button", { name: "Elimina" }).click();
  await feedingDeleteDialog.getByRole("button", { name: "Elimina registrazione", exact: true }).click();
  const feedingDeleteResult = await feedingDeletedResponse;
  expect(feedingDeleteResult.status()).toBe(204);
  const deletedFeedings = await page.context().request.get("http://127.0.0.1:4173/api/v1/feeding-sessions?page=1&pageSize=25");
  expect((await deletedFeedings.json()).sessions.flatMap((session) => session.entries).some((entry) => entry.id === feedingEntry.id)).toBe(false);

  await page.goto("/tasks?create=1");
  const taskDialog = page.getByRole("dialog");
  await taskDialog.getByLabel("Titolo attività").fill("E2E Task follow-up");
  await taskDialog.getByLabel("Cerca scheda animale").fill(animalName);
  await taskDialog.getByRole("combobox", { name: "Scheda animale" }).selectOption(animal.id);
  const taskCreatedResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    response.url().endsWith("/api/v1/tasks")
  );
  await taskDialog.getByRole("button", { name: "Salva modifiche" }).click();
  const taskCreateResult = await taskCreatedResponse;
  expect(taskCreateResult.status()).toBe(201);
  const tasksResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/tasks?page=1&pageSize=25&status=open");
  expect(tasksResponse.status()).toBe(200);
  const tasksBody = await tasksResponse.json();
  const task = tasksBody.tasks.find((item) => item.title === "E2E Task follow-up");
  expect(task?.id).toBeTruthy();
  // Scope the completion action to the target row: other open tasks can expose
  // the same accessible name, otherwise the test may complete the wrong task.
  const taskRow = page.locator(".operation-task-row").filter({ hasText: "E2E Task follow-up" });
  await expect(taskRow).toBeVisible();
  const taskCompletedResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    response.url().includes("/api/v1/tasks/" + task.id + "/complete")
  );
  await taskRow.getByRole("button", { name: "Completa attività: E2E Task follow-up", exact: true }).click();
  const completionDialog = page.getByRole("dialog", { name: "Completa attività" });
  await expect(completionDialog).toBeVisible();
  await completionDialog.getByRole("button", { name: "Completa attività", exact: true }).click();
  const completionResponse = await taskCompletedResponse;
  expect(completionResponse.status()).toBe(200);
  const completedTasksResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/tasks?page=1&pageSize=25&status=completed");
  expect((await completedTasksResponse.json()).tasks.some((item) => item.id === task.id && item.status === "completed")).toBe(true);

  await page.goto("/finance");
  await expect(page.getByRole("button", { name: "Movimenti" })).toBeVisible();
  await expect(page.locator(".finance-kpi-grid")).toBeVisible();
  await page.getByRole("button", { name: "Nuova voce" }).click();
  const financeDialog = page.getByRole("dialog");
  await expect(financeDialog.getByLabel("Tipo")).toBeVisible();
  await financeDialog.getByLabel("Tipo").selectOption("expense");
  await financeDialog.getByLabel("Importo").fill("12,50");
  await financeDialog.getByLabel("Valuta").selectOption("EUR");
  await financeDialog.getByLabel("Categoria").fill("Test E2E");
  await financeDialog.getByLabel("Descrizione").fill("E2E veterinary expense");
  await financeDialog.getByRole("combobox", { name: "Scheda animale" }).selectOption(animal.id);
  const financeCreatedResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    response.url().endsWith("/api/v1/finance/entries")
  );
  await financeDialog.getByRole("button", { name: "Salva modifiche" }).click();
  const financeCreateResult = await financeCreatedResponse;
  expect(financeCreateResult.status()).toBe(201);
  const financeResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/finance/entries?page=1&pageSize=25&currency=EUR&sort=desc");
  expect(financeResponse.status()).toBe(200);
  const financeBody = await financeResponse.json();
  expect(financeBody.entries.some((entry) => entry.description === "E2E veterinary expense" && entry.amountCents === "1250")).toBe(true);
  expect(financeBody.entries.every((entry) => entry.currency === "EUR")).toBe(true);
  await page.getByRole("button", { name: "Budget" }).click();
  await expect(page.getByText("Budget e spesa effettiva")).toBeVisible();
  await page.getByRole("button", { name: "Ricorrenze" }).click();
  await expect(page.getByText("Regole di ricorrenza")).toBeVisible();
  await page.getByRole("button", { name: "Redditività" }).click();
  await expect(page.getByText("Analisi dei movimenti registrati")).toBeVisible();

  await page.goto("/inventory");
  // The page header and the empty-state panel both expose the same action.
  // Target the primary header action to avoid a strict-mode ambiguity.
  await page.locator(".page-header .page-actions")
    .getByRole("button", { name: "Nuovo articolo", exact: true }).click();
  const inventoryDialog = page.getByRole("dialog");
  await inventoryDialog.getByLabel("Nome articolo").fill("E2E Food Stock");
  await inventoryDialog.getByLabel("Categoria").selectOption("food");
  await inventoryDialog.getByLabel("Unità").fill("kg");
  await inventoryDialog.getByLabel("Giacenza").fill("2");
  await inventoryDialog.getByLabel("Scorta minima").fill("1");
  const inventoryCreatedResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    response.url().endsWith("/api/v1/inventory/items")
  );
  await inventoryDialog.getByRole("button", { name: "Salva modifiche" }).click();
  const inventoryCreateResult = await inventoryCreatedResponse;
  expect(inventoryCreateResult.status()).toBe(201);
  const inventoryResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/inventory/items?page=1&pageSize=25&active=true");
  expect(inventoryResponse.status()).toBe(200);
  const inventoryBody = await inventoryResponse.json();
  const stockItem = inventoryBody.items.find((item) => item.name === "E2E Food Stock");
  expect(stockItem?.id).toBeTruthy();
  expect(Number(stockItem.quantityOnHand)).toBe(2);

  // Accepted and refused offered prey both consume the selected stock item.
  await page.goto("/feeding");
  for (const outcome of ["ate", "refused"]) {
    await page.getByRole("button", { name: "Registra sessione" }).first().click();
    const preyDialog = page.getByRole("dialog");
    await preyDialog.getByRole("checkbox", { name: new RegExp(animalName) }).check();
    const mealDate = new Date(Date.now() - (outcome === "ate" ? 2 : 1) * 86_400_000);
    mealDate.setMinutes(mealDate.getMinutes() - mealDate.getTimezoneOffset());
    await preyDialog.getByLabel("Data e ora").fill(mealDate.toISOString().slice(0, 16));
    await preyDialog.getByLabel("Esito").selectOption(outcome);
    await preyDialog.getByLabel("Alimento", { exact: true }).fill("Rat");
    await preyDialog.getByLabel(/Peso alimento/).fill("120");
    await preyDialog.getByLabel("Stato della preda").selectOption("thawed");
    const inventorySelect = preyDialog.getByLabel("Collega la preda all'inventario");
    await expect(inventorySelect.locator('option[value="' + stockItem.id + '"]')).toHaveCount(1);
    await inventorySelect.selectOption(stockItem.id);
    await expect(preyDialog.getByLabel("Quantità da scaricare")).toHaveValue("0.12");
    const responsePromise = page.waitForResponse((response) =>
      response.request().method() === "POST" &&
      response.url().includes("/api/v1/feeding-sessions") &&
      response.status() === 201
    );
    await preyDialog.getByRole("button", { name: "Registra sessione" }).click();
    await responsePromise;
  }

  const stockAfterFeedingsResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/inventory/items?page=1&pageSize=100&category=food");
  const stockAfterFeedings = (await stockAfterFeedingsResponse.json()).items.find((item) => item.id === stockItem.id);
  expect(Number(stockAfterFeedings.quantityOnHand)).toBe(1.76);
  const detailedFeedingsResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/feeding-sessions?page=1&pageSize=100&animalId=" + animal.id);
  const detailedEntries = (await detailedFeedingsResponse.json()).sessions.flatMap((session) => session.entries);
  expect(detailedEntries.filter((entry) => entry.inventoryDeducted).length).toBe(2);
  expect(detailedEntries.filter((entry) => entry.preyState === "thawed").length).toBe(2);

  await page.goto("/animals/" + animal.id);
  await page.locator(".animal-section-tabs")
    .getByRole("button", { name: "Alimentazione e crescita", exact: true }).click();
  await page.getByLabel("Intervallo previsto (giorni)").fill("14");
  const intervalSave = page.waitForResponse((response) =>
    response.request().method() === "PATCH" &&
    response.url().endsWith("/api/v1/animals/" + animal.id) &&
    response.status() === 200
  );
  await page.getByRole("button", { name: "Salva intervallo" }).click();
  await intervalSave;
  const feedingSummaryResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/animals/" + animal.id + "/feeding-summary");
  const feedingSummary = await feedingSummaryResponse.json();
  expect(feedingSummary).toMatchObject({ feedingIntervalDays: 14, acceptedCount: 1, refusedCount: 1, offeredCount: 2, consecutiveRefusals: 1 });
  expect(feedingSummary.acceptanceRate).toBe(0.5);
  expect(feedingSummary.lastAcceptedAt).toBeTruthy();
  expect(feedingSummary.nextMealAt).toBeTruthy();

  // Editing an offered meal to "not offered" restores its previously deducted stock.
  await page.goto("/feeding");
  await page.getByRole("button", { name: "Modifica" }).first().click();
  const editPreyDialog = page.getByRole("dialog");
  await editPreyDialog.getByLabel("Esito").selectOption("not_offered");
  const updatePreyResponse = page.waitForResponse((response) =>
    response.request().method() === "PATCH" &&
    response.url().includes("/api/v1/feeding-entries/") &&
    response.status() === 200
  );
  await editPreyDialog.getByRole("button", { name: "Salva modifiche" }).click();
  await updatePreyResponse;
  const restoredStockResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/inventory/items?page=1&pageSize=100&category=food");
  const restoredStock = (await restoredStockResponse.json()).items.find((item) => item.id === stockItem.id);
  expect(Number(restoredStock.quantityOnHand)).toBe(1.88);

  const deleteDeductedEntry = page.waitForResponse((response) =>
    response.request().method() === "DELETE" &&
    response.url().includes("/api/v1/feeding-entries/") &&
    response.status() === 204
  );
  await page.getByRole("button", { name: "Elimina" }).last().click();
  const deleteFeedingDialog = page.getByRole("dialog", { name: "Elimina registrazione alimentazione" });
  await deleteFeedingDialog.getByRole("button", { name: "Elimina registrazione", exact: true }).click();
  await deleteDeductedEntry;
  const stockAfterDeleteResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/inventory/items?page=1&pageSize=100&category=food");
  const stockAfterDelete = (await stockAfterDeleteResponse.json()).items.find((item) => item.id === stockItem.id);
  expect(Number(stockAfterDelete.quantityOnHand)).toBe(2);

  await page.goto("/inventory");
  const stockItemCard = page.locator(".inventory-item-card").filter({ hasText: "E2E Food Stock" });
  await expect(stockItemCard).toBeVisible();
  await stockItemCard.getByRole("button", { name: "Movimenti" }).click();

  const movementDialog = page.getByRole("dialog");
  await expect(movementDialog).toBeVisible();
  await movementDialog.getByLabel("Tipo movimento").selectOption("in");
  await movementDialog.getByLabel("Quantità del movimento (kg)").fill("1");
  await expect(movementDialog.getByTestId("inventory-resulting-balance")).toHaveAttribute("data-result-balance", "3");
  await movementDialog.getByLabel("Costo unitario (€)").fill("5.00");

  const movementCreatedResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    response.url().includes("/api/v1/inventory/items/" + stockItem.id + "/movements")
  );
  await movementDialog.getByRole("button", { name: "Registra movimento" }).click();
  const movementCreateResult = await movementCreatedResponse;
  expect(movementCreateResult.status()).toBe(201);

  await movementDialog.getByLabel("Tipo movimento").selectOption("out");
  await movementDialog.getByLabel("Quantità del movimento (kg)").fill("0.25");
  await expect(movementDialog.getByTestId("inventory-resulting-balance")).toHaveAttribute("data-result-balance", "2.75");
  const foodOutConfirmation = movementDialog.getByRole("checkbox", {
    name: "Confermo che questo scarico non è già registrato in una sessione di alimentazione."
  });
  const recordMovement = movementDialog.getByRole("button", { name: "Registra movimento" });
  await expect(foodOutConfirmation).toBeVisible();
  await expect(recordMovement).toBeDisabled();
  await foodOutConfirmation.check();
  const stockOutResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    response.url().includes("/api/v1/inventory/items/" + stockItem.id + "/movements")
  );
  await recordMovement.click();
  expect((await stockOutResponse).status()).toBe(201);

  await movementDialog.getByLabel("Tipo movimento").selectOption("adjustment");
  await movementDialog.getByLabel("Nuova giacenza rilevata (kg)").fill("2.5");
  await expect(movementDialog.getByTestId("inventory-resulting-balance")).toHaveAttribute("data-result-balance", "2.5");
  await expect(movementDialog.getByText("La rettifica sostituisce la giacenza corrente")).toBeVisible();
  const adjustmentResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    response.url().includes("/api/v1/inventory/items/" + stockItem.id + "/movements")
  );
  await recordMovement.click();
  expect((await adjustmentResponse).status()).toBe(201);

  await movementDialog.locator(".inventory-movement-history > summary").click();
  await expect(movementDialog.locator(".inventory-movement-row.is-in").filter({ hasText: "+1 kg" })).toBeVisible();
  await expect(movementDialog.locator(".inventory-movement-row.is-out").filter({ hasText: "−0,25 kg" })).toBeVisible();
  await movementDialog.getByRole("button", { name: "Chiudi" }).click();

  const movementsResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/inventory/items/" + stockItem.id + "/movements?page=1&pageSize=100");
  expect(movementsResponse.status()).toBe(200);
  const movementsBody = await movementsResponse.json();
  expect(movementsBody.movements.some((movement) => movement.movementType === "in" && Number(movement.quantity) === 1)).toBe(true);
  expect(movementsBody.movements.some((movement) => movement.movementType === "out" && Number(movement.quantity) === 0.25)).toBe(true);
  expect(movementsBody.movements.some((movement) => movement.movementType === "adjustment" && Number(movement.quantity) === 2.5)).toBe(true);

  const itemArchivedResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    response.url().includes("/api/v1/inventory/items/" + stockItem.id + "/archive")
  );
  await stockItemCard.getByRole("button", { name: "Archivia" }).click();
  const archiveItemDialog = page.getByRole("dialog", { name: "Archivia articolo" });
  await archiveItemDialog.getByRole("button", { name: "Archivia articolo", exact: true }).click();
  const archiveResult = await itemArchivedResponse;
  expect(archiveResult.status()).toBe(200);
  const archivedResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/inventory/items?page=1&pageSize=25&active=false");
  expect(archivedResponse.status()).toBe(200);
  expect((await archivedResponse.json()).items.some((item) => item.id === stockItem.id && item.isActive === false)).toBe(true);
});

test("reproduction cycle, event, clutch, eggs, incubation and offspring persist", async ({ page }) => {
  // This is an intentionally end-to-end multi-step workflow against a real API,
  // worker and PostgreSQL instance; allow the full scenario to finish on CI.
  test.setTimeout(300_000);
  await signIn(page, owner);

  const parentNames = ["E2E Breeding Parent A", "E2E Breeding Parent B"];
  await page.goto("/animals");
  for (let index = 0; index < parentNames.length; index += 1) {
    await createReptileThroughWizard(page, {
      name: parentNames[index],
      sex: index === 0 ? "female" : "male",
    });
  }
  const animalsResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/animals?page=1&pageSize=100&status=active");
  const animals = (await animalsResponse.json()).animals;
  const parentA = animals.find((animal) => animal.name === parentNames[0]);
  const parentB = animals.find((animal) => animal.name === parentNames[1]);
  expect(parentA?.id).toBeTruthy();
  expect(parentB?.id).toBeTruthy();

  await page.goto("/reproduction");
  await page.getByRole("button", { name: "Nuovo ciclo" }).first().click();
  const cycleDialog = page.getByRole("dialog");
  await cycleDialog.getByLabel("Nome ciclo").fill("E2E Breeding Cycle");
  // A cycle cannot advance to the breeders step without its required start date.
  await cycleDialog.locator('input[type="date"]').first().fill(new Date().toISOString().slice(0, 10));
  await cycleDialog.getByRole("button", { name: "Continua" }).click();
  await cycleDialog.getByLabel("Cerca madre (femmina)").fill(parentNames[0]);
  const motherSelect = cycleDialog.getByRole("combobox", { name: "Madre (femmina)" });
  await expect(motherSelect.locator('option[value="' + parentA.id + '"]')).toHaveCount(1, { timeout: 30_000 });
  await motherSelect.selectOption(parentA.id);
  await cycleDialog.getByLabel("Cerca padre (maschio)").fill(parentNames[1]);
  const fatherSelect = cycleDialog.getByRole("combobox", { name: "Padre (maschio)" });
  await expect(fatherSelect.locator('option[value="' + parentB.id + '"]')).toHaveCount(1, { timeout: 30_000 });
  await fatherSelect.selectOption(parentB.id);
  await cycleDialog.getByRole("button", { name: "Continua" }).click();
  await expect(cycleDialog.getByText("Controlla prima di salvare")).toBeVisible();
  const cycleCreatePromise = page.waitForResponse((response) =>
    response.url().includes("/api/v1/reproduction-cycles") && response.request().method() === "POST"
  );
  await cycleDialog.getByRole("button", { name: "Crea ciclo" }).click();
  const cycleCreateResponse = await cycleCreatePromise;
  expect(cycleCreateResponse.status()).toBe(201);
  const createdCycle = (await cycleCreateResponse.json()).cycle;
  expect(createdCycle?.id).toBeTruthy();
  // The cycles list uses global status-priority ordering; inspect the created ID directly.
  let cycleDetailResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/reproduction-cycles/" + createdCycle.id);
  expect(cycleDetailResponse.status()).toBe(200);
  const cycle = (await cycleDetailResponse.json()).cycle;
  expect(cycle.name).toBe("E2E Breeding Cycle");

  await page.goto("/reproduction-cycles/" + cycle.id);
  await page.getByRole("button", { name: "Registra evento" }).first().click();
  const eventDialog = page.getByRole("dialog");
  await eventDialog.getByLabel("Tipo evento").selectOption("pairing");
  // The animal picker lives on step 2 of this three-step event wizard.
  await eventDialog.getByRole("button", { name: "Continua", exact: true }).click();
  await eventDialog.getByLabel("Cerca scheda animale").fill(parentNames[0]);
  const eventAnimalSelect = eventDialog.getByRole("combobox", { name: "Scheda animale" });
  await expect(eventAnimalSelect.locator('option[value="' + parentA.id + '"]')).toHaveCount(1, { timeout: 30_000 });
  await eventAnimalSelect.selectOption(parentA.id);
  await eventDialog.getByRole("button", { name: "Continua", exact: true }).click();
  const eventSubmitButton = eventDialog.getByRole("button", { name: "Registra evento", exact: true });
  // Advancing to the review step must not submit the form or start the request.
  await expect(eventDialog.getByText("Riepilogo dell'evento", { exact: true })).toBeVisible();
  await expect(eventSubmitButton).toBeEnabled();
  const eventCreatedResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    response.url().includes("/api/v1/reproduction-cycles/" + cycle.id + "/events") &&
    response.status() === 201
  );
  await eventSubmitButton.click();
  await eventCreatedResponse;
  cycleDetailResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/reproduction-cycles/" + cycle.id);
  expect((await cycleDetailResponse.json()).cycle.events.some((event) => event.eventType === "pairing")).toBe(true);

  const clutchesTab = page.getByRole("tab", { name: /^Covate/ });
  await expect(clutchesTab).toBeVisible();
  await clutchesTab.click();
  await expect(clutchesTab).toHaveAttribute("aria-selected", "true");
  const clutchesPanel = page.getByRole("tabpanel", { name: /^Covate/ });
  await expect(clutchesPanel).toBeVisible();
  // Both the panel header and its empty state expose this action. Select the
  // header action explicitly instead of creating a strict-mode ambiguity.
  const addClutchHeaderButton = clutchesPanel.locator(".panel-header")
    .getByRole("button", { name: "Aggiungi covata", exact: true });
  await expect(addClutchHeaderButton).toBeVisible();
  await addClutchHeaderButton.click();
  const clutchDialog = page.getByRole("dialog");
  await clutchDialog.getByLabel(/^Deposizione\b/).fill("2026-11-01");
  await clutchDialog.getByLabel(/^Numero uova\b/).fill("2");
  await clutchDialog.getByLabel(/^Stato\b/).fill("incubating");
  await clutchDialog.getByRole("button", { name: "Continua", exact: true }).click();
  await expect(clutchDialog.getByRole("heading", { name: "Configura l'incubazione", exact: true })).toBeVisible();
  await clutchDialog.getByLabel("Etichetta / posizione", { exact: true }).fill("E2E Incubator");
  // Advancing from incubation to review must never submit the form. This guards
  // against React reusing a button whose type changes from button to submit.
  const prematureClutchPost = page.waitForRequest((request) =>
    request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/clutches",
    { timeout: 750 }
  ).then(() => true).catch(() => false);
  await clutchDialog.getByRole("button", { name: "Continua", exact: true }).click();
  await expect(clutchDialog.getByRole("heading", { name: "Verifica i dati della covata", exact: true })).toBeVisible();
  expect(await prematureClutchPost, "The review transition must not submit the clutch form").toBe(false);
  const clutchSubmitButton = clutchDialog.getByRole("button", { name: "Registra covata", exact: true });
  await expect(clutchSubmitButton).toBeVisible();
  const clutchCreatedResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" && new URL(response.url()).pathname === "/api/v1/clutches" && response.status() === 201
  );
  await clutchSubmitButton.click();
  await clutchCreatedResponse;
  cycleDetailResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/reproduction-cycles/" + cycle.id);
  const clutch = (await cycleDetailResponse.json()).cycle.clutches.find((item) => item.incubatorLabel === "E2E Incubator");
  expect(clutch?.id).toBeTruthy();

  await page.goto("/clutches/" + clutch.id);
  // The same action is available in the page header, panel header and empty
  // state. Use the primary page-header action explicitly.
  const addEggsPageAction = page.locator(".clutch-header-actions")
    .getByRole("button", { name: "Registra uova", exact: true });
  await expect(addEggsPageAction).toBeVisible();
  await addEggsPageAction.click();
  const eggsDialog = page.getByRole("dialog");
  await eggsDialog.getByLabel(/^Codici uova\b/).fill("E2E-EGG-01\nE2E-EGG-02");
  const eggsCreatedResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    response.url().includes("/api/v1/clutches/" + clutch.id + "/eggs") &&
    response.status() === 201
  );
  await eggsDialog.getByRole("button", { name: "Salva modifiche" }).click();
  await eggsCreatedResponse;
  let clutchResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/clutches/" + clutch.id);
  expect((await clutchResponse.json()).clutch.eggs.length).toBe(2);

  const monitoringTab = page.getByRole("tab", { name: /^Monitoraggio/ });
  await expect(monitoringTab).toBeVisible();
  await monitoringTab.click();
  await expect(monitoringTab).toHaveAttribute("aria-selected", "true");
  const monitoringPanel = page.getByRole("tabpanel", { name: /^Monitoraggio/ });
  await expect(monitoringPanel).toBeVisible();
  // The empty state repeats the action from the panel header; scope to the
  // header to keep the action unique when no incubation logs exist yet.
  const addIncubationLogButton = monitoringPanel.locator(".incubation-logs-panel .panel-header")
    .getByRole("button", { name: "Aggiungi misurazione", exact: true });
  await expect(addIncubationLogButton).toBeVisible();
  await addIncubationLogButton.click();
  const incubationDialog = page.getByRole("dialog");
  await incubationDialog.getByLabel(/^Temperatura \(°C\)/).fill("31");
  await incubationDialog.getByLabel(/^Umidità \(%\)/).fill("70");
  const incubationCreatedResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    response.url().includes("/api/v1/clutches/" + clutch.id + "/incubation-logs") &&
    response.status() === 201
  );
  await incubationDialog.getByRole("button", { name: "Salva modifiche" }).click();
  await incubationCreatedResponse;
  clutchResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/clutches/" + clutch.id);
  const clutchDetail = (await clutchResponse.json()).clutch;
  expect(clutchDetail.incubationLogs.some((log) => Number(log.temperatureC) === 31 && Number(log.humidityPct) === 70)).toBe(true);

  await page.goto("/reproduction-cycles/" + cycle.id);
  const offspringTab = page.getByRole("tab", { name: /^Nascite/ });
  await expect(offspringTab).toBeVisible();
  await offspringTab.click();
  await expect(offspringTab).toHaveAttribute("aria-selected", "true");
  const offspringPanel = page.getByRole("tabpanel", { name: /^Nascite/ });
  await expect(offspringPanel).toBeVisible();
  // The header and empty state both provide this action when there are no
  // offspring yet; target the named panel header rather than relying on order.
  const addOffspringHeaderButton = offspringPanel.locator(".panel-header")
    .getByRole("button", { name: "Aggiungi gruppo", exact: true });
  await expect(addOffspringHeaderButton).toBeVisible();
  await addOffspringHeaderButton.click();
  // There are several dialogs in this long reproduction flow. Resolve the
  // offspring editor by its accessible name instead of selecting the first
  // dialog currently attached to the page.
  const offspringDialog = page.getByRole("dialog", { name: "Aggiungi gruppo di nati", exact: true });
  await expect(offspringDialog).toBeVisible();
  await offspringDialog.getByRole("textbox", { name: "Data nascita", exact: true }).fill("2026-11-02");
  await offspringDialog.getByLabel(/^Numero esemplari\b/).fill("2");
  await offspringDialog.getByRole("button", { name: "Continua" }).click();
  const clutchSelect = offspringDialog.getByRole("combobox", { name: "Covate", exact: true });
  await expect(clutchSelect).toBeVisible();
  await expect(clutchSelect.locator(`option[value="${clutch.id}"]`)).toHaveCount(1);
  await clutchSelect.selectOption(clutch.id);
  await offspringDialog.getByRole("button", { name: "Continua" }).click();
  await expect(offspringDialog.getByText("Riepilogo dei nuovi nati")).toBeVisible();
  const registerOffspringButton = offspringDialog.getByRole("button", { name: "Registra gruppo", exact: true });
  await expect(registerOffspringButton).toBeVisible();
  await expect(registerOffspringButton).toBeEnabled();
  const offspringCreatedResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    response.url().endsWith("/api/v1/offspring-batches") &&
    response.status() === 201
  );
  await registerOffspringButton.click();
  await offspringCreatedResponse;
  cycleDetailResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/reproduction-cycles/" + cycle.id);
  const cycleAfterBirth = (await cycleDetailResponse.json()).cycle;
  const batch = cycleAfterBirth.offspringBatches.find((item) => Number(item.count) === 2);
  expect(batch?.id).toBeTruthy();

  // Open the per-batch conversion form before filling its fields.
  await page.getByRole("button", { name: "Crea schede animali" }).click();
  const conversionDialog = page.getByRole("dialog");
  await expect(conversionDialog).toBeVisible();
  const firstOffspring = conversionDialog.locator(".animal-editor-section").first();
  await firstOffspring.getByRole("textbox", { name: "Specie", exact: true }).fill("Python regius");
  await firstOffspring.getByRole("textbox", { name: "Nome", exact: true }).fill("E2E Baby 1");
  await conversionDialog.getByRole("button", { name: "Aggiungi piccolo" }).click();
  const secondOffspring = conversionDialog.locator(".animal-editor-section").last();
  await secondOffspring.getByRole("textbox", { name: "Specie", exact: true }).fill("Python regius");
  await secondOffspring.getByRole("textbox", { name: "Nome", exact: true }).fill("E2E Baby 2");
  const conversionResponsePromise = page.waitForResponse((response) =>
    response.url().includes("/api/v1/offspring-batches/" + batch.id + "/animals") &&
    response.request().method() === "POST"
  );
  await conversionDialog.getByRole("button", { name: "Rivedi 2 schede" }).click();
  await expect(conversionDialog.getByRole("heading", { name: "Controlla le schede da creare" })).toBeVisible();
  await expect(conversionDialog.getByText("E2E Baby 1", { exact: true })).toBeVisible();
  await expect(conversionDialog.getByText("E2E Baby 2", { exact: true })).toBeVisible();
  await conversionDialog.getByRole("button", { name: "Crea 2 schede animali" }).click();
  const babiesResponse = await conversionResponsePromise;
  expect(babiesResponse.status(), await babiesResponse.text()).toBe(201);
  const converted = await babiesResponse.json();
  expect(converted.animals).toHaveLength(2);
  expect(converted.animals.map((animal) => animal.originOffspringBatchId)).toEqual([batch.id, batch.id]);
  expect(converted.animals.map((animal) => animal.originClutchId)).toEqual([clutch.id, clutch.id]);
  const animalsAfterConversion = await page.context().request.get("http://127.0.0.1:4173/api/v1/animals?page=1&pageSize=100&status=active");
  const babyNames = (await animalsAfterConversion.json()).animals.map((item) => item.name);
  expect(babyNames).toEqual(expect.arrayContaining(["E2E Baby 1", "E2E Baby 2"]));
});

test("private document upload, expiry filters, metadata edit, download and delete", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, owner);

  const animalName = "E2E Document Python";
  await page.goto("/animals");
  const { animal } = await createReptileThroughWizard(page, { name: animalName });
  expect(animal?.id).toBeTruthy();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/documents");
  await page.getByRole("button", { name: "Carica documento" }).first().click();
  const uploadDialog = page.getByRole("dialog");
  await expect(uploadDialog).toBeVisible();

  const mobileDialog = await uploadDialog.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { height: rect.height, viewportHeight: document.documentElement.clientHeight };
  });
  expect(mobileDialog.height).toBeGreaterThanOrEqual(mobileDialog.viewportHeight - 2);

  const uploadActions = uploadDialog.locator(".document-upload-actions");
  await expect(uploadActions).toBeVisible();
  expect(await uploadActions.evaluate((element) => getComputedStyle(element).position)).toBe("sticky");

  await uploadDialog.getByRole("radio", { name: "Ciclo riproduttivo" }).check();
  await expect(uploadDialog.getByRole("combobox", { name: "Cicli" })).toBeVisible();
  await uploadDialog.getByRole("radio", { name: "Animale" }).check();
  await expect(uploadDialog.getByRole("combobox", { name: "Scheda animale" })).toBeVisible();

  await uploadDialog.getByLabel("File").setInputFiles({
    name: "e2e-veterinary-record.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF", "utf8")
  });
  await expect(uploadDialog.locator(".document-selected-file").getByText("e2e-veterinary-record.pdf", { exact: true })).toBeVisible();
  await expect(uploadDialog.locator(".document-selected-file")).toBeVisible();
  await uploadDialog.getByLabel("Categoria").selectOption("veterinary_report");
  await uploadDialog.getByRole("searchbox", { name: "Cerca scheda animale", exact: true }).fill(animalName);
  const animalLinkSelect = uploadDialog.getByRole("combobox", { name: "Scheda animale" });
  await expect(animalLinkSelect.locator('option[value="' + animal.id + '"]')).toHaveCount(1, { timeout: 30_000 });
  await animalLinkSelect.selectOption(animal.id);
  await expect(uploadDialog.getByRole("button", { name: "Carica documento" })).toBeEnabled();

  const uploadResponsePromise = page.waitForResponse((response) =>
    response.url().includes("/api/v1/documents") && response.request().method() === "POST"
  );
  await uploadDialog.getByRole("button", { name: "Carica documento" }).click();
  const uploadResponse = await uploadResponsePromise;
  expect(uploadResponse.status()).toBe(201);
  // The filename also appears in the upload summary while the dialog closes.
  // Assert the persisted card heading instead of querying the whole page.
  const uploadedDocumentCard = page.locator(".document-card").filter({ hasText: "e2e-veterinary-record.pdf" });
  await expect(uploadedDocumentCard).toHaveCount(1);
  await expect(uploadedDocumentCard.getByRole("heading", { name: "e2e-veterinary-record.pdf", exact: true })).toBeVisible();

  const documentsResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/documents?page=1&pageSize=25&animalId=" + animal.id);
  expect(documentsResponse.status()).toBe(200);
  const document = (await documentsResponse.json()).documents.find((item) => item.originalFilename === "e2e-veterinary-record.pdf");
  expect(document?.id).toBeTruthy();
  expect(document?.mimeType).toBe("application/pdf");

  const documentCard = uploadedDocumentCard;
  await documentCard.getByRole("button", { name: "Modifica" }).click();
  const documentEditDialog = page.getByRole("dialog");
  await documentEditDialog.getByLabel("Categoria").fill("Clinico");
  await documentEditDialog.getByLabel("Scadenza (facoltativa)").fill("2020-01-01");
  const documentUpdatedResponsePromise = page.waitForResponse((response) =>
    response.url().endsWith("/api/v1/documents/" + document.id) &&
    response.request().method() === "PATCH" &&
    response.status() === 200
  );
  await documentEditDialog.getByRole("button", { name: "Salva modifiche", exact: true }).click();
  await documentUpdatedResponsePromise;

  const updatedDocuments = await page.context().request.get("http://127.0.0.1:4173/api/v1/documents?page=1&pageSize=25&animalId=" + animal.id);
  expect((await updatedDocuments.json()).documents.find((item) => item.id === document.id)?.category).toBe("Clinico");

  await page.getByLabel("Filtra per scadenza").selectOption("expired");
  await expect(documentCard.getByText("Scaduto il")).toBeVisible();
  const expiredDocuments = await page.context().request.get(
    "http://127.0.0.1:4173/api/v1/documents?page=1&pageSize=25&animalId=" + animal.id + "&expiry=expired"
  );
  expect(expiredDocuments.status()).toBe(200);
  expect((await expiredDocuments.json()).documents.some((item) => item.id === document.id)).toBe(true);
  await expect(page.getByRole("button", { name: "Scaduti" }).first()).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await documentCard.getByRole("button", { name: "Scarica" }).click();
  const download = await downloadPromise;
  const downloadPath = path.join("test-results", "exports", download.suggestedFilename());
  await mkdir(path.dirname(downloadPath), { recursive: true });
  await download.saveAs(downloadPath);
  expect((await readFile(downloadPath)).subarray(0, 4).toString("ascii")).toBe("%PDF");

  const deleteDocumentResponsePromise = page.waitForResponse((response) =>
    response.url().includes("/api/v1/documents/" + document.id) &&
    response.request().method() === "DELETE" &&
    response.status() === 202
  );
  await documentCard.getByRole("button", { name: "Elimina" }).click();
  const deleteDocumentDialog = page.getByRole("dialog", { name: "Elimina documento" });
  await deleteDocumentDialog.getByRole("button", { name: "Elimina documento", exact: true }).click();
  await deleteDocumentResponsePromise;
  const remainingDocuments = await page.context().request.get("http://127.0.0.1:4173/api/v1/documents?page=1&pageSize=25&animalId=" + animal.id);
  expect((await remainingDocuments.json()).documents.some((item) => item.id === document.id)).toBe(false);
});
test("profile and language preferences persist across reloads", async ({ page }) => {
  await signIn(page, owner);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/settings");
  // The account default must be light even when the host/browser prefers dark.
  await expect.poll(() => page.locator("html").getAttribute("data-theme")).toBe("light");
  const preferenceForm = page.locator("#display-preferences form");
  await page.getByLabel("Nome visualizzato").fill("Vivarqo E2E User");
  const profilePatchPromise = page.waitForResponse((response) =>
    response.url().endsWith("/api/v1/account") && response.request().method() === "PATCH"
  );
  await page.getByRole("button", { name: "Salva modifiche" }).first().click();
  expect((await profilePatchPromise).status()).toBe(200);
  const profileResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/auth/me");
  expect(profileResponse.status()).toBe(200);
  expect((await profileResponse.json()).user.displayName).toBe("Vivarqo E2E User");

  const englishLocalePromise = page.waitForResponse((response) =>
    response.url().endsWith("/api/v1/account") && response.request().method() === "PATCH"
  );
  await page.getByLabel("Lingua").selectOption("en");
  await preferenceForm.getByRole("button", { name: /^(Save|Salva)( changes| modifiche)?$/ }).click();
  expect((await englishLocalePromise).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  const englishSession = await page.context().request.get("http://127.0.0.1:4173/api/v1/auth/me");
  expect((await englishSession.json()).user.locale).toBe("en");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

  const italianLocalePromise = page.waitForResponse((response) =>
    response.url().endsWith("/api/v1/account") && response.request().method() === "PATCH"
  );
  await page.getByLabel("Language").selectOption("it");
  await preferenceForm.getByRole("button", { name: /^(Save|Salva)( changes| modifiche)?$/ }).click();
  expect((await italianLocalePromise).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Impostazioni" })).toBeVisible();
  const italianSession = await page.context().request.get("http://127.0.0.1:4173/api/v1/auth/me");
  expect((await italianSession.json()).user.locale).toBe("it");

  await preferenceForm.getByLabel("Tema").selectOption("dark");
  await expect(preferenceForm.getByLabel("Tema")).toHaveValue("dark");
  const darkThemeResponse = page.waitForResponse((response) =>
    response.url().endsWith("/api/v1/account/preferences") && response.request().method() === "PATCH"
  );
  await preferenceForm.getByRole("button", { name: /^(Save|Salva)( changes| modifiche)?$/ }).click();
  expect((await darkThemeResponse).status()).toBe(200);
  const darkThemePreferences = await page.context().request.get("http://127.0.0.1:4173/api/v1/account/preferences");
  expect((await darkThemePreferences.json()).preferences.theme).toBe("dark");
  await expect.poll(() => page.locator("html").getAttribute("data-theme")).toBe("dark");

  await preferenceForm.getByLabel("Pagina iniziale").selectOption("animals");
  await preferenceForm.getByLabel("Unità peso").selectOption("kg");
  await preferenceForm.getByLabel("Unità temperatura").selectOption("f");
  await preferenceForm.getByLabel("Formato data").selectOption("dd/MM/yyyy");
  await preferenceForm.getByLabel("Tabelle compatte").check();
  const advancedPreferencesPromise = page.waitForResponse((response) =>
    response.url().endsWith("/api/v1/account/preferences") && response.request().method() === "PATCH"
  );
  await preferenceForm.getByRole("button", { name: /^(Save|Salva)( changes| modifiche)?$/ }).click();
  expect((await advancedPreferencesPromise).status()).toBe(200);
  const advancedPreferencesResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/account/preferences");
  expect((await advancedPreferencesResponse.json()).preferences).toMatchObject({
    weightUnit: "kg", temperatureUnit: "f", dateFormat: "dd/MM/yyyy",
    defaultLandingPage: "animals", compactTables: true, theme: "dark"
  });

  await preferenceForm.getByLabel("Pagina iniziale").selectOption("today");
  await preferenceForm.getByLabel("Unità peso").selectOption("g");
  await preferenceForm.getByLabel("Unità temperatura").selectOption("c");
  await preferenceForm.getByLabel("Formato data").selectOption("locale");
  await preferenceForm.getByLabel("Tabelle compatte").uncheck();
  const restorePreferencesPromise = page.waitForResponse((response) =>
    response.url().endsWith("/api/v1/account/preferences") && response.request().method() === "PATCH"
  );
  await preferenceForm.getByRole("button", { name: /^(Save|Salva)( changes| modifiche)?$/ }).click();
  expect((await restorePreferencesPromise).status()).toBe(200);

  await page.emulateMedia({ colorScheme: "dark" });
  await preferenceForm.getByLabel("Tema").selectOption("light");
  const lightThemeResponse = page.waitForResponse((response) =>
    response.url().endsWith("/api/v1/account/preferences") && response.request().method() === "PATCH"
  );
  await preferenceForm.getByRole("button", { name: /^(Save|Salva)( changes| modifiche)?$/ }).click();
  expect((await lightThemeResponse).status()).toBe(200);
  const lightThemePreferences = await page.context().request.get("http://127.0.0.1:4173/api/v1/account/preferences");
  expect((await lightThemePreferences.json()).preferences.theme).toBe("light");
  // An explicit light selection must remain light regardless of later OS changes.
  await expect.poll(() => page.locator("html").getAttribute("data-theme")).toBe("light");

  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => page.locator("html").getAttribute("data-theme")).toBe("light");
  await page.reload();
  await expect.poll(() => page.locator("html").getAttribute("data-theme")).toBe("light");
});

test("revoked sessions are rejected by the next authenticated request", async ({ page }) => {
  await signIn(page, owner);
  await page.goto("/settings");
  const revokeResponsePromise = page.waitForResponse((response) =>
    response.url().endsWith("/api/v1/auth/sessions/revoke-all") && response.request().method() === "POST"
  );
  await page.getByRole("button", { name: "Revoca tutte le sessioni" }).click();
  const revokeDialog = page.getByRole("dialog", { name: "Conferma revoca sessioni" });
  await revokeDialog.getByRole("button", { name: "Revoca tutte le sessioni" }).click();
  expect((await revokeResponsePromise).status()).toBe(200);
  await page.waitForURL((url) => url.pathname === "/login");
  await expect(page.getByRole("heading", { name: "Bentornato" })).toBeVisible();
  const revokedSessionResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/animals?page=1&pageSize=1");
  expect(revokedSessionResponse.status()).toBe(401);
});


// Each viewport is its own Playwright test. A failure on one device cannot suppress
// diagnostics and screenshots for the other four. A failing route is recorded and the
// remaining paths at that viewport are still exercised.
const responsiveViewports = [
  { name: "desktop-1440x900", width: 1440, height: 900 },
  { name: "laptop-1280x800", width: 1280, height: 800 },
  { name: "tablet-1024x768", width: 1024, height: 768 },
  { name: "mobile-390x844", width: 390, height: 844 },
  { name: "mobile-320x700", width: 320, height: 700 }
];
const responsiveRoutes = [
  "today", "animals", "feeding", "feeding?create=1", "tasks", "calendar",
  "reproduction", "clutches", "inventory", "documents", "finance", "settings",
  "settings/notifications", "notifications", "billing", "imports", "exports"
];

for (const viewport of responsiveViewports) {
  test("responsive viewport " + viewport.name, async ({ page }) => {
    test.setTimeout(240_000);
    await signIn(page, owner);
    const animalResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/animals?page=1&pageSize=1&status=all");
    let firstAnimal = (await animalResponse.json()).animals?.[0];
    if (!firstAnimal) {
      // Responsive checks must exercise the real table/card layout even when
      // this viewport test starts before the other E2E flows have created data.
      const csrfResponse = await page.context().request.get("http://127.0.0.1:4173/api/v1/auth/csrf");
      expect(csrfResponse.status()).toBe(200);
      const { csrfToken } = await csrfResponse.json();
      const fixtureResponse = await page.context().request.post("http://127.0.0.1:4173/api/v1/animals", {
        headers: { "X-CSRF-Token": csrfToken },
        data: {
          name: "E2E Responsive Fixture " + viewport.name,
          category: "reptiles",
          species: "Python regius",
          sex: "unknown",
          domainProfile: { brumation: "not_applicable" }
        }
      });
      expect(fixtureResponse.status(), await fixtureResponse.text()).toBe(201);
      firstAnimal = (await fixtureResponse.json()).animal;
    }
    const routes = ["animals/" + firstAnimal.id, ...responsiveRoutes];
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    if (viewport.width > 760 && viewport.width <= 1024) {
      await expect.poll(() => page.locator(".sidebar").evaluate((element) => element.getBoundingClientRect().width), {
        timeout: 5_000, intervals: [50, 100, 200]
      }).toBeLessThanOrEqual(80);
      await expect.poll(() => page.locator(".main-column").evaluate((element) =>
        Number.parseFloat(getComputedStyle(element).marginLeft)
      ), { timeout: 5_000, intervals: [50, 100, 200] }).toBeLessThanOrEqual(80);
      const tabletNavigation = await page.evaluate(() => ({
        sidebarWidth: document.querySelector(".sidebar")?.getBoundingClientRect().width ?? 0,
        contentMargin: Number.parseFloat(getComputedStyle(document.querySelector(".main-column")).marginLeft)
      }));
      expect(tabletNavigation.sidebarWidth, "tablet navigation must remain compact").toBeLessThanOrEqual(80);
      expect(tabletNavigation.contentMargin, "tablet content must not reserve a full-width sidebar").toBeLessThanOrEqual(80);
    }
    const failures = [];
    for (const route of routes) {
      try {
        await page.goto("/" + route);
        await expect(route.startsWith("animals/") ? page.locator(".animal-hero h1") : page.locator(".page-header h1").first()).toBeVisible({ timeout: 10_000 });
        if (route === "feeding?create=1") {
          const dialog = page.getByRole("dialog", { name: "Registrazione multipla" });
          await expect(dialog).toBeVisible();
          await expect(dialog.locator(".feeding-animal-picker .animal-option").first()).toBeVisible();
          const firstAnimalOption = dialog.locator(".feeding-animal-picker .animal-option").first();
          await firstAnimalOption.locator('input[type="checkbox"]').check();
          await expect(firstAnimalOption.locator('input[type="checkbox"]')).toBeChecked();
          await dialog.getByRole("button", { name: "Continua", exact: true }).click();
          await expect(dialog.locator(".feeding-common-grid")).toBeVisible();
          const dialogLayout = await dialog.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            const content = element.querySelector(".modal-content");
            const formGrid = element.querySelector(".feeding-common-grid");
            return {
              height: rect.height,
              viewportHeight: document.documentElement.clientHeight,
              contentOverflowY: content ? getComputedStyle(content).overflowY : "",
              gridColumns: formGrid ? getComputedStyle(formGrid).gridTemplateColumns.split(" ").length : 0
            };
          });
          expect(dialogLayout.height).toBeLessThanOrEqual(dialogLayout.viewportHeight + 1);
          expect(["auto", "scroll"]).toContain(dialogLayout.contentOverflowY);
          if (viewport.width <= 760) expect(dialogLayout.gridColumns).toBe(1);
          await dialog.getByRole("button", { name: "Continua", exact: true }).click();
          const submit = dialog.getByRole("button", { name: "Registra sessione" }).last();
          await expect(submit).toBeVisible();
          const submitSize = await submit.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return { width: rect.width, height: rect.height };
          });
          expect(submitSize.height).toBeGreaterThanOrEqual(44);
        }

        if (route === "inventory") {
          const itemCards = page.locator(".inventory-item-card");
          if (await itemCards.count() === 0) {
            await page.locator("header").filter({ hasText: "Risorse /" })
              .getByRole("button", { name: "Nuovo articolo", exact: true }).click();
            const createInventoryDialog = page.getByRole("dialog");
            await createInventoryDialog.getByLabel("Nome articolo").fill("E2E Responsive Inventory " + viewport.name);
            await createInventoryDialog.getByLabel("Categoria").selectOption("food");
            await createInventoryDialog.getByLabel("Unità").fill("unità");
            await createInventoryDialog.getByLabel("Giacenza").fill("3");
            await createInventoryDialog.getByLabel("Scorta minima").fill("1");
            const inventoryCreated = page.waitForResponse((response) =>
              response.request().method() === "POST" &&
              new URL(response.url()).pathname === "/api/v1/inventory/items" &&
              response.status() === 201
            );
            await createInventoryDialog.locator("form").getByRole("button").last().click();
            await inventoryCreated;
            await expect(itemCards.first()).toBeVisible();
          }
          const inventoryCard = itemCards.first();
          await inventoryCard.getByRole("button", { name: "Movimenti" }).click();
          const movementDialog = page.locator(".inventory-movements-modal");
          await expect(movementDialog).toBeVisible();
          await expect(movementDialog.locator(".inventory-movement-balance")).toBeVisible();
          await expect(movementDialog.locator(".inventory-movement-form")).toBeVisible();
          const movementGrid = movementDialog.locator(".inventory-movement-form .form-grid").first();
          if (viewport.width <= 760) {
            const columns = await movementGrid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);
            expect(columns, "inventory movement fields must stack on mobile").toBe(1);
          }
          const movementHistory = movementDialog.locator(".inventory-movement-history");
          await movementHistory.locator("summary").click();
          await expect(movementHistory).toContainText(/Cronologia movimenti|Movement history/);
          await movementDialog.getByRole("button", { name: "Chiudi" }).click();
        }

        if (route === "animals") {
          // The animal list defaults to active records, but a newly seeded E2E
          // workspace may only have historical (sold/archived) animals.
          // Include every status before asserting the table layout.
          if (route === "animals") {
            await page.locator(".animal-status-tabs").getByRole("button", { name: "Tutti" }).click();
            await page.getByRole("button", { name: "Tabella", exact: true }).click();
          }
          const table = page.locator(".table-wrap .data-table");
          await expect(table).toBeVisible({ timeout: 10_000 });
          await expect.poll(() => page.locator(".table-wrap").evaluate((wrapper) =>
            (wrapper.scrollWidth > wrapper.clientWidth + 2) === (wrapper.getAttribute("data-overflow") === "true")
          )).toBe(true);

          if (route === "animals") {
            await expect.poll(() => page.locator(".table-wrap tbody tr:not(.data-table-empty)").count()).toBeGreaterThan(0);
          }

          const tableLayout = await page.locator(".table-wrap").evaluate((wrapper) => {
            const tableElement = wrapper.querySelector("table");
            const firstRow = wrapper.querySelector("tbody tr:not(.data-table-empty)");
            return {
              overflow: wrapper.getAttribute("data-overflow"),
              wrapperTabIndex: wrapper.tabIndex,
              tableDisplay: tableElement ? getComputedStyle(tableElement).display : "",
              rowDisplay: firstRow ? getComputedStyle(firstRow).display : "",
              labels: Array.from(firstRow?.querySelectorAll("td[data-label]") ?? []).map((cell) => ({
                label: cell.getAttribute("data-label"),
                visualLabel: getComputedStyle(cell, "::before").content
              }))
            };
          });

          if (viewport.width <= 760) {
            expect(tableLayout.tableDisplay, "mobile tables must use the card layout").toBe("block");
            expect(tableLayout.rowDisplay, "each table row must be a card").toBe("grid");
            expect(tableLayout.labels.length, "each mobile cell must expose its column label").toBeGreaterThan(0);
            expect(tableLayout.labels.every((cell) => cell.label && cell.visualLabel.includes(cell.label))).toBe(true);

            const actionButtons = page.locator(".table-wrap .row-actions button");
            for (let index = 0; index < await actionButtons.count(); index += 1) {
              const button = actionButtons.nth(index);
              await expect(button).toBeVisible();
              // Center each action in the usable viewport. scrollIntoViewIfNeeded()
              // considers viewport intersection but does not account for fixed overlays.
              await button.evaluate((element) => element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }));
              const hitTarget = await button.evaluate((element) => {
                const rect = element.getBoundingClientRect();
                const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
                const bottomNav = document.querySelector(".mobile-bottom-nav");
                const bottomNavTop = bottomNav?.getBoundingClientRect().top ?? document.documentElement.clientHeight;
                return {
                  width: rect.width,
                  height: rect.height,
                  insideViewport: rect.left >= 0 && rect.right <= document.documentElement.clientWidth,
                  aboveBottomNavigation: rect.bottom <= bottomNavTop + 1,
                  receivesPointer: Boolean(hit && (hit === element || element.contains(hit))),
                  coveredBy: hit && hit !== element && !element.contains(hit)
                    ? { tag: hit.tagName, className: typeof hit.className === "string" ? hit.className : "", ariaLabel: hit.getAttribute("aria-label") }
                    : null
                };
              });
              expect(hitTarget.width, "table action target width").toBeGreaterThanOrEqual(44);
              expect(hitTarget.height, "table action target height").toBeGreaterThanOrEqual(44);
              expect(hitTarget.insideViewport, "table action must stay within the viewport").toBe(true);
              expect(hitTarget.aboveBottomNavigation, "table action must be in the unobstructed area above the bottom navigation").toBe(true);
              expect(hitTarget.receivesPointer, `table action must receive pointer events; covered by ${JSON.stringify(hitTarget.coveredBy)}`).toBe(true);
            }
          } else if (tableLayout.overflow === "true") {
            await expect(page.locator(".table-scroll-hint")).toBeVisible();
            expect(tableLayout.wrapperTabIndex).toBe(0);
          }

          if (route === "animals" && viewport.width === 1024) {
            expect(tableLayout.overflow).toBe("true");
            await expect(page.locator(".table-scroll-hint")).toBeVisible();
          }
        }

        if (route === "finance") {
          const financePanel = page.locator(".finance-movements-panel");
          await expect(page.locator(".finance-movement-layout")).toBeVisible();
          await expect(financePanel).toBeVisible();
          await expect(page.locator(".finance-movement-filters")).toBeVisible();
          await expect.poll(async () =>
            (await financePanel.locator(".finance-entry-list").count()) +
            (await financePanel.locator(".empty-state").count())
          ).toBeGreaterThan(0);
          const financeCards = financePanel.locator(".finance-entry-card");
          if (await financeCards.count()) {
            const cardLayout = await financeCards.first().evaluate((element) => ({
              width: element.getBoundingClientRect().width,
              scrollWidth: element.scrollWidth,
              clientWidth: element.clientWidth,
              columns: getComputedStyle(element).gridTemplateColumns
            }));
            expect(cardLayout.scrollWidth).toBeLessThanOrEqual(cardLayout.clientWidth + 1);
            if (viewport.width <= 390) expect(cardLayout.columns.trim().split(/\s+/).length).toBe(1);
            else if (viewport.width <= 760) expect(cardLayout.columns.trim().split(/\s+/).length).toBe(2);
          }
        }

        if (viewport.width <= 760) {
          const bottomNav = page.locator(".mobile-bottom-nav");
          await expect(bottomNav).toBeVisible();
          const navButtons = bottomNav.locator("button");
          const navGeometry = await navButtons.evaluateAll((buttons) => buttons.map((button) => {
            const rect = button.getBoundingClientRect();
            const label = button.querySelector("span:last-child");
            return {
              left: rect.left,
              right: rect.right,
              width: rect.width,
              height: rect.height,
              text: label?.textContent?.trim() ?? "",
              accessibleName: button.getAttribute("aria-label")
            };
          }));
          expect(navGeometry).toHaveLength(5);
          for (const item of navGeometry) {
            expect(item.width, "bottom navigation hit target width").toBeGreaterThanOrEqual(44);
            expect(item.height, "bottom navigation hit target height").toBeGreaterThanOrEqual(44);
            expect(item.text.length, "bottom navigation label must remain present").toBeGreaterThan(0);
            expect(item.accessibleName, "bottom navigation must have an accessible full label").toBeTruthy();
          }
          for (let index = 1; index < navGeometry.length; index += 1) {
            expect(navGeometry[index - 1].right, "bottom navigation buttons must not overlap").toBeLessThanOrEqual(navGeometry[index].left + 1);
          }
          const bottomPadding = await page.locator(".main-column").evaluate((element) => Number.parseFloat(getComputedStyle(element).paddingBottom));
          const navHeight = await bottomNav.evaluate((element) => element.getBoundingClientRect().height);
          expect(bottomPadding, "page content must clear the fixed bottom navigation").toBeGreaterThanOrEqual(navHeight);
        }

        const dimensions = await page.evaluate(() => {
          const containers = [...document.querySelectorAll(".page-content, .page-stack, .panel, .page-header, .page-actions, .form-stack, .modal, .modal-content, .main-column, .table-wrap, .data-table")]
            .filter((element) => element instanceof HTMLElement && element.getClientRects().length > 0)
            .map((element) => {
              const style = getComputedStyle(element);
              const tableRegion = element.closest(".table-wrap");
              const tableRegionStyle = tableRegion ? getComputedStyle(tableRegion) : null;
              const accessibleTableScroller = Boolean(
                tableRegion &&
                tableRegion.getAttribute("data-overflow") === "true" &&
                tableRegion.tabIndex === 0 &&
                tableRegion.getAttribute("aria-describedby") &&
                tableRegionStyle &&
                (tableRegionStyle.overflowX === "auto" || tableRegionStyle.overflowX === "scroll")
              );
              const intentionalScroller = element.closest('.table-wrap[data-mobile-layout="scroll"], .import-preview-table-wrap, .feeding-summary-table-wrap') || accessibleTableScroller;
              return {
                tag: element.tagName.toLowerCase(),
                className: typeof element.className === "string" ? element.className : "",
                scrollWidth: element.scrollWidth,
                clientWidth: element.clientWidth,
                overflowX: style.overflowX,
                permittedScroll: Boolean(intentionalScroller)
              };
            })
            .filter((item) => item.scrollWidth > item.clientWidth + 2 && !item.permittedScroll);
          const layoutBounds = [...document.querySelectorAll(".page-content, .page-stack, .panel, .page-header, .main-column")]
            .filter((element) => element instanceof HTMLElement && element.getClientRects().length > 0)
            .map((element) => {
              const rect = element.getBoundingClientRect();
              return {
                className: typeof element.className === "string" ? element.className : "",
                left: Math.round(rect.left),
                right: Math.round(rect.right),
                position: getComputedStyle(element).position
              };
            })
            .filter((item) => item.position !== "fixed" && item.position !== "absolute" &&
              (item.left < -1 || item.right > document.documentElement.clientWidth + 1));
          return {
            viewport: document.documentElement.clientWidth,
            document: document.documentElement.scrollWidth,
            overflowContainers: containers,
            layoutBounds
          };
        });
        const folder = path.join("test-results", "responsive", viewport.name);
        await mkdir(folder, { recursive: true });
        await page.screenshot({
          path: path.join(folder, route.replaceAll("/", "-").replaceAll("?", "-").replaceAll("=", "-") + ".png"),
          fullPage: true
        });
        expect(dimensions.document, "document horizontal overflow on /" + route)
          .toBeLessThanOrEqual(dimensions.viewport + 1);
        expect(dimensions.overflowContainers, "uncontained container overflow on /" + route + ": " + JSON.stringify(dimensions.overflowContainers)).toEqual([]);
        expect(dimensions.layoutBounds, "layout containers outside the viewport on /" + route + ": " + JSON.stringify(dimensions.layoutBounds)).toEqual([]);
      } catch (error) {
        failures.push("/" + route + ": " + (error instanceof Error ? error.message : String(error)));
      }
    }
    expect(failures, "responsive failures at " + viewport.name + "; all routes were visited").toEqual([]);
  });
}


test("animal hierarchy, bulk moves, QR, printable profile and transfer workflow", async ({ page }) => {
  test.setTimeout(120_000);
  const name = "E2E Location Animal " + Date.now();
  const room = "E2E Room " + Date.now();
  const rack = "E2E Rack " + Date.now();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(page, owner);

  await page.goto("/animals");
  await createReptileThroughWizard(page, { name });

  // Location creation and bulk moves live only in Spazi, not in the Animali tools.
  await expect(page.locator("details.animal-collection-tools .panel").filter({ hasText: "Posizioni e movimentazione" })).toHaveCount(0);
  await page.goto("/spaces");
  const management = page.locator(".panel").filter({ hasText: "Gestione delle postazioni" }).last();
  await expect(management).toBeVisible();
  await management.getByLabel("Livello").selectOption("room");
  await management.getByLabel("Nome posizione").fill(room);
  await management.getByRole("button", { name: "Crea posizione" }).click();
  await expect(management.getByLabel("Destinazione").locator("option").filter({ hasText: room })).toHaveCount(1);

  await management.getByLabel("Livello").selectOption("rack");
  await management.locator(".form-grid").first().locator("select").nth(1).selectOption({ label: room });
  await management.getByLabel("Nome posizione").fill(rack);
  await management.getByRole("button", { name: "Crea posizione" }).click();
  await expect(management.getByLabel("Destinazione").locator("option").filter({ hasText: rack })).toHaveCount(1);

  const animalRow = management.locator(".record-row").filter({ hasText: name });
  await animalRow.locator('input[type="checkbox"]').check();
  await management.getByLabel("Destinazione").selectOption({ label: room + " / " + rack });
  const moveResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    new URL(response.url()).pathname === "/api/v1/animals/move" &&
    response.status() === 200
  );
  await management.getByRole("button", { name: "Sposta 1 selezionati" }).click();
  await moveResponse;

  // The hierarchical overview must reflect locations and moves saved by the management panel.
  await expect(page.locator(".reptile-space-room")).toContainText(room);
  await expect(page.locator(".reptile-rack-card")).toContainText(rack);
  await expect(page.locator(".reptile-space-direct-animals")).toContainText(name);
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();

  const animalDetailUrl = page.url();
  const moreActions = page.locator("details.animal-detail-more-actions");
  await moreActions.locator("summary").click();
  const qrResponsePromise = page.waitForResponse((response) =>
    response.request().method() === "GET" &&
    new URL(response.url()).pathname.endsWith("/internal-qr")
  );
  await moreActions.getByRole("button", { name: "Personalizza e stampa QR interno", exact: true }).click();
  const qrResponse = await qrResponsePromise;
  const qrDialog = page.getByRole("dialog", { name: "Modelli QR da stampare" });
  await expect(qrDialog).toBeVisible();
  const minimalTemplate = qrDialog.getByRole("button", { name: /Minimal/ });
  await expect(minimalTemplate).toHaveAttribute("aria-pressed", "true");
  await minimalTemplate.click();
  const qrDownload = page.waitForEvent("download");
  await qrDialog.getByRole("button", { name: "Scarica SVG", exact: true }).click();
  const qrFile = await qrDownload;
  expect(qrFile.suggestedFilename()).toContain(".svg");
  const qrSvg = await readFile(await qrFile.path(), "utf8");
  expect(qrSvg).toContain("By Vivarqo.it");
  expect(qrResponse.status()).toBe(200);
  const qr = await qrResponse.json();
  expect(qr.path.startsWith("/animals/qr/")).toBe(true);
  expect(qr.path.split("/").at(-1)).toMatch(/^[A-Za-z0-9_-]{32}$/);
  await page.goto(qr.path);
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await page.goto(animalDetailUrl);
  const printActions = page.locator("details.animal-detail-more-actions");
  await printActions.locator("summary").click();
  await page.evaluate(() => { window.print = () => { window.__vivarqoPrintCalled = true; }; });
  await printActions.getByRole("button", { name: "Stampa scheda", exact: true }).click();
  expect(await page.evaluate(() => Boolean(window.__vivarqoPrintCalled))).toBe(true);
  const pdf = await page.pdf({ format: "A4", printBackground: true });
  expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
  expect(pdf.length).toBeGreaterThan(1000);

  await page.locator(".animal-section-tabs").getByRole("button", { name: "Documenti e cronologia", exact: true }).click();
  const movementPanel = page.locator(".animal-movement-history");
  await movementPanel.getByRole("button", { name: "Registra cessione", exact: true }).first().click();
  const transferForm = movementPanel.locator("form.animal-transfer-form");
  await expect(transferForm).toBeVisible();
  await transferForm.locator("details > summary").click();
  await transferForm.getByRole("combobox", { name: "Tipo", exact: true }).selectOption("sale");
  await transferForm.getByLabel("Destinatario").fill("E2E Recipient");
  await transferForm.getByLabel("Email").fill("recipient@vivarqo.test");
  await transferForm.getByLabel("Prezzo (€)").fill("125.50");
  const transferResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    new URL(response.url()).pathname === "/api/v1/animals/" + new URL(page.url()).pathname.split("/").pop() + "/transfers" &&
    response.status() === 201
  );
  await transferForm.getByRole("button", { name: "Registra cessione", exact: true }).click();
  await transferResponse;
  await expect(page.locator(".animal-movement-event").filter({ hasText: "E2E Recipient" })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth
  }));
  expect(dimensions.content, JSON.stringify(dimensions)).toBeLessThanOrEqual(dimensions.viewport);
  expect(errors).toEqual([]);
});

test("an already-unlocked premium QR template can be selected and downloaded", async ({ page }) => {
  test.setTimeout(60_000);
  const name = "E2E Premium QR Animal " + Date.now();
  await signIn(page, owner);
  await page.route("**/api/v1/billing/qr-templates", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      templates: [
        { id: "minimal", name: "Minimal", description: "QR essenziale", priceAmount: 0, currency: "EUR", unlocked: true, unlockedAt: null },
        { id: "classic", name: "Classica", description: "Etichetta ordinata", priceAmount: 149, currency: "EUR", unlocked: true, unlockedAt: "2026-12-30T12:00:00.000Z" },
        { id: "breeder", name: "Allevatore", description: "Stile verde bosco", priceAmount: 199, currency: "EUR", unlocked: false, unlockedAt: null },
        { id: "botanical", name: "Botanica", description: "Stile salvia", priceAmount: 199, currency: "EUR", unlocked: false, unlockedAt: null },
        { id: "registry", name: "Registro", description: "Stile tecnico", priceAmount: 149, currency: "EUR", unlocked: false, unlockedAt: null },
      { id: "expo", name: "Fiera / Expo", description: "Scheda espositiva A4/A3", priceAmount: 499, currency: "EUR", unlocked: false, unlockedAt: null },
      ],
      purchases: [{
        id: "e2e-paid-qr-template",
        templateId: "classic",
        templateName: "Classica",
        status: "paid",
        amountTotal: 149,
        currency: "eur",
        createdAt: "2026-12-30T12:00:00.000Z",
        unlockedAt: "2026-12-30T12:00:00.000Z",
        paymentReference: "e2e1234567",
      }],
    }),
  }));

  await page.goto("/animals");
  await createReptileThroughWizard(page, { name });
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();

  const moreActions = page.locator("details.animal-detail-more-actions");
  await moreActions.locator("summary").click();
  const qrResponsePromise = page.waitForResponse((response) =>
    response.request().method() === "GET" &&
    new URL(response.url()).pathname.endsWith("/internal-qr")
  );
  await moreActions.getByRole("button", { name: "Personalizza e stampa QR interno", exact: true }).click();
  const qrResponse = await qrResponsePromise;
  expect(qrResponse.status()).toBe(200);

  const dialog = page.getByRole("dialog", { name: "Modelli QR da stampare" });
  await expect(dialog).toBeVisible();
  const classic = dialog.getByRole("button", { name: /Classica/ });
  await expect(classic).toHaveAttribute("aria-pressed", "false");
  await classic.click();
  await expect(classic).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("button", { name: "Scarica SVG", exact: true })).toBeVisible();

  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Scarica SVG", exact: true }).click();
  const file = await download;
  const svg = await readFile(await file.path(), "utf8");
  expect(svg).toContain("By Vivarqo.it");
  expect(svg).toContain("ANIMAL LABEL");
});

test("QR Checkout return waits for a signed webhook before unlocking the template", async ({ page }) => {
  test.setTimeout(60_000);
  const name = "E2E QR Checkout Return " + Date.now();
  await signIn(page, owner);
  await page.goto("/animals");
  await createReptileThroughWizard(page, { name });
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  const animalId = new URL(page.url()).pathname.split("/").at(-1);
  expect(animalId).toBeTruthy();

  let catalogRequests = 0;
  let statusRequests = 0;
  const catalog = (unlocked) => ({
    templates: [
      { id: "minimal", name: "Minimal", description: "QR essenziale", priceAmount: 0, currency: "EUR", unlocked: true, unlockedAt: null },
      { id: "classic", name: "Classica", description: "Etichetta ordinata", priceAmount: 149, currency: "EUR", unlocked, unlockedAt: unlocked ? "2026-12-30T12:00:00.000Z" : null },
      { id: "breeder", name: "Allevatore", description: "Stile verde bosco", priceAmount: 199, currency: "EUR", unlocked: false, unlockedAt: null },
      { id: "botanical", name: "Botanica", description: "Stile salvia", priceAmount: 199, currency: "EUR", unlocked: false, unlockedAt: null },
      { id: "registry", name: "Registro", description: "Stile tecnico", priceAmount: 149, currency: "EUR", unlocked: false, unlockedAt: null },
      { id: "expo", name: "Fiera / Expo", description: "Scheda espositiva A4/A3", priceAmount: 499, currency: "EUR", unlocked: false, unlockedAt: null },
    ],
    purchases: unlocked ? [{
      id: "e2e-qr-return-purchase",
      templateId: "classic",
      templateName: "Classica",
      status: "paid",
      amountTotal: 149,
      currency: "eur",
      createdAt: "2026-12-30T12:00:00.000Z",
      unlockedAt: "2026-12-30T12:00:00.000Z",
      paymentReference: "pi_return_paid",
    }] : [],
  });
  await page.route("**/api/v1/billing/qr-templates", (route) => {
    catalogRequests += 1;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(catalog(catalogRequests > 1)) });
  });
  await page.route("**/api/v1/billing/qr-templates/checkout-status**", (route) => {
    statusRequests += 1;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        templateId: "classic",
        status: statusRequests < 3 ? "pending" : "paid",
        updatedAt: "2026-12-30T12:00:00.000Z",
        unlockedAt: statusRequests < 3 ? null : "2026-12-30T12:00:00.000Z",
      }),
    });
  });

  await page.goto(`/animals/${animalId}?qr_template_checkout=success&session_id=cs_test_qr_return_123456789`);
  const dialog = page.getByRole("dialog", { name: "Modelli QR da stampare" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/Pagamento completato su Stripe\. Stiamo verificando/)).toBeVisible();
  await expect.poll(() => statusRequests, { timeout: 10_000 }).toBeGreaterThanOrEqual(3);
  await expect(dialog.getByText("Pagamento completato! Template sbloccato sul tuo account.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Classica/ })).toContainText("Sbloccato per sempre");
  expect(new URL(page.url()).searchParams.has("qr_template_checkout")).toBe(false);
  expect(new URL(page.url()).searchParams.has("session_id")).toBe(false);
  expect(catalogRequests).toBeGreaterThanOrEqual(2);
});

test("public QR Checkout return reopens the public URL and keeps its field allowlist", async ({ page }) => {
  test.setTimeout(60_000);
  const name = "E2E Public QR Return " + Date.now();
  await signIn(page, owner);
  await page.goto("/animals");
  await createReptileThroughWizard(page, { name });
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  const animalId = new URL(page.url()).pathname.split("/").at(-1);
  expect(animalId).toBeTruthy();

  const publicUrl = "https://vivarqo.it/share/e2e-public-" + animalId;
  let shareRequests = 0;
  let internalQrRequests = 0;
  let statusRequests = 0;
  await page.route(`**/api/v1/animals/${animalId}/public-share`, (route) => {
    shareRequests += 1;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        share: {
          id: "e2e-public-share-" + animalId,
          animalId,
          isEnabled: true,
          publicDescription: null,
          visibleFields: ["name"],
          url: publicUrl,
        },
      }),
    });
  });
  await page.route(`**/api/v1/animals/${animalId}/internal-qr`, (route) => {
    internalQrRequests += 1;
    return route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ message: "Internal QR must not be used for a public purchase." }),
    });
  });
  await page.route("**/api/v1/billing/qr-templates", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      templates: [
        { id: "minimal", name: "Minimal", description: "QR essenziale", priceAmount: 0, currency: "EUR", unlocked: true, unlockedAt: null },
        { id: "classic", name: "Classica", description: "Etichetta ordinata", priceAmount: 149, currency: "EUR", unlocked: true, unlockedAt: "2026-12-30T12:00:00.000Z" },
        { id: "breeder", name: "Allevatore", description: "Stile verde bosco", priceAmount: 199, currency: "EUR", unlocked: false, unlockedAt: null },
        { id: "botanical", name: "Botanica", description: "Stile salvia", priceAmount: 199, currency: "EUR", unlocked: false, unlockedAt: null },
        { id: "registry", name: "Registro", description: "Stile tecnico", priceAmount: 149, currency: "EUR", unlocked: false, unlockedAt: null },
      { id: "expo", name: "Fiera / Expo", description: "Scheda espositiva A4/A3", priceAmount: 499, currency: "EUR", unlocked: false, unlockedAt: null },
      ],
      purchases: [{
        id: "e2e-public-paid-purchase",
        templateId: "classic",
        templateName: "Classica",
        status: "paid",
        amountTotal: 149,
        currency: "eur",
        createdAt: "2026-12-30T12:00:00.000Z",
        unlockedAt: "2026-12-30T12:00:00.000Z",
        paymentReference: "pi_public_return",
      }],
    }),
  }));
  await page.route("**/api/v1/billing/qr-templates/checkout-status**", (route) => {
    statusRequests += 1;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        templateId: "classic",
        status: "paid",
        updatedAt: "2026-12-30T12:00:00.000Z",
        unlockedAt: "2026-12-30T12:00:00.000Z",
      }),
    });
  });

  await page.goto(`/animals/${animalId}?qr_template_kind=public&qr_template_checkout=success&session_id=cs_test_public_qr_return_123456789`);
  const dialog = page.getByRole("dialog", { name: "Modelli QR da stampare" });
  await expect(dialog).toBeVisible();
  await expect(page.locator(".animal-share-section")).toBeVisible();
  await expect(page.getByText("QR code della scheda", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Pagamento completato! Template sbloccato sul tuo account.")).toBeVisible();
  await expect.poll(() => shareRequests, { timeout: 10_000 }).toBeGreaterThan(0);
  expect(statusRequests).toBeGreaterThan(0);
  expect(internalQrRequests).toBe(0);

  await dialog.getByRole("button", { name: /Classica/ }).click();
  const printedFields = dialog.locator(".qr-template-field-list label");
  await expect(printedFields).toHaveCount(1);
  await expect(printedFields).toContainText("Nome animale");
  expect(new URL(page.url()).searchParams.has("qr_template_kind")).toBe(false);
  expect(new URL(page.url()).searchParams.has("qr_template_checkout")).toBe(false);
  expect(new URL(page.url()).searchParams.has("session_id")).toBe(false);
});

test("PWA install action disappears after the browser confirms installation", async ({ page }) => {
  await signIn(page, owner);
  const installAction = page.locator(".pwa-install-trigger");
  await expect(installAction).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  await expect(installAction).toHaveCount(0);
});

test("PWA install action is hidden when the app starts in standalone mode", async ({ page }) => {
  await page.addInitScript(() => {
    const nativeMatchMedia = window.matchMedia.bind(window);
    window.matchMedia = (query) => query === "(display-mode: standalone)"
      ? {
          matches: true,
          media: query,
          onchange: null,
          addListener() {},
          removeListener() {},
          addEventListener() {},
          removeEventListener() {},
          dispatchEvent() { return false; }
        }
      : nativeMatchMedia(query);
  });
  await signIn(page, owner);
  await expect(page.locator(".pwa-install-trigger")).toHaveCount(0);
});


test("bulk QR printing creates a different scannable label for each selected animal in one A4 PDF", async ({ page }) => {
  test.setTimeout(120_000);
  const firstName = "E2E Bulk QR Alpha " + Date.now();
  const secondName = "E2E Bulk QR Beta " + Date.now();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await signIn(page, owner);
  await page.goto("/animals");
  await createReptileThroughWizard(page, { name: firstName });
  await createReptileThroughWizard(page, { name: secondName });

  const firstCard = page.locator(".animal-record-card").filter({ hasText: firstName });
  const secondCard = page.locator(".animal-record-card").filter({ hasText: secondName });
  await firstCard.locator(".animal-card-select input").check();
  await secondCard.locator(".animal-card-select input").check();

  const toolbar = page.getByRole("region", { name: "Azioni sugli animali selezionati" });
  await expect(toolbar).toContainText("2");
  await toolbar.locator(".animal-bulk-qr-kind select").selectOption("internal");
  const batchResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    new URL(response.url()).pathname === "/api/v1/animals/qr/bulk"
  );
  await toolbar.getByRole("button", { name: /Stampa etichette QR \(2\)/ }).click();
  expect((await batchResponse).status()).toBe(200);

  const dialog = page.getByRole("dialog", { name: "Modelli QR da stampare" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Prepara 2 etichette diverse", { exact: false })).toBeVisible();
  const popupPromise = page.waitForEvent("popup");
  await dialog.getByRole("button", { name: /Stampa 2 etichette diverse/ }).click();
  const popup = await popupPromise;
  const cells = popup.locator(".label-cell");
  await expect(cells).toHaveCount(2);
  const qrPaths = await cells.locator(".qr-label-svg svg path").evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("d")),
  );
  expect(qrPaths).toHaveLength(2);
  expect(qrPaths[0]).toBeTruthy();
  expect(qrPaths[1]).toBeTruthy();
  expect(qrPaths[0]).not.toBe(qrPaths[1]);

  const pdf = await popup.pdf({ format: "A4" });
  expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
  expect(pdf.length).toBeGreaterThan(1000);
  expect(pageErrors).toEqual([]);
});
