import { describe, expect, it } from "vitest";
import { createTaskSchema, taskListQuerySchema } from "../src/modules/operations/operations.schemas.js";

describe("task category contracts", () => {
  it("accepts assignees and assignment filters", () => {
    const assignee = "00000000-0000-4000-8000-000000000001";
    expect(createTaskSchema.safeParse({ title: "Weigh animal", category: "weighing", dueAt: "2026-12-05T10:00:00.000Z", assignedToUserId: assignee }).success).toBe(true);
    expect(createTaskSchema.safeParse({ title: "Weigh animal", category: "weighing", dueAt: "2026-12-05T10:00:00.000Z", assignedToUserId: "invalid" }).success).toBe(false);
    expect(taskListQuerySchema.safeParse({ assignedTo: "mine" }).success).toBe(true);
    expect(taskListQuerySchema.safeParse({ assignedTo: "unassigned" }).success).toBe(true);
  });
  it("accepts incubation monitoring tasks and category filters", () => {
    expect(createTaskSchema.safeParse({
      title: "Controllo incubazione",
      category: "incubation",
      dueAt: "2026-11-16T10:00:00.000Z",
    }).success).toBe(true);
    expect(taskListQuerySchema.safeParse({ category: "incubation" }).success).toBe(true);
  });
});
