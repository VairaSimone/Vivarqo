import { Router, raw } from "express";
import type { NextFunction } from "express";
import type { Response } from "express";
import { z } from "zod";
import { AppError } from "../../errors/app-error.js";
import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../db/prisma.js";
import { requireSession, type AuthContext } from "../auth/session.js";
import { persistentRateLimit } from "../../middleware/persistent-rate-limit.js";
import { createAnimalSchema } from "./animals.schemas.js";
import { parseAnimalFile } from "./animal-file-parser.js";
import { resolveImportColumnMapping } from "./import-column-mapping.js";
import { assertAnimalCapacity } from "../domain/billing-entitlements.js";

const fileBody = raw({
  type: ["text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/octet-stream"],
  limit: "25mb",
});

function parseUuid(value: string | string[] | undefined): string {
  const id = Array.isArray(value) ? value[0] : value;
  if (!id || !z.string().uuid().safeParse(id).success) throw new AppError(400, "INVALID_ID", "Invalid import id");
  return id;
}

function normalizeHeader(value: string): string {
  return value.toLocaleLowerCase("it-IT").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
}

const aliases: Record<string, string> = {
  name: "name", nome: "name", nomedisplay: "name", nomevisualizzato: "name", nomeanimale: "name", animalname: "name", animal: "name",
  identifier: "identifier", id: "identifier", codice: "identifier", codiceidentificativo: "identifier", identificativo: "identifier", numero: "identifier", numeroidentificativo: "identifier", tag: "identifier",
  species: "species", specie: "species", speciesname: "species", tipologia: "species",
  category: "category", categoria: "category", animalcategory: "category", categoriaanimale: "category",
  animaltype: "animalType", tipoanimale: "animalType", tipologiaanimale: "animalType", sottotipoanimale: "animalType",
  domainprofile: "domainProfile", profilocategoria: "domainProfile", profilocategoriajson: "domainProfile", categoryprofile: "domainProfile",
  sex: "sex", sesso: "sex", gender: "sex",
  morph: "morph", morfo: "morph", morphologia: "morph", variante: "morph",
  geneticsnotes: "geneticsNotes", notegenetiche: "geneticsNotes", annotazionigenetiche: "geneticsNotes", genetica: "geneticsNotes", geneticnotes: "geneticsNotes",
  birthdate: "birthDate", datadinascita: "birthDate", nascita: "birthDate", datanascita: "birthDate", dob: "birthDate",
  birthdateestimated: "birthDateEstimated", datastimata: "birthDateEstimated", nascitastimata: "birthDateEstimated",
  acquireddate: "acquiredDate", dataacquisizione: "acquiredDate", acquisizione: "acquiredDate",
  origindescription: "originDescription", provenienza: "originDescription", origine: "originDescription",
  previousbreeder: "previousBreeder", allevatoreprecedente: "previousBreeder",
  location: "locationLabel", locationlabel: "locationLabel", ubicazione: "locationLabel", posizione: "locationLabel", alloggiamento: "locationLabel", rack: "locationLabel", rackposizione: "locationLabel", racknumero: "locationLabel", stabulazione: "locationLabel", scaffale: "locationLabel", contenitore: "locationLabel", box: "locationLabel",
  status: "status", stato: "status",
  notes: "notes", note: "notes", notedellanimale: "notes",
};

/** Header metadata consumed by the intelligent importer; the normal import route remains the validator. */
export const animalImportDetectionCatalog = [{
  entity: "animals",
  fields: ["name", "identifier", "species", "category", "animalType", "domainProfile", "sex", "morph", "geneticsNotes", "birthDate", "birthDateEstimated", "acquiredDate", "originDescription", "previousBreeder", "locationLabel", "status", "notes"],
  required: [["name"], ["category"]],
  aliases,
}];

type PreviewAnimal = z.output<typeof createAnimalSchema>;
interface RowError {
  row: number;
  column: string;
  reason: string;
}
interface PotentialDuplicate {
  row: number;
  name: string;
  species: string;
  matches: Array<{ id: string; name: string; species: string; identifier: string | null }>;
}
interface PreviewReport {
  headers: string[];
  unmappedHeaders: string[];
  mappedHeaders: Record<string, string>;
  missingFields: string[][];
  selectedSheet: string | null;
  sheets: string[];
  fileType: "csv" | "xlsx";
  validRows: Array<{ rowNumber: number; animal: PreviewAnimal }>;
  errors: RowError[];
  potentialDuplicates: PotentialDuplicate[];
}

export function normalizeImportDate(value: string): string {
  const text = value.trim();
  if (!text) return text;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) return text.slice(0, 10);
  if (/^\d+(\.\d+)?$/.test(text)) {
    const serial = Number(text);
    if (serial >= 1 && serial <= 100_000) {
      // Excel serials may include a fractional time component. These fields are date-only.
      const milliseconds = Math.floor(serial) * 86_400_000 + Date.UTC(1899, 11, 30);
      return new Date(milliseconds).toISOString().slice(0, 10);
    }
  }
  return text;
}

function convertValue(field: string, value: string): unknown {
  const trimmed = value.trim();
  if (field === "category") {
    const normalized = normalizeHeader(trimmed);
    const categories: Record<string, string> = {
      reptiles: "reptiles", rettili: "reptiles",
      fish: "fish", pesci: "fish",
      birds: "birds", uccelli: "birds",
      dogscats: "dogs_cats", caniegatti: "dogs_cats", caniegatto: "dogs_cats",
      dog: "dogs_cats:dog", cane: "dogs_cats:dog", cani: "dogs_cats:dog",
      cat: "dogs_cats:cat", gatto: "dogs_cats:cat", gatti: "dogs_cats:cat",
    };
    return categories[normalized] ?? trimmed;
  }
  if (field === "animalType") {
    const normalized = normalizeHeader(trimmed);
    if (["dog", "cane", "cani"].includes(normalized)) return "dog";
    if (["cat", "gatto", "gatti"].includes(normalized)) return "cat";
    return trimmed || undefined;
  }
  if (field === "domainProfile") {
    if (!trimmed) return {};
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      return trimmed;
    }
  }
  if (field === "birthDate" || field === "acquiredDate") return trimmed ? normalizeImportDate(trimmed) : undefined;
  if (field === "birthDateEstimated") {
    if (!trimmed) return false;
    const normalized = normalizeHeader(trimmed);
    if (["true", "1", "si", "yes", "vero"].includes(normalized)) return true;
    if (["false", "0", "no", "falso"].includes(normalized)) return false;
    return trimmed;
  }
  if (field === "sex" && !trimmed) return "unknown";
  if (field === "status" && !trimmed) return "active";
  if (["identifier", "morph", "geneticsNotes", "originDescription", "previousBreeder", "locationLabel", "notes"].includes(field)) {
    return trimmed || null;
  }
  return trimmed || undefined;
}

function makePreview(
  headers: string[],
  fileRows: Array<{ rowNumber: number; values: Record<string, string> }>,
  fileType: "csv" | "xlsx",
  sheets: string[],
  selectedSheet: string | null,
  requestedMapping: unknown,
): { report: PreviewReport; mappedHeaders: Record<string, string> } {
  const availableFields = ["name", "identifier", "species", "category", "animalType", "domainProfile", "sex", "morph",
    "geneticsNotes", "birthDate", "birthDateEstimated", "acquiredDate", "originDescription",
    "previousBreeder", "locationLabel", "status", "notes"];
  const mapping = resolveImportColumnMapping(
    headers, aliases, availableFields, [["name"], ["category"]], requestedMapping,
  );
  const mappedHeaders = mapping.mappedHeaders;
  const unmappedHeaders = mapping.unmappedHeaders;

  const validRows: PreviewReport["validRows"] = [];
  const errors: RowError[] = [];
  const seenIdentifiers = new Set<string>();
  for (const row of mapping.missingFields.length ? [] : fileRows) {
    const raw: Record<string, unknown> = {};
    for (const [field, header] of Object.entries(mappedHeaders)) {
      raw[field] = convertValue(field, row.values[header] ?? "");
    }
    let categorySubtype: "dog" | "cat" | null = null;
    if (typeof raw.category === "string" && raw.category.startsWith("dogs_cats:")) {
      categorySubtype = raw.category.endsWith(":cat") ? "cat" : "dog";
      raw.category = "dogs_cats";
    }
    const suppliedType = raw.animalType;
    delete raw.animalType;
    const profileValue = raw.domainProfile;
    if (profileValue === undefined || (typeof profileValue === "object" && profileValue !== null && !Array.isArray(profileValue))) {
      // animalType is a first-class CSV column. It must still be merged into
      // the category profile when the optional domainProfile column is absent.
      const profile = profileValue === undefined ? {} : { ...(profileValue as Record<string, unknown>) };
      if (categorySubtype) profile.animalType = categorySubtype;
      if (suppliedType !== undefined) profile.animalType = suppliedType;
      if (raw.category === "dogs_cats") {
        let type = profile.animalType;
        if (type === undefined || type === null || type === "") {
          const speciesText = String(raw.species ?? "").toLocaleLowerCase("it-IT");
          type = /felis|gatt|\bcat\b/.test(speciesText) ? "cat"
            : /canis|cane|\bdog\b/.test(speciesText) ? "dog" : undefined;
        }
        if (type === "dog" || type === "cat") {
          profile.animalType = type;
          if (!raw.species) raw.species = type === "cat" ? "Felis catus" : "Canis lupus familiaris";
        } else if (type === undefined) {
          errors.push({
            row: row.rowNumber,
            column: mappedHeaders.animalType ?? mappedHeaders.category ?? "category",
            reason: "Choose dog or cat for the dogs_cats category",
          });
          continue;
        }
      }
      raw.domainProfile = profile;
    } else if (profileValue !== undefined) {
      raw.domainProfile = profileValue;
    }
    const parsed = createAnimalSchema.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? "row");
        errors.push({
          row: row.rowNumber,
          column: mappedHeaders[field] ?? field,
          reason: issue.message,
        });
      }
      continue;
    }

    const identifier = parsed.data.identifier?.trim().toLocaleLowerCase("it-IT");
    if (identifier && seenIdentifiers.has(identifier)) {
      errors.push({ row: row.rowNumber, column: mappedHeaders.identifier ?? "identifier", reason: "Duplicate identifier in this file" });
      continue;
    }
    if (identifier) seenIdentifiers.add(identifier);
    validRows.push({ rowNumber: row.rowNumber, animal: parsed.data });
  }
  return {
    report: {
      headers, unmappedHeaders, mappedHeaders, missingFields: mapping.missingFields,
      selectedSheet, sheets, fileType, validRows, errors, potentialDuplicates: [],
    },
    mappedHeaders,
  };
}

function readReport(value: unknown): PreviewReport {
  if (typeof value !== "object" || value === null || !("validRows" in value) || !Array.isArray((value as PreviewReport).validRows)) {
    throw new AppError(500, "IMPORT_REPORT_INVALID", "Import preview could not be read");
  }
  return value as PreviewReport;
}

function authId(res: Response): string {
  return (res.locals.auth as AuthContext).userId;
}

export async function processQueuedAnimalImport(jobId: string, userId: string, leaseToken: string): Promise<void> {
  const job = await prisma.importJob.findFirst({
    where: { id: jobId, userId, entityType: "animals", status: "processing", leaseToken },
  });
  if (!job) return;
  const report = readReport(job.report);
  await prisma.$transaction(async (tx) => {
    const identifiers = report.validRows.map((row) => row.animal.identifier).filter((value): value is string => Boolean(value));
    const existing = identifiers.length
      ? await tx.animal.findMany({ where: { userId, identifier: { in: identifiers, mode: "insensitive" } }, select: { identifier: true } })
      : [];
    const existingSet = new Set(existing.map((animal) => animal.identifier?.toLocaleLowerCase("it-IT")));
    const configuration = await tx.accountConfiguration.findUnique({
      where: { userId },
      select: { animalCategories: true },
    });
    const enabledCategories = new Set(configuration?.animalCategories ?? []);
    const finalErrors = [...report.errors];
    const animalsToCreate = report.validRows.filter((row) => {
      const validated = createAnimalSchema.safeParse(row.animal);
      if (!validated.success) {
        for (const issue of validated.error.issues) {
          finalErrors.push({
            row: row.rowNumber,
            column: String(issue.path[0] ?? "row"),
            reason: issue.message,
          });
        }
        return false;
      }
      if (!enabledCategories.has(validated.data.category)) {
        finalErrors.push({
          row: row.rowNumber,
          column: "category",
          reason: "This animal category is not enabled for the account",
        });
        return false;
      }
      const identifier = validated.data.identifier;
      if (identifier && existingSet.has(identifier.toLocaleLowerCase("it-IT"))) {
        finalErrors.push({ row: row.rowNumber, column: "identifier", reason: "This identifier already exists in your account at confirmation time" });
        return false;
      }
      return true;
    });
    await assertAnimalCapacity(tx, userId, animalsToCreate.length);
    const createdAnimals = animalsToCreate.length
      ? await tx.animal.createManyAndReturn({
          data: animalsToCreate.map(({ animal: input }) => ({
            userId, name: input.name, identifier: input.identifier ?? null, species: input.species,
            category: input.category, domainProfile: input.domainProfile as Prisma.InputJsonValue,
            sex: input.sex, morph: input.morph ?? null, geneticsNotes: input.geneticsNotes ?? null,
            birthDate: input.birthDate ? new Date(`${input.birthDate}T00:00:00.000Z`) : null,
            birthDateEstimated: input.birthDateEstimated,
            acquiredDate: input.acquiredDate ? new Date(`${input.acquiredDate}T00:00:00.000Z`) : null,
            originDescription: input.originDescription ?? null, previousBreeder: input.previousBreeder ?? null,
            locationLabel: input.locationLabel ?? null, status: input.status, notes: input.notes ?? null,
          })),
          select: { id: true },
        })
      : [];
    const createdIds = createdAnimals.map((animal) => animal.id);
    const finalReport = {
      ...report, importedAnimalIds: createdIds, errors: finalErrors,
      createdCount: createdIds.length,
      skippedCount: report.validRows.length - createdIds.length + report.errors.length,
    };
    await tx.auditEvent.create({
      data: {
        userId, action: "animal.import_confirmed", entityType: "import_job", entityId: jobId,
        metadata: { created: createdIds.length, skipped: finalReport.skippedCount, total: report.validRows.length + report.errors.length },
      },
    });
    const completed = await tx.importJob.updateMany({
      where: { id: jobId, userId, status: "processing", leaseToken },
      data: {
        status: "completed", createdCount: createdIds.length, skippedCount: finalReport.skippedCount,
        errorCount: finalErrors.length, processingStartedAt: null, leaseToken: null, lastErrorCode: null,
        report: JSON.parse(JSON.stringify(finalReport)) as never,
      },
    });
    if (completed.count !== 1) throw new Error("Import processing lease was lost before commit");
  }, { maxWait: 10_000, timeout: 120_000 });
}

export function createImportRouter() {
  const router = Router();

  const templateHeaders: Record<string, string[]> = {
    animals: ["name", "identifier", "species", "category", "animalType", "domainProfile", "sex", "morph", "geneticsNotes", "birthDate", "birthDateEstimated", "acquiredDate", "originDescription", "previousBreeder", "locationLabel", "status", "notes"],
    weights: ["animalIdentifier", "measuredAt", "weightG", "notes"],
    sheds: ["animalIdentifier", "occurredAt", "outcome", "notes"],
    notes: ["animalIdentifier", "occurredAt", "title", "category", "body"],
    feedings: ["animalIdentifier", "performedAt", "outcome", "foodType", "foodSize", "foodWeightG", "notes"],
    finance: ["entryType", "occurredOn", "amountEUR", "currency", "category", "description", "animalIdentifier"],
    inventory: ["name", "category", "unit", "quantityOnHand", "minimumQuantity", "notes", "isActive"],
    reproductionCycles: ["name", "startedOn", "endedOn", "status", "parentAAnimalIdentifier", "parentBAnimalIdentifier", "notes"],
    reproductiveEvents: ["cycleId", "eventType", "occurredAt", "animalIdentifier", "details", "temperatureC", "humidityPct"],
    clutches: ["cycleId", "laidOn", "eggCount", "status", "incubatorLabel", "incubationStartedAt", "notes"],
    eggs: ["clutchId", "code", "status", "notes"],
    incubationLogs: ["clutchId", "recordedAt", "temperatureC", "humidityPct", "eventType", "notes"],
    offspringBatches: ["cycleId", "clutchId", "bornOn", "count", "notes"],
  };
  router.get("/templates/:entity", requireSession, async (req, res, next: NextFunction) => {
    const entity = Array.isArray(req.params.entity) ? req.params.entity[0] : req.params.entity;
    if (!entity) throw new AppError(404, "IMPORT_TEMPLATE_NOT_FOUND", "Import template not found");
    const headers = templateHeaders[entity];
    if (!headers) { next(); return; }
    const animalTemplateHeaders = ["Nome", "Identificativo", "Specie", "Categoria", "Tipo cane/gatto", "Profilo categoria (JSON)", "Sesso", "Morph", "Note genetiche", "Data di nascita", "Nascita stimata", "Data acquisizione", "Provenienza", "Allevatore precedente", "Rack / Posizione", "Stato", "Note"];
    const outputHeaders = entity === "animals" ? animalTemplateHeaders : headers;
    const csv = "\uFEFF" + outputHeaders.map((header) => `"${header}"`).join(",") + "\r\n";
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="vivarqo-${entity}-template.csv"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).send(csv);
  });

  router.post("/", requireSession, persistentRateLimit(10, "import-create"), fileBody, async (req, res, next: NextFunction) => {
    const entity = typeof req.query.entity === "string" ? req.query.entity : "animals";
    if (entity !== "animals") { next(); return; }
    const userId = authId(res);
    if (!Buffer.isBuffer(req.body)) throw new AppError(400, "IMPORT_FILE_REQUIRED", "Upload a CSV or XLSX file as the request body");
    const mime = (req.get("content-type") ?? "").split(";")[0]!.trim().toLocaleLowerCase("en-US");
    const selectedSheet = typeof req.query.sheet === "string" ? req.query.sheet : undefined;
    const file = parseAnimalFile(req.body, mime, selectedSheet);
    let previewResult: ReturnType<typeof makePreview>;
    try {
      previewResult = makePreview(file.headers, file.rows, file.fileType, file.sheets, file.selectedSheet, req.query.mapping);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("IMPORT_MAPPING_")) {
        throw new AppError(400, error.message, "The selected column mapping is invalid");
      }
      throw error;
    }
    const { report: preview } = previewResult;
    const availableFields = ["name", "identifier", "species", "category", "animalType", "domainProfile", "sex", "morph",
      "geneticsNotes", "birthDate", "birthDateEstimated", "acquiredDate", "originDescription",
      "previousBreeder", "locationLabel", "status", "notes"];
    const requiredFields = [["name"], ["category"]];
    const configuration = await prisma.accountConfiguration.findUnique({
      where: { userId },
      select: { animalCategories: true },
    });
    const enabledCategories = new Set(configuration?.animalCategories ?? []);
    preview.validRows = preview.validRows.filter((row) => {
      if (enabledCategories.has(row.animal.category)) return true;
      preview.errors.push({
        row: row.rowNumber,
        column: previewResult.mappedHeaders.category ?? "category",
        reason: "This animal category is not enabled for the account",
      });
      return false;
    });

    const identifiers = preview.validRows
      .map((row) => row.animal.identifier)
      .filter((value): value is string => typeof value === "string" && value.length > 0);
    if (identifiers.length) {
      const existingIdentifiers = await prisma.animal.findMany({
        where: { userId, identifier: { in: identifiers, mode: "insensitive" } },
        select: { identifier: true },
      });
      const existing = new Set(existingIdentifiers.map((item) => item.identifier?.toLocaleLowerCase("it-IT")));
      const duplicates = new Set(identifiers.filter((identifier) => existing.has(identifier.toLocaleLowerCase("it-IT"))));
      if (duplicates.size) {
        const removed = preview.validRows.filter((row) => row.animal.identifier && duplicates.has(row.animal.identifier));
        for (const row of removed) {
          preview.errors.push({
            row: row.rowNumber,
            column: "identifier",
            reason: "This identifier already exists in your account",
          });
        }
        preview.validRows = preview.validRows.filter((row) => !row.animal.identifier || !duplicates.has(row.animal.identifier));
      }
    }

    const nameSpeciesPairs = new Map<string, { name: string; species: string }>();
    for (const row of preview.validRows) {
      const key = JSON.stringify([
        row.animal.name.toLocaleLowerCase("it-IT"),
        row.animal.species.toLocaleLowerCase("it-IT"),
      ]);
      if (!nameSpeciesPairs.has(key)) {
        nameSpeciesPairs.set(key, { name: row.animal.name, species: row.animal.species });
      }
    }
    if (nameSpeciesPairs.size) {
      const pairs = [...nameSpeciesPairs.values()];
      const matches: Array<{ id: string; name: string; species: string; identifier: string | null }> = [];
      // Bound OR-query size but inspect every unique pair, not only the first
      // 500 rows in a large import file.
      for (let offset = 0; offset < pairs.length; offset += 250) {
        const candidates = pairs.slice(offset, offset + 250).map((pair) => ({
          name: { equals: pair.name, mode: "insensitive" as const },
          species: { equals: pair.species, mode: "insensitive" as const },
        }));
        matches.push(...await prisma.animal.findMany({
          where: { userId, OR: candidates },
          select: { id: true, name: true, species: true, identifier: true },
        }));
      }
      // Index existing candidates once: filtering the full result set for every
      // imported row becomes quadratic for large files.
      const candidatesByNameAndSpecies = new Map<string, typeof matches>();
      for (const candidate of matches) {
        const key = JSON.stringify([
          candidate.name.toLocaleLowerCase("it-IT"),
          candidate.species.toLocaleLowerCase("it-IT"),
        ]);
        const bucket = candidatesByNameAndSpecies.get(key);
        if (bucket) bucket.push(candidate);
        else candidatesByNameAndSpecies.set(key, [candidate]);
      }
      preview.potentialDuplicates = preview.validRows.flatMap((row) => {
        const key = JSON.stringify([
          row.animal.name.toLocaleLowerCase("it-IT"),
          row.animal.species.toLocaleLowerCase("it-IT"),
        ]);
        const found = candidatesByNameAndSpecies.get(key) ?? [];
        return found.length ? [{ row: row.rowNumber, name: row.animal.name, species: row.animal.species, matches: found }] : [];
      });
    }

    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    const job = await prisma.importJob.create({
      data: {
        userId,
        entityType: "animals",
        storageKey: "database-preview-report",
        status: "preview",
        totalRows: file.rows.length,
        skippedCount: preview.errors.length,
        errorCount: preview.errors.length,
        expiresAt,
        report: JSON.parse(JSON.stringify(preview)) as never,
      },
      select: { id: true, status: true, expiresAt: true, totalRows: true },
    });
    res.status(201).json({
      importId: job.id,
      status: job.status,
      entityType: "animals",
      fileType: file.fileType,
      headers: preview.headers,
      unmappedHeaders: preview.unmappedHeaders,
      mappedHeaders: preview.mappedHeaders,
      availableFields,
      requiredFields,
      missingFields: preview.missingFields,
      sheets: preview.sheets,
      selectedSheet: preview.selectedSheet,
      totalRows: file.rows.length,
      validRows: preview.validRows.length,
      invalidRows: preview.errors.length,
      possibleDuplicates: preview.potentialDuplicates,
      errors: preview.errors,
      preview: preview.validRows.slice(0, 20),
      expiresAt: job.expiresAt,
    });
  });


  router.post("/:id/undo", requireSession, persistentRateLimit(10, "import-undo"), async (req, res) => {
    const userId = authId(res);
    const jobId = parseUuid(req.params.id!);
    const outcome = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ status: string; entity_type: string; report: unknown }>>`
        SELECT status, entity_type, report FROM import_jobs
        WHERE id = ${jobId}::uuid AND user_id = ${userId}::uuid
        FOR UPDATE
      `;
      const job = rows[0];
      if (!job) throw new AppError(404, "IMPORT_NOT_FOUND", "Import not found");
      if (job.status === "preview" || job.status === "queued") {
        const changed = await tx.importJob.updateMany({
          where: { id: jobId, userId, status: job.status },
          data: { status: "cancelled", leaseToken: null, processingStartedAt: null, lastErrorCode: null },
        });
        if (changed.count !== 1) throw new AppError(409, "IMPORT_NOT_CANCELLABLE", "The import has already started");
        await tx.auditEvent.create({ data: { userId, action: "import.cancelled", entityType: "import_job", entityId: jobId } });
        return { status: "cancelled", deletedCount: 0 };
      }
      if (job.status !== "completed") throw new AppError(409, "IMPORT_NOT_UNDOABLE", "Only a completed import can be rolled back");
      if (!job.report || typeof job.report !== "object" || Array.isArray(job.report)) {
        throw new AppError(409, "IMPORT_ROLLBACK_UNAVAILABLE", "The import does not contain a rollback manifest");
      }
      const report = job.report as Record<string, unknown>;
      const ids = (value: unknown): string[] => Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && z.string().uuid().safeParse(entry).success) : [];
      let deletedCount = 0;
      const deleteByIds = async (delegate: { deleteMany(args: { where: { id: { in: string[] } } }): Promise<{ count: number }> }, values: unknown) => {
        const selected = ids(values);
        if (!selected.length) return;
        deletedCount += (await delegate.deleteMany({ where: { id: { in: selected } } })).count;
      };
      const entity = job.entity_type;
      if (entity === "animals") {
        const importedIds = ids(report.importedAnimalIds);
        if (!importedIds.length && Number(report.createdCount ?? 0) > 0) throw new AppError(409, "IMPORT_ROLLBACK_UNAVAILABLE", "This older animal import has no rollback manifest");
        await deleteByIds(tx.animal, importedIds);
      } else if (["weights", "sheds", "notes", "feedings"].includes(entity)) {
        const records = Array.isArray(report.createdRecords) ? report.createdRecords as Array<{ kind?: unknown; ids?: unknown }> : [];
        if (!records.length && Number(report.createdCount ?? 0) > 0) throw new AppError(409, "IMPORT_ROLLBACK_UNAVAILABLE", "This older care import has no rollback manifest");
        for (const record of records) {
          if (record.kind === "weights") await deleteByIds(tx.weightMeasurement, record.ids);
          else if (record.kind === "sheds") await deleteByIds(tx.shedRecord, record.ids);
          else if (record.kind === "notes") await deleteByIds(tx.animalNote, record.ids);
          else if (record.kind === "feedingEntries") await deleteByIds(tx.feedingEntry, record.ids);
          else if (record.kind === "feedings") await deleteByIds(tx.feedingSession, record.ids);
        }
      } else if (["finance", "inventory", "reproductionCycles", "reproductiveEvents", "clutches", "eggs", "incubationLogs", "offspringBatches"].includes(entity)) {
        const createdRows = Array.isArray(report.createdRows) ? report.createdRows as Array<{ id?: unknown }> : [];
        const createdIds = createdRows.map((row) => row.id).filter((value): value is string => typeof value === "string" && z.string().uuid().safeParse(value).success);
        if (!createdIds.length && Number(report.createdCount ?? 0) > 0) throw new AppError(409, "IMPORT_ROLLBACK_UNAVAILABLE", "This import has no rollback manifest");
        if (entity === "finance") await deleteByIds(tx.financeEntry, createdIds);
        else if (entity === "inventory") {
          const items = await tx.inventoryItem.findMany({ where: { id: { in: createdIds }, userId }, select: { id: true } });
          for (const item of items) {
            const movements = await tx.stockMovement.findMany({ where: { itemId: item.id }, select: { id: true, reference: true } });
            if (movements.some((movement) => movement.reference !== "Import apertura") || movements.length > 1) {
              throw new AppError(409, "IMPORT_ROLLBACK_CONFLICT", "An imported inventory item has been used since import; it cannot be safely rolled back");
            }
            if (await tx.inventoryLot.count({ where: { itemId: item.id } }) > 0) {
              throw new AppError(409, "IMPORT_ROLLBACK_CONFLICT", "An imported inventory item now has lots; it cannot be safely rolled back");
            }
            await tx.stockMovement.deleteMany({ where: { itemId: item.id } });
            deletedCount += (await tx.inventoryItem.deleteMany({ where: { id: item.id, userId } })).count;
          }
        } else if (entity === "reproductiveEvents") await deleteByIds(tx.reproductiveEvent, createdIds);
        else if (entity === "clutches") await deleteByIds(tx.clutch, createdIds);
        else if (entity === "eggs") await deleteByIds(tx.egg, createdIds);
        else if (entity === "incubationLogs") await deleteByIds(tx.incubationLog, createdIds);
        else if (entity === "offspringBatches") await deleteByIds(tx.offspringBatch, createdIds);
        else if (entity === "reproductionCycles") await deleteByIds(tx.reproductionCycle, createdIds);
      } else if ([
        "aquariums", "aquariumReadings", "aquariumParameterRanges", "aquariumCompatibilityRules", "aquariumWaterChanges",
        "aquariumFilterMaintenances", "aquariumProductDosages", "aquariumPopulations",
        "aquariumPopulationMovements", "aquariumPopulationIndividuals", "aquariumQuarantines", "aquariumTreatments",
        "aquariumReproductions", "aquariumFeedingRecords", "aquariumFryBatches",
        "aquariumFryObservations", "aquariumFryLosses", "aquariumFryIndividuals", "aviaries", "aviaryNotes",
        "aviaryMaintenance", "aviaryMovements", "aviaryBirds", "birdProfiles",
        "birdBreedingPairs", "companionCareRecords", "companionCareLogs", "companionPolicies",
        "companionReproductions", "companionLitters", "companionLitterPuppies",
        "companionPuppyWeights", "companionPuppyEvents",
      ].includes(entity)) {
        const createdRows = Array.isArray(report.createdRows) ? report.createdRows as Array<{ id?: unknown }> : [];
        const createdIds = createdRows.map((row) => row.id).filter((value): value is string =>
          typeof value === "string" && z.string().uuid().safeParse(value).success);
        if (!createdIds.length && Number(report.createdCount ?? 0) > 0) {
          throw new AppError(409, "IMPORT_ROLLBACK_UNAVAILABLE", "This import has no rollback manifest");
        }
        const modelByEntity: Record<string, string> = {
          aquariums: "aquarium", aquariumReadings: "aquariumWaterReading",
          aquariumParameterRanges: "aquariumParameterRange", aquariumCompatibilityRules: "aquariumCompatibilityRule", aquariumWaterChanges: "aquariumWaterChange",
          aquariumFilterMaintenances: "aquariumFilterMaintenance", aquariumProductDosages: "aquariumProductDosing",
          aquariumPopulations: "aquariumPopulation", aquariumPopulationMovements: "aquariumPopulationMovement", aquariumPopulationIndividuals: "aquariumPopulationIndividual",
          aquariumQuarantines: "aquariumQuarantine", aquariumTreatments: "aquariumTreatment",
          aquariumReproductions: "aquariumReproduction", aquariumFeedingRecords: "aquariumFeedingRecord",
          aquariumFryBatches: "aquariumFryBatch", aquariumFryObservations: "aquariumFryObservation",
          aquariumFryLosses: "aquariumFryLoss", aquariumFryIndividuals: "aquariumFryIndividual", aviaries: "aviary", aviaryNotes: "aviaryNote",
          aviaryMaintenance: "aviaryMaintenance", aviaryMovements: "aviaryMovement", aviaryBirds: "aviaryBird",
          birdProfiles: "birdProfile", birdBreedingPairs: "birdBreedingPair",
          companionCareRecords: "companionCareRecord", companionCareLogs: "companionCareLog",
          companionPolicies: "companionPolicy", companionReproductions: "companionReproduction",
          companionLitters: "companionLitter", companionLitterPuppies: "companionLitterPuppy",
          companionPuppyWeights: "companionPuppyWeight", companionPuppyEvents: "companionPuppyEvent",
        };
        const delegates = tx as unknown as Record<string, {
          deleteMany(args: { where: { id: { in: string[] } } }): Promise<{ count: number }>;
        }>;
        const delegate = delegates[modelByEntity[entity]!];
        if (!delegate) throw new AppError(409, "IMPORT_ROLLBACK_UNSUPPORTED", "This import type does not support rollback");
        const assertNoDependents = async (label: string, checks: Array<Promise<number>>) => {
          const counts = await Promise.all(checks);
          if (counts.some((count) => count > 0)) {
            throw new AppError(409, "IMPORT_ROLLBACK_CONFLICT", "Cannot roll back " + label + " while dependent records exist. Roll back the dependent imports first.");
          }
        };
        if (entity === "aquariums") {
          await assertNoDependents("aquariums", [
            tx.aquariumWaterReading.count({ where: { aquariumId: { in: createdIds } } }),
            tx.aquariumParameterRange.count({ where: { aquariumId: { in: createdIds } } }),
            tx.aquariumWaterChange.count({ where: { aquariumId: { in: createdIds } } }),
            tx.aquariumFilterMaintenance.count({ where: { aquariumId: { in: createdIds } } }),
            tx.aquariumProductDosing.count({ where: { aquariumId: { in: createdIds } } }),
            tx.aquariumPopulation.count({ where: { aquariumId: { in: createdIds } } }),
            tx.aquariumPopulationMovement.count({ where: { OR: [{ fromAquariumId: { in: createdIds } }, { toAquariumId: { in: createdIds } }] } }),
            tx.aquariumQuarantine.count({ where: { aquariumId: { in: createdIds } } }),
            tx.aquariumTreatment.count({ where: { aquariumId: { in: createdIds } } }),
            tx.aquariumReproduction.count({ where: { aquariumId: { in: createdIds } } }),
            tx.aquariumFeedingRecord.count({ where: { aquariumId: { in: createdIds } } }),
            tx.aquariumFryBatch.count({ where: { aquariumId: { in: createdIds } } }),
          ]);
        } else if (entity === "aviaries") {
          await assertNoDependents("aviaries", [
            tx.aviaryNote.count({ where: { aviaryId: { in: createdIds } } }),
            tx.aviaryMaintenance.count({ where: { aviaryId: { in: createdIds } } }),
            tx.aviaryMovement.count({ where: { OR: [{ fromAviaryId: { in: createdIds } }, { toAviaryId: { in: createdIds } }] } }),
            tx.aviaryBird.count({ where: { aviaryId: { in: createdIds } } }),
          ]);
        } else if (entity === "aquariumPopulations") {
          await assertNoDependents("aquarium populations", [
            tx.aquariumPopulationIndividual.count({ where: { populationId: { in: createdIds } } }),
            tx.aquariumFeedingRecord.count({ where: { populationId: { in: createdIds } } }),
          ]);
        } else if (entity === "aquariumReproductions") {
          await assertNoDependents("aquarium reproductions", [
            tx.aquariumFryBatch.count({ where: { reproductionId: { in: createdIds } } }),
          ]);
        } else if (entity === "aquariumFryBatches") {
          await assertNoDependents("aquarium fry batches", [
            tx.aquariumFryObservation.count({ where: { batchId: { in: createdIds } } }),
            tx.aquariumFryLoss.count({ where: { batchId: { in: createdIds } } }),
            tx.aquariumFryIndividual.count({ where: { batchId: { in: createdIds } } }),
          ]);
        } else if (entity === "companionReproductions") {
          await assertNoDependents("companion reproductions", [
            tx.companionLitter.count({ where: { reproductionId: { in: createdIds } } }),
          ]);
        } else if (entity === "companionLitters") {
          await assertNoDependents("companion litters", [
            tx.companionLitterPuppy.count({ where: { litterId: { in: createdIds } } }),
          ]);
        } else if (entity === "companionLitterPuppies") {
          await assertNoDependents("individual puppies", [
            tx.companionPuppyWeight.count({ where: { puppyId: { in: createdIds } } }),
            tx.companionPuppyEvent.count({ where: { puppyId: { in: createdIds } } }),
          ]);
        }
        if (entity === "birdBreedingPairs") {
          const relatedRows = Array.isArray(report.createdRelatedRows)
            ? report.createdRelatedRows as Array<{ model?: unknown; id?: unknown }> : [];
          const cycleIds = relatedRows.filter((row) => row.model === "reproductionCycle")
            .map((row) => row.id).filter((value): value is string =>
              typeof value === "string" && z.string().uuid().safeParse(value).success);
          if (cycleIds.length) {
            await assertNoDependents("generated reproduction cycles", [
              tx.reproductiveEvent.count({ where: { cycleId: { in: cycleIds } } }),
              tx.clutch.count({ where: { cycleId: { in: cycleIds } } }),
              tx.offspringBatch.count({ where: { cycleId: { in: cycleIds } } }),
            ]);
          }
        }
        if (entity === "companionCareRecords" || entity === "companionPolicies") {
          const relatedRows = Array.isArray(report.createdRelatedRows)
            ? report.createdRelatedRows as Array<{ model?: unknown; id?: unknown }> : [];
          const taskIds = relatedRows.filter((row) => row.model === "task").map((row) => row.id);
          const reminderIds = relatedRows.filter((row) => row.model === "reminderRule").map((row) => row.id);
          await deleteByIds(tx.task, taskIds);
          await deleteByIds(tx.reminderRule, reminderIds);
        }
        if (entity === "aquariumFryLosses") {
          const relatedRows = Array.isArray(report.createdRelatedRows)
            ? report.createdRelatedRows as Array<{ model?: unknown; id?: unknown; previous?: Record<string, unknown>; after?: Record<string, unknown> }> : [];
          const counterUpdates = relatedRows.filter((row) => row.model === "aquariumFryBatchLossCounter");
          for (const row of counterUpdates.reverse()) {
            if (typeof row.id !== "string" || !row.previous || !row.after) continue;
            const current = await tx.aquariumFryBatch.findFirst({
              where: { id: row.id, aquarium: { is: { userId } } },
              select: { currentCount: true, lostCount: true, stage: true },
            });
            if (!current || current.currentCount !== row.after.currentCount
              || current.lostCount !== row.after.lostCount
              || current.stage !== (row.after.stage ?? row.previous.stage)) {
              throw new AppError(409, "IMPORT_ROLLBACK_CONFLICT", "The fry batch changed after this loss import; the counters were not restored");
            }
            await tx.aquariumFryBatch.update({
              where: { id: row.id },
              data: {
                currentCount: Number(row.previous.currentCount),
                lostCount: Number(row.previous.lostCount),
                stage: String(row.previous.stage),
              },
            });
          }
        }
        await deleteByIds(delegate, createdIds);
        if (entity === "aquariumPopulationIndividuals" || entity === "aquariumFryIndividuals") {
          const relatedRows = Array.isArray(report.createdRelatedRows)
            ? report.createdRelatedRows as Array<{ model?: unknown; id?: unknown; previous?: Record<string, unknown>; after?: Record<string, unknown> }> : [];
          const movementIds = relatedRows.filter((row) => row.model === "aquariumPopulationMovement").map((row) => row.id);
          await deleteByIds(tx.aquariumPopulationMovement, movementIds);

          if (entity === "aquariumPopulationIndividuals") {
            const counterUpdates = relatedRows.filter((row) => row.model === "aquariumPopulationQuantity");
            for (const row of counterUpdates.reverse()) {
              if (typeof row.id !== "string" || !row.previous || !row.after) continue;
              const current = await tx.aquariumPopulation.findFirst({
                where: { id: row.id, aquarium: { is: { userId } } }, select: { quantity: true },
              });
              if (!current || current.quantity !== row.after.quantity) {
                throw new AppError(409, "IMPORT_ROLLBACK_CONFLICT", "The aquarium population changed after this individual-link import; its quantity was not restored");
              }
              await tx.aquariumPopulation.update({
                where: { id: row.id }, data: { quantity: Number(row.previous.quantity) },
              });
            }
          } else {
            const populationIndividualIds = relatedRows.filter((row) => row.model === "aquariumPopulationIndividual").map((row) => row.id);
            await deleteByIds(tx.aquariumPopulationIndividual, populationIndividualIds);

            const counterUpdates = relatedRows.filter((row) => row.model === "aquariumFryBatchConversionCounter");
            for (const row of counterUpdates.reverse()) {
              if (typeof row.id !== "string" || !row.previous || !row.after) continue;
              const current = await tx.aquariumFryBatch.findFirst({
                where: { id: row.id, aquarium: { is: { userId } } },
                select: { currentCount: true, convertedCount: true, stage: true },
              });
              if (!current || current.currentCount !== row.after.currentCount
                || current.convertedCount !== row.after.convertedCount || current.stage !== row.after.stage) {
                throw new AppError(409, "IMPORT_ROLLBACK_CONFLICT", "The fry batch changed after this individual-link import; its counters were not restored");
              }
              await tx.aquariumFryBatch.update({
                where: { id: row.id },
                data: {
                  currentCount: Number(row.previous.currentCount),
                  convertedCount: Number(row.previous.convertedCount),
                  stage: String(row.previous.stage),
                },
              });
            }

            const importedPopulationIds = relatedRows.filter((row) => row.model === "aquariumPopulation").map((row) => row.id);
            const safePopulationIds = importedPopulationIds.filter((value): value is string =>
              typeof value === "string" && z.string().uuid().safeParse(value).success);
            if (safePopulationIds.length) {
              await assertNoDependents("aquarium populations created by this fry import", [
                tx.aquariumPopulationIndividual.count({ where: { populationId: { in: safePopulationIds } } }),
                tx.aquariumFeedingRecord.count({ where: { populationId: { in: safePopulationIds } } }),
              ]);
              await deleteByIds(tx.aquariumPopulation, safePopulationIds);
            }
          }
        }
        if (entity === "aquariumPopulationMovements") {
          const relatedRows = Array.isArray(report.createdRelatedRows)
            ? report.createdRelatedRows as Array<{ model?: unknown; id?: unknown; previous?: Record<string, unknown>; after?: Record<string, unknown> }> : [];
          const counterUpdates = relatedRows.filter((row) => row.model === "aquariumPopulationQuantity");
          for (const row of counterUpdates.reverse()) {
            if (typeof row.id !== "string" || !row.previous || !row.after) continue;
            const current = await tx.aquariumPopulation.findFirst({
              where: { id: row.id, aquarium: { is: { userId } } }, select: { quantity: true },
            });
            if (!current || current.quantity !== row.after.quantity) {
              throw new AppError(409, "IMPORT_ROLLBACK_CONFLICT", "An aquarium population changed after this movement import; its quantity was not restored");
            }
            await tx.aquariumPopulation.update({
              where: { id: row.id }, data: { quantity: Number(row.previous.quantity) },
            });
          }
          const createdPopulationIds = relatedRows.filter((row) => row.model === "aquariumPopulation").map((row) => row.id);
          const safePopulationIds = createdPopulationIds.filter((value): value is string =>
            typeof value === "string" && z.string().uuid().safeParse(value).success);
          if (safePopulationIds.length) {
            await assertNoDependents("aquarium populations created by this movement import", [
              tx.aquariumPopulationIndividual.count({ where: { populationId: { in: safePopulationIds } } }),
              tx.aquariumFeedingRecord.count({ where: { populationId: { in: safePopulationIds } } }),
            ]);
            await deleteByIds(tx.aquariumPopulation, safePopulationIds);
          }
        }
        if (entity === "birdBreedingPairs") {
          const relatedRows = Array.isArray(report.createdRelatedRows)
            ? report.createdRelatedRows as Array<{ model?: unknown; id?: unknown }> : [];
          const cycleIds = relatedRows.filter((row) => row.model === "reproductionCycle").map((row) => row.id);
          await deleteByIds(tx.reproductionCycle, cycleIds);
        }
        if (entity === "aviaryBirds") {
          const relatedRows = Array.isArray(report.createdRelatedRows)
            ? report.createdRelatedRows as Array<{ model?: unknown; id?: unknown }> : [];
          const movementIds = relatedRows.filter((row) => row.model === "aviaryMovement").map((row) => row.id);
          await deleteByIds(tx.aviaryMovement, movementIds);
        }
      } else {
        throw new AppError(409, "IMPORT_ROLLBACK_UNSUPPORTED", "This import type does not support rollback");
      }
      await tx.auditEvent.create({
        data: { userId, action: "import.rolled_back", entityType: "import_job", entityId: jobId,
          metadata: { entityType: entity, deletedCount } },
      });
      await tx.importJob.update({ where: { id: jobId }, data: { status: "rolled_back", leaseToken: null, processingStartedAt: null } });
      return { status: "rolled_back", deletedCount };
    }, { maxWait: 10_000, timeout: 120_000 });
    res.status(200).json({ importId: jobId, ...outcome });
  });

  router.get("/:id", requireSession, async (req, res) => {
    const userId = authId(res);
    const id = parseUuid(req.params.id!);
    const job = await prisma.importJob.findFirst({ where: { id, userId } });
    if (!job) throw new AppError(404, "IMPORT_NOT_FOUND", "Import not found");
    res.status(200).json({
      importId: job.id,
      entityType: job.entityType,
      status: job.status,
      totalRows: job.totalRows,
      createdCount: job.createdCount,
      skippedCount: job.skippedCount,
      errorCount: job.errorCount,
      attempts: job.attempts,
      lastErrorCode: job.lastErrorCode,
      expiresAt: job.expiresAt,
      ...(req.query.statusOnly === "true" ? {} : { report: job.report }),
    });
  });

  router.post("/:id/confirm", requireSession, persistentRateLimit(30, "import-confirm"), async (req, res, next: NextFunction) => {
    const userId = authId(res);
    const id = parseUuid(req.params.id!);
    const body = z.object({ allowPossibleDuplicates: z.boolean().optional().default(false) }).strict().safeParse(req.body ?? {});
    if (!body.success) throw new AppError(400, "VALIDATION_ERROR", "Request validation failed");
    const current = await prisma.importJob.findFirst({ where: { id, userId } });
    if (!current) throw new AppError(404, "IMPORT_NOT_FOUND", "Import not found");
    if (current.entityType !== "animals") { next(); return; }
    if (current.status !== "preview" || current.expiresAt <= new Date()) {
      throw new AppError(409, "IMPORT_NOT_CONFIRMABLE", "The import preview is no longer available");
    }
    const report = readReport(current.report);
    if (report.missingFields?.length) {
      throw new AppError(409, "IMPORT_REQUIRED_COLUMNS", "Map all required columns before confirming the import", {
        missingFields: report.missingFields,
      });
    }
    if (report.validRows.length === 0) {
      throw new AppError(409, "IMPORT_NO_VALID_ROWS", "There are no valid rows to import", {
        invalidRows: report.errors.length,
      });
    }
    if (report.potentialDuplicates.length > 0 && !body.data.allowPossibleDuplicates) {
      throw new AppError(409, "IMPORT_DUPLICATES_REQUIRE_CONFIRMATION", "Possible name/species duplicates require explicit confirmation", {
        possibleDuplicates: report.potentialDuplicates,
      });
    }
    const queued = await prisma.importJob.updateMany({
      where: { id, userId, entityType: "animals", status: "preview", expiresAt: { gt: new Date() } },
      data: {
        status: "queued", allowPossibleDuplicates: body.data.allowPossibleDuplicates,
        attempts: 0, processingStartedAt: null, leaseToken: null, lastErrorCode: null,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
    if (queued.count !== 1) throw new AppError(409, "IMPORT_NOT_CONFIRMABLE", "The import has already been confirmed or expired");
    res.status(202).json({ importId: id, status: "queued", createdCount: 0, skippedCount: current.errorCount, errorCount: current.errorCount });
  });

  return router;
}

