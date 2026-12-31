import { describe, expect, it } from "vitest";
import {
  defaultDashboardWidgetOrder,
  normalizeDashboardWidgetOrder,
} from "./dashboard-layout";

describe("dashboard widget layout normalization", () => {
  it("uses the default order exactly once when no layout has been saved", () => {
    expect(normalizeDashboardWidgetOrder()).toEqual(defaultDashboardWidgetOrder);
    expect(new Set(normalizeDashboardWidgetOrder()).size).toBe(defaultDashboardWidgetOrder.length);
  });

  it("adds the operational overview first to a legacy saved layout", () => {
    expect(normalizeDashboardWidgetOrder(["priorities", "quickActions"])).toEqual([
      "operations",
      "priorities",
      "quickActions",
      "feedingAlerts",
      "reminders",
      "summary",
      "recent",
      "onboarding",
    ]);
  });

  it("preserves a custom order while filtering unknown and duplicate widget identifiers", () => {
    expect(normalizeDashboardWidgetOrder([
      "priorities",
      "operations",
      "priorities",
      "unknown-widget",
      "quickActions",
    ])).toEqual([
      "priorities",
      "operations",
      "quickActions",
      "feedingAlerts",
      "reminders",
      "summary",
      "recent",
      "onboarding",
    ]);
  });
});
