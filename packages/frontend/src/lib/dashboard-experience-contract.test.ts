import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readGlobalStyles } from "./readGlobalStyles";

const read = (path: string) => path === "src/styles.css" ? readGlobalStyles() : readFileSync(resolve(process.cwd(), path), "utf8");

describe("today dashboard experience contract", () => {
  const page = read("src/features/DashboardPage.tsx");
  const styles = read("src/styles.css");
  const homeRoutes = read("../../backend/api/src/modules/operations/home-calendar.routes.ts");

  it("places the operational task list before actions, alerts and secondary overviews", () => {
    const priorities = page.indexOf('title={english ? "To do" : "Da fare"}');
    const actions = page.indexOf('title={t("quickActions")}');
    const alerts = page.indexOf('title={english ? "Alerts to review" : "Avvisi da gestire"}');
    const summary = page.indexOf('title={english ? "Collection overview" : "Panoramica allevamento"}');
    const recent = page.indexOf('title={t("recentActivity")}');
    expect(priorities).toBeGreaterThan(-1);
    expect(actions).toBeGreaterThan(priorities);
    expect(alerts).toBeGreaterThan(actions);
    expect(summary).toBeGreaterThan(alerts);
    expect(recent).toBeGreaterThan(summary);
  });

  it("shows task counts on every filter and keeps completion and detail actions available", () => {
    expect(page).toContain("dashboard-task-filter-count");
    expect(page).toContain('aria-pressed={taskFilter === key}');
    expect(page).toContain('aria-label={`${t("completeTask")}: ${task.title}`}');
    expect(page).toContain('aria-label={english ? `Open details: ${task.title}` : `Apri dettaglio: ${task.title}`}');
    expect(page).toContain("task.recurrence.nextDueAt");
    expect(page).toContain("result.nextDueAt");
  });

  it("keeps the first quick actions focused on the three routine operations", () => {
    const first = page.indexOf('label={english ? "Record feedings" : "Registra pasti"}');
    const second = page.indexOf('label={t("addTask")}');
    const third = page.indexOf('label={t("addAnimal")}');
    expect(first).toBeGreaterThan(-1);
    expect(second).toBeGreaterThan(first);
    expect(third).toBeGreaterThan(second);
  });

  it("exposes accessible dashboard customization and persists order and visibility", () => {
    expect(page).toContain('aria-expanded={widgetSettingsOpen}');
    expect(page).toContain('aria-controls="dashboard-customize-panel"');
    expect(page).toContain('english ? "Reset layout" : "Ripristina"');
    expect(page).toContain("Move ${widgetLabels[key]} up");
    expect(page).toContain("Move ${widgetLabels[key]} down");
    expect(page).toContain("dashboardLayout: { order: widgetOrder, visibility: widgetVisibility }");
    const dashboardLayout = read("src/lib/dashboard-layout.ts");
    expect(dashboardLayout).toContain('export type ReorderableDashboardWidgetKey = Exclude<DashboardWidgetKey, "plan">');
    expect(dashboardLayout).toContain('normalizeDashboardWidgetOrder');
    expect(page).toContain('normalizeDashboardWidgetOrder(layout?.order)');
    expect(page).toContain('toggleWidget("plan", event.target.checked)');
  });

  it("avoids duplicating tasks in the 8–14 day outlook and keeps collection data collapsible", () => {
    expect(page).toContain("filter((item) => !openNextWeekIds.has(item.id))");
    expect(page).toContain('<details className="dashboard-collection-details">');
    expect(page).toContain("lowStockItems.slice(0, 4)");
    expect(homeRoutes).toContain("dueAt: { gte: new Date(), lte: new Date(Date.now() + 14 * 86_400_000) }");
  });

  it("adds a concise operational summary and seven-day activity without removing saved widgets", () => {
    const dashboardLayout = read("src/lib/dashboard-layout.ts");
    expect(dashboardLayout).toContain("operations: true");
    expect(page).toContain('activityResource = useResource<DashboardActivityDto>("/home/today/activity", parseDashboardActivityResponse)');
    expect(page).toContain("Attività ultimi 7 giorni");
    expect(page).toContain('focusPriorityFilter("overdue")');
    expect(page).toContain('focusPriorityFilter("today")');
    expect(page).toContain("dashboard-operations-metrics");
    expect(page).toContain("dashboardLayout: { order: widgetOrder, visibility: widgetVisibility }");
    const operationsStyles = read("src/features/dashboard-operations.css");
    expect(operationsStyles).toContain(".dashboard-operations-metrics");
    expect(operationsStyles).toContain(".dashboard-operations-chart");
    expect(operationsStyles).toContain("@media (max-width: 600px)");
  });

  it("keeps task rows and quick actions usable on narrow mobile screens", () => {
    expect(styles).toContain(".dashboard-task-row .task-check");
    expect(styles).toContain("min-height: 44px");
    expect(styles).toContain("@media (max-width: 390px)");
    expect(styles).toContain("@media (max-width: 320px)");
    expect(styles).toContain("scroll-snap-type: x mandatory");
    expect(styles).not.toContain(".dashboard-customize-panel { position: sticky");
  });
});
