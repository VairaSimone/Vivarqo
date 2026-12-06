import { createHash } from "node:crypto";
import { Router, raw } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { AppError } from "../../errors/app-error.js";
import { prisma } from "../../db/prisma.js";
import { persistentRateLimit } from "../../middleware/persistent-rate-limit.js";
import { requireSession, type AuthContext } from "../auth/session.js";
import { deletePrivateObject, storePrivateObject, validatePrivateFile } from "./private-storage.js";
import { assertDocumentCapacity } from "./billing-entitlements.js";

const MAX_ENTRIES = 20_000;
const MAX_ROWS = 100_000;
const MAX_ENTRY_BYTES = env.EXPORT_MAX_ARCHIVE_BYTES;
const FULL_MODULES_V2 = ["animals", "feedings", "reproduction", "finance", "inventory"];
const FULL_MODULES_V3 = ["animals", "feedings", "reproduction", "aquariums", "aviaries", "companion", "finance", "inventory"];

type ArchiveEntry = { name: string; bytes: Buffer };
type CsvRow = Record<string, string>;

function fail(code: string, message: string, status = 400): never {
  throw new AppError(status, code, message);
}

const CRC32_TABLE = new Uint32Array(256);
for (let value = 0; value < 256; value += 1) {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  CRC32_TABLE[value] = crc >>> 0;
}

function crc32(bytes: Buffer): number {
  let crc = 0xffff_ffff;
  for (const byte of bytes) crc = CRC32_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffff_ffff) >>> 0;
}

function safeArchiveName(name: string): boolean {
  const parts = name.replace(/\\/g, "/").split("/");
  return Boolean(name) && !name.startsWith("/") && !name.includes("\0") &&
    !parts.some((part) => !part || part === "." || part === "..");
}

/** Reads the uncompressed ZIP64 format emitted by Vivarqo's streaming ZIP writer. */
function readBackupZip(archive: Buffer): ArchiveEntry[] {
  if (archive.length < 98 || archive.length > env.EXPORT_MAX_ARCHIVE_BYTES) fail("BACKUP_SIZE_INVALID", "Backup archive size is invalid", 413);
  const classicEocd = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (classicEocd < 20) fail("BACKUP_ZIP_INVALID", "ZIP end record is missing");
  const locatorOffset = classicEocd - 20;
  if (archive.readUInt32LE(locatorOffset) !== 0x07064b50) fail("BACKUP_ZIP_UNSUPPORTED", "Only Vivarqo ZIP64 backups are supported");
  const zip64OffsetBig = archive.readBigUInt64LE(locatorOffset + 8);
  if (zip64OffsetBig > BigInt(Number.MAX_SAFE_INTEGER)) fail("BACKUP_ZIP_INVALID", "ZIP directory offset is invalid");
  const zip64Offset = Number(zip64OffsetBig);
  if (archive.readUInt32LE(zip64Offset) !== 0x06064b50) fail("BACKUP_ZIP_INVALID", "ZIP64 directory record is invalid");
  const countBig = archive.readBigUInt64LE(zip64Offset + 32);
  const centralSizeBig = archive.readBigUInt64LE(zip64Offset + 40);
  const centralOffsetBig = archive.readBigUInt64LE(zip64Offset + 48);
  if (countBig > BigInt(MAX_ENTRIES) || centralSizeBig > BigInt(archive.length) || centralOffsetBig > BigInt(archive.length)) {
    fail("BACKUP_ZIP_LIMIT", "Backup contains too many files or invalid directory offsets", 413);
  }
  const count = Number(countBig), centralSize = Number(centralSizeBig), centralOffset = Number(centralOffsetBig);
  if (centralOffset + centralSize !== zip64Offset || centralOffset + centralSize > archive.length) fail("BACKUP_ZIP_INVALID", "ZIP directory exceeds archive bounds");
  const entries: ArchiveEntry[] = [];
  const names = new Set<string>();
  let offset = centralOffset;
  let totalUncompressed = 0;
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > centralOffset + centralSize || archive.readUInt32LE(offset) !== 0x02014b50) {
      fail("BACKUP_ZIP_INVALID", "ZIP central directory entry is invalid");
    }
    const flags = archive.readUInt16LE(offset + 8);
    const method = archive.readUInt16LE(offset + 10);
    const crc = archive.readUInt32LE(offset + 16);
    const nameLength = archive.readUInt16LE(offset + 28);
    const extraLength = archive.readUInt16LE(offset + 30);
    const commentLength = archive.readUInt16LE(offset + 32);
    const nameStart = offset + 46;
    const extraStart = nameStart + nameLength;
    const nextOffset = extraStart + extraLength + commentLength;
    if (nextOffset > centralOffset + centralSize || (flags & 0x0001) !== 0 || (flags & ~0x0808) !== 0 || method !== 0) {
      fail("BACKUP_ZIP_UNSUPPORTED", "Backup uses unsupported ZIP features");
    }
    const name = archive.subarray(nameStart, nameStart + nameLength).toString("utf8");
    if (!safeArchiveName(name) || names.has(name)) fail("BACKUP_ZIP_INVALID", "Backup contains an unsafe or duplicate file path");
    names.add(name);
    const extra = archive.subarray(extraStart, extraStart + extraLength);
    let compressedSize = archive.readUInt32LE(offset + 20);
    let uncompressedSize = archive.readUInt32LE(offset + 24);
    let localOffset = archive.readUInt32LE(offset + 42);
    if (compressedSize === 0xffff_ffff || uncompressedSize === 0xffff_ffff || localOffset === 0xffff_ffff) {
      let cursor = 0, found = false;
      while (cursor + 4 <= extra.length) {
        const id = extra.readUInt16LE(cursor), length = extra.readUInt16LE(cursor + 2);
        const start = cursor + 4;
        if (start + length > extra.length) fail("BACKUP_ZIP_INVALID", "ZIP64 extra field is invalid");
        if (id === 0x0001) {
          let p = start;
          if (uncompressedSize === 0xffff_ffff) { uncompressedSize = Number(extra.readBigUInt64LE(p)); p += 8; }
          if (compressedSize === 0xffff_ffff) { compressedSize = Number(extra.readBigUInt64LE(p)); p += 8; }
          if (localOffset === 0xffff_ffff) localOffset = Number(extra.readBigUInt64LE(p));
          found = true; break;
        }
        cursor = start + length;
      }
      if (!found) fail("BACKUP_ZIP_INVALID", "ZIP64 size information is missing");
    }
    if (!Number.isSafeInteger(uncompressedSize) || !Number.isSafeInteger(compressedSize) || !Number.isSafeInteger(localOffset) ||
        uncompressedSize !== compressedSize || uncompressedSize > MAX_ENTRY_BYTES || localOffset >= centralOffset) {
      fail("BACKUP_ENTRY_LIMIT", "Backup entry is too large or compressed unexpectedly", 413);
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > env.EXPORT_MAX_ARCHIVE_BYTES) fail("BACKUP_SIZE_INVALID", "Backup expands beyond the configured size limit", 413);
    if (localOffset + 30 > archive.length || archive.readUInt32LE(localOffset) !== 0x04034b50) fail("BACKUP_ZIP_INVALID", "ZIP local header is invalid");
    const localFlags = archive.readUInt16LE(localOffset + 6);
    const localMethod = archive.readUInt16LE(localOffset + 8);
    const localNameLength = archive.readUInt16LE(localOffset + 26);
    const localExtraLength = archive.readUInt16LE(localOffset + 28);
    const localName = archive.subarray(localOffset + 30, localOffset + 30 + localNameLength).toString("utf8");
    if (localFlags !== flags || localMethod !== method || localName !== name) fail("BACKUP_ZIP_INVALID", "ZIP local and central headers do not match");
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > centralOffset) fail("BACKUP_ZIP_INVALID", "ZIP entry overlaps the central directory");
    const bytes = archive.subarray(dataStart, dataEnd);
    if (crc32(bytes) !== crc) fail("BACKUP_CHECKSUM_MISMATCH", "A ZIP entry failed its CRC check");
    entries.push({ name, bytes });
    offset = nextOffset;
  }
  return entries;
}

function parseCsv(bytes: Buffer): CsvRow[] {
  let source = bytes.toString("utf8").replace(/^\uFEFF/, "");
  if (source.includes("\0")) fail("BACKUP_CSV_INVALID", "CSV contains invalid null characters");
  const matrix: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]!;
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell.length === 0) quoted = true;
    else if (char === ",") { row.push(cell); cell = ""; }
    else if (char === "\n") { row.push(cell.replace(/\r$/, "")); matrix.push(row); row = []; cell = ""; }
    else cell += char;
  }
  if (quoted) fail("BACKUP_CSV_INVALID", "CSV contains an unterminated quoted field");
  if (cell.length || row.length) { row.push(cell.replace(/\r$/, "")); matrix.push(row); }
  while (matrix.length && matrix[matrix.length - 1]!.every((value) => value === "")) matrix.pop();
  if (!matrix.length) return [];
  const headers = matrix[0]!;
  if (!headers.length || headers.some((header) => !header) || new Set(headers).size !== headers.length) {
    fail("BACKUP_CSV_INVALID", "CSV headers are missing or duplicated");
  }
  return matrix.slice(1).map((values) => {
    if (values.length !== headers.length) fail("BACKUP_CSV_INVALID", "CSV row has a different number of columns than its header");
    return Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""]));
  });
}

function sha256(bytes: Buffer): string { return createHash("sha256").update(bytes).digest("hex"); }
function snakeCase(value: string): string { return value.replace(/[A-Z]/g, (letter) => "_" + letter.toLowerCase()); }

type TableSpec = { file: string; table: string; user?: boolean; deferred?: readonly string[]; formatVersion?: 3 };

const TABLES: readonly TableSpec[] = [
  { file: "animal_locations.csv", table: "animal_locations", deferred: ["parentId"], user: true },
  { file: "incubators.csv", table: "incubators", user: true },
  { file: "genetic_genes.csv", table: "genetic_genes", user: true },
  { file: "species_templates.csv", table: "species_templates", user: true, formatVersion: 3 },
  { file: "custom_field_definitions.csv", table: "custom_field_definitions", user: true, formatVersion: 3 },
  { file: "animal_tags.csv", table: "animal_tags", user: true, formatVersion: 3 },
  { file: "animals.csv", table: "animals", deferred: ["motherAnimalId", "fatherAnimalId", "originClutchId", "originOffspringBatchId"], user: true },
  { file: "animal_location_moves.csv", table: "animal_location_moves", user: true },
  { file: "animal_transfers.csv", table: "animal_transfers", user: true },
  { file: "saved_animal_filters.csv", table: "saved_animal_filters", user: true },
  { file: "user_preferences.csv", table: "user_preferences", user: true },
  { file: "feeding_sessions.csv", table: "feeding_sessions", user: true },
  { file: "reproduction_cycles.csv", table: "reproduction_cycles", user: true },
  { file: "inventory_suppliers.csv", table: "inventory_suppliers", user: true },
  { file: "inventory_items.csv", table: "inventory_items", user: true },
  { file: "reminder_rules.csv", table: "reminder_rules", user: true },
  { file: "weights.csv", table: "weight_measurements" },
  { file: "sheds.csv", table: "shed_records" },
  { file: "animal_notes.csv", table: "animal_notes" },
  { file: "health_records.csv", table: "health_records" },
  { file: "hatchling_care.csv", table: "hatchling_care" },
  { file: "genetic_loci.csv", table: "genetic_loci" },
  { file: "genetic_alleles.csv", table: "genetic_alleles" },
  { file: "reproductive_events.csv", table: "reproductive_events" },
  { file: "clutches.csv", table: "clutches" },
  { file: "clutch_history.csv", table: "clutch_history" },
  { file: "eggs.csv", table: "eggs" },
  { file: "egg_history.csv", table: "egg_history" },
  { file: "egg_measurements.csv", table: "egg_measurements" },
  { file: "egg_incubator_transfers.csv", table: "egg_incubator_transfers" },
  { file: "incubation_logs.csv", table: "incubation_logs" },
  { file: "incubator_maintenance.csv", table: "incubator_maintenance" },
  { file: "offspring_batches.csv", table: "offspring_batches" },
  { file: "inventory_lots.csv", table: "inventory_lots" },
  { file: "stock_movements.csv", table: "stock_movements" },
  { file: "documents.csv", table: "documents", user: true },
  { file: "finance_recurrences.csv", table: "finance_recurrences", user: true },
  { file: "finance_budgets.csv", table: "finance_budgets", user: true },
  { file: "finance_entries.csv", table: "finance_entries", user: true },
  { file: "feeding_entries.csv", table: "feeding_entries" },
  { file: "tasks.csv", table: "tasks", user: true, deferred: ["companionCareRecordId"] },
  { file: "notifications.csv", table: "notifications", user: true },
  { file: "animal_genetic_traits.csv", table: "animal_genetic_traits" },
  { file: "animal_genetic_trait_history.csv", table: "animal_genetic_trait_history" },
  { file: "public_shares.csv", table: "public_shares", user: true },
  { file: "notification_preferences.csv", table: "notification_preferences", user: true },
  { file: "animal_custom_field_values.csv", table: "animal_custom_field_values", user: true, formatVersion: 3 },
  { file: "animal_tag_assignments.csv", table: "animal_tag_assignments", user: true, formatVersion: 3 },
  { file: "animal_identifiers.csv", table: "animal_identifiers", user: true, formatVersion: 3 },
  { file: "animal_measurements.csv", table: "animal_measurements", user: false, formatVersion: 3 },
  { file: "species_breeding_profiles.csv", table: "species_breeding_profiles", user: true, formatVersion: 3 },
  { file: "reptile_fasting_periods.csv", table: "reptile_fasting_periods", user: false, formatVersion: 3 },
  { file: "reptile_brumation_periods.csv", table: "reptile_brumation_periods", user: false, formatVersion: 3 },
  { file: "aquariums.csv", table: "aquariums", user: true, formatVersion: 3 },
  { file: "aquarium_parameter_ranges.csv", table: "aquarium_parameter_ranges", user: false, formatVersion: 3 },
  { file: "aquarium_water_readings.csv", table: "aquarium_water_readings", user: false, formatVersion: 3 },
  { file: "aquarium_water_changes.csv", table: "aquarium_water_changes", user: false, formatVersion: 3 },
  { file: "aquarium_filter_maintenances.csv", table: "aquarium_filter_maintenances", user: false, formatVersion: 3 },
  { file: "aquarium_product_dosages.csv", table: "aquarium_product_dosages", user: false, formatVersion: 3 },
  { file: "aquarium_populations.csv", table: "aquarium_populations", user: false, formatVersion: 3 },
  { file: "aquarium_population_individuals.csv", table: "aquarium_population_individuals", user: false, formatVersion: 3 },
  { file: "aquarium_population_movements.csv", table: "aquarium_population_movements", user: false, formatVersion: 3 },
  { file: "aquarium_quarantines.csv", table: "aquarium_quarantines", user: false, formatVersion: 3 },
  { file: "aquarium_treatments.csv", table: "aquarium_treatments", user: false, formatVersion: 3 },
  { file: "aquarium_reproductions.csv", table: "aquarium_reproductions", user: false, formatVersion: 3 },
  { file: "aquarium_feeding_records.csv", table: "aquarium_feeding_records", user: false, formatVersion: 3 },
  { file: "aquarium_fry_batches.csv", table: "aquarium_fry_batches", user: false, formatVersion: 3 },
  { file: "aquarium_fry_observations.csv", table: "aquarium_fry_observations", user: false, formatVersion: 3 },
  { file: "aquarium_fry_losses.csv", table: "aquarium_fry_losses", user: false, formatVersion: 3 },
  { file: "aquarium_fry_individuals.csv", table: "aquarium_fry_individuals", user: false, formatVersion: 3 },
  { file: "aquarium_compatibility_rules.csv", table: "aquarium_compatibility_rules", user: true, formatVersion: 3 },
  { file: "aviaries.csv", table: "aviaries", user: true, formatVersion: 3 },
  { file: "aviary_birds.csv", table: "aviary_birds", user: false, formatVersion: 3 },
  { file: "aviary_movements.csv", table: "aviary_movements", user: false, formatVersion: 3 },
  { file: "aviary_notes.csv", table: "aviary_notes", user: false, formatVersion: 3 },
  { file: "aviary_maintenance.csv", table: "aviary_maintenance", user: false, formatVersion: 3 },
  { file: "bird_profiles.csv", table: "bird_profiles", user: true, formatVersion: 3 },
  { file: "bird_breeding_pairs.csv", table: "bird_breeding_pairs", user: true, formatVersion: 3 },
  { file: "companion_reproductions.csv", table: "companion_reproductions", user: true, formatVersion: 3 },
  { file: "companion_litters.csv", table: "companion_litters", user: true, formatVersion: 3 },
  { file: "companion_litter_puppies.csv", table: "companion_litter_puppies", user: false, formatVersion: 3 },
  { file: "companion_puppy_weights.csv", table: "companion_puppy_weights", user: false, formatVersion: 3 },
  { file: "companion_puppy_events.csv", table: "companion_puppy_events", user: false, formatVersion: 3 },
  { file: "companion_care_logs.csv", table: "companion_care_logs", user: true, formatVersion: 3 },
  { file: "companion_policies.csv", table: "companion_policies", user: true, formatVersion: 3 },
  { file: "companion_care_records.csv", table: "companion_care_records", user: true, formatVersion: 3 },
];
type ColumnInfo = { column_name: string; data_type: string; udt_name: string };

function ownershipQuery(table: string, joins: string, ownerExpression = "owner.user_id"): string {
  return `SELECT child.id::text AS id, ${ownerExpression}::text AS "userId"
    FROM "${table}" child ${joins}
    WHERE child.id = ANY($1::uuid[])`;
}

// Tables without user_id inherit ownership from their parent record. This
// allow-list prevents a backup from overwriting rows belonging to another user.
const ownershipQueries: Record<string, string> = {
  weight_measurements: ownershipQuery("weight_measurements", "JOIN animals owner ON owner.id = child.animal_id"),
  shed_records: ownershipQuery("shed_records", "JOIN animals owner ON owner.id = child.animal_id"),
  animal_notes: ownershipQuery("animal_notes", "JOIN animals owner ON owner.id = child.animal_id"),
  health_records: ownershipQuery("health_records", "JOIN animals owner ON owner.id = child.animal_id"),
  hatchling_care: ownershipQuery("hatchling_care", "JOIN animals owner ON owner.id = child.animal_id"),
  genetic_loci: ownershipQuery("genetic_loci", "JOIN genetic_genes owner ON owner.id = child.gene_id"),
  genetic_alleles: ownershipQuery("genetic_alleles", "JOIN genetic_loci locus ON locus.id = child.locus_id JOIN genetic_genes owner ON owner.id = locus.gene_id"),
  reproductive_events: ownershipQuery("reproductive_events", "JOIN reproduction_cycles owner ON owner.id = child.cycle_id"),
  clutches: ownershipQuery("clutches", "JOIN reproduction_cycles owner ON owner.id = child.cycle_id"),
  clutch_history: ownershipQuery("clutch_history", "JOIN clutches clutch ON clutch.id = child.clutch_id JOIN reproduction_cycles owner ON owner.id = clutch.cycle_id"),
  eggs: ownershipQuery("eggs", "JOIN clutches clutch ON clutch.id = child.clutch_id JOIN reproduction_cycles owner ON owner.id = clutch.cycle_id"),
  egg_history: ownershipQuery("egg_history", "JOIN eggs egg ON egg.id = child.egg_id JOIN clutches clutch ON clutch.id = egg.clutch_id JOIN reproduction_cycles owner ON owner.id = clutch.cycle_id"),
  egg_measurements: ownershipQuery("egg_measurements", "JOIN eggs egg ON egg.id = child.egg_id JOIN clutches clutch ON clutch.id = egg.clutch_id JOIN reproduction_cycles owner ON owner.id = clutch.cycle_id"),
  egg_incubator_transfers: ownershipQuery("egg_incubator_transfers", "JOIN eggs egg ON egg.id = child.egg_id JOIN clutches clutch ON clutch.id = egg.clutch_id JOIN reproduction_cycles owner ON owner.id = clutch.cycle_id"),
  incubation_logs: ownershipQuery("incubation_logs", "JOIN clutches clutch ON clutch.id = child.clutch_id JOIN reproduction_cycles owner ON owner.id = clutch.cycle_id"),
  incubator_maintenance: ownershipQuery("incubator_maintenance", "JOIN incubators owner ON owner.id = child.incubator_id"),
  offspring_batches: ownershipQuery("offspring_batches", "JOIN reproduction_cycles owner ON owner.id = child.cycle_id"),
  inventory_lots: ownershipQuery("inventory_lots", "JOIN inventory_items owner ON owner.id = child.item_id"),
  stock_movements: ownershipQuery("stock_movements", "JOIN inventory_items owner ON owner.id = child.item_id"),
  feeding_entries: ownershipQuery("feeding_entries", "JOIN feeding_sessions owner ON owner.id = child.session_id"),
  animal_genetic_traits: ownershipQuery("animal_genetic_traits", "JOIN animals owner ON owner.id = child.animal_id"),
  animal_genetic_trait_history: ownershipQuery("animal_genetic_trait_history", "JOIN animals owner ON owner.id = child.animal_id"),
  animal_measurements: ownershipQuery("animal_measurements", "JOIN animals owner ON owner.id = child.animal_id"),
  reptile_fasting_periods: ownershipQuery("reptile_fasting_periods", "JOIN animals owner ON owner.id = child.animal_id"),
  reptile_brumation_periods: ownershipQuery("reptile_brumation_periods", "JOIN animals owner ON owner.id = child.animal_id"),
  aquarium_parameter_ranges: ownershipQuery("aquarium_parameter_ranges", "JOIN aquariums owner ON owner.id = child.aquarium_id"),
  aquarium_water_readings: ownershipQuery("aquarium_water_readings", "JOIN aquariums owner ON owner.id = child.aquarium_id"),
  aquarium_water_changes: ownershipQuery("aquarium_water_changes", "JOIN aquariums owner ON owner.id = child.aquarium_id"),
  aquarium_filter_maintenances: ownershipQuery("aquarium_filter_maintenances", "JOIN aquariums owner ON owner.id = child.aquarium_id"),
  aquarium_product_dosages: ownershipQuery("aquarium_product_dosages", "JOIN aquariums owner ON owner.id = child.aquarium_id"),
  aquarium_populations: ownershipQuery("aquarium_populations", "JOIN aquariums owner ON owner.id = child.aquarium_id"),
  aquarium_population_individuals: ownershipQuery("aquarium_population_individuals", "JOIN aquarium_populations population ON population.id = child.population_id JOIN aquariums owner ON owner.id = population.aquarium_id"),
  aquarium_population_movements: ownershipQuery("aquarium_population_movements", "LEFT JOIN aquariums source ON source.id = child.from_aquarium_id LEFT JOIN aquariums destination ON destination.id = child.to_aquarium_id", "COALESCE(source.user_id, destination.user_id)"),
  aquarium_quarantines: ownershipQuery("aquarium_quarantines", "JOIN aquariums owner ON owner.id = child.aquarium_id"),
  aquarium_treatments: ownershipQuery("aquarium_treatments", "JOIN aquariums owner ON owner.id = child.aquarium_id"),
  aquarium_reproductions: ownershipQuery("aquarium_reproductions", "JOIN aquariums owner ON owner.id = child.aquarium_id"),
  aquarium_feeding_records: ownershipQuery("aquarium_feeding_records", "JOIN aquariums owner ON owner.id = child.aquarium_id"),
  aquarium_fry_batches: ownershipQuery("aquarium_fry_batches", "JOIN aquariums owner ON owner.id = child.aquarium_id"),
  aquarium_fry_observations: ownershipQuery("aquarium_fry_observations", "JOIN aquarium_fry_batches batch ON batch.id = child.batch_id JOIN aquariums owner ON owner.id = batch.aquarium_id"),
  aquarium_fry_losses: ownershipQuery("aquarium_fry_losses", "JOIN aquarium_fry_batches batch ON batch.id = child.batch_id JOIN aquariums owner ON owner.id = batch.aquarium_id"),
  aquarium_fry_individuals: ownershipQuery("aquarium_fry_individuals", "JOIN aquarium_fry_batches batch ON batch.id = child.batch_id JOIN aquariums owner ON owner.id = batch.aquarium_id"),
  aviary_birds: ownershipQuery("aviary_birds", "JOIN aviaries owner ON owner.id = child.aviary_id"),
  aviary_movements: ownershipQuery("aviary_movements", "JOIN animals owner ON owner.id = child.animal_id"),
  aviary_notes: ownershipQuery("aviary_notes", "JOIN aviaries owner ON owner.id = child.aviary_id"),
  aviary_maintenance: ownershipQuery("aviary_maintenance", "JOIN aviaries owner ON owner.id = child.aviary_id"),
  companion_litter_puppies: ownershipQuery("companion_litter_puppies", "JOIN companion_litters litter ON litter.id = child.litter_id JOIN companion_reproductions owner ON owner.id = litter.reproduction_id"),
  companion_puppy_weights: ownershipQuery("companion_puppy_weights", "JOIN companion_litter_puppies puppy ON puppy.id = child.puppy_id JOIN companion_litters litter ON litter.id = puppy.litter_id JOIN companion_reproductions owner ON owner.id = litter.reproduction_id"),
  companion_puppy_events: ownershipQuery("companion_puppy_events", "JOIN companion_litter_puppies puppy ON puppy.id = child.puppy_id JOIN companion_litters litter ON litter.id = puppy.litter_id JOIN companion_reproductions owner ON owner.id = litter.reproduction_id"),
};

function ownershipQueryFor(spec: TableSpec): string {
  if (spec.user) {
    return `SELECT id::text AS id, user_id::text AS "userId" FROM "${spec.table}" WHERE id = ANY($1::uuid[])`;
  }
  const query = ownershipQueries[spec.table];
  if (!query) fail("BACKUP_OWNERSHIP_UNSUPPORTED", "This backup table has no tenant ownership rule");
  return query;
}


function normalizeCell(value: string, column: ColumnInfo): unknown {
  if (value === "") return null;
  if (column.data_type === "date") return value.slice(0, 10);
  if (column.data_type === "timestamp without time zone") return new Date(value).toISOString().replace("Z", "");
  if (column.data_type === "time without time zone" || column.data_type === "time with time zone") {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) fail("BACKUP_VALUE_INVALID", "Backup contains an invalid time value");
    return parsed.toISOString().slice(11, 23);
  }
  if (column.data_type === "boolean") {
    if (value === "true" || value === "t" || value === "1") return true;
    if (value === "false" || value === "f" || value === "0") return false;
    fail("BACKUP_VALUE_INVALID", "Backup contains an invalid boolean value");
  }
  if (column.data_type === "json" || column.data_type === "jsonb") {
    try { return JSON.stringify(JSON.parse(value)); }
    catch { fail("BACKUP_VALUE_INVALID", "Backup contains invalid JSON data"); }
  }
  if (column.data_type === "ARRAY") {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (!Array.isArray(parsed)) fail("BACKUP_VALUE_INVALID", "Backup contains an invalid array value");
      return "{" + parsed.map((entry) => String(entry).replace(/[{},"]/g, "")).join(",") + "}";
    } catch { fail("BACKUP_VALUE_INVALID", "Backup contains invalid array data"); }
  }
  return value;
}

async function insertRows(
  tx: Pick<typeof prisma, "$executeRawUnsafe">,
  spec: TableSpec,
  rows: CsvRow[],
  ownerId: string,
  sourceOwnerId: string,
  columnsByTable: Map<string, ColumnInfo[]>,
  documentKeys: Map<string, string>,
  attachmentSizes: Map<string, bigint>,
): Promise<number> {
  const columns = columnsByTable.get(spec.table) ?? [];
  const columnByName = new Map(columns.map((column) => [column.column_name, column] as const));
  const isPhotoTable = spec.table === "animals" || spec.table === "eggs";
  const batch: unknown[][] = [];
  let insertColumns: string[] | undefined;
  let count = 0;

  const flush = async () => {
    if (!batch.length || !insertColumns) return;
    const width = insertColumns.length;
    const values = batch.flat();
    const tuples = batch.map((_, rowIndex) => {
      const placeholders = insertColumns!.map((_, columnIndex) => "$" + (rowIndex * width + columnIndex + 1));
      return "(" + placeholders.join(", ") + ")";
    });
    const updateColumns = insertColumns.filter((name) => name !== "id" && name !== "user_id");
    const onConflict = updateColumns.length
      ? ` ON CONFLICT ("id") DO UPDATE SET ${updateColumns.map((name) => `"${name}" = EXCLUDED."${name}"`).join(", ")}`
      : ` ON CONFLICT ("id") DO NOTHING`;
    const sql = `INSERT INTO "${spec.table}" (${insertColumns.map((name) => `"${name}"`).join(", ")}) VALUES ${tuples.join(", ")}${onConflict}`;
    await tx.$executeRawUnsafe(sql, ...values as never[]);
    count += batch.length;
    batch.length = 0;
  };

  for (const row of rows) {
    const id = row.id;
    if (!id || !z.string().uuid().safeParse(id).success) fail("BACKUP_ROW_ID_INVALID", "Backup contains a row with an invalid ID");
    if (spec.user && row.userId !== sourceOwnerId) fail("BACKUP_OWNER_MISMATCH", "A backup row belongs to a different source account");
    const names: string[] = [];
    const values: unknown[] = [];
    for (const [field, rawValue] of Object.entries(row)) {
      if (field === "archivePath" || field === "photoArchivePath" || (spec.deferred ?? []).includes(field) ||
          (isPhotoTable && field === "photoSizeBytes")) continue;
      if ((field === "speciesTemplateId" && !columnsByTable.has("species_templates")) ||
          (field === "companionCareRecordId" && !columnsByTable.has("companion_care_records"))) continue;
      if (field === "changedBy" && rawValue !== sourceOwnerId) {
        fail("BACKUP_OWNER_MISMATCH", "Genetic history references a user outside the source account");
      }
      if (field === "photoKey") {
        if (rawValue) fail("BACKUP_ATTACHMENT_MISSING", "Backup references a photo without an archived photo file");
        continue;
      }
      const columnName = snakeCase(field);
      const column = columnByName.get(columnName);
      if (!column) fail("BACKUP_SCHEMA_MISMATCH", "Backup contains a field that is not supported by this database schema");
      names.push(columnName);
      if (field === "userId" || field === "changedBy") values.push(ownerId);
      else if (field === "assignedToUserId" || ((spec.table === "animals" || spec.table === "species_templates") && field === "speciesId")) values.push(null);
      else values.push(normalizeCell(rawValue, column));
    }
    if (isPhotoTable) {
      const photoPath = row.photoArchivePath;
      const key = photoPath ? documentKeys.get(photoPath) : null;
      if (photoPath && !key) fail("BACKUP_ATTACHMENT_MISSING", "A referenced animal or egg photo is missing from the backup");
      if (!columnByName.has("photo_key")) fail("BACKUP_SCHEMA_MISMATCH", "Photo storage column is missing from the database schema");
      names.push("photo_key");
      values.push(key);
      if (!columnByName.has("photo_size_bytes")) fail("BACKUP_SCHEMA_MISMATCH", "Photo size column is missing from the database schema");
      names.push("photo_size_bytes");
      const photoSizeBytes = photoPath ? attachmentSizes.get(photoPath) : null;
      if (photoPath && photoSizeBytes === undefined) fail("BACKUP_ATTACHMENT_MISSING", "A referenced photo has no archived size");
      values.push(photoSizeBytes ?? null);
    }
    if (!names.includes("id")) fail("BACKUP_ROW_ID_INVALID", "Backup row is missing its ID");
    if (spec.user && !names.includes("user_id")) {
      names.push("user_id");
      values.push(ownerId);
    }
    if (!insertColumns) insertColumns = names;
    else if (names.length !== insertColumns.length || names.some((name, index) => name !== insertColumns![index])) {
      fail("BACKUP_CSV_INVALID", "Rows in a backup table do not share the same column layout");
    }
    batch.push(values);
    if (batch.length >= 200) await flush();
  }
  await flush();
  return count;
}

export function createBackupRestoreRouter() {
  const router = Router();
  const upload = raw({ type: ["application/zip", "application/x-zip-compressed", "application/octet-stream"], limit: env.EXPORT_MAX_ARCHIVE_BYTES });
  router.post("/restore", requireSession, persistentRateLimit(2, "backup-restore"), upload, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) fail("BACKUP_REQUIRED", "Upload a Vivarqo backup ZIP");
    const archive = readBackupZip(req.body);
    const byName = new Map(archive.map((entry) => [entry.name, entry.bytes] as const));
    const manifestBytes = byName.get("manifest.json");
    if (!manifestBytes) fail("BACKUP_MANIFEST_MISSING", "Backup manifest is missing");
    let manifest: { format?: unknown; formatVersion?: unknown; accountId?: unknown; modules?: unknown; checksums?: unknown; includeDocuments?: unknown };
    try { manifest = JSON.parse(manifestBytes.toString("utf8")) as typeof manifest; }
    catch { return fail("BACKUP_MANIFEST_INVALID", "Backup manifest is not valid JSON"); }
    const formatVersion = manifest.formatVersion === 2 || manifest.formatVersion === 3 ? manifest.formatVersion : null;
    const tableSpecs = formatVersion === 2
      ? TABLES.filter((spec) => spec.formatVersion !== 3)
      : TABLES;
    const requiredModules = formatVersion === 2 ? FULL_MODULES_V2 : FULL_MODULES_V3;
    if (manifest.format !== "vivarqo-account-backup" || !formatVersion ||
        typeof manifest.accountId !== "string" || !z.string().uuid().safeParse(manifest.accountId).success ||
        !Array.isArray(manifest.modules) || !requiredModules.every((module) => (manifest.modules as unknown[]).includes(module)) || manifest.includeDocuments !== true ||
        typeof manifest.checksums !== "object" || manifest.checksums === null || Array.isArray(manifest.checksums)) {
      fail("BACKUP_FORMAT_UNSUPPORTED", "Only complete supported Vivarqo account backups can be restored");
    }
    const checksums = manifest.checksums as Record<string, unknown>;
    const allowedFiles = new Set(["README.txt", "manifest.json", "account.csv", "subscriptions.csv", ...tableSpecs.map((spec) => spec.file)]);
    for (const entry of archive) {
      if (!allowedFiles.has(entry.name) && !entry.name.startsWith("documents/") &&
          !entry.name.startsWith("animal-photos/") && !entry.name.startsWith("egg-photos/")) {
        fail("BACKUP_ENTRY_UNSUPPORTED", "Backup contains an unexpected archive entry");
      }
    }
    for (const requiredFile of ["account.csv", "subscriptions.csv"]) {
      if (!byName.has(requiredFile) || typeof checksums[requiredFile] !== "string") {
        fail("BACKUP_FILE_MISSING", "Backup account metadata is incomplete");
      }
    }
    for (const spec of tableSpecs) {
      if (typeof checksums[spec.file] !== "string") fail("BACKUP_CHECKSUM_MISSING", "Backup is missing a required file checksum");
    }
    for (const entry of archive) {
      if (entry.name !== "manifest.json" && entry.name !== "README.txt" && typeof checksums[entry.name] !== "string") {
        fail("BACKUP_CHECKSUM_MISSING", "Backup contains a file without a SHA-256 checksum");
      }
    }
    for (const [name, expected] of Object.entries(checksums)) {
      const bytes = byName.get(name);
      if (!bytes || typeof expected !== "string" || sha256(bytes) !== expected) fail("BACKUP_CHECKSUM_MISMATCH", "Backup file is missing or its SHA-256 checksum is invalid");
    }
    const sourceAccount = byName.get("account.csv");
    if (!sourceAccount || parseCsv(sourceAccount).length !== 1 || parseCsv(sourceAccount)[0]!.id !== manifest.accountId) {
      fail("BACKUP_OWNER_MISMATCH", "Backup account metadata does not match its manifest");
    }
    const parsedTables = new Map<string, CsvRow[]>();
    let totalRows = 0;
    for (const spec of tableSpecs) {
      const bytes = byName.get(spec.file);
      if (!bytes) fail("BACKUP_FILE_MISSING", `Backup is missing ${spec.file}`);
      const rows = parseCsv(bytes);
      const ids = rows.map((row) => row.id);
      if (ids.some((id) => !id) || new Set(ids).size !== ids.length) {
        fail("BACKUP_ROW_ID_INVALID", "A backup CSV contains missing or duplicate record IDs");
      }
      totalRows += rows.length;
      if (totalRows > MAX_ROWS) fail("BACKUP_ROW_LIMIT", "Backup contains too many records", 413);
      parsedTables.set(spec.table, rows);
    }
    const documents = parsedTables.get("documents") ?? [];
    const uploadedObjects: string[] = [];
    const attachmentKeys = new Map<string, string>();
    const attachmentSizes = new Map<string, bigint>();
    let oldStorageKeys: string[] = [];
    try {
      for (const [name, bytes] of byName) {
        const folder = name.startsWith("documents/") ? "documents"
          : name.startsWith("animal-photos/") ? "animal-photos"
          : name.startsWith("egg-photos/") ? "egg-photos" : null;
        if (!folder) continue;
        const validated = validatePrivateFile(bytes, "application/octet-stream");
        if (folder !== "documents" && !validated.mimeType.startsWith("image/")) {
          fail("BACKUP_ATTACHMENT_INVALID", "An animal or egg photo is not an image");
        }
        const key = await storePrivateObject(folder, validated.extension as "pdf" | "jpg" | "png" | "webp", bytes);
        uploadedObjects.push(key);
        attachmentKeys.set(name, key);
        attachmentSizes.set(name, BigInt(bytes.byteLength));
      }
      const documentRows = new Map(documents.filter((row) => row.archivePath).map((row) => [row.archivePath!, row] as const));
      for (const row of documents) {
        if (!row.archivePath) fail("BACKUP_ATTACHMENT_MISSING", "This backup does not contain all document attachments");
      }
      for (const [archivePath] of attachmentKeys) {
        if (!archivePath.startsWith("documents/")) continue;
        const row = documentRows.get(archivePath);
        if (!row) fail("BACKUP_ATTACHMENT_UNREFERENCED", "Backup contains an attachment with no document record");
        const fileBytes = byName.get(archivePath)!;
        const validated = validatePrivateFile(fileBytes, String(row.mimeType));
        if (Number(row.sizeBytes) !== fileBytes.length || validated.mimeType !== row.mimeType) {
          fail("BACKUP_ATTACHMENT_INVALID", "A document attachment has an unexpected size or MIME type");
        }
      }
      const expectedPhotos = new Set<string>();
      for (const row of [...(parsedTables.get("animals") ?? []), ...(parsedTables.get("eggs") ?? [])]) {
        if (row.photoArchivePath) expectedPhotos.add(row.photoArchivePath);
      }
      for (const photoPath of expectedPhotos) {
        if (!attachmentKeys.has(photoPath)) fail("BACKUP_ATTACHMENT_MISSING", "A referenced animal or egg photo is missing from the backup");
      }
      for (const photoPath of attachmentKeys.keys()) {
        if ((photoPath.startsWith("animal-photos/") || photoPath.startsWith("egg-photos/")) && !expectedPhotos.has(photoPath)) {
          fail("BACKUP_ATTACHMENT_UNREFERENCED", "Backup contains a photo with no animal or egg record");
        }
      }
      const columnsByTable = new Map<string, ColumnInfo[]>();
      for (const spec of tableSpecs) {
        const columns = await prisma.$queryRaw<ColumnInfo[]>`SELECT column_name, data_type, udt_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ${spec.table}`;
        columnsByTable.set(spec.table, columns);
      }
      const importedIds = new Map<string, Set<string>>();
      for (const spec of tableSpecs) importedIds.set(spec.table, new Set((parsedTables.get(spec.table) ?? []).map((row) => row.id).filter((id): id is string => typeof id === "string" && id.length > 0)));
      const references: Array<[string, string, string]> = [
        ["animals", "locationId", "animal_locations"], ["animal_locations", "parentId", "animal_locations"],
        ["animal_location_moves", "animalId", "animals"], ["animal_location_moves", "fromLocationId", "animal_locations"],
        ["animal_location_moves", "toLocationId", "animal_locations"], ["animal_transfers", "animalId", "animals"],
        ["feeding_entries", "sessionId", "feeding_sessions"], ["feeding_entries", "animalId", "animals"],
        ["weight_measurements", "animalId", "animals"], ["shed_records", "animalId", "animals"], ["animal_notes", "animalId", "animals"],
        ["health_records", "animalId", "animals"], ["hatchling_care", "animalId", "animals"],
        ["reproduction_cycles", "parentAAnimalId", "animals"], ["reproduction_cycles", "parentBAnimalId", "animals"],
        ["animals", "motherAnimalId", "animals"], ["animals", "fatherAnimalId", "animals"],
        ["animals", "originClutchId", "clutches"], ["animals", "originOffspringBatchId", "offspring_batches"],
        ["reproductive_events", "cycleId", "reproduction_cycles"], ["reproductive_events", "animalId", "animals"],
        ["clutches", "cycleId", "reproduction_cycles"], ["clutches", "incubatorId", "incubators"],
        ["clutch_history", "clutchId", "clutches"], ["eggs", "clutchId", "clutches"],
        ["eggs", "offspringAnimalId", "animals"], ["eggs", "incubatorId", "incubators"],
        ["egg_history", "eggId", "eggs"], ["egg_measurements", "eggId", "eggs"],
        ["egg_incubator_transfers", "eggId", "eggs"], ["egg_incubator_transfers", "fromIncubatorId", "incubators"],
        ["egg_incubator_transfers", "toIncubatorId", "incubators"],
        ["incubator_maintenance", "incubatorId", "incubators"],
        ["incubation_logs", "clutchId", "clutches"], ["offspring_batches", "cycleId", "reproduction_cycles"],
        ["offspring_batches", "clutchId", "clutches"], ["inventory_lots", "itemId", "inventory_items"],
        ["inventory_lots", "supplierId", "inventory_suppliers"], ["stock_movements", "itemId", "inventory_items"],
        ["stock_movements", "lotId", "inventory_lots"], ["finance_entries", "animalId", "animals"],
        ["documents", "animalId", "animals"], ["documents", "cycleId", "reproduction_cycles"],
        ["finance_entries", "documentId", "documents"], ["finance_entries", "reproductionCycleId", "reproduction_cycles"],
        ["finance_entries", "clutchId", "clutches"], ["finance_entries", "offspringBatchId", "offspring_batches"],
        ["finance_entries", "recurrenceId", "finance_recurrences"], ["finance_entries", "sourceStockMovementId", "stock_movements"],
        ["finance_entries", "sourceTransferId", "animal_transfers"],
        ["finance_recurrences", "animalId", "animals"], ["finance_recurrences", "documentId", "documents"], ["feeding_entries", "inventoryItemId", "inventory_items"],
        ["tasks", "animalId", "animals"], ["tasks", "reminderRuleId", "reminder_rules"], ["tasks", "healthRecordId", "health_records"],
        ["reminder_rules", "animalId", "animals"], ["animal_genetic_traits", "animalId", "animals"],
        ["animal_genetic_traits", "sourceAnimalId", "animals"], ["animal_genetic_traits", "locusId", "genetic_loci"],
        ["genetic_loci", "geneId", "genetic_genes"], ["genetic_alleles", "locusId", "genetic_loci"],
        ["animal_genetic_trait_history", "traitId", "animal_genetic_traits"], ["animal_genetic_trait_history", "animalId", "animals"],
        ["public_shares", "animalId", "animals"],
        ["animals", "speciesTemplateId", "species_templates"],
        ["custom_field_definitions", "speciesTemplateId", "species_templates"],
        ["clutches", "sourceEventId", "reproductive_events"],
        ["tasks", "documentId", "documents"],
        ["animal_custom_field_values", "animalId", "animals"], ["animal_custom_field_values", "fieldId", "custom_field_definitions"],
        ["animal_tag_assignments", "animalId", "animals"], ["animal_tag_assignments", "tagId", "animal_tags"],
        ["animal_identifiers", "animalId", "animals"], ["animal_measurements", "animalId", "animals"],
        ["reptile_fasting_periods", "animalId", "animals"], ["reptile_brumation_periods", "animalId", "animals"],
        ["aquarium_parameter_ranges", "aquariumId", "aquariums"], ["aquarium_water_readings", "aquariumId", "aquariums"],
        ["aquarium_water_changes", "aquariumId", "aquariums"], ["aquarium_filter_maintenances", "aquariumId", "aquariums"],
        ["aquarium_product_dosages", "aquariumId", "aquariums"], ["aquarium_populations", "aquariumId", "aquariums"],
        ["aquarium_population_individuals", "populationId", "aquarium_populations"], ["aquarium_population_individuals", "animalId", "animals"],
        ["aquarium_population_movements", "fromAquariumId", "aquariums"], ["aquarium_population_movements", "toAquariumId", "aquariums"],
        ["aquarium_quarantines", "aquariumId", "aquariums"], ["aquarium_treatments", "aquariumId", "aquariums"],
        ["aquarium_reproductions", "aquariumId", "aquariums"], ["aquarium_feeding_records", "aquariumId", "aquariums"],
        ["aquarium_feeding_records", "populationId", "aquarium_populations"],
        ["aquarium_fry_batches", "aquariumId", "aquariums"], ["aquarium_fry_batches", "reproductionId", "aquarium_reproductions"],
        ["aquarium_fry_observations", "batchId", "aquarium_fry_batches"], ["aquarium_fry_losses", "batchId", "aquarium_fry_batches"],
        ["aquarium_fry_individuals", "batchId", "aquarium_fry_batches"], ["aquarium_fry_individuals", "animalId", "animals"],
        ["aviary_birds", "aviaryId", "aviaries"], ["aviary_birds", "animalId", "animals"],
        ["aviary_movements", "animalId", "animals"], ["aviary_movements", "fromAviaryId", "aviaries"], ["aviary_movements", "toAviaryId", "aviaries"],
        ["aviary_notes", "aviaryId", "aviaries"], ["aviary_maintenance", "aviaryId", "aviaries"],
        ["bird_profiles", "animalId", "animals"],
        ["bird_breeding_pairs", "femaleAnimalId", "animals"], ["bird_breeding_pairs", "maleAnimalId", "animals"], ["bird_breeding_pairs", "cycleId", "reproduction_cycles"],
        ["companion_reproductions", "femaleAnimalId", "animals"], ["companion_reproductions", "maleAnimalId", "animals"],
        ["companion_litters", "reproductionId", "companion_reproductions"],
        ["companion_litter_puppies", "litterId", "companion_litters"], ["companion_litter_puppies", "animalId", "animals"],
        ["companion_puppy_weights", "puppyId", "companion_litter_puppies"], ["companion_puppy_events", "puppyId", "companion_litter_puppies"],
        ["companion_care_logs", "animalId", "animals"], ["companion_policies", "animalId", "animals"],
        ["companion_policies", "reminderRuleId", "reminder_rules"], ["companion_policies", "taskId", "tasks"],
        ["companion_care_records", "animalId", "animals"], ["companion_care_records", "reminderRuleId", "reminder_rules"],
        ["tasks", "companionCareRecordId", "companion_care_records"],
      ];
      for (const [table, field, target] of references) {
        if (!parsedTables.has(table) || !parsedTables.has(target)) continue;
        for (const row of parsedTables.get(table) ?? []) {
          const value = row[field];
          if (value && !importedIds.get(target)?.has(value)) fail("BACKUP_RELATION_INVALID", "Backup contains a relationship to a record outside the backup");
        }
      }
      const result = await prisma.$transaction(async (tx) => {
        const existingCounts = await Promise.all(tableSpecs.filter((spec) => spec.user).map((spec) =>
          tx.$queryRawUnsafe<Array<{ count: bigint }>>(
            `SELECT count(*)::bigint AS count FROM "${spec.table}" WHERE user_id = $1::uuid`,
            auth.userId,
          ),
        ));
        const existingCount = existingCounts.reduce((total, rows) => total + Number(rows[0]?.count ?? 0n), 0);
        const mergingSameAccount = manifest.accountId === auth.userId;
        if (existingCount > 0 && !mergingSameAccount) {
          fail("BACKUP_TARGET_NOT_EMPTY", "A backup from another account can only be restored into an empty destination. Backups from this same account can be merged by record ID.", 409);
        }

        // Re-importing a backup from this account updates matching IDs and adds
        // new rows. Records created after the backup are left untouched.
        let updatedRecords = 0;
        for (const spec of tableSpecs) {
          const ids = (parsedTables.get(spec.table) ?? []).map((row) => row.id);
          if (!ids.length) continue;
          const collisions = await tx.$queryRawUnsafe<Array<{ id: string; userId: string }>>(
            ownershipQueryFor(spec), ids,
          );
          if (collisions.some((row) => row.userId !== auth.userId)) {
            fail("BACKUP_ID_CONFLICT", "A record ID in this backup belongs to a different account. No data was changed.", 409);
          }
          updatedRecords += collisions.length;
        }

        const documentRowsToMerge = parsedTables.get("documents") ?? [];
        const documentIds = documentRowsToMerge.flatMap((row) => typeof row.id === "string" ? [row.id] : []);
        // Include rows without an archived photo too: merge semantics must clear
        // a photo removed after the backup and release its previous private object.
        const animalPhotoRows = parsedTables.get("animals") ?? [];
        const eggPhotoRows = parsedTables.get("eggs") ?? [];
        const animalPhotoIds = animalPhotoRows.flatMap((row) => typeof row.id === "string" ? [row.id] : []);
        const eggPhotoIds = eggPhotoRows.flatMap((row) => typeof row.id === "string" ? [row.id] : []);
        const existingDocuments = documentIds.length
          ? await tx.document.findMany({ where: { id: { in: documentIds }, userId: auth.userId }, select: { id: true, storageKey: true, sizeBytes: true, deletedAt: true } })
          : [];
        const existingActiveDocumentIds = new Set(existingDocuments.filter((row) => row.deletedAt === null).map((row) => row.id));
        const existingAnimalPhotos = animalPhotoIds.length
          ? await tx.animal.findMany({ where: { id: { in: animalPhotoIds }, userId: auth.userId }, select: { photoKey: true, photoSizeBytes: true } })
          : [];
        const existingEggPhotos = eggPhotoIds.length
          ? await tx.egg.findMany({
              where: { id: { in: eggPhotoIds }, clutch: { is: { cycle: { is: { userId: auth.userId } } } } },
              select: { photoKey: true, photoSizeBytes: true },
            })
          : [];
        oldStorageKeys = [
          ...existingDocuments.map((row) => row.storageKey),
          ...existingAnimalPhotos.map((row) => row.photoKey),
          ...existingEggPhotos.map((row) => row.photoKey),
        ].filter((key): key is string => Boolean(key));
        const replacedBytes = existingDocuments.reduce((sum, row) => sum + row.sizeBytes, 0n)
          + existingAnimalPhotos.reduce((sum, row) => sum + (row.photoSizeBytes ?? 0n), 0n)
          + existingEggPhotos.reduce((sum, row) => sum + (row.photoSizeBytes ?? 0n), 0n);
        const incomingPrivateBytes = [...attachmentKeys.keys()].reduce(
          (total, archivePath) => total + BigInt(byName.get(archivePath)?.byteLength ?? 0),
          0n,
        );
        const additionalBytes = incomingPrivateBytes > replacedBytes ? incomingPrivateBytes - replacedBytes : 0n;
        const additionalDocuments = documents.length - existingActiveDocumentIds.size;
        await assertDocumentCapacity(tx, auth.userId, additionalBytes, additionalDocuments);
        let restored = 0;
        for (const spec of tableSpecs) {
          if (spec.table === "documents") {
          const documentRowsToInsert = parsedTables.get("documents") ?? [];
          const documentIdsToRestore = documentRowsToInsert.map((row) => row.id);
          if (documentIdsToRestore.length) {
            await tx.$executeRawUnsafe("DELETE FROM document_deletion_jobs WHERE document_id = ANY($1::uuid[])", documentIdsToRestore);
          }
          for (let offset = 0; offset < documentRowsToInsert.length; offset += 200) {
            const batch = documentRowsToInsert.slice(offset, offset + 200);
            const values: unknown[] = [];
            const tuples = batch.map((row, rowIndex) => {
              const archivePath = row.archivePath;
              const storageKey = archivePath ? attachmentKeys.get(archivePath) : undefined;
              if (!storageKey) fail("BACKUP_ATTACHMENT_MISSING", "Backup document attachment is missing");
              const rowValues = [row.id, auth.userId, row.animalId || null, row.cycleId || null, row.originalFilename,
                storageKey, row.mimeType, row.sizeBytes, row.category, row.note || null, row.expiresAt || null,
                row.reminderDays === undefined || row.reminderDays === null ? 30 : Number(row.reminderDays),
                row.createdAt || new Date().toISOString()];
              values.push(...rowValues);
              const placeholders = rowValues.map((_, index) => "$" + (rowIndex * rowValues.length + index + 1));
              return "(" + placeholders.join(", ") + ")";
            });
            const documentSql =
              "INSERT INTO documents (id, user_id, animal_id, cycle_id, original_filename, storage_key, mime_type, size_bytes, category, note, expires_at, reminder_days, created_at) VALUES " +
              tuples.join(", ") +
              " ON CONFLICT (id) DO UPDATE SET animal_id = EXCLUDED.animal_id, cycle_id = EXCLUDED.cycle_id, " +
              "original_filename = EXCLUDED.original_filename, storage_key = EXCLUDED.storage_key, mime_type = EXCLUDED.mime_type, " +
              "size_bytes = EXCLUDED.size_bytes, category = EXCLUDED.category, note = EXCLUDED.note, " +
              "expires_at = EXCLUDED.expires_at, reminder_days = EXCLUDED.reminder_days, created_at = EXCLUDED.created_at, deleted_at = NULL";
            await tx.$executeRawUnsafe(documentSql, ...values as never[]);
            restored += batch.length;
          }
            continue;
          }
          restored += await insertRows(
            tx, spec, parsedTables.get(spec.table) ?? [], auth.userId,
            manifest.accountId as string, columnsByTable, attachmentKeys, attachmentSizes,
          );
        }
        for (const spec of tableSpecs.filter((entry) => entry.deferred?.length)) {
          for (const row of parsedTables.get(spec.table) ?? []) {
            for (const field of spec.deferred ?? []) {
              if (field === "companionCareRecordId" && !columnsByTable.has("companion_care_records")) continue;
              const value = row[field];
              if (!value) continue;
              const column = snakeCase(field);
              await tx.$executeRawUnsafe(`UPDATE "${spec.table}" SET "${column}" = $1::uuid WHERE id = $2::uuid`, value, row.id);
            }
          }
        }
        const sourceAccountRow = parseCsv(sourceAccount)[0]!;
        if (sourceAccountRow.animalCategories) {
          let categories: unknown;
          try { categories = JSON.parse(sourceAccountRow.animalCategories); }
          catch { fail("BACKUP_VALUE_INVALID", "Backup contains invalid account categories"); }
          const allowedCategories = new Set(["reptiles", "fish", "birds", "dogs_cats"]);
          if (!Array.isArray(categories) || categories.some((category) => typeof category !== "string" || !allowedCategories.has(category))) {
            fail("BACKUP_VALUE_INVALID", "Backup contains unsupported account categories");
          }
          if (categories.length > 0) {
            const configuredAt = sourceAccountRow.configuredAt && !Number.isNaN(Date.parse(sourceAccountRow.configuredAt))
              ? new Date(sourceAccountRow.configuredAt) : new Date();
            const currentConfiguration = await tx.accountConfiguration.findUnique({
              where: { userId: auth.userId }, select: { animalCategories: true, configuredAt: true },
            });
            const mergedCategories = [...new Set([...(currentConfiguration?.animalCategories ?? []), ...(categories as string[])])];
            await tx.accountConfiguration.upsert({
              where: { userId: auth.userId },
              create: { userId: auth.userId, animalCategories: mergedCategories, configuredAt },
              update: { animalCategories: mergedCategories, configuredAt: currentConfiguration?.configuredAt ?? configuredAt },
            });
          }
        }
        await tx.auditEvent.create({ data: {
          userId: auth.userId, action: "account.backup_restored", entityType: "account",
          metadata: { sourceAccountId: manifest.accountId as string, restoredRecords: restored, updatedRecords, formatVersion, mergeMode: mergingSameAccount },
        } });
        return { restoredRecords: restored, updatedRecords, merged: mergingSameAccount };
      }, { maxWait: 10_000, timeout: 120_000 });
      // Replaced private objects are no longer referenced after the transaction commits.
      // Cleanup is deliberately best-effort: a storage/DB cleanup failure must never
      // turn a committed restore into an error or remove newly referenced objects.
      try {
        const currentKeys = new Set<string>();
        const [documentKeys, animalPhotoKeys, eggPhotoKeys] = await Promise.all([
          prisma.document.findMany({ where: { userId: auth.userId, storageKey: { in: oldStorageKeys } }, select: { storageKey: true } }),
          prisma.animal.findMany({ where: { userId: auth.userId, photoKey: { in: oldStorageKeys } }, select: { photoKey: true } }),
          prisma.egg.findMany({ where: { photoKey: { in: oldStorageKeys }, clutch: { is: { cycle: { is: { userId: auth.userId } } } } }, select: { photoKey: true } }),
        ]);
        for (const row of documentKeys) currentKeys.add(row.storageKey);
        for (const row of animalPhotoKeys) if (row.photoKey) currentKeys.add(row.photoKey);
        for (const row of eggPhotoKeys) if (row.photoKey) currentKeys.add(row.photoKey);
        await Promise.all([...new Set(oldStorageKeys)].filter((key) => !currentKeys.has(key)).map((key) => deletePrivateObject(key).catch(() => undefined)));
      } catch {
        // Stale storage objects can be removed by maintenance; imported data is already committed.
      }
      res.status(200).json({ status: result.merged ? "merged" : "restored", ...result, sourceAccountId: manifest.accountId });
    } catch (error) {
      await Promise.all(uploadedObjects.map((key) => deletePrivateObject(key).catch(() => undefined)));
      throw error;
    }
  });
  return router;
}
