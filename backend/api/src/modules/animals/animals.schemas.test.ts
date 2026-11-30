import { describe, expect, it } from "vitest";
import { createAnimalSchema, mergeAnimalDomainProfile, patchAnimalSchema, validateAnimalDomainProfile, bulkAnimalsSchema } from "./animals.schemas.js";

describe("multi-domain animal profiles", () => {
  it("accepts species catalogue selection and a custom free-text species", () => {
    const custom = createAnimalSchema.safeParse({ name: "Custom", species: "Unlisted gecko", category: "reptiles" });
    const catalogued = createAnimalSchema.safeParse({ name: "Catalogued", species: "Python regius", speciesId: "a7e8d0d0-26b8-4e42-a601-3d5ab1e2d044", category: "reptiles" });
    expect(custom.success).toBe(true);
    expect(catalogued.success).toBe(true);
  });

  it("separates optional identifiers and rejects category mismatches", () => {
    expect(createAnimalSchema.safeParse({
      name: "Bird", species: "Test", category: "birds",
      identifiers: [{ type: "ring", value: "A-001" }],
      birdProfile: { ringType: "closed" },
    }).success).toBe(true);
    expect(createAnimalSchema.safeParse({
      name: "Bird without ring type", species: "Test", category: "birds",
      identifiers: [{ type: "ring", value: "A-002" }],
    }).success).toBe(false);
    expect(createAnimalSchema.safeParse({ name: "Fish", species: "Test", category: "fish", identifiers: [{ type: "ring", value: "A-001" }] }).success).toBe(false);
  });

  it("keeps all initial measurements optional and validates a complete initial weight", () => {
    expect(createAnimalSchema.safeParse({
      name: "Boa", species: "Boa constrictor", category: "reptiles",
      initialWeight: { weightG: 2650, measuredAt: "2026-11-29T12:00:00.000Z", notes: "Prima pesata" },
      initialMeasurements: [{ type: "length", value: 120, unit: "cm", measuredAt: "2026-11-29T12:00:00.000Z" }],
    }).success).toBe(true);
    expect(createAnimalSchema.safeParse({
      name: "Boa", species: "Boa constrictor", category: "reptiles",
      initialWeight: { weightG: 0, measuredAt: "2026-11-29T12:00:00.000Z" },
    }).success).toBe(false);
  });

  it("does not allow assigning a catalogue species ID to dogs or cats", () => {
    expect(createAnimalSchema.safeParse({ name: "Dog", species: "Canis lupus familiaris", category: "dogs_cats", speciesId: "a7e8d0d0-26b8-4e42-a601-3d5ab1e2d044" }).success).toBe(false);
  });

  it("allows creating an animal before optional category-specific details are known", () => {
    for (const category of ["reptiles", "fish", "birds", "dogs_cats"] as const) {
      expect(
        createAnimalSchema.safeParse({
          name: "Animal without profile",
          species: "Test species",
          category,
          domainProfile: {},
        }).success,
        category,
      ).toBe(true);
    }
  });

  it("accepts a minimal valid profile for each category without requiring identifiers", () => {
    const profiles = {
      reptiles: { brumation: "not_applicable" },
      fish: { waterType: "saltwater" },
      birds: { flightStatus: "unknown" },
      dogs_cats: { animalType: "cat", vaccinationStatus: "unknown", indoorOutdoor: "indoor" },
    } as const;

    for (const [category, domainProfile] of Object.entries(profiles)) {
      expect(
        createAnimalSchema.safeParse({
          name: "Animal with profile",
          species: "Test species",
          category,
          domainProfile,
        }).success,
        category,
      ).toBe(true);
    }
  });

  it("stores the common name separately from the scientific species for individual fish", () => {
    expect(validateAnimalDomainProfile("fish", {
      commonName: "Betta", waterType: "freshwater", maxSizeCm: 7.5,
    }).success).toBe(true);
    expect(validateAnimalDomainProfile("fish", { commonName: "   " }).success).toBe(true);
  });

  it("accepts explicit false boolean profile values", () => {
    expect(validateAnimalDomainProfile("dogs_cats", { sterilized: false }).success).toBe(true);
    expect(validateAnimalDomainProfile("fish", { shoaling: false }).success).toBe(true);
  });

  it("allows optional category-specific text fields to remain blank", () => {
    expect(validateAnimalDomainProfile("reptiles", { enclosure: "   " }).success).toBe(true);
    expect(validateAnimalDomainProfile("birds", { diet: "" }).success).toBe(true);
  });

  it("rejects fields that do not belong to the selected category", () => {
    expect(validateAnimalDomainProfile("fish", { microchip: "123" }).success).toBe(false);
  });

  it("validates bird care metadata without requiring a ring identifier", () => {
    expect(validateAnimalDomainProfile("birds", { tameness: "tame", flightStatus: "full_flight" }).success).toBe(true);
  });

  it("does not allow arbitrary JSON properties in a profile", () => {
    expect(validateAnimalDomainProfile("dogs_cats", { unknownField: "unsafe" }).success).toBe(false);
  });

  it("allows updating the internal/external origin classification", () => {
    expect(patchAnimalSchema.safeParse({ originScope: "external" }).success).toBe(true);
    expect(patchAnimalSchema.safeParse({ originScope: "unknown" }).success).toBe(false);
  });

  it("accepts dog and cat profiles without requiring a microchip", () => {
    expect(createAnimalSchema.safeParse({
      name: "Luna",
      species: "Felis catus",
      category: "dogs_cats",
      domainProfile: { animalType: "cat", indoorOutdoor: "indoor", sterilized: true, vaccinationStatus: "up_to_date", weightKg: 4.2 },
    }).success).toBe(true);
    expect(createAnimalSchema.safeParse({
      name: "Thor",
      species: "Canis lupus familiaris",
      category: "dogs_cats",
      domainProfile: { animalType: "dog", activityLevel: "high" },
    }).success).toBe(true);
  });

  it("merges partial changes while preserving untouched and legacy values", () => {
    const merged = mergeAnimalDomainProfile("dogs_cats", {
      animalType: "dog", breed: "Labrador", activityLevel: "high", legacyField: "preserve me",
    }, { activityLevel: "low" });
    expect(merged.success).toBe(true);
    if (merged.success) expect(merged.data).toMatchObject({
      animalType: "dog", breed: "Labrador", activityLevel: "low", legacyField: "preserve me",
    });
  });

  it("clears only explicitly cleared keys and preserves legacy profile values", () => {
    const merged = mergeAnimalDomainProfile("dogs_cats", {
      animalType: "cat", breed: "Europeo", indoorOutdoor: "indoor", legacyFlag: true,
    }, { breed: null });
    expect(merged.success).toBe(true);
    if (merged.success) {
      expect(merged.data).not.toHaveProperty("breed");
      expect(merged.data).toMatchObject({ animalType: "cat", indoorOutdoor: "indoor", legacyFlag: true });
    }
  });

  it("rejects new unsupported profile keys", () => {
    expect(mergeAnimalDomainProfile("dogs_cats", {}, { arbitraryField: "invalid" }).success).toBe(false);
  });

  it("validates the expanded reptile, dog and cat specialist fields", () => {
    expect(validateAnimalDomainProfile("reptiles", {
      subspecies: "python regius", feedingType: "carnivore", usualPreyType: "rat",
      preySize: "medium", preyWeightG: 150, seasonalNotes: "Seasonal notes",
    }).success).toBe(true);
    expect(validateAnimalDomainProfile("dogs_cats", {
      animalType: "dog", size: "large", socialization: "Good", trainingAndEducation: "Basic",
      behavioralNeeds: "Enrichment", habitualFood: "Kibble",
    }).success).toBe(true);
    expect(validateAnimalDomainProfile("dogs_cats", {
      animalType: "cat", otherAnimalCohabitation: "Lives with a dog", litterHabits: "Covered tray",
      feedingHabits: "Small meals",
    }).success).toBe(true);
  });

  it("validates bird CITES metadata and initial genetic traits", () => {
    expect(createAnimalSchema.safeParse({
      name: "Parrot", species: "Psittacus erithacus", category: "birds",
      identifiers: [{ type: "ring", value: "IT-2026-001" }, { type: "cites", value: "CITES-123" }],
      birdProfile: { ringType: "closed", ringYear: 2026, citesAnnex: "I", citesAuthority: "MASE", citesIssuedAt: "2026-01-01", citesExpiresAt: "2027-01-01" },
    }).success).toBe(true);
    expect(createAnimalSchema.safeParse({
      name: "Boa", species: "Boa constrictor", category: "reptiles",
      initialGeneticTraits: [{ traitName: "Morph", traitValue: "Declared Pastel", certainty: "unverified", confidenceNote: "Declared by breeder" }],
    }).success).toBe(true);
    expect(createAnimalSchema.safeParse({
      name: "Boa", species: "Boa constrictor", category: "reptiles",
      initialGeneticTraits: [{ traitName: "Morph", traitValue: "Pastel", confirmedGenotype: "P|p", certainty: "visual" }],
    }).success).toBe(false);
  });

  it("validates optional medical profiles without sharing the same fields across species", () => {
    expect(validateAnimalDomainProfile("reptiles", {
      reptileVeterinarian: "Veterinario esotici",
      reptileClinic: "Clinica fauna esotica",
      knownHealthIssues: "Pregresso problema respiratorio",
    }).success).toBe(true);
    expect(validateAnimalDomainProfile("birds", {
      avianVeterinarian: "Veterinario aviario",
      vaccinationNotes: "Vaccinazioni non documentate",
    }).success).toBe(true);
    expect(validateAnimalDomainProfile("reptiles", { avianVeterinarian: "Wrong profile field" }).success).toBe(false);
  });

  it("accepts an acquisition value only for externally purchased animals", () => {
    expect(createAnimalSchema.safeParse({
      name: "Purchased animal", species: "Python regius", category: "reptiles",
      originType: "purchased", originScope: "external", acquisitionValueCents: 12500,
    }).success).toBe(true);
    expect(createAnimalSchema.safeParse({
      name: "Bred animal", species: "Python regius", category: "reptiles",
      originType: "bred_in_house", originScope: "internal", acquisitionValueCents: 12500,
    }).success).toBe(false);
  });

  it("rejects companion fields that do not match the selected type", () => {
    expect(validateAnimalDomainProfile("dogs_cats", { animalType: "cat", activityLevel: "high" }).success).toBe(false);
    expect(validateAnimalDomainProfile("dogs_cats", { animalType: "dog", indoorOutdoor: "indoor" }).success).toBe(false);
  });
});


describe("animal productivity creation data", () => {
  const templateId = "00000000-0000-4000-8000-000000000101";
  const fieldId = "00000000-0000-4000-8000-000000000102";
  const tagId = "00000000-0000-4000-8000-000000000103";

  it("accepts a species template, typed custom field values, tags and initial reminder rules", () => {
    const result = createAnimalSchema.safeParse({
      name: "Alpha",
      species: "Python regius",
      category: "reptiles",
      templateId,
      customFieldValues: [{ fieldId, value: "Linea A" }],
      tagIds: [tagId],
      initialReminders: [{
        title: "Controllo veterinario",
        category: "weighing",
        intervalDays: 30,
        nextDueAt: "2026-12-15T10:00:00.000Z",
      }],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.templateId).toBe(templateId);
      expect(result.data.tagIds).toEqual([tagId]);
      expect(result.data.customFieldValues).toHaveLength(1);
      expect(result.data.initialReminders[0]?.intervalDays).toBe(30);
    }
  });

  it("rejects malformed references and invalid reminder intervals", () => {
    expect(createAnimalSchema.safeParse({
      name: "Alpha", species: "Python regius", category: "reptiles", templateId: "not-a-uuid",
    }).success).toBe(false);
    expect(createAnimalSchema.safeParse({
      name: "Alpha", species: "Python regius", category: "reptiles", tagIds: ["not-a-uuid"],
    }).success).toBe(false);
    expect(createAnimalSchema.safeParse({
      name: "Alpha", species: "Python regius", category: "reptiles",
      initialReminders: [{ title: "Controllo", category: "weighing", intervalDays: 0 }],
    }).success).toBe(false);
  });

  it("supports different categories and independent templates in one batch", () => {
    const result = bulkAnimalsSchema.safeParse({
      animals: [
        { name: "Alpha", species: "Python regius", category: "reptiles", templateId },
        { name: "Beta", species: "Betta splendens", category: "fish", tagIds: [tagId] },
      ],
    });
    expect(result.success).toBe(true);
  });
});
