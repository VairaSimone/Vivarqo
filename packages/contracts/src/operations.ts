import { z } from "zod";

export interface TaskDto {
  id: string;
  title: string;
  description: string | null;
  category: string;
  dueAt: string;
  status: "open" | "completed" | "dismissed" | string;
  animalId: string | null;
  assignedToUserId?: string | null;
  assignedTo?: { id: string; displayName: string; email: string } | null;
  animal?: { id: string; name: string } | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ReminderRuleDto {
  id: string;
  title: string;
  description: string | null;
  category: string;
  intervalDays: number;
  nextDueAt: string;
  animalId: string | null;
  isEnabled: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CalendarItemDto {
  id: string;
  title: string;
  type: string;
  start: string;
  status: string;
  targetPath: string | null;
}


const dashboardTaskSchema = z.object({
  id: z.string(), title: z.string(), category: z.string(), dueAt: z.string(), status: z.string(),
  animal: z.object({ id: z.string(), name: z.string(), species: z.string().optional(), photoUrl: z.string().nullable().optional() }).passthrough().nullable().optional(),
  recurrence: z.object({ ruleId: z.string(), intervalDays: z.number().int().positive(), nextDueAt: z.string(), enabled: z.boolean() }).nullable().optional(),
}).passthrough();
const dashboardReminderSchema = z.object({ id: z.string(), title: z.string(), nextDueAt: z.string() }).passthrough();
const dashboardRecentEventSchema = z.object({
  type: z.enum(["feeding", "weight", "shed", "note", "reproduction", "birth", "incubation", "animal_update"]),
  occurredAt: z.string(), title: z.string(), targetPath: z.string(),
}).passthrough();

/** Runtime-checked response contract for GET /home/today. */
export const dashboardTodayResponseSchema = z.object({
  date: z.string(),
  timezone: z.string(),
  tasks: z.object({
    dueToday: z.array(dashboardTaskSchema),
    overdue: z.array(dashboardTaskSchema),
    completedToday: z.array(dashboardTaskSchema),
    upcoming: z.array(dashboardTaskSchema).default([]),
  }),
  counts: z.object({
    dueToday: z.number().int().nonnegative(),
    overdue: z.number().int().nonnegative(),
    completedToday: z.number().int().nonnegative(),
    upcoming: z.number().int().nonnegative().default(0),
    imminentReminders: z.number().int().nonnegative(),
    activeAnimals: z.number().int().nonnegative().optional(),
    feedingsToday: z.number().int().nonnegative().optional(),
    lowStock: z.number().int().nonnegative().optional(),
  }),
  overview: z.object({
    activeAnimals: z.number().int().nonnegative(),
    feedingsToday: z.number().int().nonnegative(),
    lowStockItems: z.array(z.object({ id: z.string(), name: z.string(), quantityOnHand: z.string(), minimumQuantity: z.string(), unit: z.string() })),
    lowStockCount: z.number().int().nonnegative(),
  }).optional(),
  smartSuggestions: z.array(z.object({ id: z.string(), type: z.string(), title: z.string(), dueAt: z.string().nullable(), targetPath: z.string() })).optional(),
  truncated: z.object({
    dueToday: z.boolean(), overdue: z.boolean(),
    completedToday: z.boolean(), upcoming: z.boolean().default(false), imminentReminders: z.boolean(),
  }),
  imminentReminders: z.array(dashboardReminderSchema),
  feedingAlerts: z.array(z.object({ id: z.string(), name: z.string(), species: z.string(), photoUrl: z.string().nullable().optional(), lastMealAt: z.string().nullable(), daysSinceLastMeal: z.number().int().nonnegative(), feedingIntervalDays: z.number().int().positive(), feedingStatus: z.enum(["no_history", "overdue", "due_soon"]) }).passthrough()).default([]),
  quickActions: z.array(z.object({ key: z.string(), label: z.string(), targetPath: z.string() })).optional(),
  recentEvents: z.array(dashboardRecentEventSchema),
}).passthrough();
export type DashboardTaskDto = z.infer<typeof dashboardTaskSchema>;
export type DashboardTodayDto = z.infer<typeof dashboardTodayResponseSchema>;
export function parseDashboardTodayResponse(value: unknown): DashboardTodayDto {
  return dashboardTodayResponseSchema.parse(value);
}


const dashboardActivityDaySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  feedings: z.number().int().nonnegative(),
  completedTasks: z.number().int().nonnegative(),
  careRecords: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
const dashboardActivityTotalsSchema = z.object({
  feedings: z.number().int().nonnegative(),
  completedTasks: z.number().int().nonnegative(),
  careRecords: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
export const dashboardActivityResponseSchema = z.object({
  days: z.array(dashboardActivityDaySchema).length(7),
  totals: dashboardActivityTotalsSchema,
});
export type DashboardActivityDto = z.infer<typeof dashboardActivityResponseSchema>;
export function parseDashboardActivityResponse(value: unknown): DashboardActivityDto {
  return dashboardActivityResponseSchema.parse(value);
}
