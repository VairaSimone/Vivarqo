import { describe, expect, it } from "vitest";
import { extendedImportEntities } from "../src/modules/domain/extended-import.routes.js";

describe("extended CSV/XLSX import registry", () => {
  it("registers genetics, health, tasks, tags and custom-field registers", () => {
    const requiredEntities = [
      "healthRecords",
      "geneticGenes",
      "geneticLoci",
      "geneticAlleles",
      "animalGeneticTraits",
      "tasks",
      "reminderRules",
      "animalTags",
      "animalTagAssignments",
      "speciesTemplates",
      "customFieldDefinitions",
      "animalCustomFieldValues",
    ];
    expect(extendedImportEntities).toEqual(expect.arrayContaining(requiredEntities));
    expect(new Set(extendedImportEntities).size).toBe(extendedImportEntities.length);
  });
});
