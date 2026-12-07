import { describe, expect, it } from "vitest";
import { specialistImportEntities } from "../src/modules/domain/specialist-import.routes.js";

describe("specialist CSV/XLSX import registry", () => {
  it("registers all aquarium, aviary, bird, dog and cat specialist registers", () => {
    const requiredEntities = [
      "aquariums",
      "aquariumReadings",
      "aquariumParameterRanges",
      "aquariumWaterChanges",
      "aquariumFilterMaintenances",
      "aquariumProductDosages",
      "aquariumPopulations",
      "aquariumPopulationMovements",
      "aquariumQuarantines",
      "aquariumTreatments",
      "aquariumReproductions",
      "aquariumFeedingRecords",
      "aquariumFryBatches",
      "aquariumFryObservations",
      "aquariumFryLosses",
      "aviaries",
      "aviaryNotes",
      "aviaryMaintenance",
      "aviaryMovements",
      "aviaryBirds",
      "birdProfiles",
      "birdBreedingPairs",
      "companionCareRecords",
      "companionCareLogs",
      "companionPolicies",
      "companionReproductions",
      "companionLitters",
      "companionLitterPuppies",
      "companionPuppyWeights",
      "companionPuppyEvents",
    ];

    expect(specialistImportEntities).toEqual(expect.arrayContaining(requiredEntities));
    expect(new Set(specialistImportEntities).size).toBe(specialistImportEntities.length);
  });
});
