import { describe, expect, it } from "vitest";
import { buildTourSteps } from "./OnboardingTour";

const categories = ["reptiles", "fish", "birds", "dogs_cats"];

describe("buildTourSteps", () => {
  it("builds a complete 14-step tour when all animal categories are enabled", () => {
    const steps = buildTourSteps(categories);

    expect(steps).toHaveLength(14);
    expect(steps[0]?.key).toBe("workspace");
    expect(steps.at(-1)?.key).toBe("daily-routine");
    expect(new Set(steps.map((step) => step.key)).size).toBe(steps.length);

    for (const category of categories) {
      expect(steps.filter((step) => step.category === category)).toHaveLength(3);
    }
  });

  it("includes only the categories enabled in the workspace", () => {
    const steps = buildTourSteps(["birds", "dogs_cats"]);

    expect(steps.map((step) => step.key)).toEqual([
      "workspace",
      "birds-aviaries",
      "birds-profiles",
      "birds-breeding",
      "companions-profiles",
      "companions-care",
      "companions-breeding",
      "daily-routine",
    ]);
  });

  it("keeps the setup guidance for an unconfigured workspace", () => {
    const steps = buildTourSteps([]);

    expect(steps.map((step) => step.key)).toEqual(["setup", "daily-routine"]);
  });

  it("provides Italian and English copy and practical highlights on every step", () => {
    const steps = buildTourSteps(categories);

    for (const step of steps) {
      expect(step.title.it.trim()).not.toBe("");
      expect(step.title.en.trim()).not.toBe("");
      expect(step.description.it.trim()).not.toBe("");
      expect(step.description.en.trim()).not.toBe("");
      expect(step.tip.it.trim()).not.toBe("");
      expect(step.tip.en.trim()).not.toBe("");
      expect(step.highlights.it.length).toBeGreaterThanOrEqual(3);
      expect(step.highlights.en.length).toBeGreaterThanOrEqual(3);
    }
  });
});
