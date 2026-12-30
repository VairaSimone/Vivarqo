import { Router, raw } from "express";
import { AppError } from "../../errors/app-error.js";
import { requireSession } from "../auth/session.js";
import { persistentRateLimit } from "../../middleware/persistent-rate-limit.js";
import { parseAnimalFile, parseAnimalWorkbook, type ParsedAnimalFile } from "../animals/animal-file-parser.js";
import { resolveImportColumnMapping } from "../animals/import-column-mapping.js";
import { animalImportDetectionCatalog } from "../animals/import.routes.js";
import { careImportDetectionCatalog } from "./care-import.routes.js";
import { domainImportDetectionCatalog } from "./domain-import.routes.js";
import { extendedImportDetectionCatalog } from "./extended-import.routes.js";
import { specialistImportDetectionCatalog } from "./specialist-import.routes.js";

const uploadBody = raw({
  type: ["text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/octet-stream"],
  limit: "25mb",
});

type Catalog = {
  entity: string;
  fields: readonly string[];
  required: readonly (readonly string[])[];
  aliases: Record<string, string>;
};
type Candidate = {
  entityType: string;
  score: number;
  confidence: "high" | "medium";
  matchedFields: string[];
  mappedHeaders: Record<string, string>;
  missingFields: string[][];
};
type WorksheetAnalysis = {
  sheet: string | null;
  rowCount: number;
  headers: string[];
  candidates: Candidate[];
};

const catalog = [
  ...animalImportDetectionCatalog,
  ...careImportDetectionCatalog,
  ...domainImportDetectionCatalog,
  ...extendedImportDetectionCatalog,
  ...specialistImportDetectionCatalog,
] as Catalog[];

export function detectImportCandidates(headers: string[]): Candidate[] {
  if (headers.length === 0) return [];

  const candidates: Candidate[] = catalog.flatMap((definition) => {
    const mapping = resolveImportColumnMapping(
      headers,
      definition.aliases,
      definition.fields,
      definition.required,
      undefined,
    );
    const matchedFields = Object.keys(mapping.mappedHeaders);
    const requiredMatched = definition.required.length - mapping.missingFields.length;

    // One generic column such as "name", "date" or "status" is not enough
    // to decide what the user intended to import.
    if (matchedFields.length < 2 || requiredMatched === 0) return [];

    const score = requiredMatched * 30 + matchedFields.length * 8 - mapping.missingFields.length * 3;
    return [{
      entityType: definition.entity,
      score,
      confidence: "medium" as const,
      matchedFields,
      mappedHeaders: mapping.mappedHeaders,
      missingFields: mapping.missingFields,
    }];
  });

  candidates.sort((a, b) => b.score - a.score || a.entityType.localeCompare(b.entityType));
  const top = candidates.slice(0, 4);
  if (!top.length) return [];

  const separation = top[0]!.score - (top[1]?.score ?? 0);
  top[0] = {
    ...top[0]!,
    confidence: top[0]!.missingFields.length === 0
      && top[0]!.matchedFields.length >= 3
      && separation >= 8
      ? "high" : "medium",
  };
  return top;
}

function analyseFile(file: ParsedAnimalFile): WorksheetAnalysis {
  return {
    sheet: file.selectedSheet,
    rowCount: file.rows.length,
    headers: file.headers,
    candidates: detectImportCandidates(file.headers),
  };
}

export function createIntelligentImportRouter() {
  const router = Router();

  router.post(
    "/analyze",
    requireSession,
    persistentRateLimit(20, "intelligent-import-analyze"),
    uploadBody,
    async (req, res) => {
      if (!Buffer.isBuffer(req.body)) {
        throw new AppError(400, "IMPORT_FILE_REQUIRED", "Upload a CSV or XLSX file as the request body");
      }
      const mime = (req.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      const isXlsx = mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        || req.body.subarray(0, 2).toString("hex") === "504b";
      const parsed = isXlsx
        ? parseAnimalWorkbook(req.body, mime)
        : [parseAnimalFile(req.body, mime)];
      if (parsed.length === 0) {
        throw new AppError(400, "IMPORT_SHEETS_NOT_FOUND", "No worksheets were found in the uploaded file");
      }
      const sheets = parsed.map(analyseFile);
      const detectedSheets = sheets.filter((sheet) => sheet.candidates.length > 0).length;
      res.status(200).json({
        fileType: isXlsx ? "xlsx" : "csv",
        sheets,
        detectedSheets,
        totalSheets: sheets.length,
      });
    },
  );

  return router;
}
