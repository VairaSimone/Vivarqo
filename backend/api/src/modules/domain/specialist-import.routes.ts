import { Router, raw } from "express";
import { z } from "zod";
import { AppError } from "../../errors/app-error.js";
import { prisma } from "../../db/prisma.js";
import { requireSession, type AuthContext } from "../auth/session.js";
import { persistentRateLimit } from "../../middleware/persistent-rate-limit.js";
import { parseAnimalFile } from "../animals/animal-file-parser.js";
import { resolveImportColumnMapping } from "../animals/import-column-mapping.js";

const uploadBody = raw({
  type: ["text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/octet-stream"],
  limit: "25mb",
});
const uuid = z.string().uuid();
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Use a valid YYYY-MM-DD date");
const dateTime = z.string().datetime({ offset: true }).refine((value) => {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day!));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month! - 1 && date.getUTCDate() === day;
}, "Use a valid calendar date and time");
const optionalText = (max = 10_000) => z.string().trim().max(max).nullable().optional();
const optionalNumber = (min = -Number.MAX_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER) =>
  z.number().finite().min(min).max(max).nullable().optional();
const positive = (max = Number.MAX_SAFE_INTEGER) => z.number().finite().positive().max(max);
const integer = (max = 1_000_000) => z.number().int().min(0).max(max);

type Definition = {
  model: string;
  category: "fish" | "birds" | "dogs_cats";
  fields: string[];
  required: string[][];
  schema: z.ZodTypeAny;
  numbers?: string[];
  booleans?: string[];
  dates?: string[];
  timestamps?: string[];
  userOwned?: boolean;
  uniqueKeys?: string[][];
};
const definitions = {
  aquariums: {
    model: "aquarium", category: "fish", fields: ["name", "waterType", "volumeLiters", "setupDate", "location", "notes"],
    required: [["name"], ["waterType"], ["volumeLiters"]], numbers: ["volumeLiters"], dates: ["setupDate"],
    userOwned: true,
    schema: z.object({ name: z.string().trim().min(1).max(120), waterType: z.enum(["freshwater", "saltwater", "brackish"]),
      volumeLiters: positive(10_000_000), setupDate: dateOnly.nullable().optional(), location: optionalText(160), notes: optionalText() }).strict(),
  },
  aquariumReadings: {
    model: "aquariumWaterReading", category: "fish",
    fields: ["aquariumId", "aquariumName", "measuredAt", "temperatureC", "ph", "ghDkh", "khDkh", "ammoniaMgL", "nitriteMgL", "nitrateMgL", "salinityPpt", "tdsPpm", "notes"],
    required: [["aquariumId", "aquariumName"], ["measuredAt"]], timestamps: ["measuredAt"],
    numbers: ["temperatureC", "ph", "ghDkh", "khDkh", "ammoniaMgL", "nitriteMgL", "nitrateMgL", "salinityPpt", "tdsPpm"],
    schema: z.object({ aquariumId: uuid, measuredAt: dateTime, temperatureC: optionalNumber(-5, 60), ph: optionalNumber(0, 14),
      ghDkh: optionalNumber(0, 100), khDkh: optionalNumber(0, 100), ammoniaMgL: optionalNumber(0, 1000),
      nitriteMgL: optionalNumber(0, 1000), nitrateMgL: optionalNumber(0, 10_000), salinityPpt: optionalNumber(0, 100),
      tdsPpm: z.number().int().min(0).max(100_000).nullable().optional(), notes: optionalText(5_000) }).strict()
      .refine((v) => ["temperatureC", "ph", "ghDkh", "khDkh", "ammoniaMgL", "nitriteMgL", "nitrateMgL", "salinityPpt", "tdsPpm"]
        .some((key) => v[key as keyof typeof v] != null), "At least one water parameter is required"),
  },
  aquariumParameterRanges: {
    model: "aquariumParameterRange", category: "fish",
    fields: ["aquariumId", "aquariumName", "parameter", "minValue", "maxValue"],
    required: [["aquariumId", "aquariumName"], ["parameter"]], numbers: ["minValue", "maxValue"], uniqueKeys: [["aquariumId", "parameter"]],
    schema: z.object({ aquariumId: uuid, parameter: z.enum(["temperatureC", "ph", "ghDkh", "khDkh", "nitrateMgL"]),
      minValue: optionalNumber(), maxValue: optionalNumber() }).strict()
      .refine((v) => v.minValue != null || v.maxValue != null, "At least one range bound is required")
      .refine((v) => v.minValue == null || v.maxValue == null || v.minValue <= v.maxValue, "Minimum cannot exceed maximum"),
  },
  aquariumCompatibilityRules: {
    model: "aquariumCompatibilityRule", category: "fish",
    fields: ["speciesAKey", "speciesBKey", "compatibility", "notes"],
    required: [["speciesAKey"], ["speciesBKey"], ["compatibility"]], userOwned: true,
    uniqueKeys: [["speciesAKey", "speciesBKey"]],
    schema: z.object({ speciesAKey: z.string().trim().min(1).max(180), speciesBKey: z.string().trim().min(1).max(180),
      compatibility: z.enum(["compatible", "caution", "incompatible"]), notes: optionalText() }).strict()
      .refine((v) => normalize(v.speciesAKey) !== normalize(v.speciesBKey), "Choose two different species"),
  },
  aquariumWaterChanges: {
    model: "aquariumWaterChange", category: "fish",
    fields: ["aquariumId", "aquariumName", "occurredAt", "volumeLiters", "percentage", "waterSource", "conditioner", "temperatureC", "notes"],
    required: [["aquariumId", "aquariumName"], ["occurredAt"], ["volumeLiters"]], timestamps: ["occurredAt"],
    numbers: ["volumeLiters", "percentage", "temperatureC"],
    schema: z.object({ aquariumId: uuid, occurredAt: dateTime, volumeLiters: positive(10_000_000), percentage: optionalNumber(0, 100),
      waterSource: optionalText(120), conditioner: optionalText(160), temperatureC: optionalNumber(-5, 60), notes: optionalText() }).strict(),
  },
  aquariumFilterMaintenances: {
    model: "aquariumFilterMaintenance", category: "fish",
    fields: ["aquariumId", "aquariumName", "occurredAt", "filterName", "action", "material", "materialChanged", "nextDueAt", "notes"],
    required: [["aquariumId", "aquariumName"], ["occurredAt"], ["filterName"], ["action"]],
    timestamps: ["occurredAt", "nextDueAt"], booleans: ["materialChanged"],
    schema: z.object({ aquariumId: uuid, occurredAt: dateTime, filterName: z.string().trim().min(1).max(160),
      action: z.enum(["cleaning", "replacement", "inspection", "other"]), material: optionalText(160),
      materialChanged: z.boolean().default(false), nextDueAt: dateTime.nullable().optional(), notes: optionalText() }).strict()
      .refine((v) => !v.nextDueAt || Date.parse(v.nextDueAt) >= Date.parse(v.occurredAt), "Next maintenance cannot precede this maintenance"),
  },
  aquariumProductDosages: {
    model: "aquariumProductDosing", category: "fish",
    fields: ["aquariumId", "aquariumName", "occurredAt", "productName", "productType", "doseAmount", "doseUnit", "targetVolumeL", "reason", "notes"],
    required: [["aquariumId", "aquariumName"], ["occurredAt"], ["productName"], ["productType"], ["doseAmount"], ["doseUnit"]],
    timestamps: ["occurredAt"], numbers: ["doseAmount", "targetVolumeL"],
    schema: z.object({ aquariumId: uuid, occurredAt: dateTime, productName: z.string().trim().min(1).max(160),
      productType: z.enum(["fertilizer", "conditioner", "mineral", "bacteria", "other"]), doseAmount: positive(100_000_000),
      doseUnit: z.string().trim().min(1).max(32), targetVolumeL: positive(10_000_000).nullable().optional(),
      reason: optionalText(240), notes: optionalText() }).strict(),
  },
  aquariumPopulations: {
    model: "aquariumPopulation", category: "fish",
    fields: ["aquariumId", "aquariumName", "speciesKey", "commonName", "scientificName", "quantity", "notes"],
    required: [["aquariumId", "aquariumName"], ["speciesKey"], ["quantity"]], numbers: ["quantity"], uniqueKeys: [["aquariumId", "speciesKey"]],
    schema: z.object({ aquariumId: uuid, speciesKey: z.string().trim().min(1).max(180), commonName: optionalText(160),
      scientificName: optionalText(180), quantity: integer(), notes: optionalText() }).strict(),
  },
  aquariumPopulationIndividuals: {
    model: "aquariumPopulationIndividual", category: "fish",
    fields: ["populationId", "aquariumId", "aquariumName", "speciesKey", "animalId", "animalIdentifier"],
    required: [["populationId", "aquariumId", "aquariumName"], ["populationId", "speciesKey"], ["animalId", "animalIdentifier"]],
    uniqueKeys: [["animalId"]],
    schema: z.object({ populationId: uuid, animalId: uuid }).strict(),
  },
  aquariumPopulationMovements: {
    model: "aquariumPopulationMovement", category: "fish",
    fields: ["fromAquariumId", "fromAquariumName", "toAquariumId", "toAquariumName", "speciesKey", "commonName", "scientificName", "movementType", "quantity", "occurredAt", "reason", "notes"],
    required: [["speciesKey"], ["movementType"], ["quantity"], ["occurredAt"]], numbers: ["quantity"], timestamps: ["occurredAt"],
    schema: z.object({ fromAquariumId: uuid.nullable().optional(), toAquariumId: uuid.nullable().optional(),
      speciesKey: z.string().trim().min(1).max(180), commonName: optionalText(160), scientificName: optionalText(180),
      movementType: z.enum(["introduction", "removal", "transfer", "mortality"]), quantity: z.number().int().positive().max(1_000_000),
      occurredAt: dateTime, reason: optionalText(240), notes: optionalText() }).strict()
      .refine((v) => v.movementType !== "introduction" || Boolean(v.toAquariumId && !v.fromAquariumId), "An introduction requires only a destination aquarium")
      .refine((v) => !["removal", "mortality"].includes(v.movementType) || Boolean(v.fromAquariumId && !v.toAquariumId), "A removal or mortality requires only a source aquarium")
      .refine((v) => v.movementType !== "transfer" || Boolean(v.fromAquariumId && v.toAquariumId && v.fromAquariumId !== v.toAquariumId), "A transfer requires two different aquariums"),
  },
  aquariumQuarantines: {
    model: "aquariumQuarantine", category: "fish",
    fields: ["aquariumId", "aquariumName", "speciesKey", "commonName", "scientificName", "quantity", "startedAt", "endedAt", "source", "status", "observations"],
    required: [["aquariumId", "aquariumName"], ["speciesKey"], ["quantity"], ["startedAt"]], numbers: ["quantity"], timestamps: ["startedAt", "endedAt"],
    schema: z.object({ aquariumId: uuid, speciesKey: z.string().trim().min(1).max(180), commonName: optionalText(160),
      scientificName: optionalText(180), quantity: z.number().int().positive().max(1_000_000), startedAt: dateTime,
      endedAt: dateTime.nullable().optional(), source: optionalText(180), status: z.enum(["quarantine", "released", "isolated", "lost"]).default("quarantine"),
      observations: optionalText() }).strict().refine((v) => !v.endedAt || Date.parse(v.endedAt) >= Date.parse(v.startedAt), "End date cannot precede start date"),
  },
  aquariumTreatments: {
    model: "aquariumTreatment", category: "fish",
    fields: ["aquariumId", "aquariumName", "startedAt", "endedAt", "treatmentType", "productName", "activeIngredient", "doseAmount", "doseUnit", "targetSpecies", "instructions", "outcome"],
    required: [["aquariumId", "aquariumName"], ["startedAt"], ["treatmentType"], ["productName"]], numbers: ["doseAmount"], timestamps: ["startedAt", "endedAt"],
    schema: z.object({ aquariumId: uuid, startedAt: dateTime, endedAt: dateTime.nullable().optional(),
      treatmentType: z.enum(["medication", "antiparasitic", "other"]), productName: z.string().trim().min(1).max(160),
      activeIngredient: optionalText(160), doseAmount: positive(100_000_000).nullable().optional(), doseUnit: optionalText(32),
      targetSpecies: optionalText(180), instructions: optionalText(), outcome: optionalText() }).strict()
      .refine((v) => !v.endedAt || Date.parse(v.endedAt) >= Date.parse(v.startedAt), "End date cannot precede start date"),
  },
  aquariumReproductions: {
    model: "aquariumReproduction", category: "fish",
    fields: ["aquariumId", "aquariumName", "speciesKey", "commonName", "startedAt", "spawnedAt", "hatchedAt", "eggsCount", "hatchedCount", "survivingCount", "notes"],
    required: [["aquariumId", "aquariumName"], ["speciesKey"], ["startedAt"]], timestamps: ["startedAt", "spawnedAt", "hatchedAt"],
    numbers: ["eggsCount", "hatchedCount", "survivingCount"],
    schema: z.object({ aquariumId: uuid, speciesKey: z.string().trim().min(1).max(180), commonName: optionalText(160),
      startedAt: dateTime, spawnedAt: dateTime.nullable().optional(), hatchedAt: dateTime.nullable().optional(),
      eggsCount: integer().nullable().optional(), hatchedCount: integer().nullable().optional(), survivingCount: integer().nullable().optional(),
      notes: optionalText() }).strict()
      .refine((v) => v.eggsCount == null || v.hatchedCount == null || v.hatchedCount <= v.eggsCount, "Hatched count cannot exceed egg count")
      .refine((v) => v.hatchedCount == null || v.survivingCount == null || v.survivingCount <= v.hatchedCount, "Surviving count cannot exceed hatched count"),
  },
  aquariumFeedingRecords: {
    model: "aquariumFeedingRecord", category: "fish",
    fields: ["aquariumId", "aquariumName", "populationId", "performedAt", "feedType", "quantity", "unit", "notes"],
    required: [["aquariumId", "aquariumName"], ["performedAt"], ["feedType"], ["quantity"], ["unit"]], numbers: ["quantity"], timestamps: ["performedAt"],
    schema: z.object({ aquariumId: uuid, populationId: uuid.nullable().optional(), performedAt: dateTime,
      feedType: z.string().trim().min(1).max(120), quantity: positive(999_999_999.999),
      unit: z.enum(["g", "kg", "ml", "l", "portion", "pieces"]), notes: optionalText() }).strict(),
  },
  aquariumFryBatches: {
    model: "aquariumFryBatch", category: "fish",
    fields: ["aquariumId", "aquariumName", "reproductionId", "name", "speciesKey", "commonName", "hatchedAt", "initialCount", "currentCount", "lostCount", "convertedCount", "stage", "notes"],
    required: [["aquariumId", "aquariumName"], ["reproductionId", "speciesKey"], ["reproductionId", "hatchedAt"], ["initialCount"]], uniqueKeys: [["reproductionId"]],
    numbers: ["initialCount", "currentCount", "lostCount", "convertedCount"], timestamps: ["hatchedAt"],
    schema: z.object({ aquariumId: uuid, reproductionId: uuid, name: optionalText(120), speciesKey: z.string().trim().min(1).max(180).optional(),
      commonName: optionalText(160), hatchedAt: dateTime.optional(), initialCount: z.number().int().positive().max(1_000_000), currentCount: integer().optional(),
      lostCount: integer().default(0), convertedCount: integer().default(0),
      stage: z.enum(["larvae", "free_swimming", "juvenile", "grow_out", "completed"]).default("larvae"), notes: optionalText() })
      .strict().transform((v) => ({ ...v, currentCount: v.currentCount ?? v.initialCount })),
  },
  aquariumFryObservations: {
    model: "aquariumFryObservation", category: "fish",
    fields: ["fryBatchId", "aquariumId", "aquariumName", "speciesKey", "hatchedAt", "recordedAt", "averageLengthMm", "averageWeightG", "notes"],
    required: [["fryBatchId", "aquariumId", "aquariumName"], ["fryBatchId", "speciesKey"], ["fryBatchId", "hatchedAt"], ["recordedAt"]], numbers: ["averageLengthMm", "averageWeightG"], timestamps: ["recordedAt", "hatchedAt"],
    schema: z.object({ fryBatchId: uuid, recordedAt: dateTime, averageLengthMm: positive(100_000).nullable().optional(),
      averageWeightG: positive(10_000_000).nullable().optional(), notes: optionalText() }).strict()
      .refine((v) => v.averageLengthMm != null || v.averageWeightG != null, "At least one growth measurement is required"),
  },
  aquariumFryLosses: {
    model: "aquariumFryLoss", category: "fish", fields: ["fryBatchId", "aquariumId", "aquariumName", "speciesKey", "hatchedAt", "lostAt", "count", "reason", "notes"],
    required: [["fryBatchId", "aquariumId", "aquariumName"], ["fryBatchId", "speciesKey"], ["fryBatchId", "hatchedAt"], ["lostAt"], ["count"]], numbers: ["count"], timestamps: ["lostAt", "hatchedAt"],
    schema: z.object({ fryBatchId: uuid, lostAt: dateTime, count: z.number().int().positive().max(1_000_000),
      reason: optionalText(240), notes: optionalText() }).strict(),
  },
  aquariumFryIndividuals: {
    model: "aquariumFryIndividual", category: "fish",
    fields: ["fryBatchId", "aquariumId", "aquariumName", "speciesKey", "hatchedAt", "animalId", "animalIdentifier"],
    required: [["fryBatchId", "aquariumId", "aquariumName"], ["fryBatchId", "speciesKey"], ["fryBatchId", "hatchedAt"], ["animalId", "animalIdentifier"]],
    uniqueKeys: [["animalId"]],
    schema: z.object({ fryBatchId: uuid, animalId: uuid }).strict(),
  },
  aviaries: {
    model: "aviary", category: "birds", fields: ["name", "environment", "location", "capacity", "notes"],
    required: [["name"], ["environment"]], numbers: ["capacity"], userOwned: true,
    schema: z.object({ name: z.string().trim().min(1).max(120), environment: z.enum(["indoor", "outdoor", "mixed"]),
      location: optionalText(160), capacity: z.number().int().positive().max(100_000).nullable().optional(), notes: optionalText() }).strict(),
  },
  aviaryNotes: {
    model: "aviaryNote", category: "birds", fields: ["aviaryId", "aviaryName", "title", "body", "occurredAt"],
    required: [["aviaryId", "aviaryName"], ["body"]], timestamps: ["occurredAt"],
    schema: z.object({ aviaryId: uuid, title: optionalText(160), body: z.string().trim().min(1).max(10_000), occurredAt: dateTime.optional() }).strict(),
  },
  aviaryMaintenance: {
    model: "aviaryMaintenance", category: "birds", fields: ["aviaryId", "aviaryName", "occurredAt", "action", "area", "products", "nextDueAt", "notes"],
    required: [["aviaryId", "aviaryName"], ["occurredAt"], ["action"]], timestamps: ["occurredAt", "nextDueAt"],
    schema: z.object({ aviaryId: uuid, occurredAt: dateTime, action: z.enum(["cleaning", "disinfection", "inspection", "repair", "other"]),
      area: optionalText(160), products: optionalText(240), nextDueAt: dateTime.nullable().optional(), notes: optionalText() }).strict()
      .refine((v) => !v.nextDueAt || Date.parse(v.nextDueAt) >= Date.parse(v.occurredAt), "Next maintenance cannot precede this maintenance"),
  },
  aviaryMovements: {
    model: "aviaryMovement", category: "birds",
    fields: ["animalId", "animalIdentifier", "fromAviaryId", "fromAviaryName", "toAviaryId", "toAviaryName", "occurredAt", "notes"],
    required: [["animalId", "animalIdentifier"], ["occurredAt"]], timestamps: ["occurredAt"],
    schema: z.object({ animalId: uuid, fromAviaryId: uuid.nullable().optional(), toAviaryId: uuid.nullable().optional(),
      occurredAt: dateTime, notes: optionalText() }).strict()
      .refine((v) => Boolean(v.fromAviaryId || v.toAviaryId), "Select a source or destination aviary"),
  },
  aviaryBirds: {
    model: "aviaryBird", category: "birds", fields: ["aviaryId", "aviaryName", "animalId", "animalIdentifier"],
    required: [["aviaryId", "aviaryName"], ["animalId", "animalIdentifier"]], uniqueKeys: [["animalId"]],
    schema: z.object({ aviaryId: uuid, animalId: uuid }).strict(),
  },
  birdProfiles: {
    model: "birdProfile", category: "birds", fields: ["animalId", "animalIdentifier", "ringType", "ringNumber", "ringYear", "citesNumber", "citesAnnex", "citesAuthority", "citesIssuedAt", "citesExpiresAt", "notes"],
    required: [["animalId", "animalIdentifier"]], numbers: ["ringYear"], dates: ["citesIssuedAt", "citesExpiresAt"], userOwned: true,
    uniqueKeys: [["animalId"], ["ringNumber"], ["citesNumber"]],
    schema: z.object({ animalId: uuid, ringType: z.enum(["none", "unspecified", "closed", "open", "microchip"]).default("none"),
      ringNumber: optionalText(80), ringYear: z.number().int().min(1900).max(2200).nullable().optional(),
      citesNumber: optionalText(120), citesAnnex: optionalText(24), citesAuthority: optionalText(160),
      citesIssuedAt: dateOnly.nullable().optional(), citesExpiresAt: dateOnly.nullable().optional(), notes: optionalText() }).strict()
      .refine((v) => !v.citesIssuedAt || !v.citesExpiresAt || v.citesExpiresAt >= v.citesIssuedAt, "CITES expiry cannot precede issue date")
      .refine((v) => v.ringType !== "none" || !v.ringNumber, "A ring number requires an identification ring type"),
  },
  birdBreedingPairs: {
    model: "birdBreedingPair", category: "birds", fields: ["femaleAnimalId", "femaleAnimalIdentifier", "maleAnimalId", "maleAnimalIdentifier", "cycleId", "cycleName", "pairedAt", "separatedAt", "status", "notes"],
    required: [["femaleAnimalId", "femaleAnimalIdentifier"], ["maleAnimalId", "maleAnimalIdentifier"], ["pairedAt"]],
    dates: ["pairedAt", "separatedAt"], userOwned: true, uniqueKeys: [["cycleId"], ["femaleAnimalId", "maleAnimalId"]],
    schema: z.object({ femaleAnimalId: uuid, maleAnimalId: uuid, cycleId: uuid.optional(), cycleName: optionalText(160), pairedAt: dateOnly,
      separatedAt: dateOnly.nullable().optional(), status: z.enum(["active", "paused", "completed", "cancelled"]).default("active"),
      notes: optionalText() }).strict()
      .refine((v) => v.femaleAnimalId !== v.maleAnimalId, "The two birds must be different")
      .refine((v) => !v.separatedAt || v.separatedAt >= v.pairedAt, "Separation date cannot precede pairing date"),
  },
  companionCareRecords: {
    model: "companionCareRecord", category: "dogs_cats",
    fields: ["animalId", "animalIdentifier", "kind", "title", "occurredAt", "nextDueAt", "recurrenceIntervalDays", "provider", "clinic", "treatmentStartAt", "treatmentEndAt", "isOngoing", "dosage", "frequency", "notes"],
    required: [["animalId", "animalIdentifier"], ["kind"], ["title"], ["occurredAt"]], booleans: ["isOngoing"], numbers: ["recurrenceIntervalDays"],
    timestamps: ["occurredAt", "nextDueAt", "treatmentStartAt", "treatmentEndAt"], userOwned: true,
    schema: z.object({ animalId: uuid, kind: z.enum(["vaccination", "medication", "vet_visit", "parasite_prevention", "surgery", "grooming", "other"]),
      title: z.string().trim().min(1).max(160), occurredAt: dateTime, nextDueAt: dateTime.nullable().optional(),
      recurrenceIntervalDays: z.number().int().min(1).max(3650).nullable().optional(),
      provider: optionalText(160), clinic: optionalText(160), treatmentStartAt: dateTime.nullable().optional(),
      treatmentEndAt: dateTime.nullable().optional(), isOngoing: z.boolean().default(false),
      dosage: optionalText(120), frequency: optionalText(120), notes: optionalText(5_000) }).strict()
      .refine((v) => !v.treatmentStartAt || !v.treatmentEndAt || Date.parse(v.treatmentEndAt) >= Date.parse(v.treatmentStartAt), "Therapy end must not precede its start")
      .refine((v) => !v.isOngoing || (v.kind === "medication" && !v.treatmentEndAt), "Only medication records without an end date can be ongoing therapies")
      .refine((v) => !v.recurrenceIntervalDays || Boolean(v.nextDueAt), "A recurring reminder requires a next due date")
      .refine((v) => !v.recurrenceIntervalDays || ["vaccination", "parasite_prevention"].includes(v.kind), "Only vaccinations and parasite prevention can use recurring reminders"),
  },
  companionCareLogs: {
    model: "companionCareLog", category: "dogs_cats",
    fields: ["animalId", "animalIdentifier", "kind", "occurredAt", "title", "foodType", "quantity", "quantityUnit", "durationMinutes", "distanceKm", "mood", "notes"],
    required: [["animalId", "animalIdentifier"], ["kind"], ["occurredAt"], ["title"]], numbers: ["quantity", "durationMinutes", "distanceKm"],
    timestamps: ["occurredAt"], userOwned: true,
    schema: z.object({ animalId: uuid, kind: z.enum(["feeding", "behavior", "walk"]), occurredAt: dateTime,
      title: z.string().trim().min(1).max(160), foodType: optionalText(120), quantity: positive(100_000).nullable().optional(),
      quantityUnit: z.enum(["g", "kg", "ml", "l", "portion"]).nullable().optional(),
      durationMinutes: z.number().int().min(1).max(1440).nullable().optional(), distanceKm: positive(500).nullable().optional(),
      mood: optionalText(40), notes: optionalText(5_000) }).strict()
      .refine((v) => v.kind !== "feeding" || (v.quantity != null && Boolean(v.quantityUnit)), "Feeding logs require quantity and unit")
      .refine((v) => v.kind !== "walk" || v.durationMinutes != null, "Walk logs require duration"),
  },
  companionPolicies: {
    model: "companionPolicy", category: "dogs_cats",
    fields: ["animalId", "animalIdentifier", "kind", "title", "provider", "reference", "startsAt", "expiresAt", "reminderDays", "notes"],
    required: [["animalId", "animalIdentifier"], ["kind"], ["title"], ["expiresAt"]], numbers: ["reminderDays"],
    dates: ["startsAt", "expiresAt"], userOwned: true,
    schema: z.object({ animalId: uuid, kind: z.enum(["insurance", "document"]), title: z.string().trim().min(1).max(160),
      provider: optionalText(160), reference: optionalText(120), startsAt: dateOnly.nullable().optional(), expiresAt: dateOnly,
      reminderDays: z.number().int().min(0).max(365).default(30), notes: optionalText(5_000) }).strict()
      .refine((v) => !v.startsAt || v.startsAt <= v.expiresAt, "Start date cannot follow expiry date"),
  },
  companionReproductions: {
    model: "companionReproduction", category: "dogs_cats",
    fields: ["femaleAnimalId", "femaleAnimalIdentifier", "maleAnimalId", "maleAnimalIdentifier", "matedAt", "pregnancyConfirmedAt", "expectedDueAt", "deliveredAt", "status", "totalBorn", "liveBorn", "stillborn", "notes"],
    required: [["femaleAnimalId", "femaleAnimalIdentifier"], ["maleAnimalId", "maleAnimalIdentifier"], ["matedAt"]],
    numbers: ["totalBorn", "liveBorn", "stillborn"], dates: ["matedAt", "pregnancyConfirmedAt", "expectedDueAt", "deliveredAt"], userOwned: true,
    schema: z.object({ femaleAnimalId: uuid, maleAnimalId: uuid, matedAt: dateOnly, pregnancyConfirmedAt: dateOnly.nullable().optional(),
      expectedDueAt: dateOnly.nullable().optional(), deliveredAt: dateOnly.nullable().optional(),
      status: z.enum(["mated", "pregnant", "delivered", "unsuccessful", "cancelled"]).default("mated"),
      totalBorn: integer(100).nullable().optional(), liveBorn: integer(100).nullable().optional(), stillborn: integer(100).nullable().optional(),
      notes: optionalText() }).strict().superRefine((v, ctx) => {
        if (v.femaleAnimalId === v.maleAnimalId) ctx.addIssue({ code: "custom", path: ["maleAnimalId"], message: "Parents must be different animals" });
        if (v.pregnancyConfirmedAt && v.pregnancyConfirmedAt < v.matedAt) ctx.addIssue({ code: "custom", path: ["pregnancyConfirmedAt"], message: "Pregnancy confirmation cannot precede mating" });
        if (v.expectedDueAt && v.expectedDueAt < (v.pregnancyConfirmedAt ?? v.matedAt)) ctx.addIssue({ code: "custom", path: ["expectedDueAt"], message: "Expected due date cannot precede mating or pregnancy confirmation" });
        if (v.deliveredAt && v.deliveredAt < v.matedAt) ctx.addIssue({ code: "custom", path: ["deliveredAt"], message: "Delivery date cannot precede mating" });
        if (v.status === "pregnant" && !v.pregnancyConfirmedAt) ctx.addIssue({ code: "custom", path: ["pregnancyConfirmedAt"], message: "Confirm the pregnancy before setting this status" });
        if (v.status === "delivered" && !v.deliveredAt) ctx.addIssue({ code: "custom", path: ["deliveredAt"], message: "Enter the delivery date before completing the record" });
        if ((v.liveBorn != null || v.stillborn != null) && v.totalBorn == null) ctx.addIssue({ code: "custom", path: ["totalBorn"], message: "Total offspring count is required when live-born or stillborn counts are entered" });
        if (v.totalBorn != null && (v.liveBorn ?? 0) + (v.stillborn ?? 0) > v.totalBorn) ctx.addIssue({ code: "custom", path: ["totalBorn"], message: "Live-born and stillborn counts cannot exceed total offspring" });
      }),
  },
  companionLitters: {
    model: "companionLitter", category: "dogs_cats", fields: ["reproductionId", "femaleAnimalId", "femaleAnimalIdentifier", "maleAnimalId", "maleAnimalIdentifier", "matedAt", "bornAt", "totalBorn", "liveBorn", "stillborn", "notes"],
    required: [["reproductionId", "femaleAnimalId", "femaleAnimalIdentifier"], ["reproductionId", "maleAnimalId", "maleAnimalIdentifier"], ["reproductionId", "matedAt"], ["bornAt"], ["totalBorn"], ["liveBorn"]], numbers: ["totalBorn", "liveBorn", "stillborn"],
    dates: ["matedAt", "bornAt"], userOwned: true, uniqueKeys: [["reproductionId"]],
    schema: z.object({ reproductionId: uuid, bornAt: dateOnly, totalBorn: z.number().int().min(1).max(100),
      liveBorn: z.number().int().min(0).max(100), stillborn: integer(100).default(0), notes: optionalText() }).strict()
      .refine((v) => v.liveBorn + v.stillborn <= v.totalBorn, "Live-born and stillborn counts cannot exceed total offspring"),
  },
  companionLitterPuppies: {
    model: "companionLitterPuppy", category: "dogs_cats", fields: ["litterId", "reproductionId", "femaleAnimalId", "femaleAnimalIdentifier", "maleAnimalId", "maleAnimalIdentifier", "matedAt", "ordinal", "name", "sex", "coat", "stage", "status", "birthWeightG", "notes"],
    required: [["litterId", "reproductionId", "femaleAnimalId", "femaleAnimalIdentifier"],
      ["litterId", "reproductionId", "maleAnimalId", "maleAnimalIdentifier"], ["litterId", "reproductionId", "matedAt"], ["ordinal"], ["name"]], numbers: ["ordinal", "birthWeightG"], dates: ["matedAt"], uniqueKeys: [["litterId", "ordinal"]],
    schema: z.object({ litterId: uuid, ordinal: z.number().int().positive().max(100), name: z.string().trim().min(1).max(120),
      sex: z.enum(["unknown", "male", "female"]).default("unknown"), coat: optionalText(120),
      stage: z.enum(["neonatal", "transitional", "socialization", "weaning", "juvenile", "ready"]).default("neonatal"),
      status: z.enum(["active", "deceased", "placed"]).default("active"), birthWeightG: positive(100_000).nullable().optional(), notes: optionalText() }).strict(),
  },
  companionPuppyWeights: {
    model: "companionPuppyWeight", category: "dogs_cats", fields: ["puppyId", "litterId", "reproductionId", "femaleAnimalId", "femaleAnimalIdentifier", "maleAnimalId", "maleAnimalIdentifier", "matedAt", "ordinal", "measuredAt", "weightG", "notes"],
    required: [["puppyId", "litterId", "reproductionId", "femaleAnimalId", "femaleAnimalIdentifier"],
      ["puppyId", "litterId", "reproductionId", "maleAnimalId", "maleAnimalIdentifier"],
      ["puppyId", "litterId", "reproductionId", "matedAt"], ["puppyId", "ordinal"], ["measuredAt"], ["weightG"]], numbers: ["weightG", "ordinal"], dates: ["matedAt"], timestamps: ["measuredAt"],
    schema: z.object({ puppyId: uuid, measuredAt: dateTime, weightG: positive(100_000), notes: optionalText(5_000) }).strict(),
  },
  companionPuppyEvents: {
    model: "companionPuppyEvent", category: "dogs_cats", fields: ["puppyId", "litterId", "reproductionId", "femaleAnimalId", "femaleAnimalIdentifier", "maleAnimalId", "maleAnimalIdentifier", "matedAt", "ordinal", "occurredAt", "kind", "title", "provider", "details", "notes"],
    required: [["puppyId", "litterId", "reproductionId", "femaleAnimalId", "femaleAnimalIdentifier"],
      ["puppyId", "litterId", "reproductionId", "maleAnimalId", "maleAnimalIdentifier"],
      ["puppyId", "litterId", "reproductionId", "matedAt"], ["puppyId", "ordinal"], ["occurredAt"], ["kind"], ["title"]], numbers: ["ordinal"], dates: ["matedAt"], timestamps: ["occurredAt"],
    schema: z.object({ puppyId: uuid, occurredAt: dateTime,
      kind: z.enum(["feeding", "weaning", "vet_visit", "vaccination", "deworming", "socialization", "behavior", "milestone", "other"]),
      title: z.string().trim().min(1).max(160), provider: optionalText(160), details: optionalText(5_000), notes: optionalText(5_000) }).strict(),
  },
} satisfies Record<string, Definition>;

type Entity = keyof typeof definitions;
type Row = { rowNumber: number; record: Record<string, unknown> };
type ImportReport = {
  entityType: Entity; fileType: "csv" | "xlsx"; headers: string[]; selectedSheet: string | null; sheets: string[];
  mappedHeaders: Record<string, string>; missingFields: string[][]; validRows: Row[];
  errors: Array<{ row: number; column: string; reason: string }>;
  possibleDuplicates: Array<{ row: number; duplicateOf: number }>;
};
export const specialistImportEntities = Object.keys(definitions) as Entity[];

function normalize(value: string) {
  return value.toLocaleLowerCase("it-IT").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
}
const aliases: Record<string, string> = {};
function addAlias(field: string, ...names: string[]) {
  for (const name of [field, ...names]) aliases[normalize(name)] = field;
}
const aliasDefinitions: Array<[string, ...string[]]> = [
  ["aquariumId", "id acquario", "vasca id"], ["aquariumName", "acquario", "nome acquario", "vasca", "nome vasca"],
  ["aviaryId", "id voliera"], ["aviaryName", "voliera", "nome voliera"], ["animalId", "id animale"],
  ["animalIdentifier", "identificativo animale", "codice animale", "microchip", "anello"],
  ["femaleAnimalId", "id femmina"], ["femaleAnimalIdentifier", "identificativo femmina", "codice femmina"],
  ["maleAnimalId", "id maschio"], ["maleAnimalIdentifier", "identificativo maschio", "codice maschio"],
  ["fromAquariumId", "id acquario origine"], ["fromAquariumName", "acquario origine", "vasca origine"],
  ["toAquariumId", "id acquario destinazione"], ["toAquariumName", "acquario destinazione", "vasca destinazione"],
  ["fromAviaryId", "id voliera origine"], ["fromAviaryName", "voliera origine"],
  ["toAviaryId", "id voliera destinazione"], ["toAviaryName", "voliera destinazione"],
  ["name", "nome"], ["waterType", "tipo acqua", "acqua"], ["volumeLiters", "volume litri", "litri"],
  ["setupDate", "data allestimento"], ["location", "posizione", "ubicazione"], ["measuredAt", "data misurazione", "data test"],
  ["temperatureC", "temperatura"], ["ph", "ph"], ["ghDkh", "gh"], ["khDkh", "kh"], ["ammoniaMgL", "ammoniaca"],
  ["parameter", "parametro"], ["minValue", "valore minimo", "minimo"], ["maxValue", "valore massimo", "massimo"],
  ["speciesAKey", "specie a", "specie 1"], ["speciesBKey", "specie b", "specie 2"], ["compatibility", "compatibilita"],
  ["nitriteMgL", "nitriti"], ["nitrateMgL", "nitrati"], ["salinityPpt", "salinita"], ["tdsPpm", "tds"],
  ["occurredAt", "data evento", "data intervento"], ["percentage", "percentuale"], ["waterSource", "fonte acqua"],
  ["conditioner", "biocondizionatore"], ["filterName", "filtro", "nome filtro"], ["action", "azione", "intervento"],
  ["material", "materiale filtrante"], ["materialChanged", "materiale sostituito"], ["nextDueAt", "prossima scadenza"],
  ["productName", "prodotto"], ["productType", "tipo prodotto"], ["doseAmount", "dose", "quantita dose"],
  ["doseUnit", "unita dose"], ["targetVolumeL", "volume trattato litri"], ["reason", "motivo"],
  ["speciesKey", "specie", "chiave specie"], ["commonName", "nome comune"], ["scientificName", "nome scientifico"],
  ["quantity", "quantita", "numero"], ["movementType", "tipo movimento"], ["startedAt", "data inizio"],
  ["endedAt", "data fine"], ["source", "provenienza"], ["status", "stato"], ["observations", "osservazioni"],
  ["treatmentType", "tipo trattamento"], ["activeIngredient", "principio attivo"], ["targetSpecies", "specie trattata"],
  ["instructions", "istruzioni"], ["outcome", "esito"], ["spawnedAt", "data deposizione"], ["hatchedAt", "data schiusa"],
  ["eggsCount", "numero uova"], ["hatchedCount", "uova schiuse"], ["survivingCount", "sopravvissuti"],
  ["populationId", "id popolazione"], ["performedAt", "data alimentazione"], ["feedType", "alimento"], ["unit", "unita"],
  ["reproductionId", "id riproduzione"], ["fryBatchId", "id gruppo avannotti"], ["recordedAt", "data registrazione"],
  ["averageLengthMm", "lunghezza media mm"], ["averageWeightG", "peso medio g"], ["lostAt", "data perdita"],
  ["count", "numero persi"], ["environment", "ambiente"], ["capacity", "capienza"], ["body", "testo"],
  ["citesNumber", "numero cites"], ["citesAnnex", "allegato cites"], ["citesAuthority", "autorita cites"],
  ["citesIssuedAt", "cites rilasciato il"], ["citesExpiresAt", "cites scadenza"], ["ringType", "tipo anello"],
  ["ringNumber", "numero anello"], ["ringYear", "anno anello"], ["cycleId", "id ciclo"],
  ["pairedAt", "data accoppiamento"], ["separatedAt", "data separazione"], ["kind", "tipo"], ["title", "titolo"],
  ["provider", "veterinario", "fornitore"], ["clinic", "clinica", "ambulatorio"], ["recurrenceIntervalDays", "intervallo ricorrenza giorni", "giorni ricorrenza"],
  ["treatmentStartAt", "inizio terapia"], ["treatmentEndAt", "fine terapia"], ["isOngoing", "in corso"],
  ["dosage", "dosaggio"], ["frequency", "frequenza"], ["foodType", "tipo alimento"],
  ["quantityUnit", "unita quantita"], ["durationMinutes", "durata minuti"], ["distanceKm", "distanza km"],
  ["mood", "umore", "comportamento"], ["reference", "riferimento"], ["startsAt", "data inizio validita"],
  ["expiresAt", "data scadenza"], ["reminderDays", "giorni promemoria"], ["matedAt", "data monta"],
  ["pregnancyConfirmedAt", "gravidanza confermata il"], ["expectedDueAt", "data parto prevista"],
  ["deliveredAt", "data parto"], ["totalBorn", "totale nati"], ["liveBorn", "nati vivi"],
  ["stillborn", "nati morti"], ["bornAt", "data nascita cucciolata"], ["litterId", "id cucciolata"],
  ["ordinal", "numero cucciolo", "ordine"], ["coat", "mantello"], ["stage", "fase"],
  ["birthWeightG", "peso nascita g"], ["puppyId", "id cucciolo"], ["weightG", "peso g"], ["details", "dettagli"],
];
for (const [field, ...names] of aliasDefinitions) addAlias(field, ...names);

/** Metadata for the intelligent file classifier; validation stays in this module. */
export const specialistImportDetectionCatalog = Object.entries(definitions).map(([entity, definition]) => ({
  entity,
  fields: definition.fields,
  required: definition.required,
  aliases,
}));

const numericFields = new Set((Object.values(definitions) as Definition[]).flatMap((item) => item.numbers ?? []));
const booleanFields = new Set((Object.values(definitions) as Definition[]).flatMap((item) => item.booleans ?? []));
const relationFields = new Set(["aquariumName", "aviaryName", "animalIdentifier", "femaleAnimalIdentifier", "maleAnimalIdentifier",
  "fromAquariumName", "toAquariumName", "fromAviaryName", "toAviaryName", "cycleName"]);
function excelSerialDate(value: string): Date | undefined {
  if (!/^\d{1,6}(?:[.,]\d+)?$/.test(value)) return undefined;
  const serial = Number(value.replace(",", "."));
  if (!Number.isFinite(serial) || serial < 1 || serial > 100_000) return undefined;
  const parsed = new Date(Math.round((serial - 25_569) * 86_400_000));
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}
function normalizeDateOnlyInput(value: string): string {
  const serialDate = excelSerialDate(value);
  if (serialDate) return serialDate.toISOString().slice(0, 10);
  const local = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(value);
  if (local) {
    const day = Number(local[1]);
    const month = Number(local[2]);
    const year = Number(local[3]);
    const candidate = new Date(Date.UTC(year, month - 1, day));
    return candidate.getUTCFullYear() === year && candidate.getUTCMonth() === month - 1 && candidate.getUTCDate() === day
      ? candidate.toISOString().slice(0, 10) : value;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString().slice(0, 10);
}
function normalizeDateTimeInput(value: string): string {
  const serialDate = excelSerialDate(value);
  if (serialDate) return serialDate.toISOString();

  const toUtc = (year: number, month: number, day: number, hour = 0, minute = 0, second = 0): string | undefined => {
    const candidate = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    if (candidate.getUTCFullYear() !== year || candidate.getUTCMonth() !== month - 1
      || candidate.getUTCDate() !== day || candidate.getUTCHours() !== hour
      || candidate.getUTCMinutes() !== minute || candidate.getUTCSeconds() !== second) return undefined;
    return candidate.toISOString();
  };

  const localDate = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(value);
  if (localDate) {
    return toUtc(
      Number(localDate[3]), Number(localDate[2]), Number(localDate[1]),
      Number(localDate[4] ?? 0), Number(localDate[5] ?? 0), Number(localDate[6] ?? 0),
    ) ?? value;
  }

  const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (isoDate) return toUtc(Number(isoDate[1]), Number(isoDate[2]), Number(isoDate[3])) ?? value;

  const isoLocalDateTime = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (isoLocalDateTime) {
    return toUtc(
      Number(isoLocalDateTime[1]), Number(isoLocalDateTime[2]), Number(isoLocalDateTime[3]),
      Number(isoLocalDateTime[4]), Number(isoLocalDateTime[5]), Number(isoLocalDateTime[6] ?? 0),
    ) ?? value;
  }

  const withOffset = /^(\d{4})-(\d{2})-(\d{2})T/.exec(value);
  if (withOffset && !toUtc(Number(withOffset[1]), Number(withOffset[2]), Number(withOffset[3]))) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
}
function sourceRecord(entity: Entity, values: Record<string, string>, map: Record<string, string>): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  const definition = definitions[entity] as Definition;
  for (const field of definition.fields) {
    const value = values[map[field] ?? ""]?.trim() ?? "";
    if (!value) continue;
    if (numericFields.has(field)) record[field] = Number(value.replace(",", "."));
    else if (booleanFields.has(field)) record[field] = ["true", "1", "si", "yes", "vero"].includes(normalize(value));
    else if (definition.dates?.includes(field)) record[field] = normalizeDateOnlyInput(value);
    else if (definition.timestamps?.includes(field)) record[field] = normalizeDateTimeInput(value);
    else record[field] = value;
  }
  if (entity === "aquariumFryBatches" && record.currentCount === undefined && typeof record.initialCount === "number") {
    record.currentCount = record.initialCount;
  }
  return record;
}
function readReport(value: unknown): ImportReport {
  if (typeof value !== "object" || value === null || !("validRows" in value) || !Array.isArray((value as ImportReport).validRows)) {
    throw new AppError(500, "IMPORT_REPORT_INVALID", "Import preview could not be read");
  }
  return value as ImportReport;
}
function collect(rows: Row[], ...fields: string[]) {
  return [...new Set(rows.flatMap((row) => fields.map((field) => row.record[field]))
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0))];
}
function collectUuids(rows: Row[], ...fields: string[]) {
  return collect(rows, ...fields).filter((value) => uuid.safeParse(value).success);
}
function getString(record: Record<string, unknown>, field: string) {
  const value = record[field];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
function dateKey(value: string): string | undefined {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString().slice(0, 10);
}
function indexNames(rows: Array<{ id: string; name: string }>) {
  const result = new Map<string, string[]>();
  for (const row of rows) {
    const key = normalize(row.name);
    result.set(key, [...(result.get(key) ?? []), row.id]);
  }
  return result;
}
function resolveNamed(record: Record<string, unknown>, idField: string, nameField: string,
  byId: Map<string, string>, byName: Map<string, string[]>) {
  const id = getString(record, idField);
  if (id) return byId.has(id) ? id : undefined;
  const name = getString(record, nameField);
  if (!name) return null;
  const matches = byName.get(normalize(name)) ?? [];
  return matches.length === 1 ? matches[0] : undefined;
}
function persistRecord(entity: Entity, record: Record<string, unknown>) {
  const output = { ...record };
  for (const field of (definitions[entity] as Definition).dates ?? []) {
    if (typeof output[field] === "string") output[field] = new Date((output[field] as string) + "T00:00:00.000Z");
  }
  for (const field of (definitions[entity] as Definition).timestamps ?? []) {
    if (typeof output[field] === "string") output[field] = new Date(output[field] as string);
  }
  for (const field of relationFields) delete output[field];
  delete output.recurrenceIntervalDays;
  // Prisma uses batchId for the two fry-history models.
  if (entity === "aquariumFryObservations" || entity === "aquariumFryLosses" || entity === "aquariumFryIndividuals") {
    output.batchId = output.fryBatchId;
    delete output.fryBatchId;
    delete output.aquariumId;
    delete output.speciesKey;
    delete output.hatchedAt;
  }
  if (entity === "aquariumPopulationIndividuals") {
    delete output.aquariumId;
    delete output.speciesKey;
  }
  return output;
}

export async function processQueuedSpecialistImport(jobId: string, userId: string, leaseToken: string): Promise<void> {
  const job = await prisma.importJob.findFirst({
    where: { id: jobId, userId, entityType: { in: specialistImportEntities }, status: "processing", leaseToken },
  });
  if (!job) return;
  const report = readReport(job.report);
  const entity = report.entityType;
  const definition = definitions[entity] as Definition;
  await prisma.$transaction(async (tx) => {
    const createdRows: Array<{ row: number; id: string }> = [];
    const createdRelatedRows: Array<{ model: string; id: string; previous?: Record<string, unknown>; after?: Record<string, unknown> }> = [];
    const delegates = tx as unknown as Record<string, { create(args: { data: Record<string, unknown> }): Promise<{ id: string }> }>;
    const aviaryAssignedCounts = new Map<string, number>();
    for (const row of report.validRows) {
      const data = persistRecord(entity, row.record);
      if (entity === "aviaryBirds") {
        const aviaryId = data.aviaryId as string;
        let current = aviaryAssignedCounts.get(aviaryId);
        if (current === undefined) {
          const aviary = await tx.aviary.findFirst({
            where: { id: aviaryId, userId, archivedAt: null },
            select: { id: true, capacity: true, _count: { select: { birds: true } } },
          });
          if (!aviary) throw new Error("Aviary no longer exists in this account");
          current = aviary._count.birds;
        }
        const animal = await tx.animal.findFirst({
          where: { id: data.animalId as string, userId, category: "birds", status: "active", archivedAt: null },
          select: { id: true },
        });
        if (!animal) throw new Error("Bird is no longer active in this account");
        const aviary = await tx.aviary.findFirst({ where: { id: aviaryId, userId }, select: { capacity: true } });
        if (!aviary || (aviary.capacity !== null && current >= aviary.capacity)) {
          throw new Error("Aviary capacity changed after preview; import was rolled back");
        }
        aviaryAssignedCounts.set(aviaryId, current + 1);
      }
      if (entity === "aquariumFryBatches") {
        const reproduction = await tx.aquariumReproduction.findFirst({
          where: { id: data.reproductionId as string, aquariumId: data.aquariumId as string, aquarium: { is: { userId } } },
          select: { speciesKey: true, commonName: true, hatchedCount: true, survivingCount: true, hatchedAt: true },
        });
        const available = reproduction?.survivingCount ?? reproduction?.hatchedCount ?? 0;
        if (!reproduction || !reproduction.hatchedCount || reproduction.hatchedCount <= 0 || available <= 0) {
          throw new Error("The aquarium reproduction is not ready for a fry batch");
        }
        if (Number(data.initialCount) !== available) {
          throw new Error("Initial fry count must match the reproduction's surviving or hatched count");
        }
        if (Number(data.currentCount) + Number(data.lostCount ?? 0) + Number(data.convertedCount ?? 0) > Number(data.initialCount)) {
          throw new Error("Current, lost and converted fry counts exceed the initial count");
        }
        if (data.stage === "completed" && Number(data.currentCount) > 0) {
          throw new Error("A fry batch with remaining fry cannot be completed");
        }
        data.speciesKey = reproduction.speciesKey;
        data.commonName = reproduction.commonName;
        if (!data.hatchedAt) data.hatchedAt = reproduction.hatchedAt ?? undefined;
        if (!data.hatchedAt) throw new Error("The aquarium reproduction has no hatching date; add one before importing the fry batch");
      }
      if (entity === "aquariumFryObservations" || entity === "aquariumFryLosses") {
        const batchId = data.batchId as string;
        const batch = await tx.aquariumFryBatch.findFirst({
          where: { id: batchId, aquarium: { is: { userId } } },
          select: { id: true, currentCount: true, lostCount: true, stage: true },
        });
        if (!batch) throw new Error("The fry batch no longer exists in this account");
        if (entity === "aquariumFryObservations" && batch.currentCount <= 0) {
          throw new Error("Cannot add a growth observation to an empty or completed fry batch");
        }
        if (entity === "aquariumFryLosses") {
          const lossCount = Number(data.count);
          if (!Number.isInteger(lossCount) || lossCount <= 0 || lossCount > batch.currentCount) {
            throw new Error("Fry loss count exceeds the current number of fry; import was rolled back");
          }
          const previous = { currentCount: batch.currentCount, lostCount: batch.lostCount, stage: batch.stage };
          const after = {
            currentCount: batch.currentCount - lossCount,
            lostCount: batch.lostCount + lossCount,
            stage: batch.currentCount === lossCount ? "completed" : undefined,
          };
          await tx.aquariumFryBatch.update({
            where: { id: batch.id },
            data: {
              currentCount: after.currentCount,
              lostCount: after.lostCount,
              ...(after.stage ? { stage: after.stage } : {}),
            },
          });
          createdRelatedRows.push({ model: "aquariumFryBatchLossCounter", id: batch.id, previous, after });
        }
      }
      if (entity === "aquariumPopulationMovements") {
        const movementType = String(data.movementType);
        const quantity = Number(data.quantity);
        const fromAquariumId = movementType === "introduction" ? null : data.fromAquariumId as string | null;
        const toAquariumId = movementType === "removal" || movementType === "mortality" ? null : data.toAquariumId as string | null;
        const aquariumIds = [...new Set([fromAquariumId, toAquariumId].filter((value): value is string => Boolean(value)))];
        const ownedAquariums = aquariumIds.length ? await tx.aquarium.findMany({
          where: { id: { in: aquariumIds }, userId, archivedAt: null }, select: { id: true },
        }) : [];
        if (ownedAquariums.length !== aquariumIds.length) throw new Error("One or more movement aquariums no longer exist in this account");
        const speciesKey = String(data.speciesKey).toLocaleLowerCase("en").trim();
        if (!speciesKey || !Number.isInteger(quantity) || quantity <= 0) throw new Error("Invalid aquarium population movement");

        if (fromAquariumId) {
          const source = await tx.aquariumPopulation.findUnique({
            where: { aquariumId_speciesKey: { aquariumId: fromAquariumId, speciesKey } },
            select: { id: true, quantity: true },
          });
          if (!source || source.quantity < quantity) throw new Error("The source aquarium does not contain enough fish of this species");
          const updated = await tx.aquariumPopulation.updateMany({
            where: { id: source.id, quantity: { gte: quantity } },
            data: { quantity: { decrement: quantity } },
          });
          if (updated.count !== 1) throw new Error("The source population changed after preview; the movement import was rolled back");
          createdRelatedRows.push({
            model: "aquariumPopulationQuantity", id: source.id,
            previous: { quantity: source.quantity }, after: { quantity: source.quantity - quantity },
          });
        }
        if (toAquariumId) {
          const destination = await tx.aquariumPopulation.findUnique({
            where: { aquariumId_speciesKey: { aquariumId: toAquariumId, speciesKey } },
            select: { id: true, quantity: true },
          });
          if (destination) {
            await tx.aquariumPopulation.update({
              where: { id: destination.id },
              data: {
                quantity: { increment: quantity },
                commonName: data.commonName as string | null | undefined,
                scientificName: data.scientificName as string | null | undefined,
              },
            });
            createdRelatedRows.push({
              model: "aquariumPopulationQuantity", id: destination.id,
              previous: { quantity: destination.quantity }, after: { quantity: destination.quantity + quantity },
            });
          } else {
            const created = await tx.aquariumPopulation.create({
              data: {
                aquariumId: toAquariumId, speciesKey, commonName: (data.commonName as string | null | undefined) ?? null,
                scientificName: (data.scientificName as string | null | undefined) ?? null, quantity,
              },
              select: { id: true },
            });
            createdRelatedRows.push({ model: "aquariumPopulation", id: created.id });
          }
        }
        data.speciesKey = speciesKey;
        data.fromAquariumId = fromAquariumId;
        data.toAquariumId = toAquariumId;
      }
      if (entity === "aquariumPopulationIndividuals") {
        const population = await tx.aquariumPopulation.findFirst({
          where: { id: data.populationId as string, aquarium: { is: { userId } } },
          select: { id: true, aquariumId: true, speciesKey: true, commonName: true, scientificName: true, quantity: true },
        });
        const animal = await tx.animal.findFirst({
          where: { id: data.animalId as string, userId, category: "fish", status: "active", archivedAt: null },
          select: { id: true },
        });
        if (!population || !animal) throw new Error("Population or active fish record no longer exists in this account");
        const changed = await tx.aquariumPopulation.updateMany({
          where: { id: population.id, quantity: { gte: 1 } },
          data: { quantity: { decrement: 1 } },
        });
        if (changed.count !== 1) throw new Error("The unregistered population count is zero or changed after preview");
        createdRelatedRows.push({
          model: "aquariumPopulationQuantity",
          id: population.id,
          previous: { quantity: population.quantity },
          after: { quantity: population.quantity - 1 },
        });
        const movement = await tx.aquariumPopulationMovement.create({ data: {
          fromAquariumId: population.aquariumId, toAquariumId: null,
          speciesKey: population.speciesKey, commonName: population.commonName,
          scientificName: population.scientificName, movementType: "removal",
          quantity: 1, occurredAt: new Date(), reason: "Converted to individually registered fish",
          notes: "Imported individual fish link: " + String(data.animalId),
        } });
        createdRelatedRows.push({ model: "aquariumPopulationMovement", id: movement.id });
      }
      if (entity === "aquariumFryIndividuals") {
        const batch = await tx.aquariumFryBatch.findFirst({
          where: { id: data.batchId as string, aquarium: { is: { userId } } },
          select: { id: true, aquariumId: true, currentCount: true, convertedCount: true, stage: true, speciesKey: true, commonName: true },
        });
        const animal = await tx.animal.findFirst({
          where: { id: data.animalId as string, userId, category: "fish", status: "active", archivedAt: null },
          select: { id: true },
        });
        if (!batch || !animal) throw new Error("Fry batch or active fish record no longer exists in this account");
        const changed = await tx.aquariumFryBatch.updateMany({
          where: { id: batch.id, currentCount: { gte: 1 } },
          data: {
            currentCount: { decrement: 1 },
            convertedCount: { increment: 1 },
            ...(batch.currentCount === 1 ? { stage: "completed" } : {}),
          },
        });
        if (changed.count !== 1) throw new Error("The fry batch has no unregistered fry remaining");
        createdRelatedRows.push({
          model: "aquariumFryBatchConversionCounter",
          id: batch.id,
          previous: { currentCount: batch.currentCount, convertedCount: batch.convertedCount, stage: batch.stage },
          after: { currentCount: batch.currentCount - 1, convertedCount: batch.convertedCount + 1, stage: batch.currentCount === 1 ? "completed" : batch.stage },
        });
        const populationKey = batch.speciesKey.toLocaleLowerCase("en").trim();
        let population = await tx.aquariumPopulation.findUnique({
          where: { aquariumId_speciesKey: { aquariumId: batch.aquariumId, speciesKey: populationKey } },
          select: { id: true },
        });
        if (!population) {
          population = await tx.aquariumPopulation.create({
            data: {
              aquariumId: batch.aquariumId, speciesKey: populationKey,
              commonName: batch.commonName, scientificName: batch.speciesKey, quantity: 0,
            },
            select: { id: true },
          });
          createdRelatedRows.push({ model: "aquariumPopulation", id: population.id });
        }
        const populationIndividual = await tx.aquariumPopulationIndividual.create({
          data: { populationId: population.id, animalId: data.animalId as string },
        });
        createdRelatedRows.push({ model: "aquariumPopulationIndividual", id: populationIndividual.id });
        const movement = await tx.aquariumPopulationMovement.create({ data: {
          fromAquariumId: null, toAquariumId: batch.aquariumId,
          speciesKey: populationKey, commonName: batch.commonName,
          scientificName: batch.speciesKey, movementType: "introduction",
          quantity: 1, occurredAt: new Date(), reason: "Fry converted to individual animal records",
          notes: "Fry batch " + batch.id + "; imported animal " + String(data.animalId),
        } });
        createdRelatedRows.push({ model: "aquariumPopulationMovement", id: movement.id });
      }
      if (entity === "birdBreedingPairs" && typeof data.cycleId !== "string") {
        const cycle = await tx.reproductionCycle.create({ data: {
          userId,
          name: typeof row.record.cycleName === "string" && row.record.cycleName.trim()
            ? row.record.cycleName.trim() : "Coppia riproduttiva",
          startedOn: data.pairedAt as Date,
          endedOn: data.separatedAt instanceof Date ? data.separatedAt : null,
          status: data.status === "completed" ? "completed" : data.status === "cancelled" ? "cancelled" : data.status === "paused" ? "planned" : "active",
          parentAAnimalId: data.femaleAnimalId as string,
          parentBAnimalId: data.maleAnimalId as string,
          notes: (data.notes as string | null | undefined) ?? null,
        } });
        data.cycleId = cycle.id;
        createdRelatedRows.push({ model: "reproductionCycle", id: cycle.id });
      }
      if (definition.userOwned) data.userId = userId;
      const delegate = delegates[definition.model];
      if (!delegate) throw new Error("Unsupported specialist import model: " + definition.model);
      const created = await delegate.create({ data });
      createdRows.push({ row: row.rowNumber, id: created.id });
      if (entity === "companionPolicies") {
        const expiresAt = data.expiresAt as Date;
        const reminderDays = Number(data.reminderDays ?? 30);
        const dueAt = new Date(expiresAt.getTime() - reminderDays * 86_400_000);
        const task = await tx.task.create({
          data: {
            userId,
            animalId: data.animalId as string,
            title: "Scadenza: " + String(data.title),
            description: (data.notes as string | null | undefined) ?? null,
            category: "health",
            dueAt,
          },
          select: { id: true },
        });
        await tx.companionPolicy.update({ where: { id: created.id }, data: { taskId: task.id } });
        createdRelatedRows.push({ model: "task", id: task.id });
      }
      if (entity === "companionCareRecords" && data.nextDueAt instanceof Date) {
        let reminderRuleId: string | null = null;
        if (typeof row.record.recurrenceIntervalDays === "number") {
          const rule = await tx.reminderRule.create({
            data: {
              userId,
              animalId: data.animalId as string,
              title: data.title as string,
              description: (data.notes as string | null | undefined) ?? null,
              category: "health",
              intervalDays: row.record.recurrenceIntervalDays,
              nextDueAt: data.nextDueAt,
              isEnabled: true,
            },
            select: { id: true },
          });
          reminderRuleId = rule.id;
          await tx.companionCareRecord.update({ where: { id: created.id }, data: { reminderRuleId } });
          createdRelatedRows.push({ model: "reminderRule", id: rule.id });
        }
        const task = await tx.task.create({
          data: {
            userId,
            animalId: data.animalId as string,
            title: data.title as string,
            description: (data.notes as string | null | undefined) ?? null,
            category: "health",
            dueAt: data.nextDueAt,
            companionCareRecordId: created.id,
            ...(reminderRuleId ? { reminderRuleId } : {}),
          },
          select: { id: true },
        });
        createdRelatedRows.push({ model: "task", id: task.id });
      }
      if (entity === "aviaryBirds") {
        const movement = await tx.aviaryMovement.create({
          data: {
            animalId: data.animalId as string,
            fromAviaryId: null,
            toAviaryId: data.aviaryId as string,
            occurredAt: new Date(),
            notes: "Assegnazione registrata tramite importazione CSV/XLSX",
          },
          select: { id: true },
        });
        createdRelatedRows.push({ model: "aviaryMovement", id: movement.id });
      }
    }
    const finalReport = { ...report, createdRows, createdRelatedRows, createdCount: createdRows.length, skippedCount: report.errors.length };
    await tx.auditEvent.create({ data: {
      userId, action: "specialist_import.confirmed", entityType: "import_job", entityId: jobId,
      metadata: { entityType: entity, created: createdRows.length, errors: report.errors.length },
    } });
    const updated = await tx.importJob.updateMany({
      where: { id: jobId, userId, status: "processing", leaseToken },
      data: { status: "completed", createdCount: createdRows.length, skippedCount: report.errors.length,
        errorCount: report.errors.length, processingStartedAt: null, leaseToken: null, lastErrorCode: null,
        report: JSON.parse(JSON.stringify(finalReport)) as never },
    });
    if (updated.count !== 1) throw new Error("Import processing lease was lost before commit");
  }, { maxWait: 10_000, timeout: 120_000 });
}

export function createSpecialistImportRouter() {
  const router = Router();
  router.get("/templates/:entity", requireSession, (req, res, next) => {
    const entity = Array.isArray(req.params.entity) ? req.params.entity[0] : req.params.entity;
    if (!entity || !specialistImportEntities.includes(entity as Entity)) { next(); return; }
    const headers = definitions[entity as Entity].fields;
    const csv = "\uFEFF" + headers.map((header) => '"' + header + '"').join(",") + "\r\n";
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="vivarqo-' + entity + '-template.csv"');
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).send(csv);
  });

  router.post("/", requireSession, persistentRateLimit(10, "specialist-import-create"), uploadBody, async (req, res, next) => {
    const entityValue = typeof req.query.entity === "string" ? req.query.entity : "";
    if (!specialistImportEntities.includes(entityValue as Entity)) { next(); return; }
    const entity = entityValue as Entity;
    const definition = definitions[entity];
    const auth = res.locals.auth as AuthContext;
    if (!Buffer.isBuffer(req.body)) throw new AppError(400, "IMPORT_FILE_REQUIRED", "Upload a CSV or XLSX file as the request body");
    const configuration = await prisma.accountConfiguration.findUnique({
      where: { userId: auth.userId }, select: { animalCategories: true },
    });
    if (!configuration?.animalCategories.includes(definition.category)) {
      throw new AppError(403, "ANIMAL_CATEGORY_NOT_ENABLED", "This category is not enabled for the account", {
        category: definition.category, settingsPath: "/settings/categories",
      });
    }
    const mime = (req.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    const file = parseAnimalFile(req.body, mime, typeof req.query.sheet === "string" ? req.query.sheet : undefined);
    // Downloadable templates use canonical field names. Register those names in
    // addition to human-friendly aliases so every template can be re-imported
    // without requiring a manual column mapping.
    const entityAliases = { ...aliases };
    for (const field of definition.fields) entityAliases[normalize(field)] = field;
    let mapping;
    try {
      mapping = resolveImportColumnMapping(file.headers, entityAliases, definition.fields, definition.required, req.query.mapping);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("IMPORT_MAPPING_")) {
        throw new AppError(400, error.message, "The selected column mapping is invalid");
      }
      throw error;
    }
    const map = mapping.mappedHeaders;
    const missing = mapping.missingFields;
    const sourceRows: Row[] = (missing.length ? [] : file.rows).map((row) => ({
      rowNumber: row.rowNumber, record: sourceRecord(entity, row.values, map),
    }));

    const aquariumIds = collectUuids(sourceRows, "aquariumId", "fromAquariumId", "toAquariumId");
    const aquariumNames = collect(sourceRows, "aquariumName", "fromAquariumName", "toAquariumName");
    const aquariumSpeciesKeys = collect(sourceRows, "speciesKey");
    const aviaryIds = collectUuids(sourceRows, "aviaryId", "fromAviaryId", "toAviaryId");
    const aviaryNames = collect(sourceRows, "aviaryName", "fromAviaryName", "toAviaryName");
    const animalIds = collectUuids(sourceRows, "animalId", "femaleAnimalId", "maleAnimalId");
    const animalIdentifiers = collect(sourceRows, "animalIdentifier", "femaleAnimalIdentifier", "maleAnimalIdentifier");
    const populationIds = collectUuids(sourceRows, "populationId");
    const reproductionIds = collectUuids(sourceRows, "reproductionId");
    const fryBatchIds = collectUuids(sourceRows, "fryBatchId");
    const cycleIds = collectUuids(sourceRows, "cycleId");
    const litterIds = collectUuids(sourceRows, "litterId");
    const puppyIds = collectUuids(sourceRows, "puppyId");

    const [aquariums, aviaries, animals, populations, aquariumReproductions, fryBatches, cycles] = await Promise.all([
      aquariumIds.length || aquariumNames.length ? prisma.aquarium.findMany({ where: { userId: auth.userId, archivedAt: null, OR: [
        ...(aquariumIds.length ? [{ id: { in: aquariumIds } }] : []),
        ...(aquariumNames.length ? [{ name: { in: aquariumNames, mode: "insensitive" as const } }] : []),
      ] }, select: { id: true, name: true } }) : Promise.resolve([]),
      aviaryIds.length || aviaryNames.length ? prisma.aviary.findMany({ where: { userId: auth.userId, archivedAt: null, OR: [
        ...(aviaryIds.length ? [{ id: { in: aviaryIds } }] : []),
        ...(aviaryNames.length ? [{ name: { in: aviaryNames, mode: "insensitive" as const } }] : []),
      ] }, select: { id: true, name: true, capacity: true } }) : Promise.resolve([]),
      animalIds.length || animalIdentifiers.length ? prisma.animal.findMany({ where: { userId: auth.userId, OR: [
        ...(animalIds.length ? [{ id: { in: animalIds } }] : []),
        ...(animalIdentifiers.length ? [{ identifier: { in: animalIdentifiers, mode: "insensitive" as const } }] : []),
      ] }, select: { id: true, identifier: true, category: true, species: true, sex: true, status: true, archivedAt: true } }) : Promise.resolve([]),
      populationIds.length || aquariumSpeciesKeys.length ? prisma.aquariumPopulation.findMany({ where: {
        aquarium: { is: { userId: auth.userId } }, OR: [
          ...(populationIds.length ? [{ id: { in: populationIds } }] : []),
          ...(aquariumSpeciesKeys.length ? [{ speciesKey: { in: aquariumSpeciesKeys, mode: "insensitive" as const } }] : []),
        ],
      }, select: { id: true, aquariumId: true, speciesKey: true } }) : Promise.resolve([]),
      reproductionIds.length || aquariumSpeciesKeys.length ? prisma.aquariumReproduction.findMany({
        where: { aquarium: { is: { userId: auth.userId } }, OR: [
          ...(reproductionIds.length ? [{ id: { in: reproductionIds } }] : []),
          ...(aquariumSpeciesKeys.length ? [{ speciesKey: { in: aquariumSpeciesKeys } }] : []),
        ] }, select: { id: true, aquariumId: true, speciesKey: true, hatchedAt: true },
      }) : Promise.resolve([]),
      fryBatchIds.length || aquariumSpeciesKeys.length ? prisma.aquariumFryBatch.findMany({
        where: { aquarium: { is: { userId: auth.userId } }, OR: [
          ...(fryBatchIds.length ? [{ id: { in: fryBatchIds } }] : []),
          ...(aquariumSpeciesKeys.length ? [{ speciesKey: { in: aquariumSpeciesKeys } }] : []),
        ] }, select: { id: true, aquariumId: true, speciesKey: true, hatchedAt: true },
      }) : Promise.resolve([]),
      cycleIds.length ? prisma.reproductionCycle.findMany({ where: { id: { in: cycleIds }, userId: auth.userId }, select: { id: true, parentAAnimalId: true, parentBAnimalId: true } }) : Promise.resolve([]),
    ]);
    const aquariumById = new Map(aquariums.map((row) => [row.id, row.id]));
    const aquariumByName = indexNames(aquariums);
    const aviaryById = new Map(aviaries.map((row) => [row.id, row.id]));
    const aviaryByName = indexNames(aviaries);
    const aviaryCapacityById = new Map(aviaries.map((row) => [row.id, row.capacity]));
    const existingAviaryAssignments = aviaries.length
      ? await prisma.aviaryBird.findMany({ where: { aviaryId: { in: aviaries.map((row) => row.id) } }, select: { aviaryId: true, animalId: true } })
      : [];
    const aviaryAssignedCounts = new Map<string, number>();
    for (const assignment of existingAviaryAssignments) {
      aviaryAssignedCounts.set(assignment.aviaryId, (aviaryAssignedCounts.get(assignment.aviaryId) ?? 0) + 1);
    }
    const animalById = new Map(animals.map((row) => [row.id, row]));
    const animalByIdentifier = new Map(animals.filter((row) => row.identifier).map((row) => [row.identifier!.toLowerCase(), row]));
    const populationById = new Map(populations.map((row) => [row.id, row]));
    const populationByNaturalKey = new Map(populations.map((row) => [
      row.aquariumId + ":" + normalize(row.speciesKey), row,
    ]));
    const aquariumReproductionById = new Map(aquariumReproductions.map((row) => [row.id, row]));
    const aquariumReproductionByNaturalKey = new Map(aquariumReproductions
      .filter((row) => row.hatchedAt)
      .map((row) => [row.aquariumId + ":" + normalize(row.speciesKey) + ":" + row.hatchedAt!.toISOString().slice(0, 10), row]));
    const fryBatchById = new Map(fryBatches.map((row) => [row.id, row]));
    const fryBatchByNaturalKey = new Map(fryBatches
      .map((row) => [row.aquariumId + ":" + normalize(row.speciesKey) + ":" + row.hatchedAt.toISOString().slice(0, 10), row]));
    const cycleById = new Map(cycles.map((row) => [row.id, row]));

    const resolvedFemaleIds = new Set<string>();
    const resolvedMaleIds = new Set<string>();
    for (const row of sourceRows) {
      const female = getString(row.record, "femaleAnimalId") ? animalById.get(getString(row.record, "femaleAnimalId")!) :
        animalByIdentifier.get((getString(row.record, "femaleAnimalIdentifier") ?? "").toLowerCase());
      const male = getString(row.record, "maleAnimalId") ? animalById.get(getString(row.record, "maleAnimalId")!) :
        animalByIdentifier.get((getString(row.record, "maleAnimalIdentifier") ?? "").toLowerCase());
      if (female) resolvedFemaleIds.add(female.id);
      if (male) resolvedMaleIds.add(male.id);
    }
    const matingDates = collect(sourceRows, "matedAt").filter((value) => dateOnly.safeParse(value).success)
      .map((value) => new Date(value + "T00:00:00.000Z"));
    const companionReproductions = reproductionIds.length || (resolvedFemaleIds.size && resolvedMaleIds.size && matingDates.length)
      ? await prisma.companionReproduction.findMany({ where: { userId: auth.userId, OR: [
        ...(reproductionIds.length ? [{ id: { in: reproductionIds } }] : []),
        ...(resolvedFemaleIds.size && resolvedMaleIds.size && matingDates.length ? [{
          femaleAnimalId: { in: [...resolvedFemaleIds] }, maleAnimalId: { in: [...resolvedMaleIds] }, matedAt: { in: matingDates },
        }] : []),
      ] }, select: {
        id: true, femaleAnimalId: true, maleAnimalId: true, matedAt: true,
        status: true, deliveredAt: true, totalBorn: true, liveBorn: true, stillborn: true,
      } }) : [];
    const companionReproductionById = new Map(companionReproductions.map((row) => [row.id, row]));
    const companionReproductionByKey = new Map(companionReproductions.map((row) => [
      row.femaleAnimalId + ":" + row.maleAnimalId + ":" + row.matedAt.toISOString().slice(0, 10), row.id,
    ]));
    const reproductionIdsForLitters = companionReproductions.map((row) => row.id);
    const companionLitters = litterIds.length || reproductionIdsForLitters.length
      ? await prisma.companionLitter.findMany({ where: { userId: auth.userId, OR: [
        ...(litterIds.length ? [{ id: { in: litterIds } }] : []),
        ...(reproductionIdsForLitters.length ? [{ reproductionId: { in: reproductionIdsForLitters } }] : []),
      ] }, select: { id: true, reproductionId: true, liveBorn: true } }) : [];
    const ownedLitterIds = new Set(companionLitters.map((row) => row.id));
    const litterById = new Map(companionLitters.map((row) => [row.id, row]));
    const litterByReproduction = new Map(companionLitters.map((row) => [row.reproductionId, row.id]));
    const matchedLitterIds = companionLitters.map((row) => row.id);
    const companionPuppies = puppyIds.length || matchedLitterIds.length
      ? await prisma.companionLitterPuppy.findMany({ where: { OR: [
        ...(puppyIds.length ? [{ id: { in: puppyIds } }] : []),
        ...(matchedLitterIds.length ? [{ litterId: { in: matchedLitterIds } }] : []),
      ], litter: { is: { userId: auth.userId } } }, select: { id: true, litterId: true, ordinal: true } }) : [];
    const puppyById = new Map(companionPuppies.map((row) => [row.id, row]));
    const ownedPuppyIds = new Set(companionPuppies.map((row) => row.id));
    const puppyByOrdinal = new Map(companionPuppies.map((row) => [row.litterId + ":" + row.ordinal, row.id]));

    const databaseUniqueKeys = new Set<string>();
    const addDatabaseKeys = (entityName: Entity, fields: string[], rows: Array<Record<string, unknown>>) => {
      for (const existing of rows) {
        const values = fields.map((field) => existing[field]);
        if (values.some((value) => value === null || value === undefined || value === "")) continue;
        databaseUniqueKeys.add(entityName + ":" + fields.map((field, index) => String(values[index])).join(":"));
      }
    };
    if (entity === "aquariumParameterRanges") {
      const existing = await prisma.aquariumParameterRange.findMany({
        where: { aquarium: { is: { userId: auth.userId } } }, select: { aquariumId: true, parameter: true },
      });
      addDatabaseKeys(entity, ["aquariumId", "parameter"], existing);
    } else if (entity === "aquariumCompatibilityRules") {
      const existing = await prisma.aquariumCompatibilityRule.findMany({
        where: { userId: auth.userId }, select: { speciesAKey: true, speciesBKey: true },
      });
      addDatabaseKeys(entity, ["speciesAKey", "speciesBKey"], existing);
    } else if (entity === "aquariumPopulationIndividuals") {
      const [populationLinks, fryLinks] = await Promise.all([
        prisma.aquariumPopulationIndividual.findMany({
          where: { population: { is: { aquarium: { is: { userId: auth.userId } } } } }, select: { animalId: true },
        }),
        prisma.aquariumFryIndividual.findMany({
          where: { batch: { is: { aquarium: { is: { userId: auth.userId } } } } }, select: { animalId: true },
        }),
      ]);
      addDatabaseKeys(entity, ["animalId"], [...populationLinks, ...fryLinks]);
    } else if (entity === "aquariumFryIndividuals") {
      const [fryLinks, populationLinks] = await Promise.all([
        prisma.aquariumFryIndividual.findMany({
          where: { batch: { is: { aquarium: { is: { userId: auth.userId } } } } }, select: { animalId: true },
        }),
        prisma.aquariumPopulationIndividual.findMany({
          where: { population: { is: { aquarium: { is: { userId: auth.userId } } } } }, select: { animalId: true },
        }),
      ]);
      addDatabaseKeys(entity, ["animalId"], [...fryLinks, ...populationLinks]);
    } else if (entity === "aquariumPopulations") {
      const existing = await prisma.aquariumPopulation.findMany({
        where: { aquarium: { is: { userId: auth.userId } } }, select: { aquariumId: true, speciesKey: true },
      });
      addDatabaseKeys(entity, ["aquariumId", "speciesKey"], existing);
    } else if (entity === "aquariumFryBatches") {
      const existing = await prisma.aquariumFryBatch.findMany({
        where: { aquarium: { is: { userId: auth.userId } } }, select: { reproductionId: true },
      });
      addDatabaseKeys(entity, ["reproductionId"], existing);
    } else if (entity === "aviaryBirds") {
      const existing = await prisma.aviaryBird.findMany({
        where: { aviary: { is: { userId: auth.userId } } }, select: { animalId: true },
      });
      addDatabaseKeys(entity, ["animalId"], existing);
    } else if (entity === "birdProfiles") {
      const existing = await prisma.birdProfile.findMany({
        where: { userId: auth.userId }, select: { animalId: true, ringNumber: true, citesNumber: true },
      });
      addDatabaseKeys(entity, ["animalId"], existing);
      addDatabaseKeys(entity, ["ringNumber"], existing);
      addDatabaseKeys(entity, ["citesNumber"], existing);
    } else if (entity === "birdBreedingPairs") {
      const existing = await prisma.birdBreedingPair.findMany({
        where: { userId: auth.userId }, select: { cycleId: true, femaleAnimalId: true, maleAnimalId: true, status: true },
      });
      addDatabaseKeys(entity, ["cycleId"], existing);
      addDatabaseKeys(entity, ["femaleAnimalId", "maleAnimalId"], existing.filter((row) => row.status === "active"));
    } else if (entity === "companionLitters") {
      const existing = await prisma.companionLitter.findMany({
        where: { userId: auth.userId }, select: { reproductionId: true },
      });
      addDatabaseKeys(entity, ["reproductionId"], existing);
    } else if (entity === "companionLitterPuppies") {
      const existing = await prisma.companionLitterPuppy.findMany({
        where: { litter: { is: { userId: auth.userId } } }, select: { litterId: true, ordinal: true },
      });
      addDatabaseKeys(entity, ["litterId", "ordinal"], existing);
    }

    const uniqueKeysInFile = new Set<string>();
    const errors: ImportReport["errors"] = [];
    const validRows: Row[] = [];
    const seenRows = new Map<string, number>();
    const possibleDuplicates: ImportReport["possibleDuplicates"] = [];
    for (const row of sourceRows) {
      const record = { ...row.record };
      let issue: { column: string; reason: string } | undefined;
      const resolveAnimal = (idField: string, identifierField: string, expectedCategory: string, expectedSex?: string) => {
        const requestedId = getString(record, idField);
        const identifier = getString(record, identifierField);
        if (!requestedId && !identifier) return null;
        const animal = requestedId ? animalById.get(requestedId) : animalByIdentifier.get(identifier!.toLowerCase());
        if (!animal || animal.category !== expectedCategory) {
          issue = { column: map[idField] ?? map[identifierField] ?? idField, reason: "Animal not found in this account or not in the expected category" };
          return null;
        }
        if (expectedSex && animal.sex !== expectedSex) {
          issue = { column: map[idField] ?? map[identifierField] ?? idField, reason: "The selected animal must have sex '" + expectedSex + "'" };
          return null;
        }
        record[idField] = animal.id;
        delete record[identifierField];
        return animal;
      };

      if (["aviaryMovements", "aviaryBirds", "birdProfiles"].includes(entity)) {
        resolveAnimal("animalId", "animalIdentifier", "birds");
      }
      if (["aquariumPopulationIndividuals", "aquariumFryIndividuals"].includes(entity)) {
        const animal = resolveAnimal("animalId", "animalIdentifier", "fish");
        if (animal && (animal.status !== "active" || animal.archivedAt)) {
          issue = { column: map.animalIdentifier ?? map.animalId ?? "animalId", reason: "Only active, non-archived fish can be linked to an aquarium population or fry batch" };
        }
      }
      if (entity === "birdBreedingPairs") {
        const female = resolveAnimal("femaleAnimalId", "femaleAnimalIdentifier", "birds", "female");
        const male = resolveAnimal("maleAnimalId", "maleAnimalIdentifier", "birds", "male");
        if (female && (female.status !== "active" || female.archivedAt)) issue = { column: "femaleAnimalId", reason: "Female bird must be active and not archived" };
        if (male && (male.status !== "active" || male.archivedAt)) issue = { column: "maleAnimalId", reason: "Male bird must be active and not archived" };
        if (female && male && female.species.trim().toLocaleLowerCase("it-IT") !== male.species.trim().toLocaleLowerCase("it-IT")) {
          issue = { column: map.maleAnimalIdentifier ?? "maleAnimalId", reason: "Breeding pair members must have the same recorded species" };
        }
        if (record.cycleId) {
          const cycle = cycleById.get(String(record.cycleId));
          if (!cycle) issue = { column: map.cycleId ?? "cycleId", reason: "Reproduction cycle not found in this account" };
          else if (female && male && !(
            (cycle.parentAAnimalId === female.id && cycle.parentBAnimalId === male.id) ||
            (cycle.parentAAnimalId === male.id && cycle.parentBAnimalId === female.id)
          )) issue = { column: map.cycleId ?? "cycleId", reason: "The selected reproduction cycle belongs to different parents" };
        }
      }
      if (["companionCareRecords", "companionCareLogs", "companionPolicies"].includes(entity)) {
        resolveAnimal("animalId", "animalIdentifier", "dogs_cats");
      }
      if (entity === "companionReproductions") {
        const female = resolveAnimal("femaleAnimalId", "femaleAnimalIdentifier", "dogs_cats", "female");
        const male = resolveAnimal("maleAnimalId", "maleAnimalIdentifier", "dogs_cats", "male");
        if (female && (female.status !== "active" || female.archivedAt)) issue = { column: "femaleAnimalId", reason: "Female animal must be active and not archived" };
        if (male && (male.status !== "active" || male.archivedAt)) issue = { column: "maleAnimalId", reason: "Male animal must be active and not archived" };
        if (female && male && female.species.trim().toLocaleLowerCase("it-IT") !== male.species.trim().toLocaleLowerCase("it-IT")) {
          issue = { column: map.maleAnimalIdentifier ?? "maleAnimalId", reason: "The two parents must belong to the same species" };
        }
      }

      if (["aquariumReadings", "aquariumParameterRanges", "aquariumWaterChanges", "aquariumFilterMaintenances", "aquariumProductDosages",
        "aquariumPopulations", "aquariumQuarantines", "aquariumTreatments", "aquariumReproductions",
        "aquariumFeedingRecords", "aquariumFryBatches", "aquariumFryObservations", "aquariumFryLosses",
        "aquariumPopulationIndividuals", "aquariumFryIndividuals"].includes(entity)) {
        const existingParentId = entity === "aquariumPopulationIndividuals" ? getString(record, "populationId")
          : entity === "aquariumFryIndividuals" ? getString(record, "fryBatchId") : undefined;
        if (!existingParentId) {
          const aquariumId = resolveNamed(record, "aquariumId", "aquariumName", aquariumById, aquariumByName);
          if (!aquariumId) issue = { column: map.aquariumId ?? map.aquariumName ?? "aquariumId", reason: "Aquarium not found or name ambiguous in this account" };
          else record.aquariumId = aquariumId;
        }
      }
      if (entity === "aquariumPopulationMovements") {
        for (const [idField, nameField] of [["fromAquariumId", "fromAquariumName"], ["toAquariumId", "toAquariumName"]] as const) {
          if (!getString(record, idField) && !getString(record, nameField)) continue;
          const selected = resolveNamed(record, idField, nameField, aquariumById, aquariumByName);
          if (!selected) issue = { column: map[idField] ?? map[nameField] ?? idField, reason: "Aquarium not found or name ambiguous in this account" };
          else record[idField] = selected;
        }
      }
      if (["aviaryNotes", "aviaryMaintenance", "aviaryBirds"].includes(entity)) {
        const aviaryId = resolveNamed(record, "aviaryId", "aviaryName", aviaryById, aviaryByName);
        if (!aviaryId) issue = { column: map.aviaryId ?? map.aviaryName ?? "aviaryId", reason: "Aviary not found or name ambiguous in this account" };
        else record.aviaryId = aviaryId;
      }
      if (entity === "aviaryMovements") {
        for (const [idField, nameField] of [["fromAviaryId", "fromAviaryName"], ["toAviaryId", "toAviaryName"]] as const) {
          if (!getString(record, idField) && !getString(record, nameField)) continue;
          const selected = resolveNamed(record, idField, nameField, aviaryById, aviaryByName);
          if (!selected) issue = { column: map[idField] ?? map[nameField] ?? idField, reason: "Aviary not found or name ambiguous in this account" };
          else record[idField] = selected;
        }
      }
      if (entity === "aquariumFeedingRecords" && getString(record, "populationId")) {
        const population = populationById.get(getString(record, "populationId")!);
        if (!population || population.aquariumId !== record.aquariumId) issue = { column: map.populationId ?? "populationId", reason: "Population not found in the selected aquarium" };
      }
      if (entity === "aquariumPopulationIndividuals") {
        const naturalPopulation = record.aquariumId && getString(record, "speciesKey")
          ? populationByNaturalKey.get(String(record.aquariumId) + ":" + normalize(getString(record, "speciesKey")!))
          : undefined;
        const population = populationById.get(getString(record, "populationId") ?? "") ?? naturalPopulation;
        if (!population || (record.aquariumId && population.aquariumId !== record.aquariumId)) {
          issue = { column: map.populationId ?? map.speciesKey ?? "populationId", reason: "Population not found in the selected aquarium" };
        } else record.populationId = population.id;
      }
      if (entity === "aquariumFryBatches") {
        const naturalDate = getString(record, "hatchedAt");
        const naturalDay = naturalDate ? dateKey(naturalDate) : undefined;
        const naturalKey = record.aquariumId && getString(record, "speciesKey") && naturalDay
          ? String(record.aquariumId) + ":" + normalize(getString(record, "speciesKey")!) + ":" + naturalDay
          : undefined;
        const reproduction = aquariumReproductionById.get(getString(record, "reproductionId") ?? "")
          ?? (naturalKey ? aquariumReproductionByNaturalKey.get(naturalKey) : undefined);
        const suppliedSpeciesKey = getString(record, "speciesKey");
        if (!reproduction || reproduction.aquariumId !== record.aquariumId
          || (suppliedSpeciesKey && normalize(reproduction.speciesKey) !== normalize(suppliedSpeciesKey))) {
          issue = { column: map.reproductionId ?? map.hatchedAt ?? "reproductionId", reason: "Matching reproduction not found in the selected aquarium. Import the aquarium reproduction first and match its species and hatching date" };
        } else {
          record.reproductionId = reproduction.id;
          record.speciesKey = reproduction.speciesKey;
          if (!getString(record, "hatchedAt") && reproduction.hatchedAt) record.hatchedAt = reproduction.hatchedAt.toISOString();
        }
      }
      if (["aquariumFryObservations", "aquariumFryLosses", "aquariumFryIndividuals"].includes(entity)) {
        const naturalDate = getString(record, "hatchedAt");
        const naturalDay = naturalDate ? dateKey(naturalDate) : undefined;
        const naturalKey = record.aquariumId && getString(record, "speciesKey") && naturalDay
          ? String(record.aquariumId) + ":" + normalize(getString(record, "speciesKey")!) + ":" + naturalDay
          : undefined;
        const fryBatch = fryBatchById.get(getString(record, "fryBatchId") ?? "")
          ?? (naturalKey ? fryBatchByNaturalKey.get(naturalKey) : undefined);
        if (!fryBatch || (record.aquariumId && fryBatch.aquariumId !== record.aquariumId)) {
          issue = { column: map.fryBatchId ?? map.speciesKey ?? "fryBatchId", reason: "Fry batch not found in this aquarium. Import the batch first and provide its aquarium, species and hatching date" };
        } else {
          record.fryBatchId = fryBatch.id;
        }
      }
      if (entity === "companionLitters") {
        const female = resolveAnimal("femaleAnimalId", "femaleAnimalIdentifier", "dogs_cats", "female");
        const male = resolveAnimal("maleAnimalId", "maleAnimalIdentifier", "dogs_cats", "male");
        if (female && (female.status !== "active" || female.archivedAt)) {
          issue = { column: map.femaleAnimalId ?? map.femaleAnimalIdentifier ?? "femaleAnimalId", reason: "Female parent must be active and not archived" };
        }
        if (male && (male.status !== "active" || male.archivedAt)) {
          issue = { column: map.maleAnimalId ?? map.maleAnimalIdentifier ?? "maleAnimalId", reason: "Male parent must be active and not archived" };
        }
        if (female && male && female.species.trim().toLocaleLowerCase("it-IT") !== male.species.trim().toLocaleLowerCase("it-IT")) {
          issue = { column: map.maleAnimalIdentifier ?? "maleAnimalId", reason: "The two parents must belong to the same species" };
        }
        let reproductionId = getString(record, "reproductionId");
        const matedAt = getString(record, "matedAt");
        if (!reproductionId && female && male && matedAt) {
          reproductionId = companionReproductionByKey.get(female.id + ":" + male.id + ":" + matedAt);
        }
        const reproduction = reproductionId ? companionReproductionById.get(reproductionId) : undefined;
        if (!reproduction) {
          issue = { column: map.reproductionId ?? map.matedAt ?? "reproductionId", reason: "Reproduction not found; import the mating record first" };
        } else {
          const bornAt = getString(record, "bornAt");
          if (reproduction.status !== "delivered" || !reproduction.deliveredAt) {
            issue = { column: map.reproductionId ?? "reproductionId", reason: "A litter can be imported only after the linked reproduction is marked as delivered" };
          } else if (bornAt !== reproduction.deliveredAt.toISOString().slice(0, 10)) {
            issue = { column: map.bornAt ?? "bornAt", reason: "Litter birth date must match the linked reproduction delivery date" };
          } else if (reproduction.totalBorn != null && Number(record.totalBorn) !== reproduction.totalBorn) {
            issue = { column: map.totalBorn ?? "totalBorn", reason: "Litter total must match the linked reproduction record" };
          } else if (reproduction.liveBorn != null && Number(record.liveBorn) !== reproduction.liveBorn) {
            issue = { column: map.liveBorn ?? "liveBorn", reason: "Litter live-born count must match the linked reproduction record" };
          } else if (reproduction.stillborn != null && Number(record.stillborn ?? 0) !== reproduction.stillborn) {
            issue = { column: map.stillborn ?? "stillborn", reason: "Litter stillborn count must match the linked reproduction record" };
          }
          record.reproductionId = reproduction.id;
        }
        delete record.femaleAnimalId;
        delete record.femaleAnimalIdentifier;
        delete record.maleAnimalId;
        delete record.maleAnimalIdentifier;
        delete record.matedAt;
      }

      const resolveCompanionLitterId = () => {
        const suppliedLitterId = getString(record, "litterId");
        if (suppliedLitterId) return ownedLitterIds.has(suppliedLitterId) ? suppliedLitterId : undefined;
        let reproductionId = getString(record, "reproductionId");
        if (!reproductionId) {
          const female = getString(record, "femaleAnimalId") ? animalById.get(getString(record, "femaleAnimalId")!) :
            animalByIdentifier.get((getString(record, "femaleAnimalIdentifier") ?? "").toLowerCase());
          const male = getString(record, "maleAnimalId") ? animalById.get(getString(record, "maleAnimalId")!) :
            animalByIdentifier.get((getString(record, "maleAnimalIdentifier") ?? "").toLowerCase());
          const matedAt = getString(record, "matedAt");
          if (female && female.category !== "dogs_cats") issue = { column: map.femaleAnimalIdentifier ?? "femaleAnimalIdentifier", reason: "Female parent is not a dog or cat in this account" };
          if (male && male.category !== "dogs_cats") issue = { column: map.maleAnimalIdentifier ?? "maleAnimalIdentifier", reason: "Male parent is not a dog or cat in this account" };
          if (female && male && matedAt) reproductionId = companionReproductionByKey.get(female.id + ":" + male.id + ":" + matedAt);
        }
        if (!reproductionId || !companionReproductionById.has(reproductionId)) return undefined;
        return litterByReproduction.get(reproductionId);
      };

      if (entity === "companionLitterPuppies") {
        const litterId = resolveCompanionLitterId();
        if (!litterId) issue = { column: map.litterId ?? map.reproductionId ?? map.matedAt ?? "litterId", reason: "Litter not found in this account; provide its ID or the parents and mating date" };
        else {
          record.litterId = litterId;
          const litter = litterById.get(litterId);
          if (litter && typeof record.ordinal === "number" && record.ordinal > litter.liveBorn) {
            issue = { column: map.ordinal ?? "ordinal", reason: "Puppy ordinal cannot exceed the litter's live-born count" };
          }
        }
        delete record.reproductionId;
        delete record.femaleAnimalId;
        delete record.femaleAnimalIdentifier;
        delete record.maleAnimalId;
        delete record.maleAnimalIdentifier;
        delete record.matedAt;
      }
      if (entity === "companionPuppyWeights" || entity === "companionPuppyEvents") {
        const suppliedPuppyId = getString(record, "puppyId");
        let puppy = suppliedPuppyId ? puppyById.get(suppliedPuppyId) : undefined;
        if (suppliedPuppyId && !puppy) issue = { column: map.puppyId ?? "puppyId", reason: "Puppy not found in this account" };
        if (!puppy && typeof record.ordinal === "number") {
          const litterId = resolveCompanionLitterId();
          const resolvedPuppyId = litterId ? puppyByOrdinal.get(litterId + ":" + record.ordinal) : undefined;
          puppy = resolvedPuppyId ? puppyById.get(resolvedPuppyId) : undefined;
          if (!puppy) issue = { column: map.ordinal ?? "ordinal", reason: "Puppy not found; provide its litter or parents, mating date and ordinal" };
        }
        if (puppy) record.puppyId = puppy.id;
        delete record.litterId;
        delete record.reproductionId;
        delete record.femaleAnimalId;
        delete record.femaleAnimalIdentifier;
        delete record.maleAnimalId;
        delete record.maleAnimalIdentifier;
        delete record.matedAt;
        delete record.ordinal;
      }

      if (!issue && entity === "aquariumCompatibilityRules") {
        const normalizedKeys = [String(record.speciesAKey ?? ""), String(record.speciesBKey ?? "")]
          .map((value) => value.trim().toLocaleLowerCase("en")).sort();
        record.speciesAKey = normalizedKeys[0];
        record.speciesBKey = normalizedKeys[1];
      }
      if (!issue && ["aquariumPopulations", "aquariumPopulationMovements", "aquariumQuarantines",
        "aquariumReproductions", "aquariumFryBatches", "aquariumFryObservations", "aquariumFryLosses", "aquariumFryIndividuals"].includes(entity)) {
        const speciesKey = getString(record, "speciesKey");
        if (speciesKey) record.speciesKey = speciesKey.toLocaleLowerCase("en").trim();
      }
      if (issue) { errors.push({ row: row.rowNumber, column: issue.column, reason: issue.reason }); continue; }
      for (const field of ["aquariumName", "aviaryName", "fromAquariumName", "toAquariumName", "fromAviaryName", "toAviaryName",
        "animalIdentifier", "femaleAnimalIdentifier", "maleAnimalIdentifier"]) delete record[field];
      if (entity === "aquariumFryObservations" || entity === "aquariumFryLosses" || entity === "aquariumFryIndividuals") {
        delete record.aquariumId;
        delete record.speciesKey;
        delete record.hatchedAt;
      }
      if (entity === "aquariumPopulationIndividuals") {
        delete record.aquariumId;
        delete record.speciesKey;
      }
      const parsed = definitions[entity].schema.safeParse(record);
      if (!parsed.success) {
        for (const problem of parsed.error.issues) {
          const field = String(problem.path[0] ?? "row");
          errors.push({ row: row.rowNumber, column: map[field] ?? field, reason: problem.message });
        }
        continue;
      }
      const validated = parsed.data as Record<string, unknown>;
      let uniqueConflictField: string | undefined;
      for (const fields of (definitions[entity] as Definition).uniqueKeys ?? []) {
        if (entity === "birdBreedingPairs" && fields[0] === "femaleAnimalId" && validated.status !== "active") continue;
        const values = fields.map((field) => validated[field]);
        if (values.some((value) => value === null || value === undefined || value === "")) continue;
        const key = entity + ":" + values.map(String).join(":");
        if (databaseUniqueKeys.has(key) || uniqueKeysInFile.has(key)) {
          uniqueConflictField = fields[0];
          break;
        }
        uniqueKeysInFile.add(key);
      }
      if (uniqueConflictField) {
        errors.push({ row: row.rowNumber, column: map[uniqueConflictField] ?? uniqueConflictField, reason: "A record with this unique key already exists in the account or in this file" });
        continue;
      }
      if (entity === "aviaryBirds") {
        const aviaryId = String(validated.aviaryId);
        const capacity = aviaryCapacityById.get(aviaryId);
        const assigned = aviaryAssignedCounts.get(aviaryId) ?? 0;
        if (capacity != null && assigned >= capacity) {
          errors.push({ row: row.rowNumber, column: map.aviaryId ?? "aviaryId", reason: "Aviary capacity would be exceeded by this assignment" });
          continue;
        }
        aviaryAssignedCounts.set(aviaryId, assigned + 1);
      }
      const signature = JSON.stringify(validated);
      const firstRow = seenRows.get(signature);
      if (firstRow !== undefined) possibleDuplicates.push({ row: row.rowNumber, duplicateOf: firstRow });
      else seenRows.set(signature, row.rowNumber);
      validRows.push({ rowNumber: row.rowNumber, record: validated });
    }

    const report: ImportReport = { entityType: entity, fileType: file.fileType, headers: file.headers,
      selectedSheet: file.selectedSheet, sheets: file.sheets, mappedHeaders: map, missingFields: missing,
      validRows, errors, possibleDuplicates };
    const job = await prisma.importJob.create({ data: {
      userId: auth.userId, entityType: entity, storageKey: "database-preview-report", status: "preview",
      totalRows: file.rows.length, skippedCount: errors.length, errorCount: errors.length,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000), report: JSON.parse(JSON.stringify(report)) as never,
    }, select: { id: true, status: true, expiresAt: true } });
    res.status(201).json({ importId: job.id, entityType: entity, status: job.status, fileType: file.fileType,
      headers: file.headers, unmappedHeaders: mapping.unmappedHeaders, mappedHeaders: map,
      availableFields: definition.fields, requiredFields: definition.required, missingFields: missing,
      sheets: file.sheets, selectedSheet: file.selectedSheet, totalRows: file.rows.length,
      validRows: validRows.length, invalidRows: errors.length, errors, possibleDuplicates,
      preview: validRows.slice(0, 20), expiresAt: job.expiresAt });
  });

  router.post("/:id/confirm", requireSession, persistentRateLimit(30, "specialist-import-confirm"), async (req, res, next) => {
    const auth = res.locals.auth as AuthContext;
    const jobId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!jobId || !uuid.safeParse(jobId).success) throw new AppError(400, "INVALID_ID", "Invalid import id");
    const current = await prisma.importJob.findFirst({ where: { id: jobId, userId: auth.userId } });
    if (!current) throw new AppError(404, "IMPORT_NOT_FOUND", "Import not found");
    if (!specialistImportEntities.includes(current.entityType as Entity)) { next(); return; }
    if (current.status !== "preview" || current.expiresAt <= new Date()) throw new AppError(409, "IMPORT_NOT_CONFIRMABLE", "The import preview is no longer available");
    const report = readReport(current.report);
    if (report.missingFields.length) throw new AppError(409, "IMPORT_REQUIRED_COLUMNS", "Map all required columns before confirming the import", { missingFields: report.missingFields });
    const body = z.object({ allowPossibleDuplicates: z.boolean().optional().default(false) }).strict().safeParse(req.body ?? {});
    if (!body.success) throw new AppError(400, "VALIDATION_ERROR", "Request validation failed");
    if (report.possibleDuplicates.length && !body.data.allowPossibleDuplicates) throw new AppError(409, "IMPORT_DUPLICATES_REQUIRE_CONFIRMATION",
      "Exact duplicate rows in this file require explicit confirmation", { possibleDuplicates: report.possibleDuplicates });
    const queued = await prisma.importJob.updateMany({
      where: { id: jobId, userId: auth.userId, status: "preview", expiresAt: { gt: new Date() } },
      data: { status: "queued", allowPossibleDuplicates: body.data.allowPossibleDuplicates, attempts: 0,
        processingStartedAt: null, leaseToken: null, lastErrorCode: null, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) },
    });
    if (queued.count !== 1) throw new AppError(409, "IMPORT_NOT_CONFIRMABLE", "The import has already been confirmed or expired");
    res.status(202).json({ importId: jobId, entityType: current.entityType, status: "queued",
      createdCount: 0, skippedCount: current.errorCount, errorCount: current.errorCount });
  });
  return router;
}
