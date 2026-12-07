import { createHash } from "node:crypto";
import { basename, join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Router } from "express";
import { z } from "zod";
import { AppError } from "../../errors/app-error.js";
import { env } from "../../config/env.js";
import { prisma } from "../../db/prisma.js";
import { requireSession, type AuthContext } from "../auth/session.js";
import { deletePrivateObject, openPrivateObjectStream, storePrivateObjectFromFile } from "./private-storage.js";
import { singleBufferChunk, writeStreamingZip, type StreamingZipEntry } from "./streaming-zip.js";

const EXPORT_PAGE_SIZE = 250;

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let rendered: string;
  if (typeof value === "string") rendered = value;
  else if (typeof value === "bigint") rendered = value.toString();
  else if (value instanceof Date) rendered = value.toISOString();
  else if (typeof value === "object" && value !== null && "toFixed" in value && typeof value.toFixed === "function") rendered = String(value);
  else if (typeof value === "object") rendered = JSON.stringify(value);
  else rendered = String(value);

  // Spreadsheet apps may ignore leading whitespace/control characters
  // before formula prefixes, so protect those cells as well.
  if (/^[\u0000-\u0020]*[=+@\-]/.test(rendered) || /^[\t\r]/.test(rendered)) rendered = "'" + rendered;
  return "\"" + rendered.replace(/"/g, '\"\"') + "\"";
}

function routeId(value: string | string[] | undefined): string {
  const id = Array.isArray(value) ? value[0] : value;
  if (!id || !z.string().uuid().safeParse(id).success) throw new AppError(400, "INVALID_ID", "Invalid export id");
  return id;
}

type PageLoader = (cursor: string | undefined, take: number) => Promise<unknown[]>;
type ExportTable = {
  name: string;
  emptyHeaders: string[];
  rows: () => AsyncIterable<Record<string, unknown>>;
};

function paginateRows(loadPage: PageLoader): AsyncIterable<Record<string, unknown>> {
  return (async function* () {
    let cursor: string | undefined;
    while (true) {
      const page = await loadPage(cursor, EXPORT_PAGE_SIZE);
      if (page.length === 0) return;

      for (const row of page) {
        if (typeof row !== "object" || row === null) throw new Error("Unexpected non-object row in export query");
        yield row as Record<string, unknown>;
      }

      const lastId = (page[page.length - 1] as { id?: unknown }).id;
      if (typeof lastId !== "string") throw new Error("Export pagination requires a stable string ID");
      cursor = lastId;
      if (page.length < EXPORT_PAGE_SIZE) return;
    }
  })();
}

async function* mapRows(
  rows: AsyncIterable<Record<string, unknown>>,
  transform: (row: Record<string, unknown>) => Record<string, unknown>,
): AsyncGenerator<Record<string, unknown>> {
  for await (const row of rows) yield transform(row);
}

async function* csvChunks(
  rows: AsyncIterable<Record<string, unknown>>,
  emptyHeaders: string[],
): AsyncGenerator<Buffer> {
  const iterator = rows[Symbol.asyncIterator]();
  try {
    const first = await iterator.next();
    const headers = first.done ? emptyHeaders : Object.keys(first.value);
    yield Buffer.from(`\uFEFF${headers.map(csvCell).join(",")}\r\n`, "utf8");

    if (!first.done) {
      yield Buffer.from(`${headers.map((key) => csvCell(first.value[key])).join(",")}\r\n`, "utf8");
      while (true) {
        const next = await iterator.next();
        if (next.done) break;
        yield Buffer.from(`${headers.map((key) => csvCell(next.value[key])).join(",")}\r\n`, "utf8");
      }
    }
  } finally {
    await iterator.return?.();
  }
}

const EMPTY_HEADERS: Record<string, string[]> = {
        "account.csv": ["id", "email", "displayName", "locale", "timezone", "emailVerifiedAt", "createdAt", "animalCategories", "configuredAt"],
        "subscriptions.csv": ["id", "userId", "stripeCustomerId", "stripeSubscriptionId", "stripePriceId", "status", "currentPeriodStart", "currentPeriodEnd", "cancelAtPeriodEnd", "createdAt", "updatedAt"],
        "animal_locations.csv": ["id", "userId", "parentId", "kind", "name", "sortOrder", "createdAt", "updatedAt"],
        "animal_location_moves.csv": ["id", "userId", "animalId", "fromLocationId", "toLocationId", "movedAt", "reason"],
        "animal_transfers.csv": ["id", "userId", "animalId", "transferType", "recipientName", "recipientEmail", "recipientBreeder", "transferredAt", "priceCents", "notes", "createdAt"],
        "saved_animal_filters.csv": ["id", "userId", "name", "filters", "createdAt", "updatedAt"],
        "user_preferences.csv": ["id", "userId", "weightUnit", "temperatureUnit", "dateFormat", "defaultLandingPage", "compactTables", "theme", "createdAt", "updatedAt"],
        "health_records.csv": ["id", "animalId", "recordType", "status", "occurredAt", "title", "symptoms", "diagnosis", "suspectedCondition", "veterinarian", "clinic", "medication", "dosage", "frequency", "treatmentStartAt", "treatmentEndAt", "nextDueAt", "notes", "createdAt", "updatedAt"],
        "hatchling_care.csv": ["id", "animalId", "firstFeedingAt", "firstFeedingAccepted", "firstShedAt", "readyForRehomingAt", "availabilityStatus", "healthStatus", "healthNotes", "notes", "createdAt", "updatedAt"],
        "animal_genetic_trait_history.csv": ["id", "traitId", "animalId", "changedBy", "snapshot", "changedAt"],
        "genetic_genes.csv": ["id", "userId", "species", "symbol", "name", "description", "createdAt", "updatedAt"],
        "genetic_loci.csv": ["id", "geneId", "symbol", "name", "inheritanceMode", "description", "phenotypeRules"],
        "genetic_alleles.csv": ["id", "locusId", "symbol", "name", "description", "isReference"],
        "incubators.csv": ["id", "userId", "name", "identifier", "capacity", "maintenanceIntervalDays", "nextMaintenanceAt", "notes", "isActive", "createdAt", "updatedAt"],
        "incubator_maintenance.csv": ["id", "incubatorId", "occurredAt", "eventType", "notes", "createdAt"],
        "clutch_history.csv": ["id", "clutchId", "action", "occurredAt", "details", "notes"],
        "egg_history.csv": ["id", "eggId", "status", "occurredAt", "notes"],
        "egg_measurements.csv": ["id", "eggId", "measuredAt", "weightG", "notes", "createdAt"],
        "egg_incubator_transfers.csv": ["id", "eggId", "fromIncubatorId", "toIncubatorId", "fromPosition", "toPosition", "transferredAt", "notes"],
        "animals.csv": ["id", "userId", "name", "identifier", "species", "sex", "morph", "motherAnimalId", "fatherAnimalId", "motherDescription", "fatherDescription", "geneticsNotes", "birthDate", "birthDateEstimated", "acquiredDate", "originDescription", "previousBreeder", "locationLabel", "locationId", "feedingIntervalDays", "qrToken", "status", "notes", "photoArchivePath", "originClutchId", "originOffspringBatchId", "archivedAt", "createdAt", "updatedAt"],
        "feeding_sessions.csv": ["id", "userId", "performedAt", "notes", "createdAt", "updatedAt"],
        "feeding_entries.csv": ["id", "sessionId", "animalId", "outcome", "foodType", "foodSize", "foodWeightG", "preyState", "inventoryItemId", "inventoryQuantity", "inventoryDeducted", "notes", "createdAt", "updatedAt"],
        "weights.csv": ["id", "animalId", "measuredAt", "weightG", "notes", "createdAt", "updatedAt"],
        "sheds.csv": ["id", "animalId", "occurredAt", "outcome", "notes", "createdAt", "updatedAt"],
        "animal_notes.csv": ["id", "animalId", "occurredAt", "title", "category", "body", "createdAt", "updatedAt", "archivedAt"],
        "reproduction_cycles.csv": ["id", "userId", "parentAAnimalId", "parentBAnimalId", "name", "startedOn", "endedOn", "status", "notes", "createdAt", "updatedAt"],
        "reproductive_events.csv": ["id", "cycleId", "eventType", "occurredAt", "animalId", "details", "temperatureC", "humidityPct", "createdAt", "updatedAt"],
        "clutches.csv": ["id", "cycleId", "laidOn", "eggCount", "status", "incubatorLabel", "incubatorId", "incubationStartedAt", "targetTemperatureMinC", "targetTemperatureMaxC", "targetHumidityMinPct", "targetHumidityMaxPct", "checkIntervalHours", "notes", "createdAt", "updatedAt"],
        "eggs.csv": ["id", "clutchId", "code", "status", "laidAt", "expectedHatchAt", "hatchedAt", "offspringAnimalId", "notes", "incubatorId", "incubatorPosition", "createdAt", "updatedAt", "photoArchivePath"],
        "incubation_logs.csv": ["id", "clutchId", "recordedAt", "temperatureC", "humidityPct", "eventType", "notes", "createdAt", "updatedAt"],
        "offspring_batches.csv": ["id", "cycleId", "clutchId", "bornOn", "count", "notes", "createdAt", "updatedAt"],
        "inventory_items.csv": ["id", "userId", "name", "category", "unit", "quantityOnHand", "minimumQuantity", "notes", "isActive", "createdAt", "updatedAt"],
        "inventory_suppliers.csv": ["id", "userId", "name", "email", "phone", "website", "notes", "createdAt", "updatedAt"],
        "inventory_lots.csv": ["id", "itemId", "supplierId", "lotCode", "quantityReceived", "quantityRemaining", "unitCostCents", "purchasedAt", "expiresAt", "notes", "createdAt"],
        "stock_movements.csv": ["id", "itemId", "lotId", "movementType", "quantity", "unitCostCents", "occurredAt", "reference", "notes", "createdAt"],
        "finance_entries.csv": ["id", "userId", "animalId", "documentId", "reproductionCycleId", "clutchId", "offspringBatchId", "recurrenceId", "sourceTransferId", "sourceStockMovementId", "entryType", "occurredOn", "amountCents", "currency", "category", "description", "createdAt", "updatedAt"],
        "finance_budgets.csv": ["id", "userId", "period", "periodStart", "category", "amountCents", "currency", "createdAt", "updatedAt"],
        "finance_recurrences.csv": ["id", "userId", "entryType", "amountCents", "currency", "category", "description", "animalId", "documentId", "frequency", "nextOccurrenceOn", "anchorMonth", "anchorDay", "endOn", "isActive", "createdAt", "updatedAt"],
        "tasks.csv": ["id", "userId", "animalId", "title", "description", "category", "dueAt", "status", "completedAt", "reminderRuleId", "healthRecordId", "createdAt", "updatedAt"],
        "reminder_rules.csv": ["id", "userId", "animalId", "title", "description", "category", "intervalDays", "nextDueAt", "isEnabled", "createdAt", "updatedAt"],
        "notifications.csv": ["id", "userId", "category", "title", "body", "targetPath", "readAt", "createdAt"],
        "animal_genetic_traits.csv": ["id", "animalId", "traitName", "traitValue", "sourceAnimalId", "confidenceNote", "inheritanceMode", "genotype", "phenotypeRules", "certainty", "locusId", "theoreticalGenotype", "observedPhenotype", "confirmedGenotype", "createdAt", "updatedAt"],
        "public_shares.csv": ["id", "userId", "animalId", "slug", "visibleFields", "publicDescription", "isEnabled", "revokedAt", "createdAt", "updatedAt"],
        "notification_preferences.csv": ["id", "userId", "inAppEnabled", "pushEnabled", "categories", "quietHoursStart", "quietHoursEnd", "createdAt", "updatedAt"],
        "documents.csv": ["id", "animalId", "cycleId", "originalFilename", "mimeType", "sizeBytes", "category", "note", "expiresAt", "reminderDays", "createdAt", "archivePath"],
};

type ExtendedExportTable = { name: string; table: string; module: string; where: string; user: boolean; emptyHeaders: string[] };

const EXTENDED_EXPORT_TABLES: ExtendedExportTable[] = [
  { name: "species_templates.csv", table: "species_templates", module: "animals", where: "user_id = $1", user: true, emptyHeaders: ["id","userId","name","category","species","speciesId","defaults","createdAt","updatedAt"] },
  { name: "custom_field_definitions.csv", table: "custom_field_definitions", module: "animals", where: "user_id = $1", user: true, emptyHeaders: ["id","userId","category","speciesTemplateId","key","label","fieldType","options","unit","isSearchable","isRequired","sortOrder","createdAt","updatedAt"] },
  { name: "animal_custom_field_values.csv", table: "animal_custom_field_values", module: "animals", where: "user_id = $1", user: true, emptyHeaders: ["id","userId","animalId","fieldId","value","createdAt","updatedAt"] },
  { name: "animal_tags.csv", table: "animal_tags", module: "animals", where: "user_id = $1", user: true, emptyHeaders: ["id","userId","name","slug","color","createdAt","updatedAt"] },
  { name: "animal_tag_assignments.csv", table: "animal_tag_assignments", module: "animals", where: "user_id = $1", user: true, emptyHeaders: ["id","userId","animalId","tagId","createdAt"] },
  { name: "animal_identifiers.csv", table: "animal_identifiers", module: "animals", where: "user_id = $1", user: true, emptyHeaders: ["id","animalId","userId","identifierType","value","note","createdAt","updatedAt"] },
  { name: "animal_measurements.csv", table: "animal_measurements", module: "animals", where: "animal_id IN (SELECT id FROM animals WHERE user_id = $1)", user: false, emptyHeaders: ["id","animalId","measurementType","value","unit","measuredAt","notes","createdAt","updatedAt"] },
  { name: "species_breeding_profiles.csv", table: "species_breeding_profiles", module: "animals", where: "user_id = $1", user: true, emptyHeaders: ["id","userId","species","femaleMinAgeMonths","maleMinAgeMonths","femaleMinWeightG","maleMinWeightG","notes","createdAt","updatedAt"] },
  { name: "reptile_fasting_periods.csv", table: "reptile_fasting_periods", module: "animals", where: "animal_id IN (SELECT id FROM animals WHERE user_id = $1)", user: false, emptyHeaders: ["id","animalId","periodType","startedAt","endedAt","lastAcceptedMealAt","refusedMealsCount","reason","startWeightG","endWeightG","notes","createdAt","updatedAt"] },
  { name: "reptile_brumation_periods.csv", table: "reptile_brumation_periods", module: "animals", where: "animal_id IN (SELECT id FROM animals WHERE user_id = $1)", user: false, emptyHeaders: ["id","animalId","startedAt","endedAt","startWeightG","endWeightG","temperatureC","humidityPct","conditions","notes","createdAt","updatedAt"] },
  { name: "aquariums.csv", table: "aquariums", module: "aquariums", where: "user_id = $1", user: true, emptyHeaders: ["id","userId","name","waterType","volumeLiters","setupDate","location","notes","archivedAt","createdAt","updatedAt"] },
  { name: "aquarium_parameter_ranges.csv", table: "aquarium_parameter_ranges", module: "aquariums", where: "aquarium_id IN (SELECT id FROM aquariums WHERE user_id = $1)", user: false, emptyHeaders: ["id","aquariumId","parameter","minValue","maxValue","createdAt","updatedAt"] },
  { name: "aquarium_water_readings.csv", table: "aquarium_water_readings", module: "aquariums", where: "aquarium_id IN (SELECT id FROM aquariums WHERE user_id = $1)", user: false, emptyHeaders: ["id","aquariumId","measuredAt","temperatureC","ph","ghDkh","khDkh","ammoniaMgL","nitriteMgL","nitrateMgL","salinityPpt","tdsPpm","notes","createdAt"] },
  { name: "aquarium_water_changes.csv", table: "aquarium_water_changes", module: "aquariums", where: "aquarium_id IN (SELECT id FROM aquariums WHERE user_id = $1)", user: false, emptyHeaders: ["id","aquariumId","occurredAt","volumeLiters","percentage","waterSource","conditioner","temperatureC","notes","createdAt"] },
  { name: "aquarium_filter_maintenances.csv", table: "aquarium_filter_maintenances", module: "aquariums", where: "aquarium_id IN (SELECT id FROM aquariums WHERE user_id = $1)", user: false, emptyHeaders: ["id","aquariumId","occurredAt","filterName","action","material","materialChanged","nextDueAt","notes","createdAt"] },
  { name: "aquarium_product_dosages.csv", table: "aquarium_product_dosages", module: "aquariums", where: "aquarium_id IN (SELECT id FROM aquariums WHERE user_id = $1)", user: false, emptyHeaders: ["id","aquariumId","occurredAt","productName","productType","doseAmount","doseUnit","targetVolumeL","reason","notes","createdAt"] },
  { name: "aquarium_populations.csv", table: "aquarium_populations", module: "aquariums", where: "aquarium_id IN (SELECT id FROM aquariums WHERE user_id = $1)", user: false, emptyHeaders: ["id","aquariumId","speciesKey","commonName","scientificName","quantity","notes","createdAt","updatedAt"] },
  { name: "aquarium_population_individuals.csv", table: "aquarium_population_individuals", module: "aquariums", where: "population_id IN (SELECT p.id FROM aquarium_populations p JOIN aquariums a ON a.id = p.aquarium_id WHERE a.user_id = $1)", user: false, emptyHeaders: ["id","populationId","animalId","convertedAt"] },
  { name: "aquarium_population_movements.csv", table: "aquarium_population_movements", module: "aquariums", where: "from_aquarium_id IN (SELECT id FROM aquariums WHERE user_id = $1) OR to_aquarium_id IN (SELECT id FROM aquariums WHERE user_id = $1)", user: false, emptyHeaders: ["id","fromAquariumId","toAquariumId","speciesKey","commonName","scientificName","movementType","quantity","occurredAt","reason","notes","createdAt"] },
  { name: "aquarium_quarantines.csv", table: "aquarium_quarantines", module: "aquariums", where: "aquarium_id IN (SELECT id FROM aquariums WHERE user_id = $1)", user: false, emptyHeaders: ["id","aquariumId","speciesKey","commonName","scientificName","quantity","startedAt","endedAt","source","status","observations","createdAt"] },
  { name: "aquarium_treatments.csv", table: "aquarium_treatments", module: "aquariums", where: "aquarium_id IN (SELECT id FROM aquariums WHERE user_id = $1)", user: false, emptyHeaders: ["id","aquariumId","startedAt","endedAt","treatmentType","productName","activeIngredient","doseAmount","doseUnit","targetSpecies","instructions","outcome","createdAt"] },
  { name: "aquarium_reproductions.csv", table: "aquarium_reproductions", module: "aquariums", where: "aquarium_id IN (SELECT id FROM aquariums WHERE user_id = $1)", user: false, emptyHeaders: ["id","aquariumId","speciesKey","commonName","startedAt","spawnedAt","hatchedAt","eggsCount","hatchedCount","survivingCount","notes","createdAt"] },
  { name: "aquarium_feeding_records.csv", table: "aquarium_feeding_records", module: "aquariums", where: "aquarium_id IN (SELECT id FROM aquariums WHERE user_id = $1)", user: false, emptyHeaders: ["id","aquariumId","populationId","performedAt","feedType","quantity","unit","notes","createdAt","updatedAt"] },
  { name: "aquarium_fry_batches.csv", table: "aquarium_fry_batches", module: "aquariums", where: "aquarium_id IN (SELECT id FROM aquariums WHERE user_id = $1)", user: false, emptyHeaders: ["id","aquariumId","reproductionId","name","speciesKey","commonName","hatchedAt","initialCount","currentCount","lostCount","convertedCount","stage","notes","createdAt","updatedAt"] },
  { name: "aquarium_fry_observations.csv", table: "aquarium_fry_observations", module: "aquariums", where: "batch_id IN (SELECT b.id FROM aquarium_fry_batches b JOIN aquariums a ON a.id = b.aquarium_id WHERE a.user_id = $1)", user: false, emptyHeaders: ["id","batchId","recordedAt","averageLengthMm","averageWeightG","notes","createdAt"] },
  { name: "aquarium_fry_losses.csv", table: "aquarium_fry_losses", module: "aquariums", where: "batch_id IN (SELECT b.id FROM aquarium_fry_batches b JOIN aquariums a ON a.id = b.aquarium_id WHERE a.user_id = $1)", user: false, emptyHeaders: ["id","batchId","lostAt","count","reason","notes","createdAt"] },
  { name: "aquarium_fry_individuals.csv", table: "aquarium_fry_individuals", module: "aquariums", where: "batch_id IN (SELECT b.id FROM aquarium_fry_batches b JOIN aquariums a ON a.id = b.aquarium_id WHERE a.user_id = $1)", user: false, emptyHeaders: ["id","batchId","animalId","createdAt"] },
  { name: "aquarium_compatibility_rules.csv", table: "aquarium_compatibility_rules", module: "aquariums", where: "user_id = $1", user: true, emptyHeaders: ["id","userId","speciesAKey","speciesBKey","compatibility","notes","createdAt","updatedAt"] },
  { name: "aviaries.csv", table: "aviaries", module: "aviaries", where: "user_id = $1", user: true, emptyHeaders: ["id","userId","name","environment","location","capacity","notes","archivedAt","createdAt","updatedAt"] },
  { name: "aviary_birds.csv", table: "aviary_birds", module: "aviaries", where: "aviary_id IN (SELECT id FROM aviaries WHERE user_id = $1)", user: false, emptyHeaders: ["id","aviaryId","animalId","createdAt"] },
  { name: "aviary_movements.csv", table: "aviary_movements", module: "aviaries", where: "animal_id IN (SELECT id FROM animals WHERE user_id = $1) OR from_aviary_id IN (SELECT id FROM aviaries WHERE user_id = $1) OR to_aviary_id IN (SELECT id FROM aviaries WHERE user_id = $1)", user: false, emptyHeaders: ["id","animalId","fromAviaryId","toAviaryId","occurredAt","notes"] },
  { name: "aviary_notes.csv", table: "aviary_notes", module: "aviaries", where: "aviary_id IN (SELECT id FROM aviaries WHERE user_id = $1)", user: false, emptyHeaders: ["id","aviaryId","title","body","occurredAt","createdAt"] },
  { name: "aviary_maintenance.csv", table: "aviary_maintenance", module: "aviaries", where: "aviary_id IN (SELECT id FROM aviaries WHERE user_id = $1)", user: false, emptyHeaders: ["id","aviaryId","occurredAt","action","area","products","nextDueAt","notes","createdAt"] },
  { name: "bird_profiles.csv", table: "bird_profiles", module: "aviaries", where: "user_id = $1", user: true, emptyHeaders: ["id","userId","animalId","ringType","ringNumber","ringYear","citesNumber","citesAnnex","citesAuthority","citesIssuedAt","citesExpiresAt","notes","createdAt","updatedAt"] },
  { name: "bird_breeding_pairs.csv", table: "bird_breeding_pairs", module: "aviaries", where: "user_id = $1", user: true, emptyHeaders: ["id","userId","femaleAnimalId","maleAnimalId","cycleId","pairedAt","separatedAt","status","notes","createdAt","updatedAt"] },
  { name: "companion_reproductions.csv", table: "companion_reproductions", module: "companion", where: "user_id = $1", user: true, emptyHeaders: ["id","userId","femaleAnimalId","maleAnimalId","matedAt","pregnancyConfirmedAt","expectedDueAt","deliveredAt","status","totalBorn","liveBorn","stillborn","notes","createdAt","updatedAt"] },
  { name: "companion_litters.csv", table: "companion_litters", module: "companion", where: "user_id = $1", user: true, emptyHeaders: ["id","userId","reproductionId","bornAt","totalBorn","liveBorn","stillborn","notes","createdAt","updatedAt"] },
  { name: "companion_litter_puppies.csv", table: "companion_litter_puppies", module: "companion", where: "litter_id IN (SELECT id FROM companion_litters WHERE user_id = $1)", user: false, emptyHeaders: ["id","litterId","animalId","ordinal","name","sex","coat","stage","status","birthWeightG","notes","createdAt","updatedAt"] },
  { name: "companion_puppy_weights.csv", table: "companion_puppy_weights", module: "companion", where: "puppy_id IN (SELECT p.id FROM companion_litter_puppies p JOIN companion_litters l ON l.id = p.litter_id WHERE l.user_id = $1)", user: false, emptyHeaders: ["id","puppyId","measuredAt","weightG","notes","createdAt"] },
  { name: "companion_puppy_events.csv", table: "companion_puppy_events", module: "companion", where: "puppy_id IN (SELECT p.id FROM companion_litter_puppies p JOIN companion_litters l ON l.id = p.litter_id WHERE l.user_id = $1)", user: false, emptyHeaders: ["id","puppyId","occurredAt","kind","title","provider","details","notes","createdAt"] },
  { name: "companion_care_logs.csv", table: "companion_care_logs", module: "companion", where: "user_id = $1", user: true, emptyHeaders: ["id","userId","animalId","kind","occurredAt","title","foodType","quantity","quantityUnit","durationMinutes","distanceKm","mood","notes","createdAt","updatedAt"] },
  { name: "companion_policies.csv", table: "companion_policies", module: "companion", where: "user_id = $1", user: true, emptyHeaders: ["id","userId","animalId","kind","title","provider","reference","startsAt","expiresAt","notes","reminderDays","reminderRuleId","taskId","createdAt","updatedAt"] },
  { name: "companion_care_records.csv", table: "companion_care_records", module: "companion", where: "user_id = $1", user: true, emptyHeaders: ["id","userId","animalId","kind","title","occurredAt","nextDueAt","provider","dosage","frequency","notes","deletedAt","completedAt","createdAt","updatedAt","clinic","treatmentStartAt","treatmentEndAt","isOngoing","reminderRuleId"] },
];

function camelCaseDatabaseField(value: string): string {
  return value.replace(/_([a-z0-9])/g, (_match, character: string) => character.toUpperCase());
}

function rawTableRows(table: string, where: string, userId: string): AsyncIterable<Record<string, unknown>> {
  return paginateRows(async (cursor, take) => {
    const cursorClause = cursor ? " AND id > $2::uuid" : "";
    const limitParameter = cursor ? "$3" : "$2";
    const sql = `SELECT * FROM "${table}" WHERE (${where})${cursorClause} ORDER BY id ASC LIMIT ${limitParameter}`;
    const rows = cursor
      ? await prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql, userId, cursor, take)
      : await prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql, userId, take);
    return rows.map((row) => Object.fromEntries(
      Object.entries(row).map(([field, value]) => [camelCaseDatabaseField(field), value]),
    ));
  });
}

function exportTables(userId: string, includeDocuments: boolean, modules: string[]): ExportTable[] {
  const page = (cursor: string | undefined, take: number) => ({
    take,
    orderBy: { id: "asc" as const },
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });

  const tables: ExportTable[] = [
    {
      name: "account.csv", emptyHeaders: EMPTY_HEADERS["account.csv"]!,
      rows: () => mapRows(
        paginateRows((cursor, take) => prisma.user.findMany({
          where: { id: userId },
          select: {
            id: true, email: true, displayName: true, locale: true, timezone: true, emailVerifiedAt: true, createdAt: true,
            accountConfiguration: { select: { animalCategories: true, configuredAt: true } },
          },
          ...page(cursor, take),
        })),
        (account) => {
          const configuration = account.accountConfiguration as {
            animalCategories?: string[];
            configuredAt?: Date | null;
          } | null | undefined;
          return {
            id: account.id, email: account.email, displayName: account.displayName, locale: account.locale,
            timezone: account.timezone, emailVerifiedAt: account.emailVerifiedAt, createdAt: account.createdAt,
            animalCategories: configuration?.animalCategories ?? [],
            configuredAt: configuration?.configuredAt ?? null,
          };
        },
      ),
    },
    {
      name: "subscriptions.csv", emptyHeaders: EMPTY_HEADERS["subscriptions.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.subscription.findMany({
        where: { userId },
        select: { id: true, userId: true, stripeCustomerId: true, stripeSubscriptionId: true, stripePriceId: true, status: true, currentPeriodStart: true, currentPeriodEnd: true, cancelAtPeriodEnd: true, createdAt: true, updatedAt: true },
        ...page(cursor, take),
      })),
    },
    {
      name: "animal_locations.csv", emptyHeaders: EMPTY_HEADERS["animal_locations.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.animalLocation.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "animals.csv", emptyHeaders: EMPTY_HEADERS["animals.csv"]!,
      rows: () => mapRows(
        paginateRows((cursor, take) => prisma.animal.findMany({ where: { userId }, ...page(cursor, take) })),
        (animal) => ({
          ...animal,
          photoArchivePath: animal.photoKey ? `animal-photos/${animal.id}.${String(animal.photoKey).split(".").pop()}` : null,
          photoKey: null,
        }),
      ),
    },
    {
      name: "animal_location_moves.csv", emptyHeaders: EMPTY_HEADERS["animal_location_moves.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.animalLocationMove.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "animal_transfers.csv", emptyHeaders: EMPTY_HEADERS["animal_transfers.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.animalTransfer.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "saved_animal_filters.csv", emptyHeaders: EMPTY_HEADERS["saved_animal_filters.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.savedAnimalFilter.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "user_preferences.csv", emptyHeaders: EMPTY_HEADERS["user_preferences.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.userPreference.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "health_records.csv", emptyHeaders: EMPTY_HEADERS["health_records.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.healthRecord.findMany({ where: { animal: { is: { userId } } }, ...page(cursor, take) })),
    },
    {
      name: "hatchling_care.csv", emptyHeaders: EMPTY_HEADERS["hatchling_care.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.hatchlingCare.findMany({ where: { animal: { is: { userId } } }, ...page(cursor, take) })),
    },
    {
      name: "feeding_sessions.csv", emptyHeaders: EMPTY_HEADERS["feeding_sessions.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.feedingSession.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "feeding_entries.csv", emptyHeaders: EMPTY_HEADERS["feeding_entries.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.feedingEntry.findMany({
        where: { session: { is: { userId } }, animal: { is: { userId } } }, ...page(cursor, take),
      })),
    },
    {
      name: "weights.csv", emptyHeaders: EMPTY_HEADERS["weights.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.weightMeasurement.findMany({ where: { animal: { is: { userId } } }, ...page(cursor, take) })),
    },
    {
      name: "sheds.csv", emptyHeaders: EMPTY_HEADERS["sheds.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.shedRecord.findMany({ where: { animal: { is: { userId } } }, ...page(cursor, take) })),
    },
    {
      name: "animal_notes.csv", emptyHeaders: EMPTY_HEADERS["animal_notes.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.animalNote.findMany({ where: { animal: { is: { userId } } }, ...page(cursor, take) })),
    },
    {
      name: "genetic_genes.csv", emptyHeaders: EMPTY_HEADERS["genetic_genes.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.geneticGene.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "genetic_loci.csv", emptyHeaders: EMPTY_HEADERS["genetic_loci.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.geneticLocus.findMany({ where: { gene: { is: { userId } } }, ...page(cursor, take) })),
    },
    {
      name: "genetic_alleles.csv", emptyHeaders: EMPTY_HEADERS["genetic_alleles.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.geneticAllele.findMany({ where: { locus: { is: { gene: { is: { userId } } } } }, ...page(cursor, take) })),
    },
    {
      name: "incubators.csv", emptyHeaders: EMPTY_HEADERS["incubators.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.incubator.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "incubator_maintenance.csv", emptyHeaders: EMPTY_HEADERS["incubator_maintenance.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.incubatorMaintenance.findMany({ where: { incubator: { is: { userId } } }, ...page(cursor, take) })),
    },
    {
      name: "reproduction_cycles.csv", emptyHeaders: EMPTY_HEADERS["reproduction_cycles.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.reproductionCycle.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "reproductive_events.csv", emptyHeaders: EMPTY_HEADERS["reproductive_events.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.reproductiveEvent.findMany({ where: { cycle: { is: { userId } } }, ...page(cursor, take) })),
    },
    {
      name: "clutches.csv", emptyHeaders: EMPTY_HEADERS["clutches.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.clutch.findMany({ where: { cycle: { is: { userId } } }, ...page(cursor, take) })),
    },
    {
      name: "eggs.csv", emptyHeaders: EMPTY_HEADERS["eggs.csv"]!,
      rows: () => mapRows(
        paginateRows((cursor, take) => prisma.egg.findMany({ where: { clutch: { is: { cycle: { is: { userId } } } } }, ...page(cursor, take) })),
        (egg) => ({
          ...egg,
          photoArchivePath: egg.photoKey ? `egg-photos/${egg.id}.${String(egg.photoKey).split(".").pop()}` : null,
          photoKey: null,
        }),
      ),
    },
    {
      name: "clutch_history.csv", emptyHeaders: EMPTY_HEADERS["clutch_history.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.clutchHistory.findMany({ where: { clutch: { is: { cycle: { is: { userId } } } } }, ...page(cursor, take) })),
    },
    {
      name: "egg_history.csv", emptyHeaders: EMPTY_HEADERS["egg_history.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.eggHistory.findMany({ where: { egg: { is: { clutch: { is: { cycle: { is: { userId } } } } } } }, ...page(cursor, take) })),
    },
    {
      name: "egg_measurements.csv", emptyHeaders: EMPTY_HEADERS["egg_measurements.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.eggMeasurement.findMany({ where: { egg: { is: { clutch: { is: { cycle: { is: { userId } } } } } } }, ...page(cursor, take) })),
    },
    {
      name: "egg_incubator_transfers.csv", emptyHeaders: EMPTY_HEADERS["egg_incubator_transfers.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.eggIncubatorTransfer.findMany({ where: { egg: { is: { clutch: { is: { cycle: { is: { userId } } } } } } }, ...page(cursor, take) })),
    },
    {
      name: "incubation_logs.csv", emptyHeaders: EMPTY_HEADERS["incubation_logs.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.incubationLog.findMany({ where: { clutch: { is: { cycle: { is: { userId } } } } }, ...page(cursor, take) })),
    },
    {
      name: "offspring_batches.csv", emptyHeaders: EMPTY_HEADERS["offspring_batches.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.offspringBatch.findMany({ where: { cycle: { is: { userId } } }, ...page(cursor, take) })),
    },
    {
      name: "inventory_items.csv", emptyHeaders: EMPTY_HEADERS["inventory_items.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.inventoryItem.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "inventory_suppliers.csv", emptyHeaders: EMPTY_HEADERS["inventory_suppliers.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.inventorySupplier.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "inventory_lots.csv", emptyHeaders: EMPTY_HEADERS["inventory_lots.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.inventoryLot.findMany({ where: { item: { is: { userId } } }, ...page(cursor, take) })),
    },
    {
      name: "stock_movements.csv", emptyHeaders: EMPTY_HEADERS["stock_movements.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.stockMovement.findMany({ where: { item: { is: { userId } } }, ...page(cursor, take) })),
    },
    {
      name: "finance_entries.csv", emptyHeaders: EMPTY_HEADERS["finance_entries.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.financeEntry.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "finance_budgets.csv", emptyHeaders: EMPTY_HEADERS["finance_budgets.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.financeBudget.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "finance_recurrences.csv", emptyHeaders: EMPTY_HEADERS["finance_recurrences.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.financeRecurrence.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "tasks.csv", emptyHeaders: EMPTY_HEADERS["tasks.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.task.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "reminder_rules.csv", emptyHeaders: EMPTY_HEADERS["reminder_rules.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.reminderRule.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "notifications.csv", emptyHeaders: EMPTY_HEADERS["notifications.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.notification.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "animal_genetic_traits.csv", emptyHeaders: EMPTY_HEADERS["animal_genetic_traits.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.animalGeneticTrait.findMany({ where: { animal: { is: { userId } } }, ...page(cursor, take) })),
    },
    {
      name: "animal_genetic_trait_history.csv", emptyHeaders: EMPTY_HEADERS["animal_genetic_trait_history.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.animalGeneticTraitHistory.findMany({ where: { animal: { is: { userId } } }, ...page(cursor, take) })),
    },
    {
      name: "public_shares.csv", emptyHeaders: EMPTY_HEADERS["public_shares.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.publicShare.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "notification_preferences.csv", emptyHeaders: EMPTY_HEADERS["notification_preferences.csv"]!,
      rows: () => paginateRows((cursor, take) => prisma.notificationPreferences.findMany({ where: { userId }, ...page(cursor, take) })),
    },
    {
      name: "documents.csv", emptyHeaders: EMPTY_HEADERS["documents.csv"]!,
      rows: () => mapRows(
        paginateRows((cursor, take) => prisma.document.findMany({ where: { userId, deletedAt: null }, ...page(cursor, take) })),
        (document) => {
          const fileName = basename(String(document.originalFilename)).replace(/[^A-Za-z0-9 ._()-]/g, "_").slice(0, 160) || "document";
          return {
            id: document.id,
            animalId: document.animalId,
            cycleId: document.cycleId,
            originalFilename: document.originalFilename,
            mimeType: document.mimeType,
            sizeBytes: document.sizeBytes,
            category: document.category,
            note: document.note,
            createdAt: document.createdAt,
            archivePath: includeDocuments ? `documents/${document.id}_${fileName}` : null,
          };
        },
      ),
    },

  ];
  for (const extended of EXTENDED_EXPORT_TABLES) {
    tables.push({
      name: extended.name,
      emptyHeaders: extended.emptyHeaders,
      rows: () => rawTableRows(extended.table, extended.where, userId),
    });
  }

  const fullBackup = ["animals", "feedings", "reproduction", "aquariums", "aviaries", "companion", "finance", "inventory"]
    .every((module) => modules.includes(module));
  const moduleByFile: Record<string, string> = {
    "animals.csv": "animals", "animal_locations.csv": "animals", "animal_location_moves.csv": "animals", "animal_transfers.csv": "animals", "saved_animal_filters.csv": "animals", "user_preferences.csv": "animals", "hatchling_care.csv": "animals", "animal_genetic_traits.csv": "animals", "animal_genetic_trait_history.csv": "animals", "genetic_genes.csv": "animals", "genetic_loci.csv": "animals", "genetic_alleles.csv": "animals", "public_shares.csv": "animals",
    "feeding_sessions.csv": "feedings", "feeding_entries.csv": "feedings", "weights.csv": "feedings",
    "sheds.csv": "feedings", "animal_notes.csv": "feedings", "health_records.csv": "feedings", "tasks.csv": "feedings",
    "reminder_rules.csv": "feedings", "notifications.csv": "feedings", "notification_preferences.csv": "feedings",
    "reproduction_cycles.csv": "reproduction", "reproductive_events.csv": "reproduction", "clutches.csv": "reproduction",
    "eggs.csv": "reproduction", "incubation_logs.csv": "reproduction", "offspring_batches.csv": "reproduction", "incubators.csv": "reproduction", "incubator_maintenance.csv": "reproduction", "clutch_history.csv": "reproduction", "egg_history.csv": "reproduction", "egg_measurements.csv": "reproduction", "egg_incubator_transfers.csv": "reproduction",
    "finance_entries.csv": "finance", "finance_budgets.csv": "finance", "finance_recurrences.csv": "finance",
    "inventory_items.csv": "inventory", "inventory_suppliers.csv": "inventory", "inventory_lots.csv": "inventory",
    "stock_movements.csv": "inventory",
  };
  for (const extended of EXTENDED_EXPORT_TABLES) moduleByFile[extended.name] = extended.module;
  return tables.filter((table) => {
    if (table.name === "account.csv" || table.name === "subscriptions.csv") return fullBackup;
    if (table.name === "documents.csv") return modules.includes("animals") || modules.includes("reproduction") || modules.includes("companion");
    return modules.includes(moduleByFile[table.name] ?? "");
  });
}

async function* exportEntries(
  userId: string,
  includeDocuments: boolean,
  modules: string[],
  createdAt: Date,
): AsyncGenerator<StreamingZipEntry> {
  const readme = Buffer.from(
    `Vivarqo export\nCreated: ${createdAt.toISOString()}\nAccount ID: ${userId}\n\nCSV files include stable IDs and foreign keys. Monetary amounts are in integer cents. Files are UTF-8 with BOM and CRLF line endings.\nThe archive contains manifest.json with SHA-256 checksums for every exported CSV and attachment. Verify these checksums before restoring data.\n`,
    "utf8",
  );
  yield { name: "README.txt", chunks: singleBufferChunk(readme) };

  const checksums: Record<string, string> = {};
  for (const table of exportTables(userId, includeDocuments, modules)) {
    const digest = createHash("sha256");
    const chunks = (async function* () {
      for await (const chunk of csvChunks(table.rows(), table.emptyHeaders)) {
        digest.update(chunk);
        yield chunk;
      }
      checksums[table.name] = digest.digest("hex");
    })();
    yield { name: table.name, chunks };
  }

  if (modules.includes("animals")) {
    const animals = paginateRows((cursor, take) => prisma.animal.findMany({
      where: { userId, photoKey: { not: null } }, select: { id: true, photoKey: true }, ...{
        take, orderBy: { id: "asc" as const }, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      },
    }));
    for await (const animal of animals) {
      const key = String(animal.photoKey);
      const extension = key.split(".").pop() || "jpg";
      const archiveName = `animal-photos/${animal.id}.${extension}`;
      const stored = await openPrivateObjectStream(key, 5 * 1024 * 1024);
      const digest = createHash("sha256");
      const chunks = (async function* () {
        for await (const raw of stored.stream) {
          const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
          digest.update(chunk); yield chunk;
        }
        checksums[archiveName] = digest.digest("hex");
      })();
      yield { name: archiveName, chunks };
    }
  }
  if (modules.includes("reproduction")) {
    const eggs = paginateRows((cursor, take) => prisma.egg.findMany({
      where: { clutch: { is: { cycle: { is: { userId } } } }, photoKey: { not: null } },
      select: { id: true, photoKey: true }, ...{
        take, orderBy: { id: "asc" as const }, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      },
    }));
    for await (const egg of eggs) {
      const key = String(egg.photoKey);
      const extension = key.split(".").pop() || "jpg";
      const archiveName = `egg-photos/${egg.id}.${extension}`;
      const stored = await openPrivateObjectStream(key, 5 * 1024 * 1024);
      const digest = createHash("sha256");
      const chunks = (async function* () {
        for await (const raw of stored.stream) {
          const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
          digest.update(chunk); yield chunk;
        }
        checksums[archiveName] = digest.digest("hex");
      })();
      yield { name: archiveName, chunks };
    }
  }

  if (!includeDocuments || (!modules.includes("animals") && !modules.includes("reproduction") && !modules.includes("companion"))) {
    const manifest = {
      format: "vivarqo-account-backup", formatVersion: 3, createdAt: createdAt.toISOString(),
      accountId: userId, modules, includeDocuments: false, checksums,
    };
    yield { name: "manifest.json", chunks: singleBufferChunk(Buffer.from(JSON.stringify(manifest, null, 2) + "\n", "utf8")) };
    return;
  }
  const documents = paginateRows((cursor, take) => prisma.document.findMany({
    where: { userId, deletedAt: null },
    select: { id: true, originalFilename: true, storageKey: true },
    ...{
      take,
      orderBy: { id: "asc" as const },
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    },
  }));
  for await (const document of documents) {
    const fileName = basename(String(document.originalFilename)).replace(/[^A-Za-z0-9 ._()-]/g, "_").slice(0, 160) || "document";
    const stored = await openPrivateObjectStream(String(document.storageKey), 10 * 1024 * 1024);
    const archiveName = `documents/${document.id}_${fileName}`;
    const digest = createHash("sha256");
    const chunks = (async function* () {
      for await (const raw of stored.stream) {
        const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
        digest.update(chunk);
        yield chunk;
      }
      checksums[archiveName] = digest.digest("hex");
    })();
    yield { name: archiveName, chunks };
  }
  const manifest = {
    format: "vivarqo-account-backup", formatVersion: 3, createdAt: createdAt.toISOString(),
    accountId: userId, modules, includeDocuments: true, checksums,
  };
  yield { name: "manifest.json", chunks: singleBufferChunk(Buffer.from(JSON.stringify(manifest, null, 2) + "\n", "utf8")) };
}

/**
 * Runs outside the HTTP request after a PostgreSQL worker has acquired the job lease.
 */
export async function processQueuedExportJob(jobId: string, userId: string, leaseToken: string): Promise<void> {
  const job = await prisma.exportJob.findFirst({
    where: { id: jobId, userId, status: "processing", leaseToken },
    select: { id: true, userId: true, createdAt: true, includeDocuments: true, modules: true },
  });
  if (!job) return;

  let temporaryDirectory: string | undefined;
  let storageKey: string | undefined;
  try {
    temporaryDirectory = await mkdtemp(join(tmpdir(), "vivarqo-export-"));
    const archivePath = join(temporaryDirectory, "export.zip");
    await writeStreamingZip(archivePath, exportEntries(job.userId, job.includeDocuments, job.modules, job.createdAt));
    storageKey = await storePrivateObjectFromFile("exports", "zip", archivePath);
    await prisma.$transaction(async (tx) => {
      const completed = await tx.exportJob.updateMany({
        where: { id: job.id, userId: job.userId, status: "processing", leaseToken, expiresAt: { gt: new Date() } },
        data: { status: "completed", storageKey, processingStartedAt: null, leaseToken: null, lastErrorCode: null },
      });
      if (completed.count !== 1) throw new Error("Export processing lease was lost before commit");
      await tx.auditEvent.create({
        data: { userId: job.userId, action: "account.export_created", entityType: "export_job", entityId: job.id },
      });
    });
    storageKey = undefined;
  } catch (error) {
    if (storageKey) await deletePrivateObject(storageKey).catch(() => undefined);
    throw error;
  } finally {
    if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true }).catch(() => undefined);
  }
}

export function createExportRouter() {
  const router = Router();
  router.post("/", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = z.object({
      includeDocuments: z.boolean().optional().default(false),
      modules: z.array(z.enum(["animals", "feedings", "reproduction", "aquariums", "aviaries", "companion", "finance", "inventory"])).min(1).max(8).default(["animals", "feedings", "reproduction", "aquariums", "aviaries", "companion", "finance", "inventory"]),
    }).strict().safeParse(req.body ?? {});
    if (!input.success) throw new AppError(400, "VALIDATION_ERROR", "Request validation failed");

    const job = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`WITH lock_acquired AS MATERIALIZED (
        SELECT pg_advisory_xact_lock(hashtextextended(${"vivarqo:export-limit:" + auth.userId}, 0))
      )
      SELECT TRUE AS acquired FROM lock_acquired`;
      const activeJobs = await tx.exportJob.count({
        where: { userId: auth.userId, status: { in: ["pending", "processing"] }, expiresAt: { gt: new Date() } },
      });
      if (activeJobs >= 2) throw new AppError(429, "EXPORT_QUEUE_LIMIT", "At most two exports can be queued or running for one account");
      const createdAt = new Date();
      return tx.exportJob.create({
        data: {
          userId: auth.userId, status: "pending", includeDocuments: input.data.includeDocuments, modules: [...new Set(input.data.modules)],
          expiresAt: new Date(createdAt.getTime() + 24 * 60 * 60 * 1000),
        },
        select: { id: true, status: true, expiresAt: true, createdAt: true, includeDocuments: true, modules: true },
      });
    });
    res.status(202).json({
      export: job, ready: false,
      downloadPath: `/api/v1/exports/${job.id}/download`,
      includeDocuments: job.includeDocuments,
      modules: job.modules,
    });
  });

  router.get("/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = routeId(req.params.id);
    const job = await prisma.exportJob.findFirst({
      where: { id, userId: auth.userId },
      select: { id: true, status: true, expiresAt: true, createdAt: true, includeDocuments: true, modules: true, attempts: true, lastErrorCode: true },
    });
    if (!job) throw new AppError(404, "EXPORT_NOT_FOUND", "Export not found");
    res.status(200).json({ export: job, ready: job.status === "completed" && job.expiresAt > new Date() });
  });

  router.get("/:id/download", requireSession, async (req, res, next) => {
    const auth = res.locals.auth as AuthContext;
    const id = routeId(req.params.id);
    const job = await prisma.exportJob.findFirst({ where: { id, userId: auth.userId } });
    if (!job) throw new AppError(404, "EXPORT_NOT_FOUND", "Export not found");
    if (job.expiresAt <= new Date() || job.status === "expired") {
      throw new AppError(410, "EXPORT_EXPIRED", "The export is not available or has expired");
    }
    if (job.status === "failed") throw new AppError(409, "EXPORT_FAILED", "The export could not be generated; request a new export");
    if (job.status !== "completed" || !job.storageKey) throw new AppError(409, "EXPORT_NOT_READY", "The export is still being generated");

    const stored = await openPrivateObjectStream(job.storageKey, env.EXPORT_MAX_ARCHIVE_BYTES);
    res.setHeader("Content-Type", "application/zip");
    if (stored.sizeBytes !== null) res.setHeader("Content-Length", stored.sizeBytes);
    res.setHeader("Content-Disposition", `attachment; filename="vivarqo-export-${job.id}.zip"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200);

    stored.stream.on("error", (error: Error) => {
      if (res.headersSent) res.destroy(error);
      else next(error);
    });
    res.on("close", () => {
      if (!res.writableEnded) stored.stream.destroy();
    });
    stored.stream.pipe(res);
  });

  return router;
}
