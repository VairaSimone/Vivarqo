import { Router, raw } from "express";
import { z } from "zod";
import { AppError } from "../../errors/app-error.js";
import { prisma } from "../../db/prisma.js";
import { requireSession, type AuthContext } from "../auth/session.js";
import { persistentRateLimit } from "../../middleware/persistent-rate-limit.js";
import { parseAnimalFile } from "../animals/animal-file-parser.js";
import { resolveImportColumnMapping } from "../animals/import-column-mapping.js";
import { sameGeneticSpecies } from "./genetic-starter-packs.js";

const uploadBody = raw({
  type: ["text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/octet-stream"],
  limit: "25mb",
});
const uuid = z.string().uuid();
const categories = ["reptiles", "fish", "birds", "dogs_cats"] as const;
type AnimalCategory = typeof categories[number];
const categorySchema = z.enum(categories);
const dateTime = z.string().datetime({ offset: true });
const optionalText = (max = 10_000) => z.string().trim().max(max).nullable().optional();

type Definition = {
  model: string;
  categories: AnimalCategory[];
  fields: string[];
  required: string[][];
  schema: z.ZodTypeAny;
  numbers?: string[];
  booleans?: string[];
  timestamps?: string[];
  json?: string[];
  unique?: string[][];
};
const allCategories: AnimalCategory[] = [...categories];

const definitions = {
  healthRecords: {
    model: "healthRecord",
    categories: ["reptiles", "birds"],
    fields: ["animalId", "animalIdentifier", "recordType", "status", "occurredAt", "title", "symptoms", "diagnosis",
      "suspectedCondition", "veterinarian", "clinic", "medication", "dosage", "frequency", "treatmentStartAt",
      "treatmentEndAt", "nextDueAt", "notes"],
    required: [["animalId", "animalIdentifier"], ["recordType"], ["occurredAt"], ["title"]],
    timestamps: ["occurredAt", "treatmentStartAt", "treatmentEndAt", "nextDueAt"],
    schema: z.object({
      animalId: uuid,
      recordType: z.enum(["symptom", "visit", "diagnosis", "suspicion", "treatment", "antiparasitic", "checkup", "vaccination"]),
      status: z.enum(["ongoing", "resolved", "chronic"]).default("ongoing"),
      occurredAt: dateTime,
      title: z.string().trim().min(1).max(160),
      symptoms: optionalText(), diagnosis: optionalText(), suspectedCondition: optionalText(),
      veterinarian: optionalText(160), clinic: optionalText(160), medication: optionalText(160),
      dosage: optionalText(120), frequency: optionalText(120),
      treatmentStartAt: dateTime.nullable().optional(), treatmentEndAt: dateTime.nullable().optional(),
      nextDueAt: dateTime.nullable().optional(), notes: optionalText(20_000),
    }).strict().refine((value) => !value.treatmentEndAt || !value.treatmentStartAt
      || Date.parse(value.treatmentEndAt) >= Date.parse(value.treatmentStartAt),
    { path: ["treatmentEndAt"], message: "Treatment end must not precede its start" }),
  },
  geneticGenes: {
    model: "geneticGene", categories: ["reptiles"],
    fields: ["species", "symbol", "name", "description"],
    required: [["species"], ["symbol"], ["name"]],
    unique: [["species", "symbol"]],
    schema: z.object({
      species: z.string().trim().min(1).max(160),
      symbol: z.string().trim().min(1).max(40),
      name: z.string().trim().min(1).max(160),
      description: optionalText(),
    }).strict(),
  },
  geneticLoci: {
    model: "geneticLocus", categories: ["reptiles"],
    fields: ["geneId", "geneSpecies", "geneSymbol", "symbol", "name", "inheritanceMode", "description", "phenotypeRules"],
    required: [["geneId", "geneSymbol"], ["symbol"], ["name"], ["inheritanceMode"]],
    unique: [["geneId", "symbol"]],
    json: ["phenotypeRules"],
    schema: z.object({
      geneId: uuid,
      symbol: z.string().trim().min(1).max(40),
      name: z.string().trim().min(1).max(160),
      inheritanceMode: z.enum(["autosomal_recessive", "dominant", "incomplete_dominant", "codominant"]),
      description: optionalText(),
      phenotypeRules: z.record(z.string(), z.string().trim().min(1).max(240)).nullable().optional(),
    }).strict(),
  },
  geneticAlleles: {
    model: "geneticAllele", categories: ["reptiles"],
    fields: ["locusId", "geneSpecies", "geneSymbol", "locusSymbol", "symbol", "name", "description", "isReference"],
    required: [["locusId", "locusSymbol"], ["symbol"], ["name"]],
    booleans: ["isReference"],
    unique: [["locusId", "symbol"]],
    schema: z.object({
      locusId: uuid,
      symbol: z.string().trim().min(1).max(24),
      name: z.string().trim().min(1).max(120),
      description: optionalText(),
      isReference: z.boolean().default(false),
    }).strict(),
  },
  animalGeneticTraits: {
    model: "animalGeneticTrait", categories: ["reptiles"],
    fields: ["animalId", "animalIdentifier", "traitName", "traitValue", "sourceAnimalId", "sourceAnimalIdentifier",
      "confidenceNote", "inheritanceMode", "genotype", "phenotypeRules", "certainty", "locusId", "geneSpecies",
      "geneSymbol", "locusSymbol", "theoreticalGenotype", "observedPhenotype", "confirmedGenotype"],
    required: [["animalId", "animalIdentifier"], ["traitName"], ["traitValue"]],
    json: ["phenotypeRules"],
    schema: z.object({
      animalId: uuid,
      traitName: z.string().trim().min(1).max(160),
      traitValue: z.string().trim().min(1).max(240),
      sourceAnimalId: uuid.nullable().optional(),
      confidenceNote: optionalText(10_000),
      inheritanceMode: z.enum(["autosomal_recessive", "incomplete_dominant", "dominant", "codominant"]).nullable().optional(),
      genotype: z.string().max(32).regex(/^(?:[A-Za-z]{2}|(?:[A-Za-z][A-Za-z0-9_-]{0,11}|\?)\|(?:[A-Za-z][A-Za-z0-9_-]{0,11}|\?))$/).nullable().optional(),
      phenotypeRules: z.record(z.string(), z.string().trim().min(1).max(240)).nullable().optional(),
      certainty: z.enum(["confirmed", "visual", "possible", "carrier", "unverified"]).default("unverified"),
      locusId: uuid.nullable().optional(),
      theoreticalGenotype: z.string().max(64).nullable().optional(),
      observedPhenotype: z.string().trim().max(240).nullable().optional(),
      confirmedGenotype: z.string().max(64).nullable().optional(),
    }).strict(),
  },
  tasks: {
    model: "task", categories: allCategories,
    fields: ["animalId", "animalIdentifier", "title", "description", "category", "dueAt", "status", "completedAt"],
    required: [["title"], ["category"], ["dueAt"]],
    timestamps: ["dueAt", "completedAt"],
    schema: z.object({
      animalId: uuid.nullable().optional(),
      title: z.string().trim().min(1).max(160),
      description: optionalText(),
      category: z.enum(["feeding", "weighing", "shed_check", "cleaning", "reproduction", "incubation", "document", "inventory", "health", "custom"]),
      dueAt: dateTime,
      status: z.enum(["open", "completed", "dismissed"]).default("open"),
      completedAt: dateTime.nullable().optional(),
    }).strict().refine((value) => value.status !== "completed" || Boolean(value.completedAt),
      { path: ["completedAt"], message: "Completed tasks require a completion date" }),
  },
  reminderRules: {
    model: "reminderRule", categories: allCategories,
    fields: ["animalId", "animalIdentifier", "title", "description", "category", "intervalDays", "nextDueAt", "isEnabled"],
    required: [["title"], ["category"], ["intervalDays"], ["nextDueAt"]],
    numbers: ["intervalDays"], booleans: ["isEnabled"], timestamps: ["nextDueAt"],
    schema: z.object({
      animalId: uuid.nullable().optional(),
      title: z.string().trim().min(1).max(160),
      description: optionalText(),
      category: z.enum(["feeding", "weighing", "shed_check", "cleaning", "reproduction", "incubation", "document", "inventory", "health", "custom"]),
      intervalDays: z.number().int().min(1).max(3650),
      nextDueAt: dateTime,
      isEnabled: z.boolean().default(true),
    }).strict(),
  },
  animalTags: {
    model: "animalTag", categories: allCategories,
    fields: ["name", "color"],
    required: [["name"]],
    unique: [["slug"]],
    schema: z.object({
      name: z.string().trim().min(1).max(60),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#64748b"),
    }).strict(),
  },
  animalTagAssignments: {
    model: "animalTagAssignment", categories: allCategories,
    fields: ["animalId", "animalIdentifier", "tagId", "tagName"],
    required: [["animalId", "animalIdentifier"], ["tagId", "tagName"]],
    unique: [["animalId", "tagId"]],
    schema: z.object({ animalId: uuid, tagId: uuid }).strict(),
  },
  speciesTemplates: {
    model: "speciesTemplate", categories: allCategories,
    fields: ["name", "category", "species", "speciesId", "defaults"],
    required: [["name"], ["category"], ["species"]],
    json: ["defaults"],
    schema: z.object({
      name: z.string().trim().min(1).max(120),
      category: categorySchema,
      species: z.string().trim().min(1).max(160),
      speciesId: uuid.nullable().optional(),
      defaults: z.record(z.string(), z.unknown()).default({}),
    }).strict(),
  },
  customFieldDefinitions: {
    model: "customFieldDefinition", categories: allCategories,
    fields: ["category", "speciesTemplateId", "speciesTemplateName", "speciesTemplateSpecies", "key", "label",
      "fieldType", "options", "unit", "isSearchable", "isRequired", "sortOrder"],
    required: [["category"], ["key"], ["label"], ["fieldType"]],
    numbers: ["sortOrder"], booleans: ["isSearchable", "isRequired"], json: ["options"],
    unique: [["category", "key"]],
    schema: z.object({
      category: categorySchema,
      speciesTemplateId: uuid.nullable().optional(),
      key: z.string().trim().min(1).max(60).regex(/^[a-zA-Z][a-zA-Z0-9_]*$/),
      label: z.string().trim().min(1).max(120),
      fieldType: z.enum(["text", "number", "date", "select", "multi_select", "boolean"]),
      options: z.array(z.string().trim().min(1).max(120)).max(100).nullable().optional(),
      unit: z.string().trim().max(24).nullable().optional(),
      isSearchable: z.boolean().default(true),
      isRequired: z.boolean().default(false),
      sortOrder: z.number().int().min(0).max(10_000).default(0),
    }).strict().superRefine((value, ctx) => {
      if ((value.fieldType === "select" || value.fieldType === "multi_select")
        && (!value.options?.length || new Set(value.options).size !== value.options.length)) {
        ctx.addIssue({ code: "custom", path: ["options"], message: "Select fields require unique options" });
      }
    }),
  },
  animalCustomFieldValues: {
    model: "animalCustomFieldValue", categories: allCategories,
    fields: ["animalId", "animalIdentifier", "fieldId", "fieldCategory", "fieldKey", "value"],
    required: [["animalId", "animalIdentifier"], ["fieldId", "fieldKey"], ["value"]],
    unique: [["animalId", "fieldId"]],
    schema: z.object({
      animalId: uuid,
      fieldId: uuid,
      value: z.unknown().refine((value) => value !== undefined && value !== null, "A custom field value is required"),
    }).strict(),
  },
} satisfies Record<string, Definition>;

type Entity = keyof typeof definitions;
type Row = { rowNumber: number; record: Record<string, unknown> };
type ImportReport = {
  entityType: Entity;
  fileType: "csv" | "xlsx";
  headers: string[];
  selectedSheet: string | null;
  sheets: string[];
  mappedHeaders: Record<string, string>;
  missingFields: string[][];
  validRows: Row[];
  errors: Array<{ row: number; column: string; reason: string }>;
  possibleDuplicates: Array<{ row: number; duplicateOf: number }>;
  createdRows?: Array<{ row: number; id: string }>;
  createdRelatedRows?: Array<{ model: string; id: string }>;
  createdCount?: number;
  skippedCount?: number;
};
export const extendedImportEntities = Object.keys(definitions) as Entity[];

function normalize(value: string): string {
  return value.toLocaleLowerCase("it-IT").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
}
function slug(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("it-IT")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}
const aliases = Object.create(null) as Record<string, string>;
function addAlias(field: string, ...names: string[]) {
  for (const name of [field, ...names]) aliases[normalize(name)] = field;
}
const aliasDefinitions: Array<[string, ...string[]]> = [
  ["animalId", "id animale"], ["animalIdentifier", "identificativo animale", "codice animale", "microchip", "anello"],
  ["sourceAnimalId", "id animale origine"], ["sourceAnimalIdentifier", "identificativo animale origine"],
  ["recordType", "tipo registrazione", "tipo record"], ["occurredAt", "data evento", "data visita", "data registrazione"],
  ["nextDueAt", "prossima scadenza", "prossimo controllo"], ["treatmentStartAt", "inizio terapia"], ["treatmentEndAt", "fine terapia"],
  ["geneId", "id gene"], ["geneSpecies", "specie gene"], ["geneSymbol", "simbolo gene"], ["locusId", "id locus"],
  ["locusSymbol", "simbolo locus"], ["inheritanceMode", "modalita ereditarieta", "ereditarieta"],
  ["traitName", "nome carattere", "carattere"], ["traitValue", "valore carattere", "valore"],
  ["genotype", "genotipo"], ["theoreticalGenotype", "genotipo teorico"], ["confirmedGenotype", "genotipo confermato"],
  ["observedPhenotype", "fenotipo osservato"], ["phenotypeRules", "regole fenotipo"],
  ["certainty", "attendibilita", "certezza"], ["confidenceNote", "nota attendibilita"],
  ["intervalDays", "intervallo giorni", "ricorrenza giorni"], ["isEnabled", "attivo", "abilitato"],
  ["tagId", "id tag", "id etichetta"], ["tagName", "nome tag", "etichetta", "tag"],
  ["speciesTemplateId", "id modello specie"], ["speciesTemplateName", "nome modello specie"],
  ["speciesTemplateSpecies", "specie modello"], ["fieldId", "id campo"], ["fieldCategory", "categoria campo"],
  ["fieldKey", "chiave campo"], ["fieldType", "tipo campo"], ["isSearchable", "ricercabile"],
  ["isRequired", "obbligatorio"], ["sortOrder", "ordine"], ["options", "opzioni"],
  ["defaults", "valori predefiniti"], ["color", "colore"],
];
for (const [field, ...names] of aliasDefinitions) addAlias(field, ...names);

/** Metadata for the intelligent file classifier; validation stays in this module. */
export const extendedImportDetectionCatalog = Object.entries(definitions).map(([entity, definition]) => ({
  entity,
  fields: definition.fields,
  required: definition.required,
  aliases,
}));

function dateTimeInput(value: string): string {
  const local = /^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(value);
  if (local) {
    const day = Number(local[1]), month = Number(local[2]), year = Number(local[3]);
    const date = new Date(Date.UTC(year, month - 1, day, Number(local[4] ?? 12), Number(local[5] ?? 0), Number(local[6] ?? 0)));
    if (date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day) return date.toISOString();
  }
  if (/^\d{1,6}(?:[.,]\d+)?$/.test(value)) {
    const serial = Number(value.replace(",", "."));
    if (Number.isFinite(serial) && serial >= 1 && serial <= 100_000) {
      const date = new Date(Math.round((serial - 25_569) * 86_400_000));
      if (!Number.isNaN(date.getTime())) return date.toISOString();
    }
  }
  const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (isoDate) {
    const date = new Date(Date.UTC(Number(isoDate[1]), Number(isoDate[2]) - 1, Number(isoDate[3]), 12));
    if (date.getUTCFullYear() === Number(isoDate[1]) && date.getUTCMonth() === Number(isoDate[2]) - 1
      && date.getUTCDate() === Number(isoDate[3])) return date.toISOString();
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
}
function parseJsonCell(value: string): unknown {
  try { return JSON.parse(value) as unknown; } catch { return value; }
}
function sourceRecord(entity: Entity, values: Record<string, string>, map: Record<string, string>): Record<string, unknown> {
  const definition = definitions[entity] as Definition;
  const record = Object.create(null) as Record<string, unknown>;
  const valuesByHeader = new Map(Object.entries(values));
  for (const field of definition.fields) {
    const header = Object.hasOwn(map, field) ? map[field] : undefined;
    const rawValue = (header ? valuesByHeader.get(header) : undefined)?.trim() ?? "";
    if (!rawValue) continue;
    if (definition.numbers?.includes(field)) record[field] = Number(rawValue.replace(",", "."));
    else if (definition.booleans?.includes(field)) {
      const normalized = normalize(rawValue);
      record[field] = ["true", "1", "si", "yes", "vero", "attivo", "abilitato"].includes(normalized)
        ? true : ["false", "0", "no", "falso", "nonattivo", "disabilitato"].includes(normalized) ? false : rawValue;
    } else if (definition.timestamps?.includes(field)) record[field] = dateTimeInput(rawValue);
    else if (definition.json?.includes(field)) record[field] = parseJsonCell(rawValue);
    else record[field] = rawValue;
  }
  return record;
}
function readReport(value: unknown): ImportReport {
  if (typeof value !== "object" || value === null || !("validRows" in value)
    || !Array.isArray((value as ImportReport).validRows)) {
    throw new AppError(500, "IMPORT_REPORT_INVALID", "Import preview could not be read");
  }
  return value as ImportReport;
}
function getString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
function uniqueStrings(rows: Row[], ...fields: string[]): string[] {
  return [...new Set(rows.flatMap((row) => fields.map((field) => row.record[field]))
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0))];
}
function collectIds(rows: Row[], ...fields: string[]): string[] {
  return uniqueStrings(rows, ...fields).filter((value) => uuid.safeParse(value).success);
}
function rowError(row: Row, column: string, reason: string) {
  return { row: row.rowNumber, column, reason };
}
function validateCustomFieldValue(field: { fieldType: string; options: unknown }, value: unknown): string | null {
  const options = Array.isArray(field.options) ? field.options.filter((item): item is string => typeof item === "string") : [];
  switch (field.fieldType) {
    case "text": return typeof value === "string" && value.length <= 5000 ? null : "Text fields require a string of at most 5,000 characters";
    case "number": return typeof value === "number" && Number.isFinite(value) ? null : "Number fields require a valid number";
    case "date": {
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "Date fields require YYYY-MM-DD";
      const parsed = new Date(value + "T00:00:00.000Z");
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
        ? null : "Date fields require a valid YYYY-MM-DD date";
    }
    case "select": return typeof value === "string" && options.includes(value) ? null : "Value must match one of the configured options";
    case "multi_select": return Array.isArray(value) && value.every((item) => typeof item === "string" && options.includes(item))
      ? null : "Values must be an array of configured options";
    case "boolean": return typeof value === "boolean" ? null : "Boolean fields require true or false";
    default: return "Unsupported custom field type";
  }
}
function keyFor(entity: Entity, record: Record<string, unknown>, fields: string[]): string | null {
  const values = fields.map((field) => record[field]);
  if (values.some((value) => value === undefined || value === null || value === "")) return null;
  return entity + ":" + values.map((value) => typeof value === "string" ? value.trim().toLocaleLowerCase("en") : String(value)).join(":");
}

export async function processQueuedExtendedImport(jobId: string, userId: string, leaseToken: string): Promise<void> {
  const job = await prisma.importJob.findFirst({
    where: { id: jobId, userId, entityType: { in: extendedImportEntities }, status: "processing", leaseToken },
  });
  if (!job) return;
  const report = readReport(job.report);
  const entity = report.entityType;
  const definition = definitions[entity] as Definition;
  await prisma.$transaction(async (tx) => {
    const createdRows: Array<{ row: number; id: string }> = [];
    const createdRelatedRows: Array<{ model: string; id: string }> = [];
    const delegates = tx as unknown as Record<string, { create(args: { data: Record<string, unknown> }): Promise<{ id: string }> }>;
    for (const row of report.validRows) {
      const data = Object.assign(Object.create(null) as Record<string, unknown>, row.record);
      if (entity === "animalTags") {
        const tagSlug = slug(String(data.name ?? ""));
        if (!tagSlug) throw new Error("Tag name must contain letters or numbers");
        data.slug = tagSlug;
      }
      if (entity === "animalGeneticTraits") {
        const created = await tx.animalGeneticTrait.create({ data: data as never });
        const history = await tx.animalGeneticTraitHistory.create({
          data: { traitId: created.id, animalId: created.animalId, changedBy: userId, snapshot: created as never },
          select: { id: true },
        });
        createdRows.push({ row: row.rowNumber, id: created.id });
        createdRelatedRows.push({ model: "animalGeneticTraitHistory", id: history.id });
        continue;
      }
      if (entity === "healthRecords") {
        const created = await tx.healthRecord.create({ data: data as never });
        createdRows.push({ row: row.rowNumber, id: created.id });
        if (created.nextDueAt) {
          const task = await tx.task.create({
            data: {
              userId, animalId: created.animalId, healthRecordId: created.id,
              title: "Controllo sanitario: " + created.title,
              description: created.medication ? "Trattamento/farmaco: " + created.medication : "Controllo sanitario programmato",
              category: "health", dueAt: created.nextDueAt,
            },
            select: { id: true },
          });
          createdRelatedRows.push({ model: "task", id: task.id });
        }
        continue;
      }
      if (entity === "reminderRules") {
        const rule = await tx.reminderRule.create({ data: { ...data, userId } as never });
        createdRows.push({ row: row.rowNumber, id: rule.id });
        if (rule.isEnabled) {
          const task = await tx.task.create({
            data: {
              userId, animalId: rule.animalId, title: rule.title, description: rule.description,
              category: rule.category, dueAt: rule.nextDueAt, reminderRuleId: rule.id,
            },
            select: { id: true },
          });
          createdRelatedRows.push({ model: "task", id: task.id });
        }
        continue;
      }
      if (entity === "geneticAlleles" && data.isReference === true) {
        const currentReference = await tx.geneticAllele.findFirst({
          where: { locusId: data.locusId as string, isReference: true }, select: { id: true },
        });
        if (currentReference) throw new Error("The selected locus already has a reference allele; review the catalog before importing");
      }
      if (definition.model === "animalCustomFieldValue") data.userId = userId;
      if (definition.model === "animalTagAssignment") data.userId = userId;
      if (definition.model === "customFieldDefinition" || definition.model === "speciesTemplate"
        || definition.model === "animalTag" || definition.model === "geneticGene" || definition.model === "task") {
        data.userId = userId;
      }
      for (const field of definition.json ?? []) {
        if (data[field] === null) delete data[field];
      }
      const delegate = delegates[definition.model];
      if (!delegate) throw new Error("Unsupported extended import model: " + definition.model);
      const created = await delegate.create({ data });
      createdRows.push({ row: row.rowNumber, id: created.id });
    }
    await tx.auditEvent.create({
      data: {
        userId, action: "extended_import.confirmed", entityType: "import_job", entityId: jobId,
        metadata: { entityType: entity, created: createdRows.length, errors: report.errors.length },
      },
    });
    const updated = await tx.importJob.updateMany({
      where: { id: jobId, userId, status: "processing", leaseToken },
      data: {
        status: "completed", createdCount: createdRows.length, skippedCount: report.errors.length,
        errorCount: report.errors.length, processingStartedAt: null, leaseToken: null, lastErrorCode: null,
        report: JSON.parse(JSON.stringify({ ...report, createdRows, createdRelatedRows,
          createdCount: createdRows.length, skippedCount: report.errors.length })) as never,
      },
    });
    if (updated.count !== 1) throw new Error("Import processing lease was lost before commit");
  }, { maxWait: 10_000, timeout: 120_000 });
}

export function createExtendedImportRouter() {
  const router = Router();
  router.get("/templates/:entity", requireSession, (req, res, next) => {
    const entity = Array.isArray(req.params.entity) ? req.params.entity[0] : req.params.entity;
    if (!entity || !extendedImportEntities.includes(entity as Entity)) { next(); return; }
    const headers = definitions[entity as Entity].fields;
    const csv = "\uFEFF" + headers.map((header) => '"' + header + '"').join(",") + "\r\n";
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="vivarqo-' + entity + '-template.csv"');
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).send(csv);
  });

  router.post("/", requireSession, (req, res, next) => {
    const entityValue = typeof req.query.entity === "string" ? req.query.entity : "";
    if (!extendedImportEntities.includes(entityValue as Entity)) { next(); return; }
    persistentRateLimit(10, "extended-import-create")(req, res, next);
  }, (req, res, next) => {
    const entityValue = typeof req.query.entity === "string" ? req.query.entity : "";
    if (!extendedImportEntities.includes(entityValue as Entity)) { next(); return; }
    uploadBody(req, res, next);
  }, async (req, res, next) => {
    const entityValue = typeof req.query.entity === "string" ? req.query.entity : "";
    if (!extendedImportEntities.includes(entityValue as Entity)) { next(); return; }
    const entity = entityValue as Entity;
    const definition = definitions[entity] as Definition;
    const auth = res.locals.auth as AuthContext;
    // Capture and narrow the request body once. Express types req.body as any,
    // and re-reading that mutable property after a guard does not give static
    // analyzers a stable Buffer type. Copy only after the runtime check.
    const requestBody: unknown = req.body;
    if (!Buffer.isBuffer(requestBody)) {
      throw new AppError(400, "IMPORT_FILE_REQUIRED", "Upload a CSV or XLSX file as the request body");
    }
    const uploadBuffer: Buffer = Buffer.from(requestBody);
    const account = await prisma.accountConfiguration.findUnique({
      where: { userId: auth.userId }, select: { animalCategories: true },
    });
    const enabled = account?.animalCategories ?? [];
    if (!definition.categories.some((category) => enabled.includes(category))) {
      throw new AppError(403, "ANIMAL_CATEGORY_NOT_ENABLED", "This category is not enabled for the account", {
        category: definition.categories, settingsPath: "/settings/categories",
      });
    }
    const mime = (req.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    const file = parseAnimalFile(uploadBuffer, mime, typeof req.query.sheet === "string" ? req.query.sheet : undefined);
    const entityAliases = Object.assign(Object.create(null) as Record<string, string>, aliases);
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

    const animalIds = collectIds(sourceRows, "animalId", "sourceAnimalId");
    const animalIdentifiers = uniqueStrings(sourceRows, "animalIdentifier", "sourceAnimalIdentifier");
    const speciesIds = collectIds(sourceRows, "speciesId");
    const [animals, genes, loci, tags, templates, fields, speciesCatalog] = await Promise.all([
      animalIds.length || animalIdentifiers.length ? prisma.animal.findMany({
        where: { userId: auth.userId, OR: [
          ...(animalIds.length ? [{ id: { in: animalIds } }] : []),
          ...(animalIdentifiers.length ? [{ identifier: { in: animalIdentifiers, mode: "insensitive" as const } }] : []),
        ] },
        select: { id: true, identifier: true, category: true, species: true, status: true, archivedAt: true },
      }) : Promise.resolve([]),
      prisma.geneticGene.findMany({ where: { userId: auth.userId } }),
      prisma.geneticLocus.findMany({
        where: { gene: { is: { userId: auth.userId } } },
        include: { gene: { select: { id: true, species: true, symbol: true } }, alleles: { select: { symbol: true } } },
      }),
      prisma.animalTag.findMany({ where: { userId: auth.userId } }),
      prisma.speciesTemplate.findMany({ where: { userId: auth.userId } }),
      prisma.customFieldDefinition.findMany({ where: { userId: auth.userId } }),
      speciesIds.length ? prisma.speciesCatalog.findMany({ where: { id: { in: speciesIds } }, select: { id: true, category: true } }) : Promise.resolve([]),
    ]);
    const animalById = new Map(animals.map((animal) => [animal.id, animal]));
    const animalByIdentifier = new Map<string, typeof animals>();
    for (const animal of animals) {
      if (!animal.identifier) continue;
      const key = animal.identifier.trim().toLocaleLowerCase("it-IT");
      animalByIdentifier.set(key, [...(animalByIdentifier.get(key) ?? []), animal]);
    }
    const geneById = new Map(genes.map((gene) => [gene.id, gene]));
    const locusById = new Map(loci.map((locus) => [locus.id, locus]));
    const tagById = new Map(tags.map((tag) => [tag.id, tag]));
    const tagsByName = new Map<string, typeof tags>();
    for (const tag of tags) tagsByName.set(normalize(tag.name), [...(tagsByName.get(normalize(tag.name)) ?? []), tag]);
    const templateById = new Map(templates.map((template) => [template.id, template]));
    const fieldById = new Map(fields.map((field) => [field.id, field]));
    const fieldByKey = new Map<string, typeof fields>();
    const speciesById = new Map(speciesCatalog.map((species) => [species.id, species]));
    for (const field of fields) {
      const key = field.category + ":" + field.key;
      fieldByKey.set(key, [...(fieldByKey.get(key) ?? []), field]);
    }

    const uniqueValues = new Set<string>();
    const existingUnique = new Set<string>();
    const existingRows: Array<{ fields: string[]; rows: Array<Record<string, unknown>> }> = [];
    if (entity === "geneticGenes") {
      const rows = await prisma.geneticGene.findMany({ where: { userId: auth.userId }, select: { species: true, symbol: true } });
      existingRows.push({ fields: ["species", "symbol"], rows });
    } else if (entity === "geneticLoci") {
      const rows = await prisma.geneticLocus.findMany({ where: { gene: { is: { userId: auth.userId } } }, select: { geneId: true, symbol: true } });
      existingRows.push({ fields: ["geneId", "symbol"], rows });
    } else if (entity === "geneticAlleles") {
      const rows = await prisma.geneticAllele.findMany({ where: { locus: { is: { gene: { is: { userId: auth.userId } } } } }, select: { locusId: true, symbol: true } });
      existingRows.push({ fields: ["locusId", "symbol"], rows });
      const references = await prisma.geneticAllele.findMany({
        where: { isReference: true, locus: { is: { gene: { is: { userId: auth.userId } } } } }, select: { locusId: true },
      });
      for (const row of references) existingUnique.add("geneticAlleles:reference:" + row.locusId);
    } else if (entity === "animalTagAssignments") {
      const rows = await prisma.animalTagAssignment.findMany({ where: { userId: auth.userId }, select: { animalId: true, tagId: true } });
      existingRows.push({ fields: ["animalId", "tagId"], rows });
    } else if (entity === "animalTags") {
      const rows = await prisma.animalTag.findMany({ where: { userId: auth.userId }, select: { slug: true } });
      existingRows.push({ fields: ["slug"], rows });
    } else if (entity === "customFieldDefinitions") {
      const rows = await prisma.customFieldDefinition.findMany({ where: { userId: auth.userId }, select: { category: true, key: true } });
      existingRows.push({ fields: ["category", "key"], rows });
    } else if (entity === "animalCustomFieldValues") {
      const rows = await prisma.animalCustomFieldValue.findMany({ where: { userId: auth.userId }, select: { animalId: true, fieldId: true } });
      existingRows.push({ fields: ["animalId", "fieldId"], rows });
    }
    for (const existing of existingRows) {
      for (const row of existing.rows) {
        const values = existing.fields.map((field) => row[field]);
        if (values.some((value) => value === null || value === undefined || value === "")) continue;
        existingUnique.add(entity + ":" + values.map((value) => String(value).trim().toLocaleLowerCase("en")).join(":"));
      }
    }

    const errors: ImportReport["errors"] = [];
    const validRows: Row[] = [];
    const seenRows = new Map<string, number>();
    const possibleDuplicates: ImportReport["possibleDuplicates"] = [];
    for (const source of sourceRows) {
      const record = Object.assign(Object.create(null) as Record<string, unknown>, source.record);
      let issue: { column: string; reason: string } | undefined;
      const resolveAnimal = (idField: string, identifierField: string, allowed?: AnimalCategory[]) => {
        const id = getString(record, idField);
        const identifier = getString(record, identifierField);
        if (!id && !identifier) return undefined;
        const byId = id ? animalById.get(id) : undefined;
        const identifierMatches = identifier
          ? animalByIdentifier.get(identifier.toLocaleLowerCase("it-IT")) ?? []
          : [];
        const animal = byId ?? (identifierMatches.length === 1 ? identifierMatches[0] : undefined);
        if (!animal || (!byId && identifier !== undefined && identifierMatches.length !== 1)) {
          issue = { column: map[idField] ?? map[identifierField] ?? idField, reason: "Animal not found in this account or identifier is ambiguous" };
          return undefined;
        }
        if (allowed && !allowed.includes(animal.category as AnimalCategory)) {
          issue = { column: map[identifierField] ?? map[idField] ?? idField, reason: "Animal belongs to a category not supported by this register" };
          return undefined;
        }
        if (!enabled.includes(animal.category)) {
          issue = { column: map[identifierField] ?? map[idField] ?? idField, reason: "Animal category is not enabled in this workspace" };
          return undefined;
        }
        record[idField] = animal.id;
        delete record[identifierField];
        return animal;
      };
      const resolveGene = () => {
        const id = getString(record, "geneId");
        const species = getString(record, "geneSpecies");
        const symbol = getString(record, "geneSymbol");
        const byId = id ? geneById.get(id) : undefined;
        const matches = byId ? [byId] : genes.filter((gene) =>
          (!species || normalize(gene.species) === normalize(species))
          && Boolean(symbol) && normalize(gene.symbol) === normalize(symbol!));
        if (matches.length !== 1) return undefined;
        record.geneId = matches[0]!.id;
        delete record.geneSpecies; delete record.geneSymbol;
        return matches[0];
      };
      const resolveLocus = () => {
        const id = getString(record, "locusId");
        const geneSpecies = getString(record, "geneSpecies");
        const geneSymbol = getString(record, "geneSymbol");
        const symbol = getString(record, "locusSymbol");
        const byId = id ? locusById.get(id) : undefined;
        const matches = byId ? [byId] : loci.filter((locus) =>
          Boolean(symbol) && normalize(locus.symbol) === normalize(symbol!)
          && (!geneSpecies || normalize(locus.gene.species) === normalize(geneSpecies))
          && (!geneSymbol || normalize(locus.gene.symbol) === normalize(geneSymbol)));
        if (matches.length !== 1) return undefined;
        record.locusId = matches[0]!.id;
        delete record.geneSpecies; delete record.geneSymbol; delete record.locusSymbol;
        return matches[0];
      };

      if (entity === "healthRecords") {
        const animal = resolveAnimal("animalId", "animalIdentifier", ["reptiles", "birds"]);
        if (animal && (animal.status !== "active" || animal.archivedAt)) {
          issue = { column: map.animalIdentifier ?? map.animalId ?? "animalId", reason: "Health records cannot be added to archived animals" };
        }
      } else if (entity === "animalGeneticTraits") {
        const animal = resolveAnimal("animalId", "animalIdentifier", ["reptiles"]);
        let sourceAnimal: typeof animal;
        if (getString(record, "sourceAnimalId") || getString(record, "sourceAnimalIdentifier")) {
          sourceAnimal = resolveAnimal("sourceAnimalId", "sourceAnimalIdentifier");
          if (!sourceAnimal && !issue) issue = { column: map.sourceAnimalIdentifier ?? map.sourceAnimalId ?? "sourceAnimalId", reason: "Source animal not found in this account" };
          if (animal && sourceAnimal?.id === animal.id) issue = { column: map.sourceAnimalIdentifier ?? map.sourceAnimalId ?? "sourceAnimalId", reason: "An animal cannot be its own genetic source" };
        }
        if (getString(record, "locusId") || getString(record, "locusSymbol")) {
          const locus = resolveLocus();
          if (!locus && !issue) issue = { column: map.locusId ?? map.locusSymbol ?? "locusId", reason: "Genetic locus not found or ambiguous; import the gene and locus first" };
          if (locus && animal && !sameGeneticSpecies(locus.gene.species, animal.species)) {
            issue = { column: map.locusId ?? map.locusSymbol ?? "locusId", reason: "Genetic locus species does not match the animal species" };
          }
          if (locus && locus.alleles.length) {
            const allowedAlleles = new Set(locus.alleles.map((allele) => allele.symbol));
            for (const field of ["genotype", "theoreticalGenotype", "confirmedGenotype"]) {
              const genotype = getString(record, field);
              if (!genotype) continue;
              const alleles = genotype.includes("|") ? genotype.split("|").map((part) => part.trim())
                : genotype.length === 2 ? [...genotype] : [];
              if (alleles.length !== 2 || alleles.some((allele) => allele !== "?" && !allowedAlleles.has(allele))) {
                issue = { column: map[field] ?? field, reason: "Genotype contains an allele not defined for this locus" };
                break;
              }
            }
          }
        } else {
          delete record.geneSpecies;
          delete record.geneSymbol;
        }
        if (getString(record, "confirmedGenotype") && record.certainty !== "confirmed") {
          issue = { column: map.confirmedGenotype ?? "confirmedGenotype", reason: "A confirmed genotype requires certainty=confirmed" };
        }
        if (animal && animal.category !== "reptiles") issue = { column: map.animalIdentifier ?? "animalId", reason: "Genetic traits are currently supported for reptiles" };
      } else if (entity === "geneticLoci") {
        const gene = resolveGene();
        if (!gene) issue = { column: map.geneId ?? map.geneSymbol ?? "geneId", reason: "Gene not found or ambiguous; import the gene first" };
      } else if (entity === "geneticAlleles") {
        const locus = resolveLocus();
        if (!locus) issue = { column: map.locusId ?? map.locusSymbol ?? "locusId", reason: "Locus not found or ambiguous; import the gene and locus first" };
        if (locus && record.isReference === true && existingUnique.has("geneticAlleles:reference:" + locus.id)) {
          issue = { column: map.isReference ?? "isReference", reason: "This locus already has a reference allele; only one reference allele is allowed" };
        }
      } else if (entity === "animalTagAssignments") {
        resolveAnimal("animalId", "animalIdentifier");
        const tagId = getString(record, "tagId");
        const tagName = getString(record, "tagName");
        const byId = tagId ? tagById.get(tagId) : undefined;
        const matches = byId ? [byId] : tagName ? (tagsByName.get(normalize(tagName)) ?? []) : [];
        if (matches.length !== 1 && !issue) issue = { column: map.tagId ?? map.tagName ?? "tagId", reason: "Tag not found or ambiguous; import the tag first" };
        if (matches.length === 1) record.tagId = matches[0]!.id;
        delete record.tagName;
      } else if (entity === "tasks" || entity === "reminderRules") {
        const animal = getString(record, "animalId") || getString(record, "animalIdentifier")
          ? resolveAnimal("animalId", "animalIdentifier")
          : undefined;
        if (!animal) record.animalId = null;
        else if (animal.status !== "active" || animal.archivedAt) {
          issue = { column: map.animalIdentifier ?? map.animalId ?? "animalId", reason: "Tasks and reminders can only be linked to active animals" };
        }
      } else if (entity === "speciesTemplates") {
        const speciesId = getString(record, "speciesId");
        const category = getString(record, "category");
        if (speciesId) {
          const species = speciesById.get(speciesId);
          if (!species || species.category !== category) {
            issue = { column: map.speciesId ?? "speciesId", reason: "Species catalogue ID does not exist or belongs to a different category" };
          }
        }
      } else if (entity === "customFieldDefinitions") {
        const category = getString(record, "category");
        if (!category || !enabled.includes(category)) issue = { column: map.category ?? "category", reason: "The custom-field category is not enabled in this workspace" };
        const templateId = getString(record, "speciesTemplateId");
        const templateName = getString(record, "speciesTemplateName");
        if (templateId || templateName) {
          const byId = templateId ? templateById.get(templateId) : undefined;
          const matches = byId ? [byId] : templates.filter((template) => template.category === category
            && normalize(template.name) === normalize(templateName!)
            && (!getString(record, "speciesTemplateSpecies") || normalize(template.species) === normalize(getString(record, "speciesTemplateSpecies")!)));
          if (matches.length !== 1) issue = { column: map.speciesTemplateId ?? map.speciesTemplateName ?? "speciesTemplateId", reason: "Species template not found or ambiguous" };
          else record.speciesTemplateId = matches[0]!.id;
        } else record.speciesTemplateId = null;
        delete record.speciesTemplateName; delete record.speciesTemplateSpecies;
      } else if (entity === "animalCustomFieldValues") {
        const animal = resolveAnimal("animalId", "animalIdentifier");
        const fieldId = getString(record, "fieldId");
        const fieldKey = getString(record, "fieldKey");
        const fieldCategory = getString(record, "fieldCategory") ?? animal?.category;
        const byId = fieldId ? fieldById.get(fieldId) : undefined;
        const matches = byId ? [byId]
          : fieldKey && fieldCategory ? (fieldByKey.get(fieldCategory + ":" + fieldKey) ?? []) : [];
        if (matches.length !== 1 && !issue) issue = { column: map.fieldId ?? map.fieldKey ?? "fieldId", reason: "Custom field not found or ambiguous; import its definition first" };
        if (matches.length === 1) {
          const field = matches[0]!;
          record.fieldId = field.id;
          if (!animal || field.category !== animal.category) issue = { column: map.fieldCategory ?? map.fieldKey ?? "fieldId", reason: "Custom field category does not match the selected animal" };
          else {
            let customValue = record.value;
            if (typeof customValue === "string") {
              if (field.fieldType === "number") {
                customValue = Number(customValue.replace(",", "."));
              } else if (field.fieldType === "boolean") {
                const normalized = normalize(customValue);
                if (["true", "1", "si", "yes", "vero"].includes(normalized)) customValue = true;
                else if (["false", "0", "no", "falso"].includes(normalized)) customValue = false;
              } else if (field.fieldType === "multi_select") {
                try { customValue = JSON.parse(customValue) as unknown; } catch { /* Validation below reports the expected array. */ }
              }
            }
            record.value = customValue;
            const validationError = validateCustomFieldValue(field, customValue);
            if (validationError) issue = { column: map.value ?? "value", reason: validationError };
          }
        }
        delete record.fieldCategory; delete record.fieldKey;
      } else if (entity === "animalTags") {
        const value = getString(record, "name") ?? "";
        const tagSlug = slug(value);
        if (!tagSlug) issue = { column: map.name ?? "name", reason: "Tag name must contain letters or numbers" };
      }

      if (issue) { errors.push(rowError(source, issue.column, issue.reason)); continue; }
      const parsed = definitions[entity].schema.safeParse(record);
      if (!parsed.success) {
        for (const problem of parsed.error.issues) {
          const field = String(problem.path[0] ?? "row");
          errors.push(rowError(source, map[field] ?? field, problem.message));
        }
        continue;
      }
      const validated = parsed.data as Record<string, unknown>;
      if (entity === "animalTags") validated.slug = slug(String(validated.name ?? ""));

      for (const uniqueFields of definition.unique ?? []) {
        const key = keyFor(entity, validated, uniqueFields);
        if (key && (existingUnique.has(key) || uniqueValues.has(key))) {
          issue = { column: map[uniqueFields[0]!] ?? uniqueFields[0]!, reason: "A record with this unique key already exists in the account or this file" };
          break;
        }
        if (key) uniqueValues.add(key);
      }
      if (entity === "geneticAlleles" && validated.isReference === true) {
        const key = "geneticAlleles:reference:" + String(validated.locusId);
        if (existingUnique.has(key) || uniqueValues.has(key)) {
          issue = { column: map.isReference ?? "isReference", reason: "Only one reference allele is allowed per locus" };
        } else uniqueValues.add(key);
      }
      if (issue) { errors.push(rowError(source, issue.column, issue.reason)); continue; }
      const signature = JSON.stringify(validated);
      const firstRow = seenRows.get(signature);
      if (firstRow !== undefined) possibleDuplicates.push({ row: source.rowNumber, duplicateOf: firstRow });
      else seenRows.set(signature, source.rowNumber);
      validRows.push({ rowNumber: source.rowNumber, record: validated });
    }

    const report: ImportReport = {
      entityType: entity, fileType: file.fileType, headers: file.headers, selectedSheet: file.selectedSheet, sheets: file.sheets,
      mappedHeaders: map, missingFields: missing, validRows, errors, possibleDuplicates,
    };
    const job = await prisma.importJob.create({
      data: {
        userId: auth.userId, entityType: entity, storageKey: "database-preview-report", status: "preview",
        totalRows: file.rows.length, skippedCount: errors.length, errorCount: errors.length,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000), report: JSON.parse(JSON.stringify(report)) as never,
      },
      select: { id: true, status: true, expiresAt: true },
    });
    res.status(201).json({
      importId: job.id, entityType: entity, status: job.status, fileType: file.fileType,
      headers: file.headers, unmappedHeaders: mapping.unmappedHeaders, mappedHeaders: map,
      availableFields: definition.fields, requiredFields: definition.required, missingFields: missing,
      sheets: file.sheets, selectedSheet: file.selectedSheet, totalRows: file.rows.length,
      validRows: validRows.length, invalidRows: errors.length, errors, possibleDuplicates,
      preview: validRows.slice(0, 20), expiresAt: job.expiresAt,
    });
  });

  router.post("/:id/confirm", requireSession, persistentRateLimit(30, "extended-import-confirm"), async (req, res, next) => {
    const auth = res.locals.auth as AuthContext;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!id || !uuid.safeParse(id).success) throw new AppError(400, "INVALID_ID", "Invalid import id");
    const job = await prisma.importJob.findFirst({ where: { id, userId: auth.userId } });
    if (!job) throw new AppError(404, "IMPORT_NOT_FOUND", "Import not found");
    if (!extendedImportEntities.includes(job.entityType as Entity)) { next(); return; }
    if (job.status !== "preview" || job.expiresAt <= new Date()) throw new AppError(409, "IMPORT_NOT_CONFIRMABLE", "The import preview is no longer available");
    const report = readReport(job.report);
    if (report.missingFields.length) throw new AppError(409, "IMPORT_REQUIRED_COLUMNS", "Map all required columns before confirming the import");
    if (!report.validRows.length) throw new AppError(409, "IMPORT_NO_VALID_ROWS", "There are no valid rows to import");
    const body = z.object({ allowPossibleDuplicates: z.boolean().optional().default(false) }).strict().safeParse(req.body ?? {});
    if (!body.success) throw new AppError(400, "VALIDATION_ERROR", "Request validation failed");
    if (report.possibleDuplicates.length && !body.data.allowPossibleDuplicates) throw new AppError(409, "IMPORT_DUPLICATES_REQUIRE_CONFIRMATION", "Possible duplicate rows require explicit confirmation");
    const queued = await prisma.importJob.updateMany({
      where: { id, userId: auth.userId, status: "preview", expiresAt: { gt: new Date() } },
      data: {
        status: "queued", allowPossibleDuplicates: body.data.allowPossibleDuplicates,
        attempts: 0, processingStartedAt: null, leaseToken: null, lastErrorCode: null,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
    if (queued.count !== 1) throw new AppError(409, "IMPORT_NOT_CONFIRMABLE", "The import has already been confirmed or expired");
    res.status(202).json({ importId: id, entityType: job.entityType, status: "queued", createdCount: 0, skippedCount: job.errorCount, errorCount: job.errorCount });
  });

  router.post("/:id/undo", requireSession, persistentRateLimit(10, "extended-import-undo"), async (req, res, next) => {
    const auth = res.locals.auth as AuthContext;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!id || !uuid.safeParse(id).success) throw new AppError(400, "INVALID_ID", "Invalid import id");
    const job = await prisma.importJob.findFirst({ where: { id, userId: auth.userId } });
    if (!job) throw new AppError(404, "IMPORT_NOT_FOUND", "Import not found");
    if (!extendedImportEntities.includes(job.entityType as Entity)) { next(); return; }
    if (job.status === "preview" || job.status === "queued") {
      const cancelled = await prisma.importJob.updateMany({
        where: { id, userId: auth.userId, status: job.status },
        data: { status: "cancelled", processingStartedAt: null, leaseToken: null },
      });
      if (!cancelled.count) throw new AppError(409, "IMPORT_NOT_CANCELLABLE", "The import has already started or changed state");
      res.status(200).json({ importId: id, status: "cancelled", deletedCount: 0 });
      return;
    }
    if (job.status !== "completed") throw new AppError(409, "IMPORT_NOT_UNDOABLE", "Only a completed import can be undone");
    const report = readReport(job.report);
    const createdIds = (report.createdRows ?? []).map((row) => row.id);
    const related = report.createdRelatedRows ?? [];
    const taskIds = related.filter((row) => row.model === "task").map((row) => row.id);
    const historyIds = related.filter((row) => row.model === "animalGeneticTraitHistory").map((row) => row.id);
    const entity = report.entityType;

    const outcome = await prisma.$transaction(async (tx) => {
      if (entity === "geneticGenes" && await tx.geneticLocus.count({ where: { geneId: { in: createdIds } } })) {
        throw new AppError(409, "IMPORT_ROLLBACK_CONFLICT", "A genetic locus now uses a gene created by this import");
      }
      if (entity === "geneticLoci") {
        const [alleles, traits] = await Promise.all([
          tx.geneticAllele.count({ where: { locusId: { in: createdIds } } }),
          tx.animalGeneticTrait.count({ where: { locusId: { in: createdIds } } }),
        ]);
        if (alleles || traits) throw new AppError(409, "IMPORT_ROLLBACK_CONFLICT", "A locus created by this import is now used by an allele or animal record");
      }
      if (entity === "animalTags" && await tx.animalTagAssignment.count({ where: { tagId: { in: createdIds } } })) {
        throw new AppError(409, "IMPORT_ROLLBACK_CONFLICT", "A tag created by this import has animal assignments");
      }
      if (entity === "speciesTemplates") {
        const [animalsUsing, fieldsUsing] = await Promise.all([
          tx.animal.count({ where: { speciesTemplateId: { in: createdIds } } }),
          tx.customFieldDefinition.count({ where: { speciesTemplateId: { in: createdIds } } }),
        ]);
        if (animalsUsing || fieldsUsing) throw new AppError(409, "IMPORT_ROLLBACK_CONFLICT", "A species template created by this import is now in use");
      }
      if (entity === "customFieldDefinitions" && await tx.animalCustomFieldValue.count({ where: { fieldId: { in: createdIds } } })) {
        throw new AppError(409, "IMPORT_ROLLBACK_CONFLICT", "A custom field created by this import now has saved values");
      }
      if (entity === "reminderRules" && await tx.task.count({ where: { reminderRuleId: { in: createdIds }, id: { notIn: taskIds } } })) {
        throw new AppError(409, "IMPORT_ROLLBACK_CONFLICT", "A reminder rule created by this import has additional task history");
      }
      if (entity === "healthRecords" && await tx.task.count({ where: { healthRecordId: { in: createdIds }, id: { notIn: taskIds } } })) {
        throw new AppError(409, "IMPORT_ROLLBACK_CONFLICT", "A health record created by this import has additional linked tasks");
      }
      if (taskIds.length) await tx.task.deleteMany({ where: { id: { in: taskIds }, userId: auth.userId } });
      if (historyIds.length) await tx.animalGeneticTraitHistory.deleteMany({ where: { id: { in: historyIds }, changedBy: auth.userId } });

      const modelByEntity: Record<Entity, string> = {
        healthRecords: "healthRecord", geneticGenes: "geneticGene", geneticLoci: "geneticLocus",
        geneticAlleles: "geneticAllele", animalGeneticTraits: "animalGeneticTrait", tasks: "task",
        reminderRules: "reminderRule", animalTags: "animalTag", animalTagAssignments: "animalTagAssignment",
        speciesTemplates: "speciesTemplate", customFieldDefinitions: "customFieldDefinition",
        animalCustomFieldValues: "animalCustomFieldValue",
      };
      const delegates = tx as unknown as Record<string, { deleteMany(args: { where: { id: { in: string[] } } }): Promise<{ count: number }> }>;
      const delegate = delegates[modelByEntity[entity]];
      if (!delegate) throw new AppError(409, "IMPORT_ROLLBACK_UNSUPPORTED", "This import type does not support rollback");
      const deleted = createdIds.length ? await delegate.deleteMany({ where: { id: { in: createdIds } } }) : { count: 0 };
      await tx.auditEvent.create({
        data: { userId: auth.userId, action: "extended_import.rolled_back", entityType: "import_job", entityId: id,
          metadata: { entityType: entity, deleted: deleted.count } },
      });
      const updated = await tx.importJob.updateMany({
        where: { id, userId: auth.userId, status: "completed" },
        data: { status: "rolled_back", leaseToken: null, processingStartedAt: null },
      });
      if (updated.count !== 1) throw new AppError(409, "IMPORT_NOT_UNDOABLE", "The import has already changed state");
      return { status: "rolled_back", deletedCount: deleted.count };
    }, { maxWait: 10_000, timeout: 120_000 });
    res.status(200).json({ importId: id, ...outcome });
  });

  return router;
}
