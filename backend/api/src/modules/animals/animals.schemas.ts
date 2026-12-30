import { z } from "zod";

const nullableText = (max: number) => z.string().trim().max(max).nullable().optional();
function isValidCalendarDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").refine(isValidCalendarDate, "Invalid calendar date");


export const animalCategorySchema = z.enum(["reptiles", "fish", "birds", "dogs_cats"]);
const animalDomainProfiles = {
  reptiles: z.object({
    subspecies: nullableText(160),
    enclosure: nullableText(120),
    brumation: z.enum(["not_applicable", "planned", "in_progress", "completed"]).optional(),
    feedingType: z.enum(["carnivore", "herbivore", "omnivore", "insectivore", "piscivore", "frugivore", "other"]).optional(),
    usualPreyType: nullableText(160),
    preySize: nullableText(120),
    preyWeightG: z.coerce.number().positive().max(1_000_000).nullable().optional(),
    feedingNotes: z.string().trim().max(2_000).nullable().optional(),
    seasonalNotes: z.string().trim().max(2_000).nullable().optional(),
    reptileVeterinarian: nullableText(160),
    reptileClinic: nullableText(160),
    reptileVetPhone: nullableText(40),
    reptileVetEmail: z.string().trim().email().max(254).nullable().optional(),
    knownHealthIssues: z.string().trim().max(5_000).nullable().optional(),
    healthNotes: z.string().trim().max(5_000).nullable().optional(),
  }).strict(),
  fish: z.object({
    commonName: nullableText(160),
    aquariumId: z.string().uuid().nullable().optional(),
    waterType: z.enum(["freshwater", "saltwater", "brackish"]).optional(),
    temperament: nullableText(120),
    maxSizeCm: z.coerce.number().positive().max(500).nullable().optional(),
    shoaling: z.boolean().optional(),
    diet: nullableText(160),
    compatibilityNotes: z.string().trim().max(2_000).nullable().optional(),
  }).strict(),
  birds: z.object({
    aviaryId: z.string().uuid().nullable().optional(),
    diet: nullableText(160),
    tameness: z.enum(["wild", "socialized", "tame"]).optional(),
    flightStatus: z.enum(["full_flight", "clipped", "unknown"]).optional(),
    behavioralNotes: z.string().trim().max(2_000).nullable().optional(),
    avianVeterinarian: nullableText(160),
    avianClinic: nullableText(160),
    avianVetPhone: nullableText(40),
    avianVetEmail: z.string().trim().email().max(254).nullable().optional(),
    knownHealthIssues: z.string().trim().max(5_000).nullable().optional(),
    vaccinationNotes: z.string().trim().max(2_000).nullable().optional(),
    healthNotes: z.string().trim().max(5_000).nullable().optional(),
  }).strict(),
  dogs_cats: z.object({
    animalType: z.enum(["dog", "cat"]).optional(),
    breed: nullableText(160),
    microchip: nullableText(40),
    veterinarianName: nullableText(160),
    veterinaryClinic: nullableText(160),
    veterinaryPhone: nullableText(40),
    veterinaryEmail: z.string().trim().email().max(254).nullable().optional(),
    veterinaryAddress: nullableText(300),
    allergies: z.string().trim().max(5000).nullable().optional(),
    chronicConditions: z.string().trim().max(5000).nullable().optional(),
    sterilized: z.boolean().optional(),
    vaccinationStatus: z.enum(["unknown", "not_up_to_date", "up_to_date"]).optional(),
    coatColor: nullableText(120),
    indoorOutdoor: z.enum(["indoor", "outdoor", "both"]).optional(),
    activityLevel: z.enum(["low", "moderate", "high"]).optional(),
    size: z.enum(["toy", "small", "medium", "large", "giant"]).optional(),
    socialization: nullableText(1_000),
    trainingAndEducation: z.string().trim().max(5_000).nullable().optional(),
    behavioralNeeds: z.string().trim().max(5_000).nullable().optional(),
    habitualFood: nullableText(500),
    otherAnimalCohabitation: nullableText(1_000),
    litterHabits: nullableText(1_000),
    feedingHabits: nullableText(1_000),
    weightKg: z.coerce.number().positive().max(250).nullable().optional(),
  }).strict().superRefine((profile, ctx) => {
    if (profile.animalType === "cat" && profile.activityLevel !== undefined) {
      ctx.addIssue({ code: "custom", path: ["activityLevel"], message: "Activity level is a dog-specific field" });
    }
    if (profile.animalType === "dog" && profile.indoorOutdoor !== undefined) {
      ctx.addIssue({ code: "custom", path: ["indoorOutdoor"], message: "Outdoor access is a cat-specific field" });
    }
    if (profile.animalType === "cat" && profile.socialization !== undefined) {
      ctx.addIssue({ code: "custom", path: ["socialization"], message: "Socialization level is a dog-specific field" });
    }
    if (profile.animalType === "dog" && (profile.otherAnimalCohabitation !== undefined || profile.litterHabits !== undefined || profile.feedingHabits !== undefined)) {
      ctx.addIssue({ code: "custom", path: ["otherAnimalCohabitation"], message: "Cohabitation, litter and feeding habits in this form are cat-specific fields" });
    }
  }),
} as const;

export function validateAnimalDomainProfile(category: z.infer<typeof animalCategorySchema>, profile: unknown) {
  return animalDomainProfiles[category].safeParse(profile ?? {});
}

const animalDomainProfileKeys: Record<z.infer<typeof animalCategorySchema>, readonly string[]> = {
  reptiles: ["subspecies", "enclosure", "brumation", "feedingType", "usualPreyType", "preySize", "preyWeightG", "feedingNotes", "seasonalNotes", "reptileVeterinarian", "reptileClinic", "reptileVetPhone", "reptileVetEmail", "knownHealthIssues", "healthNotes"],
  fish: ["commonName", "aquariumId", "waterType", "temperament", "maxSizeCm", "shoaling", "diet", "compatibilityNotes"],
  birds: ["aviaryId", "diet", "tameness", "flightStatus", "behavioralNotes", "avianVeterinarian", "avianClinic", "avianVetPhone", "avianVetEmail", "knownHealthIssues", "vaccinationNotes", "healthNotes"],
  dogs_cats: ["animalType", "breed", "microchip", "veterinarianName", "veterinaryClinic", "veterinaryPhone", "veterinaryEmail", "veterinaryAddress", "allergies", "chronicConditions", "sterilized", "vaccinationStatus", "coatColor", "indoorOutdoor", "activityLevel", "size", "socialization", "trainingAndEducation", "behavioralNeeds", "habitualFood", "otherAnimalCohabitation", "litterHabits", "feedingHabits", "weightKg"],
};

/** Omitted profile keys stay untouched; null/blank explicitly clears one key. */
export function mergeAnimalDomainProfile(
  category: z.infer<typeof animalCategorySchema>,
  current: unknown,
  patch: unknown,
) {
  const currentRecord = typeof current === "object" && current !== null && !Array.isArray(current)
    ? current as Record<string, unknown>
    : {};
  if (typeof patch !== "object" || patch === null || Array.isArray(patch)) {
    return validateAnimalDomainProfile(category, patch);
  }
  const patchRecord = patch as Record<string, unknown>;
  const allowedKeys = new Set(animalDomainProfileKeys[category]);
  const unknownKey = Object.keys(patchRecord).find((key) => !allowedKeys.has(key));
  if (unknownKey) return validateAnimalDomainProfile(category, { [unknownKey]: patchRecord[unknownKey] });

  const merged: Record<string, unknown> = { ...currentRecord };
  for (const [key, value] of Object.entries(patchRecord)) {
    if (value === null || value === "" || value === undefined) delete merged[key];
    else merged[key] = value;
  }
  const knownProfile = Object.fromEntries(Object.entries(merged).filter(([key]) => allowedKeys.has(key)));
  const parsed = validateAnimalDomainProfile(category, knownProfile);
  if (!parsed.success) return parsed;
  const legacyFields = Object.fromEntries(Object.entries(merged).filter(([key]) => !allowedKeys.has(key)));
  return { success: true as const, data: { ...legacyFields, ...parsed.data } };
}

const identifierTypeSchema = z.enum(["internal_code", "microchip", "ring", "cites", "individual"]);
const animalIdentifierSchema = z.object({
  type: identifierTypeSchema,
  value: z.string().trim().min(1).max(120),
  note: z.string().trim().max(500).nullable().optional(),
}).strict();
const initialWeightSchema = z.object({
  weightG: z.coerce.number().positive().max(100_000_000),
  measuredAt: z.string().datetime({ offset: true }),
  notes: z.string().trim().max(2_000).nullable().optional(),
}).strict();
const initialMeasurementSchema = z.object({
  type: z.enum(["length", "height", "wingspan", "tail_length", "body_length", "other"]),
  value: z.coerce.number().positive().max(100_000),
  unit: z.enum(["mm", "cm", "m"]),
  measuredAt: z.string().datetime({ offset: true }),
  notes: z.string().trim().max(2_000).nullable().optional(),
}).strict();
const initialBirdProfileSchema = z.object({
  ringType: z.enum(["none", "unspecified", "closed", "open", "microchip"]).optional(),
  ringYear: z.coerce.number().int().min(1900).max(2200).nullable().optional(),
  citesAnnex: nullableText(24),
  citesAuthority: nullableText(160),
  citesIssuedAt: dateOnly.nullable().optional(),
  citesExpiresAt: dateOnly.nullable().optional(),
  notes: z.string().trim().max(10_000).nullable().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.citesIssuedAt && value.citesExpiresAt && value.citesExpiresAt < value.citesIssuedAt) {
    ctx.addIssue({ code: "custom", path: ["citesExpiresAt"], message: "CITES expiry cannot precede issue date" });
  }
});
const geneticTraitInputSchema = z.object({
  traitName: z.string().trim().min(1).max(160),
  traitValue: z.string().trim().min(1).max(240),
  sourceAnimalId: z.string().uuid().nullable().optional(),
  confidenceNote: z.string().trim().max(10_000).nullable().optional(),
  inheritanceMode: z.enum(["autosomal_recessive", "incomplete_dominant", "dominant", "codominant"]).nullable().optional(),
  genotype: z.string().max(32).regex(/^(?:[A-Za-z]{2}|(?:[A-Za-z][A-Za-z0-9_-]{0,11}|\?)\|(?:[A-Za-z][A-Za-z0-9_-]{0,11}|\?))$/).nullable().optional(),
  phenotypeRules: z.record(z.string(), z.string().trim().min(1).max(240)).nullable().optional(),
  certainty: z.enum(["confirmed", "visual", "possible", "carrier", "unverified"]).default("unverified"),
  locusId: z.string().uuid().nullable().optional(),
  theoreticalGenotype: z.string().max(64).nullable().optional(),
  observedPhenotype: z.string().trim().max(240).nullable().optional(),
  confirmedGenotype: z.string().max(64).nullable().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.confirmedGenotype && value.certainty !== "confirmed") {
    ctx.addIssue({ code: "custom", path: ["certainty"], message: "A confirmed genotype requires confirmed certainty" });
  }
  if (value.certainty === "confirmed" && !value.confirmedGenotype) {
    ctx.addIssue({ code: "custom", path: ["confirmedGenotype"], message: "Confirmed certainty requires a confirmed genotype" });
  }
});

export const animalStatusSchema = z.enum(["active", "sold", "transferred", "deceased", "archived"]);
export const animalSexSchema = z.enum(["male", "female", "unknown"]);
export const feedingOutcomeSchema = z.enum(["ate", "refused", "not_offered", "unknown"]);
export const shedOutcomeSchema = z.enum(["complete", "partial", "unknown"]);

export const animalFields = {
  name: z.string().trim().min(1).max(120),
  identifier: nullableText(120),
  species: z.string().trim().min(1).max(160),
  speciesId: z.string().uuid().nullable().optional(),
  category: animalCategorySchema.default("reptiles"),
  domainProfile: z.record(z.string(), z.unknown()).default({}),
  sex: animalSexSchema.default("unknown"),
  morph: nullableText(200),
  motherAnimalId: z.string().uuid().nullable().optional(),
  fatherAnimalId: z.string().uuid().nullable().optional(),
  motherDescription: nullableText(240),
  fatherDescription: nullableText(240),
  geneticsNotes: z.string().trim().max(10_000).nullable().optional(),
  birthDate: dateOnly.nullable().optional(),
  birthDateEstimated: z.boolean().default(false),
  acquiredDate: dateOnly.nullable().optional(),
  collectionEntryDate: dateOnly.nullable().optional(),
  originScope: z.enum(["internal", "external"]).nullable().optional(),
  originType: z.enum(["bred_in_house", "purchased", "adopted", "rescue", "wild_caught", "transferred", "unknown", "other"]).nullable().optional(),
  acquisitionValueCents: z.number().int().positive().max(100_000_000_000).nullable().optional(),
  originPlace: nullableText(240),
  previousOwner: nullableText(160),
  originDescription: z.string().trim().max(5_000).nullable().optional(),
  previousBreeder: nullableText(160),
  locationId: z.string().uuid().nullable().optional(),
  locationLabel: nullableText(160),
  identifiers: z.array(animalIdentifierSchema).max(10).default([]),
  initialWeight: initialWeightSchema.optional(),
  initialMeasurements: z.array(initialMeasurementSchema).max(8).default([]),
  birdProfile: initialBirdProfileSchema.optional(),
  initialGeneticTraits: z.array(geneticTraitInputSchema).max(50).default([]),
  feedingIntervalDays: z.coerce.number().int().min(1).max(365).nullable().optional(),
  status: animalStatusSchema.default("active"),
  notes: z.string().trim().max(10_000).nullable().optional(),
};

const customFieldValueInputSchema = z.object({ fieldId: z.string().uuid(), value: z.unknown() }).strict();
const initialReminderInputSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(5_000).nullable().optional(),
  category: z.enum(["feeding", "weighing", "shed_check", "cleaning", "reproduction", "incubation", "document", "inventory", "health", "custom"]),
  intervalDays: z.coerce.number().int().min(1).max(3650),
  nextDueAt: z.string().datetime({ offset: true }).optional(),
}).strict();

export const createAnimalSchema = z.object({
  ...animalFields,
  templateId: z.string().uuid().nullable().optional(),
  customFieldValues: z.array(customFieldValueInputSchema).max(100).default([]),
  tagIds: z.array(z.string().uuid()).max(50).default([]),
  initialReminders: z.array(initialReminderInputSchema).max(20).default([]),
}).strict().superRefine((value, ctx) => {
  const profile = validateAnimalDomainProfile(value.category, value.domainProfile);
  if (!profile.success) {
    for (const issue of profile.error.issues) ctx.addIssue({ ...issue, path: ["domainProfile", ...issue.path] });
  }
  const allowedIdentifiers: Record<z.infer<typeof animalCategorySchema>, string[]> = {
    reptiles: ["internal_code", "microchip", "cites"],
    birds: ["internal_code", "microchip", "ring", "cites"],
    fish: ["internal_code", "individual"],
    dogs_cats: ["internal_code", "microchip"],
  };
  value.identifiers.forEach((identifier, index) => {
    if (!allowedIdentifiers[value.category].includes(identifier.type)) {
      ctx.addIssue({ code: "custom", path: ["identifiers", index, "type"], message: "Identifier type is not valid for this animal category" });
    }
  });
  if (value.category === "birds") {
    const ring = value.identifiers.some((identifier) => identifier.type === "ring");
    if (ring && (!value.birdProfile || !value.birdProfile.ringType || value.birdProfile.ringType === "none")) {
      ctx.addIssue({ code: "custom", path: ["birdProfile", "ringType"], message: "Choose the ring type when a ring number is entered" });
    }
  }
  const distinct = new Set<string>();
  value.identifiers.forEach((identifier, index) => {
    const key = identifier.type + ":" + identifier.value.toLocaleLowerCase("it-IT");
    if (distinct.has(key)) ctx.addIssue({ code: "custom", path: ["identifiers", index, "value"], message: "Duplicate identifier in request" });
    distinct.add(key);
  });
  if (value.category === "dogs_cats" && value.speciesId) {
    ctx.addIssue({ code: "custom", path: ["speciesId"], message: "Companion animal species is selected automatically" });
  }
  if (value.acquisitionValueCents != null && value.originType !== "purchased") {
    ctx.addIssue({ code: "custom", path: ["acquisitionValueCents"], message: "An acquisition value is only valid for a purchased animal" });
  }
  if (value.category !== "birds" && value.birdProfile) {
    ctx.addIssue({ code: "custom", path: ["birdProfile"], message: "Bird identification details are only valid for birds" });
  }
  if (value.category !== "reptiles" && value.initialGeneticTraits.length) {
    ctx.addIssue({ code: "custom", path: ["initialGeneticTraits"], message: "Initial genetic traits are currently supported for reptiles only" });
  }
  if (value.status === "archived") {
    ctx.addIssue({ code: "custom", path: ["status"], message: "Use the archive action to archive an animal" });
  }
});

export const patchAnimalSchema = z.object({
  name: animalFields.name.optional(),
  identifier: animalFields.identifier,
  species: animalFields.species.optional(),
  speciesId: animalFields.speciesId,
  category: animalCategorySchema.optional(),
  domainProfile: z.record(z.string(), z.unknown()).optional(),
  sex: animalSexSchema.optional(),
  morph: animalFields.morph,
  motherAnimalId: animalFields.motherAnimalId,
  fatherAnimalId: animalFields.fatherAnimalId,
  motherDescription: animalFields.motherDescription,
  fatherDescription: animalFields.fatherDescription,
  geneticsNotes: animalFields.geneticsNotes,
  birthDate: animalFields.birthDate,
  birthDateEstimated: z.boolean().optional(),
  acquiredDate: animalFields.acquiredDate,
  collectionEntryDate: animalFields.collectionEntryDate,
  originScope: animalFields.originScope,
  originType: animalFields.originType,
  originPlace: animalFields.originPlace,
  previousOwner: animalFields.previousOwner,
  originDescription: animalFields.originDescription,
  previousBreeder: animalFields.previousBreeder,
  locationId: animalFields.locationId,
  locationLabel: animalFields.locationLabel,
  identifiers: z.array(animalIdentifierSchema).max(10).optional(),
  birdProfile: initialBirdProfileSchema.optional(),
  feedingIntervalDays: animalFields.feedingIntervalDays,
  status: z.enum(["active", "sold", "transferred", "deceased"]).optional(),
  notes: animalFields.notes,
}).strict().superRefine((value, ctx) => {
  if (Object.keys(value).length === 0) ctx.addIssue({ code: "custom", message: "At least one field is required" });
});

export const bulkAnimalsSchema = z.object({
  animals: z.array(createAnimalSchema).min(1).max(500),
}).strict();

export const feedingEntrySchema = z.object({
  animalId: z.string().uuid(),
  outcome: feedingOutcomeSchema,
  foodType: nullableText(120),
  foodSize: nullableText(120),
  foodWeightG: z.coerce.number().positive().max(1_000_000).nullable().optional(),
  preyState: z.enum(["unknown", "frozen", "thawed", "live"]).default("unknown"),
  inventoryItemId: z.string().uuid().nullable().optional(),
  inventoryQuantity: z.coerce.number().positive().max(999_999_999.999).nullable().optional(),
  notes: z.string().trim().max(5_000).nullable().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.inventoryItemId && !value.inventoryQuantity) ctx.addIssue({ code: "custom", path: ["inventoryQuantity"], message: "Inventory quantity is required when an item is selected" });
  if (!value.inventoryItemId && value.inventoryQuantity != null) ctx.addIssue({ code: "custom", path: ["inventoryItemId"], message: "Select an inventory item for the quantity" });
});

export const feedingSessionSchema = z.object({
  performedAt: z.string().datetime({ offset: true }),
  notes: z.string().trim().max(5_000).nullable().optional(),
  entries: z.array(feedingEntrySchema).min(1).max(500),
}).strict().superRefine((value, ctx) => {
  const seen = new Set<string>();
  value.entries.forEach((entry, index) => {
    if (seen.has(entry.animalId)) {
      ctx.addIssue({ code: "custom", path: ["entries", index, "animalId"], message: "An animal can appear only once in a feeding session" });
    }
    seen.add(entry.animalId);
  });
});

export const patchFeedingEntrySchema = z.object({
  performedAt: z.string().datetime({ offset: true }).optional(),
  outcome: feedingOutcomeSchema.optional(),
  foodType: nullableText(120),
  foodSize: nullableText(120),
  foodWeightG: z.coerce.number().positive().max(1_000_000).nullable().optional(),
  preyState: z.enum(["unknown", "frozen", "thawed", "live"]).optional(),
  inventoryItemId: z.string().uuid().nullable().optional(),
  inventoryQuantity: z.coerce.number().positive().max(999_999_999.999).nullable().optional(),
  notes: z.string().trim().max(5_000).nullable().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.inventoryItemId === null && value.inventoryQuantity != null) ctx.addIssue({ code: "custom", path: ["inventoryQuantity"], message: "Inventory quantity requires an inventory item" });
  if (value.inventoryQuantity === null && value.inventoryItemId === undefined) ctx.addIssue({ code: "custom", path: ["inventoryItemId"], message: "Clear the inventory item and quantity together" });
  if (value.inventoryItemId && value.inventoryQuantity == null) ctx.addIssue({ code: "custom", path: ["inventoryQuantity"], message: "Inventory quantity is required when an item is selected" });
}).refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const weightSchema = z.object({
  measuredAt: z.string().datetime({ offset: true }),
  weightG: z.coerce.number().positive().max(100_000_000),
  notes: z.string().trim().max(5_000).nullable().optional(),
}).strict();

export const patchWeightSchema = z.object({
  measuredAt: z.string().datetime({ offset: true }).optional(),
  weightG: z.coerce.number().positive().max(100_000_000).optional(),
  notes: z.string().trim().max(5_000).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const shedSchema = z.object({
  occurredAt: z.string().datetime({ offset: true }),
  outcome: shedOutcomeSchema,
  notes: z.string().trim().max(5_000).nullable().optional(),
}).strict();

export const patchShedSchema = z.object({
  occurredAt: z.string().datetime({ offset: true }).optional(),
  outcome: shedOutcomeSchema.optional(),
  notes: z.string().trim().max(5_000).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const noteSchema = z.object({
  occurredAt: z.string().datetime({ offset: true }),
  title: z.string().trim().max(160).nullable().optional(),
  category: z.string().trim().min(1).max(40),
  body: z.string().trim().min(1).max(20_000),
}).strict();

export const patchNoteSchema = z.object({
  occurredAt: z.string().datetime({ offset: true }).optional(),
  title: z.string().trim().max(160).nullable().optional(),
  category: z.string().trim().min(1).max(40).optional(),
  body: z.string().trim().min(1).max(20_000).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const bulkCareRecordsSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("weight"),
    animalIds: z.array(z.string().uuid()).min(1).max(500).optional(),
    entries: z.array(z.object({
      animalId: z.string().uuid(),
      weightG: z.coerce.number().positive().max(100_000_000),
    }).strict()).min(1).max(500).optional(),
    measuredAt: z.string().datetime({ offset: true }),
    // Shared weight is retained for API compatibility. New clients should send
    // one measurement per animal using entries.
    weightG: z.coerce.number().positive().max(100_000_000).optional(),
    notes: z.string().trim().max(5_000).nullable().optional(),
  }).strict(),
  z.object({
    kind: z.literal("shed"),
    animalIds: z.array(z.string().uuid()).min(1).max(500),
    occurredAt: z.string().datetime({ offset: true }),
    outcome: shedOutcomeSchema,
    notes: z.string().trim().max(5_000).nullable().optional(),
  }).strict(),
]).superRefine((value, ctx) => {
  const animalIds = value.kind === "weight"
    ? (value.entries?.map((entry) => entry.animalId) ?? value.animalIds ?? [])
    : value.animalIds;
  if (animalIds.length === 0) {
    ctx.addIssue({ code: "custom", path: ["animalIds"], message: "At least one animal is required" });
  }
  if (new Set(animalIds).size !== animalIds.length) {
    ctx.addIssue({ code: "custom", path: ["animalIds"], message: "An animal can appear only once in a bulk care record" });
  }
  if (value.kind === "weight") {
    const shared = value.entries === undefined && value.animalIds !== undefined && value.weightG !== undefined;
    const individual = value.animalIds === undefined && value.weightG === undefined && value.entries !== undefined;
    if (!shared && !individual) {
      ctx.addIssue({ code: "custom", path: ["entries"], message: "Provide either a shared weight or one weight for each animal" });
    }
  }
});

export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
