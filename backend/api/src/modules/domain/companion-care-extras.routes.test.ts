import { describe, expect, it } from "vitest";
import {
  companionPolicyCalendarDateSchema,
  isValidCompanionPolicyDateRange,
} from "./companion-care-extras.routes.js";

describe("companion policy calendar dates", () => {
  it("accepts real calendar dates in the required wire format", () => {
    expect(companionPolicyCalendarDateSchema.safeParse("2028-02-29").success).toBe(true);
    expect(companionPolicyCalendarDateSchema.safeParse("2026-12-28").success).toBe(true);
  });

  it("rejects normalized or impossible calendar dates", () => {
    for (const value of ["2026-02-29", "2026-02-31", "2026-13-01", "2026-2-01", "2026-04-00"]) {
      expect(companionPolicyCalendarDateSchema.safeParse(value).success, value).toBe(false);
    }
  });

  it("compares the effective start and expiry dates", () => {
    expect(isValidCompanionPolicyDateRange(null, "2026-01-01")).toBe(true);
    expect(isValidCompanionPolicyDateRange("2026-01-01", "2026-01-01")).toBe(true);
    expect(isValidCompanionPolicyDateRange("2026-01-02", "2026-01-01")).toBe(false);
  });
});
