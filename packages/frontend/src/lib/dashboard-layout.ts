export type DashboardWidgetKey =
  | "operations"
  | "priorities"
  | "quickActions"
  | "feedingAlerts"
  | "reminders"
  | "recent"
  | "summary"
  | "onboarding"
  | "plan";

export type ReorderableDashboardWidgetKey = Exclude<DashboardWidgetKey, "plan">;

const reorderableWidgetKeys: ReorderableDashboardWidgetKey[] = [
  "operations",
  "priorities",
  "quickActions",
  "feedingAlerts",
  "reminders",
  "summary",
  "recent",
  "onboarding",
];

export const defaultDashboardWidgetOrder: ReorderableDashboardWidgetKey[] = [
  ...reorderableWidgetKeys,
];

export const defaultDashboardWidgetVisibility: Record<DashboardWidgetKey, boolean> = {
  operations: true,
  priorities: true,
  quickActions: true,
  feedingAlerts: true,
  reminders: true,
  recent: true,
  summary: true,
  onboarding: true,
  plan: false,
};

/**
 * Keeps an existing custom order, filters unknown/duplicate identifiers,
 * and inserts the newly introduced operational overview first for legacy layouts.
 */
export function normalizeDashboardWidgetOrder(
  savedOrder?: readonly string[] | null,
): ReorderableDashboardWidgetKey[] {
  const valid = [...new Set(
    (savedOrder ?? []).filter((key): key is ReorderableDashboardWidgetKey =>
      reorderableWidgetKeys.includes(key as ReorderableDashboardWidgetKey),
    ),
  )];

  const missing = defaultDashboardWidgetOrder.filter((key) => !valid.includes(key));
  return valid.includes("operations")
    ? [...valid, ...missing]
    : ["operations", ...valid, ...missing.filter((key) => key !== "operations")];
}
