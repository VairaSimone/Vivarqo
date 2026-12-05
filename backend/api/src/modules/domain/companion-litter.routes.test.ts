import { describe, expect, it } from "vitest";
import {
  companionLitterPuppyPatchSchema,
  companionPuppyEventCreateSchema,
  companionPuppyWeightCreateSchema,
} from "./companion-litter.routes.js";

describe("companion litter puppy validation", () => {
  it("accepts a puppy profile with stage and birth weight", () => {
    expect(companionLitterPuppyPatchSchema.safeParse({
      name: "Luna", sex: "female", coat: "Black brindle", stage: "socialization", birthWeightG: 410,
    }).success).toBe(true);
  });

  it("rejects stages and statuses outside the puppy lifecycle", () => {
    expect(companionLitterPuppyPatchSchema.safeParse({ stage: "adult" }).success).toBe(false);
    expect(companionLitterPuppyPatchSchema.safeParse({ status: "unknown" }).success).toBe(false);
  });

  it("requires a positive dated weight", () => {
    expect(companionPuppyWeightCreateSchema.safeParse({ measuredAt: "2026-11-10T08:00:00.000Z", weightG: 0 }).success).toBe(false);
    expect(companionPuppyWeightCreateSchema.safeParse({ measuredAt: "2026-11-10T08:00:00.000Z", weightG: 920 }).success).toBe(true);
  });

  it("requires a title and supported event kind", () => {
    expect(companionPuppyEventCreateSchema.safeParse({ occurredAt: "2026-11-12T10:00:00.000Z", kind: "vet_visit", title: "First check" }).success).toBe(true);
    expect(companionPuppyEventCreateSchema.safeParse({ occurredAt: "2026-11-12T10:00:00.000Z", kind: "unknown", title: "Check" }).success).toBe(false);
  });
});
