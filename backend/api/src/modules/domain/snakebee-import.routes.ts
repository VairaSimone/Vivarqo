import { Router, raw } from "express";
import { z } from "zod";
import { AppError } from "../../errors/app-error.js";
import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../db/prisma.js";
import { requireSession, type AuthContext } from "../auth/session.js";
import { persistentRateLimit } from "../../middleware/persistent-rate-limit.js";
import { parseAnimalWorkbook, type ParsedAnimalFile } from "../animals/animal-file-parser.js";
import { assertAnimalCapacity, getUserEntitlements } from "./billing-entitlements.js";

const uploadBody = raw({
  type: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/octet-stream"],
  limit: "25mb",
});
const sheetAliases: Record<string, string> = {
  rettili: "animals", testpcr: "pcr", alimentazione: "feedings", eventi: "events",
  riproduzione: "reproductions", cuccioli: "offspring", finanze: "finance", inventariocibo: "inventory",
};
const columnAliases: Record<string, string[]> = {
  name: ["nome", "nomerettile"], species: ["specie"], morph: ["morph", "morphrettile"],
  sex: ["sesso"], status: ["stato"], birthDate: ["datadinascita"],
  breeder: ["riproduttore"], publicProfile: ["profilopubblico"], sold: ["venduto"],
  price: ["prezzo"], purchasePrice: ["prezzoacquisto"], priceCurrency: ["valutaprezzo"],
  purchaseCurrency: ["valutaacquisto"], previousOwner: ["precedenteproprietario"],
  assignee: ["nomeecognomecessionario"], transferDate: ["datacessione"], transferNotes: ["notecessione"],
  deathDate: ["datadecesso"], deathNotes: ["notedecesso"], father: ["padre"], mother: ["madre"],
  reproductionCount: ["numeroriproduzioni"], successes: ["successi"], descendants: ["discendenti"],
  citesNumber: ["numerocites"], citesIssuer: ["enteemittente"], citesDate: ["dataemissionecites"],
  citesIn: ["carico"], citesOut: ["scarico"], citesUrl: ["urldocumentocites"],
  microchip: ["codicemicrochip"], microchipDate: ["dataimpiantomicrochip", "datadiimpiantomicrochip"],
  feedingType: ["tipoalimentazione"], foodUnitWeight: ["pesoperunita"], feedingInterval: ["giornitraipasti"],
  lastFeeding: ["ultimopasto"], nextFeeding: ["prossimopasto", "prossimaalimentazione"], images: ["immaginiurl", "immagini"],
  qrUrl: ["urlqrcode", "urlqr"], label: ["etichetta"], labelColor: ["coloreetichetta"], notes: ["note"],
  animalName: ["nomerettile"], animalMorph: ["morphrettile"],
  pathogen: ["patogenomalattia", "patogeno", "malattia"], testDate: ["datatest"], result: ["risultato"],
  eventType: ["tipoevento"], eventDate: ["dataevento"], weight: ["pesog"], cost: ["costo", "costopasto"],
  costCurrency: ["valutacosto"], costDescription: ["descrizionecosto"], foodType: ["tipoalimento"],
  quantity: ["quantita"], unitWeight: ["pesoperunita", "pesoperunitag"], nextTryDays: ["giorniprimariprovare", "giorniprimadiriprovare"],
  ate: ["hamangiato"], supplements: ["integratori"], medication: ["nomefarmaco"],
  medicationDosage: ["dosaggiofarmaco"], medicationAdministered: ["farmacosomministrato"],
  reproductionYear: ["annoriproduzione", "anno"], morphCombination: ["combinazionemorph"],
  maleMorph: ["morphmaschio"], femaleMorph: ["morphfemmina"], liveBirth: ["nascitavivipara"],
  totalEggs: ["uovapiccolitotali", "uovaepiccolitotali"], fertileEggs: ["uovafertili"],
  hatched: ["schiusi", "nati"], reproductiveOutcome: ["esito"], reproductiveEvents: ["eventiriproduttivi"],
  offspringName: ["nome"], offspringMorph: ["morph"], offspringSex: ["sesso"],
  offspringBirthDate: ["datadinascita"], amount: ["importo"],
  currency: ["valuta"], category: ["categoria"], date: ["data"], description: ["descrizione"], origin: ["origine"],
  movementType: ["tipomovimentoentratauscita", "tipoentratauscita"],
  itemType: ["tipoalimento"], itemWeight: ["pesoperunita", "pesoperunitag"], unitCost: ["costounitario"],
  totalValue: ["valoretotalescorta"], createdAt: ["creatoil"], updatedAt: ["aggiornatoil"],
};

type RowError = { sheet: string; row: number; column: string; reason: string };
type Identifier = { type: string; value: string; note: string | null };
type AnimalRef = { key: string; name: string; species: string; morph: string; sex: string; existingId: string | null };
type AnimalMetadata = {
  animalKey: string; identifiers: Identifier[]; motherName?: string; fatherName?: string;
  motherKey?: string | null; fatherKey?: string | null; transfer?: {
    recipientName: string; transferredAt: string; transferType: string; notes: string | null;
  } | null; tagName?: string; tagColor?: string; nextFeedingAt?: string | null;
};
type NewAnimal = {
  key: string; source: "Rettili" | "Cuccioli"; rowNumber: number; data: Record<string, unknown>;
  motherKey?: string | null; fatherKey?: string | null; cycleKey?: string | null; birthWeight?: number | null;
};
type Report = {
  version: 1;
  sheetSummary: Array<{ sheet: string; total: number; valid: number; errors: number }>;
  totalRows: number; validRows: number; invalidRows: number;
  errors: RowError[]; warnings: string[];
  unsupportedFields: Array<{ sheet: string; field: string; reason: string }>;
  capacity: { current: number; limit: number | null; requested: number; remaining: number | null; exceeded: boolean };
  dateFormat: "DMY" | "MDY";
  animalRefs: AnimalRef[]; animalMetadata: AnimalMetadata[]; newAnimals: NewAnimal[];
  pcr: Array<Record<string, unknown> & { animalKey: string }>;
  feedings: Array<Record<string, unknown> & { animalKey: string }>;
  events: Array<Record<string, unknown> & { animalKey: string }>;
  reproductions: Array<Record<string, unknown> & { cycleKey: string; motherKey: string | null; fatherKey: string | null }>;
  offspring: Array<Record<string, unknown> & { animalKey: string; cycleKey: string }>;
  finance: Array<Record<string, unknown>>;
  inventory: Array<Record<string, unknown>>;
  createdRecords?: Array<{ kind: string; ids: string[] }>;
  importedAnimalCount?: number;
};

const normalize = (value: string) => value.toLocaleLowerCase("it-IT").normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
const clean = (value: string | undefined) => value?.trim() || "";
const identity = (name: string, species: string, morph: string, sex: string) =>
  [name, species, morph, sex].map(normalize).join("|");
function getCell(row: Record<string, string>, field: string, extra: string[] = []): string {
  const keys = [field, ...(columnAliases[field] ?? []), ...extra].map(normalize);
  for (const [header, rawValue] of Object.entries(row)) {
    if (keys.includes(normalize(header)) && clean(rawValue)) return clean(rawValue);
  }
  return "";
}
function numberValue(rawValue: string): number | null {
  if (!rawValue) return null;
  let value = rawValue.replace(/[^\d,.\-]/g, "");
  const comma = value.lastIndexOf(",");
  const dot = value.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) {
    const decimal = comma > dot ? "," : ".";
    value = value.replace(decimal === "," ? /\./g : /,/g, "").replace(decimal, ".");
  } else if (comma >= 0) value = value.replace(/\./g, "").replace(",", ".");
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
function booleanValue(rawValue: string): boolean | null {
  if (!rawValue) return null;
  const value = normalize(rawValue);
  if (["si", "s", "yes", "true", "1", "vero", "attivo"].includes(value)) return true;
  if (["no", "n", "false", "0", "falso", "inattivo"].includes(value)) return false;
  return null;
}
function parseDate(rawValue: string, format: "DMY" | "MDY"): string | null {
  if (!rawValue) return null;
  const value = rawValue.trim();
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(value);
  if (match) {
    const iso = match[1] + "-" + match[2]!.padStart(2, "0") + "-" + match[3]!.padStart(2, "0");
    const date = new Date(iso + "T00:00:00.000Z");
    return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? null : iso;
  }
  match = /^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})$/.exec(value);
  if (match) {
    const first = Number(match[1]), second = Number(match[2]);
    // When one component is >12, its role is unambiguous; otherwise honour the user's locale choice.
    const month = first > 12 ? second : second > 12 ? first : format === "DMY" ? second : first;
    const day = first > 12 ? first : second > 12 ? second : format === "DMY" ? first : second;
    const iso = match[3] + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
    const date = new Date(iso + "T00:00:00.000Z");
    return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? null : iso;
  }
  if (/^\d{4}$/.test(value)) return value + "-01-01";
  if (/^\d{5}(?:\.\d+)?$/.test(value)) {
    const serial = Number(value);
    if (serial > 1 && serial < 100_000) return new Date(Date.UTC(1899, 11, 30) + Math.round(serial * 86_400_000)).toISOString().slice(0, 10);
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}
const atNoon = (date: string) => date + "T12:00:00.000Z";
function sexValue(rawValue: string): string {
  const value = normalize(rawValue);
  if (["m", "maschio", "male"].includes(value)) return "male";
  if (["f", "femmina", "female"].includes(value)) return "female";
  return "unknown";
}
function dietValue(rawValue: string): string {
  const value = normalize(rawValue);
  if (["carnivoro", "carnivora", "carnivore"].includes(value)) return "carnivore";
  if (["erbivoro", "erbivora", "herbivore"].includes(value)) return "herbivore";
  if (["onnivoro", "onnivora", "omnivore"].includes(value)) return "omnivore";
  if (["insettivoro", "insettivora", "insectivore"].includes(value)) return "insectivore";
  if (["piscivoro", "piscivora", "piscivore"].includes(value)) return "piscivore";
  if (["frugivoro", "frugivora", "frugivore"].includes(value)) return "frugivore";
  return "other";
}
function animalStatus(rawStatus: string, sold: boolean | null, deathDate: string | null): string {
  const status = normalize(rawStatus);
  if (deathDate || ["deceduto", "morto", "deceased", "dead"].includes(status)) return "deceased";
  if (sold === true || ["venduto", "sold", "ceduto"].includes(status)) return "sold";
  if (["trasferito", "transferred"].includes(status)) return "transferred";
  return "active"; // Vivarqo's normal animal-creation flow archives records separately.
}
function makeNote(parts: Array<[string, string]>): string {
  return parts.filter((entry) => Boolean(entry[1])).map((entry) => entry[0] + ": " + entry[1]).join("\n");
}
function addError(errors: RowError[], sheet: string, row: number, column: string, reason: string) {
  errors.push({ sheet, row, column, reason });
}
function resolveAnimal(
  refs: AnimalRef[], name: string, morph: string, species: string, sheet: string, row: number, errors: RowError[],
): string | null {
  const matches = refs.filter((ref) => normalize(ref.name) === normalize(name)
    && (!morph || normalize(ref.morph) === normalize(morph))
    && (!species || normalize(ref.species) === normalize(species)));
  if (matches.length === 1) return matches[0]!.key;
  addError(errors, sheet, row, "Nome rettile", matches.length === 0
    ? "Rettile non trovato tra quelli importati o nell'account Vivarqo."
    : "Riferimento non univoco: il nome corrisponde a più rettili. Specificare morph/specie o risolvere i duplicati.");
  return null;
}
function sheetName(file: ParsedAnimalFile): string {
  return normalize(file.selectedSheet ?? "");
}
function unsupportedFields() {
  return [
    { sheet: "Rettili", field: "Profilo pubblico", reason: "Non viene pubblicata automaticamente una scheda: la condivisione pubblica è una scelta privacy separata. Il valore di origine resta nelle note." },
    { sheet: "Rettili", field: "Immagini (URL)", reason: "Gli URL non sono immagini caricate. Vengono conservati nelle note, ma non diventano foto private Vivarqo." },
    { sheet: "Rettili", field: "Peso generale dell'animale", reason: "Questa colonna non è presente nell'Excel SnakeBee. Vengono importati soltanto i pesi registrati nel foglio Eventi e il peso alla nascita nel foglio Cuccioli." },
    { sheet: "Rettili", field: "Data decesso", reason: "Vivarqo usa lo stato deceduto ma non ha un campo data decesso dedicato. La data e le note di decesso vengono conservate nelle note dell'animale." },
    { sheet: "Rettili", field: "Stato archiviato", reason: "Il flusso di creazione non può creare direttamente un animale archiviato. Lo stato originale viene conservato nelle note e la scheda viene importata come attiva." },
    { sheet: "Rettili", field: "URL QR Code", reason: "Vivarqo genera un proprio QR; il vecchio URL esterno non è importato." },
    { sheet: "Rettili", field: "Riproduttore, numero riproduzioni, successi e discendenti", reason: "Non esiste un flag/contatore equivalente. I valori originali vengono conservati nelle note." },
    { sheet: "Rettili", field: "Prezzo, prezzo acquisto e valute", reason: "Non generano movimenti autonomi: il foglio Finanze è la fonte unica per evitare doppioni. Sono conservati nelle note." },
    { sheet: "Rettili", field: "Dettagli CITES e URL documento", reason: "Il numero CITES diventa un identificativo; ente, date, carico/scarico e URL restano nella nota dell'identificativo. Il documento remoto non viene allegato." },
    { sheet: "Alimentazione", field: "Integratori e farmaci", reason: "Non esiste un registro farmaci collegato al pasto: nomi, dosaggi e somministrazione sono conservati nelle note." },
    { sheet: "Alimentazione / Eventi", field: "Costi", reason: "I costi non vengono duplicati qui: vanno importati dal foglio Finanze." },
    { sheet: "Riproduzione", field: "Eventi riproduttivi multilinea", reason: "Sono conservati nelle note del ciclo; senza una struttura certa tipo/data/note non vengono suddivisi in eventi separati." },
    { sheet: "Riproduzione", field: "Uova/piccoli totali, uova fertili e schiusi/nati", reason: "Sono conservati nelle note del ciclo. Non viene creata una covata o un conteggio di uova strutturato perché il foglio non fornisce una data di deposizione né i singoli stati delle uova." },
    { sheet: "Riproduzione", field: "Anno senza data esatta", reason: "Il ciclo richiede una data: viene usato il 1° gennaio dell'anno come riferimento tecnico, dichiarato nelle note." },
    { sheet: "Inventario cibo", field: "Peso unitario, valore totale e valuta", reason: "Il peso e il valore calcolato restano nelle note. Il costo unitario è trasferito al movimento iniziale solo quando la valuta è EUR; le altre valute restano nelle note." },
    { sheet: "Inventario cibo", field: "Data aggiornamento", reason: "Non viene ricostruita come cronologia originale del database; la data di creazione è usata per il movimento di apertura se valida." },
  ];
}
function readReport(value: unknown): Report {
  if (typeof value !== "object" || value === null || !("version" in value) || (value as Report).version !== 1)
    throw new AppError(500, "SNAKEBEE_REPORT_INVALID", "Il report SnakeBee non è leggibile.");
  return value as Report;
}
function slug(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("it-IT").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "snakebee-tag";
}
function tagColor(value: string): string {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  const colors: Record<string, string> = {
    rosso: "#ef4444", red: "#ef4444", verde: "#22c55e", green: "#22c55e",
    blu: "#3b82f6", blue: "#3b82f6", giallo: "#eab308", yellow: "#eab308",
    arancione: "#f97316", orange: "#f97316", viola: "#8b5cf6", purple: "#8b5cf6",
    nero: "#1f2937", black: "#1f2937", bianco: "#e5e7eb", white: "#e5e7eb",
  };
  return colors[normalize(value)] ?? "#64748b";
}
function buildReport(
  files: ParsedAnimalFile[],
  existing: Array<{ id: string; name: string; species: string; morph: string | null; sex: string }>,
  currentAnimalCount: number,
  dateFormat: "DMY" | "MDY",
): Report {
  const errors: RowError[] = [];
  const warnings: string[] = [];
  const byType = new Map<string, ParsedAnimalFile>();
  for (const file of files) {
    const type = sheetAliases[sheetName(file)];
    if (type) byType.set(type, file);
  }
  const missing = Object.entries(sheetAliases).filter((entry) => !byType.has(entry[1])).map((entry) => entry[0]);
  if (missing.length) {
    throw new AppError(400, "SNAKEBEE_SHEETS_MISSING", "Il file deve contenere tutti gli otto fogli SnakeBee.", {
      missingSheets: missing, receivedSheets: files.map((file) => file.selectedSheet),
    });
  }
  const getSheet = (name: string) => byType.get(name)!;
  const parse = (value: string) => parseDate(value, dateFormat);
  const refs: AnimalRef[] = [];
  const newAnimals: NewAnimal[] = [];
  const metadata: AnimalMetadata[] = [];
  const byIdentity = new Map<string, typeof existing>();
  for (const animal of existing) {
    const key = identity(animal.name, animal.species, animal.morph ?? "", animal.sex);
    const list = byIdentity.get(key) ?? [];
    list.push(animal);
    byIdentity.set(key, list);
  }
  const seenBySource: Record<"Rettili" | "Cuccioli", Set<string>> = {
    Rettili: new Set<string>(), Cuccioli: new Set<string>(),
  };
  const addAnimal = (input: {
    source: "Rettili" | "Cuccioli"; row: number; name: string; species: string; morph: string; sex: string;
    data: Record<string, unknown>; motherName?: string; fatherName?: string; transfer?: AnimalMetadata["transfer"];
    identifiers?: Identifier[]; tagName?: string; tagColor?: string; nextFeedingAt?: string | null;
    birthWeight?: number | null; cycleKey?: string | null;
  }): string | null => {
    const key = identity(input.name, input.species, input.morph, input.sex);
    const sourceSeen = seenBySource[input.source];
    if (sourceSeen.has(key)) {
      addError(errors, input.source, input.row, "Nome", "Riga duplicata nello stesso foglio: stesso nome, specie, morph e sesso.");
      return null;
    }
    sourceSeen.add(key);
    const prior = refs.find((ref) => ref.key === key);
    if (prior) {
      // SnakeBee repeats newborn profiles in Rettili and Cuccioli. Reuse the
      // reptile row but retain the birth batch and birth-weight information.
      if (input.source === "Cuccioli") {
        const existingNewborn = newAnimals.find((animal) => animal.key === key);
        if (existingNewborn) {
          existingNewborn.cycleKey = input.cycleKey ?? existingNewborn.cycleKey;
          existingNewborn.birthWeight = input.birthWeight ?? existingNewborn.birthWeight;
          if (!existingNewborn.data.birthDate && input.data.birthDate) existingNewborn.data.birthDate = input.data.birthDate;
        }
      }
      return key;
    }
    const matches = byIdentity.get(key) ?? [];
    if (matches.length > 1) {
      addError(errors, input.source, input.row, "Nome", "Più schede Vivarqo corrispondono a questo rettile; risolvere il duplicato prima dell'importazione.");
      return null;
    }
    refs.push({
      key, name: input.name, species: input.species, morph: input.morph, sex: input.sex,
      existingId: matches[0]?.id ?? null,
    });
    if (!matches.length) newAnimals.push({
      key, source: input.source, rowNumber: input.row, data: input.data,
      motherKey: null, fatherKey: null, cycleKey: input.cycleKey ?? null, birthWeight: input.birthWeight ?? null,
    });
    if (input.source === "Rettili") metadata.push({
      animalKey: key, identifiers: input.identifiers ?? [],
      motherName: input.motherName, fatherName: input.fatherName,
      transfer: input.transfer ?? null, tagName: input.tagName, tagColor: input.tagColor,
      nextFeedingAt: input.nextFeedingAt ?? null,
    });
    return key;
  };

  const reptiles = getSheet("animals");
  for (const row of reptiles.rows) {
    const name = getCell(row.values, "name"), species = getCell(row.values, "species");
    if (!name || !species) { addError(errors, "Rettili", row.rowNumber, !name ? "Nome" : "Specie", "Nome e specie sono obbligatori."); continue; }
    const birthRaw = getCell(row.values, "birthDate"), birthDate = birthRaw ? parse(birthRaw) : null;
    const deathRaw = getCell(row.values, "deathDate"), deathDate = deathRaw ? parse(deathRaw) : null;
    if (birthRaw && !birthDate) { addError(errors, "Rettili", row.rowNumber, "Data di nascita", "Data non valida."); continue; }
    if (deathRaw && !deathDate) warnings.push("Rettili riga " + row.rowNumber + ": data di decesso non valida, conservata come testo.");
    const days = numberValue(getCell(row.values, "feedingInterval"));
    const diet = getCell(row.values, "feedingType");
    const preyWeight = numberValue(getCell(row.values, "foodUnitWeight"));
    const profile: Record<string, unknown> = {};
    if (diet) { profile.feedingType = dietValue(diet); profile.feedingNotes = diet; }
    if (preyWeight !== null && preyWeight > 0) profile.preyWeightG = preyWeight;
    const notes = makeNote([
      ["Note originali", getCell(row.values, "notes")],
      ["Riproduttore SnakeBee", getCell(row.values, "breeder")],
      ["Profilo pubblico SnakeBee", getCell(row.values, "publicProfile")],
      ["Prezzo", getCell(row.values, "price")], ["Valuta prezzo", getCell(row.values, "priceCurrency")],
      ["Prezzo acquisto", getCell(row.values, "purchasePrice")], ["Valuta acquisto", getCell(row.values, "purchaseCurrency")],
      ["Data impianto microchip", getCell(row.values, "microchipDate")],
      ["Data decesso", deathDate ?? deathRaw], ["Note decesso", getCell(row.values, "deathNotes")],
      ["Cessionario SnakeBee", getCell(row.values, "assignee")],
      ["Data cessione SnakeBee", getCell(row.values, "transferDate")],
      ["Note cessione SnakeBee", getCell(row.values, "transferNotes")],
      ["Prossimo pasto SnakeBee", getCell(row.values, "nextFeeding")],
      ["Numero riproduzioni", getCell(row.values, "reproductionCount")],
      ["Successi", getCell(row.values, "successes")], ["Discendenti", getCell(row.values, "descendants")],
      ["Colore etichetta originale", getCell(row.values, "labelColor")],
      ["URL immagini SnakeBee", getCell(row.values, "images")],
      ["URL QR Code SnakeBee", getCell(row.values, "qrUrl")],
      ["Ultimo pasto SnakeBee", getCell(row.values, "lastFeeding")],
      ["Dati CITES", makeNote([["Ente", getCell(row.values, "citesIssuer")], ["Emissione", getCell(row.values, "citesDate")], ["Carico", getCell(row.values, "citesIn")], ["Scarico", getCell(row.values, "citesOut")], ["Documento", getCell(row.values, "citesUrl")]])],
      ["Stato archiviato in SnakeBee", ["archiviato", "archived"].includes(normalize(getCell(row.values, "status"))) ? "Sì" : ""],
    ]).slice(0, 10_000);
    const data = {
      name: name.slice(0, 120), species: species.slice(0, 160), sex: sexValue(getCell(row.values, "sex")),
      morph: getCell(row.values, "morph").slice(0, 200) || null, birthDate,
      previousOwner: getCell(row.values, "previousOwner").slice(0, 160) || null,
      feedingIntervalDays: days !== null && Number.isInteger(days) && days >= 1 && days <= 365 ? days : null,
      status: animalStatus(getCell(row.values, "status"), booleanValue(getCell(row.values, "sold")), deathDate),
      domainProfile: profile,
      motherDescription: getCell(row.values, "mother").slice(0, 240) || null,
      fatherDescription: getCell(row.values, "father").slice(0, 240) || null,
      notes: notes || null,
    };
    const valid = z.object({
      name: z.string().min(1).max(120), species: z.string().min(1).max(160),
      sex: z.enum(["male", "female", "unknown"]), morph: z.string().max(200).nullable(),
      birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
      previousOwner: z.string().max(160).nullable(), feedingIntervalDays: z.number().int().min(1).max(365).nullable(),
      status: z.enum(["active", "sold", "transferred", "deceased"]),
      domainProfile: z.record(z.string(), z.unknown()), motherDescription: z.string().max(240).nullable(),
      fatherDescription: z.string().max(240).nullable(), notes: z.string().max(10_000).nullable(),
    }).safeParse(data);
    if (!valid.success) { addError(errors, "Rettili", row.rowNumber, "Dati rettile", "Dati non validi."); continue; }
    const identifiers: Identifier[] = [];
    const microchip = getCell(row.values, "microchip");
    if (microchip) identifiers.push({ type: "microchip", value: microchip.slice(0, 120),
      note: getCell(row.values, "microchipDate") ? "Impianto: " + getCell(row.values, "microchipDate") : null });
    const cites = getCell(row.values, "citesNumber");
    if (cites) identifiers.push({ type: "cites", value: cites.slice(0, 120), note: makeNote([
      ["Ente emittente", getCell(row.values, "citesIssuer")],
      ["Data emissione", getCell(row.values, "citesDate")],
      ["Carico", getCell(row.values, "citesIn")], ["Scarico", getCell(row.values, "citesOut")],
      ["Documento", getCell(row.values, "citesUrl")],
    ]).slice(0, 500) || null });
    const recipient = getCell(row.values, "assignee");
    const transferDate = getCell(row.values, "transferDate") ? parse(getCell(row.values, "transferDate")) : null;
    if (recipient && !transferDate) warnings.push("Rettili riga " + row.rowNumber + ": data cessione non valida, il trasferimento non verrà creato.");
    const transfer = recipient && transferDate ? {
      recipientName: recipient.slice(0, 160), transferredAt: atNoon(transferDate),
      transferType: booleanValue(getCell(row.values, "sold")) === true || ["venduto", "sold", "ceduto"].includes(normalize(getCell(row.values, "status"))) ? "sale" : "breeder_transfer",
      notes: makeNote([["Note cessione", getCell(row.values, "transferNotes")],
        ["Prezzo", getCell(row.values, "price")], ["Valuta", getCell(row.values, "priceCurrency")]]).slice(0, 5_000) || null,
    } : null;
    const nextFeedingRaw = getCell(row.values, "nextFeeding");
    const nextFeedingAt = nextFeedingRaw ? parse(nextFeedingRaw) : null;
    if (nextFeedingRaw && !nextFeedingAt) warnings.push("Rettili riga " + row.rowNumber + ": data del prossimo pasto non valida, promemoria non creato.");
    const label = getCell(row.values, "label");
    addAnimal({
      source: "Rettili", row: row.rowNumber, name, species, morph: getCell(row.values, "morph"),
      sex: sexValue(getCell(row.values, "sex")), data: valid.data,
      motherName: getCell(row.values, "mother"), fatherName: getCell(row.values, "father"),
      transfer, identifiers, tagName: label.slice(0, 60) || undefined,
      tagColor: tagColor(getCell(row.values, "labelColor")), nextFeedingAt: nextFeedingAt ? atNoon(nextFeedingAt) : null,
    });
  }

  for (const animal of existing) {
    if (!refs.some((ref) => ref.existingId === animal.id)) refs.push({
      key: "existing:" + animal.id, name: animal.name, species: animal.species, morph: animal.morph ?? "",
      sex: animal.sex, existingId: animal.id,
    });
  }
  for (const item of metadata) {
    if (item.motherName) {
      const matches = refs.filter((ref) => ref.key !== item.animalKey && normalize(ref.name) === normalize(item.motherName!));
      item.motherKey = matches.length === 1 ? matches[0]!.key : null;
      if (matches.length > 1) warnings.push("Madre non collegata: nome non univoco per " + item.motherName + ".");
    }
    if (item.fatherName) {
      const matches = refs.filter((ref) => ref.key !== item.animalKey && normalize(ref.name) === normalize(item.fatherName!));
      item.fatherKey = matches.length === 1 ? matches[0]!.key : null;
      if (matches.length > 1) warnings.push("Padre non collegato: nome non univoco per " + item.fatherName + ".");
    }
  }

  const pcr: Report["pcr"] = [];
  for (const row of getSheet("pcr").rows) {
    const animalKey = resolveAnimal(refs, getCell(row.values, "animalName"), getCell(row.values, "animalMorph"),
      getCell(row.values, "species"), "Test PCR", row.rowNumber, errors);
    const occurredOn = parse(getCell(row.values, "testDate"));
    const pathogen = getCell(row.values, "pathogen");
    if (!occurredOn) addError(errors, "Test PCR", row.rowNumber, "Data test", "Data del test non valida.");
    if (!pathogen) addError(errors, "Test PCR", row.rowNumber, "Patogeno / malattia", "Patogeno obbligatorio.");
    if (animalKey && occurredOn && pathogen) pcr.push({
      animalKey, occurredAt: atNoon(occurredOn), pathogen,
      result: getCell(row.values, "result"), notes: getCell(row.values, "notes"),
    });
  }

  const feedings: Report["feedings"] = [];
  for (const row of getSheet("feedings").rows) {
    const animalKey = resolveAnimal(refs, getCell(row.values, "animalName"), getCell(row.values, "animalMorph"),
      "", "Alimentazione", row.rowNumber, errors);
    const occurredOn = parse(getCell(row.values, "date"));
    if (!occurredOn) addError(errors, "Alimentazione", row.rowNumber, "Data pasto", "Data del pasto non valida.");
    const quantity = numberValue(getCell(row.values, "quantity"));
    const unitWeight = numberValue(getCell(row.values, "unitWeight"));
    const nextRaw = getCell(row.values, "nextFeeding");
    const nextOn = nextRaw ? parse(nextRaw) : null;
    if (nextRaw && !nextOn) warnings.push("Alimentazione riga " + row.rowNumber + ": data del prossimo pasto non valida, promemoria non creato.");
    const notes = makeNote([
      ["Integratori", getCell(row.values, "supplements")], ["Farmaco", getCell(row.values, "medication")],
      ["Dosaggio farmaco", getCell(row.values, "medicationDosage")],
      ["Farmaco somministrato", getCell(row.values, "medicationAdministered")],
      ["Giorni prima di riprovare", getCell(row.values, "nextTryDays")],
      ["Quantità alimento", quantity === null ? "" : String(quantity)],
      ["Costo (vedi foglio Finanze)", getCell(row.values, "cost")],
    ]);
    const ate = booleanValue(getCell(row.values, "ate"));
    if (animalKey && occurredOn) feedings.push({
      animalKey, performedAt: atNoon(occurredOn), outcome: ate === true ? "ate" : ate === false ? "refused" : "unknown",
      foodType: getCell(row.values, "foodType").slice(0, 120) || null,
      foodWeightG: unitWeight !== null && unitWeight > 0 ? unitWeight : null,
      notes: [getCell(row.values, "notes"), notes].filter(Boolean).join("\n\n").slice(0, 5_000) || null,
      nextFeedingAt: nextOn ? atNoon(nextOn) : null,
    });
  }

  const events: Report["events"] = [];
  for (const row of getSheet("events").rows) {
    const animalKey = resolveAnimal(refs, getCell(row.values, "animalName"), getCell(row.values, "animalMorph"),
      "", "Eventi", row.rowNumber, errors);
    const occurredOn = parse(getCell(row.values, "eventDate"));
    const kind = getCell(row.values, "eventType");
    if (!occurredOn) addError(errors, "Eventi", row.rowNumber, "Data evento", "Data evento non valida.");
    if (!kind) addError(errors, "Eventi", row.rowNumber, "Tipo evento", "Tipo evento obbligatorio.");
    if (animalKey && occurredOn && kind) events.push({
      animalKey, occurredAt: atNoon(occurredOn), eventType: kind,
      weightG: numberValue(getCell(row.values, "weight")), cost: numberValue(getCell(row.values, "cost")),
      costCurrency: getCell(row.values, "costCurrency"), costDescription: getCell(row.values, "costDescription"),
      notes: getCell(row.values, "notes"),
    });
  }

  const reproductions: Report["reproductions"] = [];
  const cycleKeys = new Set<string>();
  for (const row of getSheet("reproductions").rows) {
    const year = numberValue(getCell(row.values, "reproductionYear"));
    if (!year || !Number.isInteger(year) || year < 1900 || year > 2200) {
      addError(errors, "Riproduzione", row.rowNumber, "Anno", "Anno di riproduzione non valido.");
      continue;
    }
    const species = getCell(row.values, "species") || "Specie non specificata";
    const combination = getCell(row.values, "morphCombination");
    const cycleKey = String(year) + "|" + normalize(species) + "|" + normalize(combination);
    if (cycleKeys.has(cycleKey)) { addError(errors, "Riproduzione", row.rowNumber, "Combinazione Morph", "Riga duplicata per anno, specie e combinazione."); continue; }
    cycleKeys.add(cycleKey);
    const maleMorph = getCell(row.values, "maleMorph"), femaleMorph = getCell(row.values, "femaleMorph");
    const males = maleMorph ? refs.filter((ref) => ref.sex === "male" && normalize(ref.morph) === normalize(maleMorph)
      && normalize(ref.species) === normalize(species)) : [];
    const females = femaleMorph ? refs.filter((ref) => ref.sex === "female" && normalize(ref.morph) === normalize(femaleMorph)
      && normalize(ref.species) === normalize(species)) : [];
    reproductions.push({
      cycleKey, year, species, combination, maleMorph, femaleMorph,
      liveBirth: booleanValue(getCell(row.values, "liveBirth")),
      totalEggs: numberValue(getCell(row.values, "totalEggs")),
      fertileEggs: numberValue(getCell(row.values, "fertileEggs")),
      hatched: numberValue(getCell(row.values, "hatched")),
      outcome: getCell(row.values, "reproductiveOutcome"),
      reproductiveEvents: getCell(row.values, "reproductiveEvents"), notes: getCell(row.values, "notes"),
      motherKey: females.length === 1 ? females[0]!.key : null,
      fatherKey: males.length === 1 ? males[0]!.key : null,
    });
    if (maleMorph && males.length !== 1) warnings.push("Riproduzione riga " + row.rowNumber + ": morph maschio non associato a un solo rettile.");
    if (femaleMorph && females.length !== 1) warnings.push("Riproduzione riga " + row.rowNumber + ": morph femmina non associato a un solo rettile.");
  }

  const offspring: Report["offspring"] = [];
  for (const row of getSheet("offspring").rows) {
    const year = numberValue(getCell(row.values, "reproductionYear"));
    const combination = getCell(row.values, "morphCombination");
    const cycles = reproductions.filter((cycle) => Number(cycle.year) === year
      && normalize(String(cycle.combination)) === normalize(combination));
    if (cycles.length !== 1) {
      addError(errors, "Cuccioli", row.rowNumber, "Anno / Combinazione Morph",
        "Non è stata individuata un'unica riproduzione corrispondente.");
      continue;
    }
    const cycle = cycles[0]!;
    const name = getCell(row.values, "offspringName");
    const sex = sexValue(getCell(row.values, "offspringSex"));
    const morph = getCell(row.values, "offspringMorph");
    const birthRaw = getCell(row.values, "offspringBirthDate");
    const birthDate = birthRaw ? parse(birthRaw) : null;
    const weight = numberValue(getCell(row.values, "weight"));
    if (!name) { addError(errors, "Cuccioli", row.rowNumber, "Nome", "Nome del nuovo nato obbligatorio."); continue; }
    if (birthRaw && !birthDate) { addError(errors, "Cuccioli", row.rowNumber, "Data di nascita", "Data di nascita non valida."); continue; }
    const data = {
      name: name.slice(0, 120), species: String(cycle.species).slice(0, 160), sex,
      morph: morph.slice(0, 200) || null, birthDate, status: "active",
      motherDescription: String(cycle.femaleMorph ?? "") || null,
      fatherDescription: String(cycle.maleMorph ?? "") || null,
      notes: ("Nato dalla riproduzione SnakeBee " + year + " · " + combination).slice(0, 10_000),
    };
    const key = addAnimal({
      source: "Cuccioli", row: row.rowNumber, name, species: String(cycle.species), morph, sex,
      data, birthWeight: weight, cycleKey: String(cycle.cycleKey),
    });
    if (key) offspring.push({
      animalKey: key, cycleKey: String(cycle.cycleKey), birthDate,
      year, weightG: weight,
    });
  }
  for (const newborn of newAnimals.filter((item) => item.source === "Cuccioli")) {
    const cycle = reproductions.find((entry) => entry.cycleKey === newborn.cycleKey);
    newborn.motherKey = cycle?.motherKey;
    newborn.fatherKey = cycle?.fatherKey;
  }
  for (const adult of newAnimals.filter((item) => item.source === "Rettili")) {
    const meta = metadata.find((entry) => entry.animalKey === adult.key);
    const cycle = adult.cycleKey ? reproductions.find((entry) => entry.cycleKey === adult.cycleKey) : undefined;
    const findParent = (name: string | undefined) => {
      if (!name) return null;
      const matches = refs.filter((ref) => ref.key !== adult.key && normalize(ref.name) === normalize(name));
      return matches.length === 1 ? matches[0]!.key : null;
    };
    adult.motherKey = meta?.motherKey ?? findParent(meta?.motherName) ?? cycle?.motherKey ?? null;
    adult.fatherKey = meta?.fatherKey ?? findParent(meta?.fatherName) ?? cycle?.fatherKey ?? null;
  }

  const finance: Report["finance"] = [];
  for (const row of getSheet("finance").rows) {
    const occurredOn = parse(getCell(row.values, "date"));
    const amount = numberValue(getCell(row.values, "amount"));
    const movement = normalize(getCell(row.values, "movementType"));
    const entryType = ["entrata", "income", "incasso"].includes(movement) ? "income"
      : ["uscita", "expense", "spesa"].includes(movement) ? "expense" : null;
    const currency = (getCell(row.values, "currency") || "EUR").toUpperCase();
    const amountCents = amount === null ? null : Math.round(amount * 100);
    if (!occurredOn || !entryType || amount === null || amount <= 0 || amountCents === null
      || !Number.isSafeInteger(amountCents) || !/^[A-Z]{3}$/.test(currency)) {
      addError(errors, "Finanze", row.rowNumber,
        !occurredOn ? "Data" : !entryType ? "Tipo movimento"
          : amount === null || amount <= 0 || amountCents === null || !Number.isSafeInteger(amountCents) ? "Importo" : "Valuta",
        "Servono data valida, tipo entrata/uscita, importo positivo e valuta ISO di tre lettere.");
      continue;
    }
    const description = [getCell(row.values, "description"),
      getCell(row.values, "origin") ? "Origine SnakeBee: " + getCell(row.values, "origin") : ""].filter(Boolean).join(" · ");
    finance.push({
      entryType, occurredOn, amountCents, currency,
      category: (getCell(row.values, "category") || "Altro").slice(0, 80),
      description: (description || "Movimento importato da SnakeBee").slice(0, 240),
    });
  }

  const inventory: Report["inventory"] = [];
  for (const row of getSheet("inventory").rows) {
    const name = getCell(row.values, "itemType"), quantity = numberValue(getCell(row.values, "quantity"));
    if (!name || quantity === null || quantity < 0 || quantity > 999_999_999.999) {
      addError(errors, "Inventario cibo", row.rowNumber, !name ? "Tipo alimento" : "Quantità", "Articolo o quantità non validi.");
      continue;
    }
    const unitWeight = numberValue(getCell(row.values, "itemWeight"));
    const unitCost = numberValue(getCell(row.values, "unitCost"));
    const total = numberValue(getCell(row.values, "totalValue"));
    const createdAt = getCell(row.values, "createdAt") ? parse(getCell(row.values, "createdAt")) : null;
    inventory.push({
      name: name.slice(0, 160), quantity, unitWeight, unitCost, totalValue: total, createdAt,
      currency: getCell(row.values, "currency") || "EUR",
      notes: makeNote([
        ["Peso unitario (g)", unitWeight === null ? "" : String(unitWeight)],
        ["Costo unitario", unitCost === null ? "" : String(unitCost)],
        ["Valore totale scorta", total === null ? "" : String(total)],
        ["Valuta", getCell(row.values, "currency")],
        ["Creato il", getCell(row.values, "createdAt")],
        ["Aggiornato il", getCell(row.values, "updatedAt")],
      ]).slice(0, 10_000) || null,
    });
  }

  const labels = [
    ["Rettili", "animals"], ["Test PCR", "pcr"], ["Alimentazione", "feedings"], ["Eventi", "events"],
    ["Riproduzione", "reproductions"], ["Cuccioli", "offspring"], ["Finanze", "finance"], ["Inventario cibo", "inventory"],
  ] as const;
  const summary = labels.map(([label, type]) => {
    const total = getSheet(type).rows.length;
    const invalidRows = new Set(errors.filter((error) => error.sheet === label).map((error) => error.row)).size;
    return { sheet: label, total, valid: Math.max(0, total - invalidRows), errors: invalidRows };
  });
  const totalRows = summary.reduce((sum, item) => sum + item.total, 0);
  const invalidRows = summary.reduce((sum, item) => sum + item.errors, 0);
  if (dateFormat === "DMY") warnings.push("Le date testuali ambigue sono interpretate come giorno/mese/anno. Il formato può essere cambiato prima del caricamento.");
  if (refs.some((ref) => ref.existingId)) warnings.push("Le schede Vivarqo già corrispondenti non vengono sovrascritte; gli altri registri possono comunque collegarsi a esse.");
  warnings.push("La migrazione non aggiorna o deduplica i registri storici già presenti. Evita di confermare più volte lo stesso Excel: pasti, eventi, PCR, finanze, riproduzioni e giacenze possono essere creati di nuovo.");
  return {
    version: 1, sheetSummary: summary, totalRows, validRows: totalRows - invalidRows, invalidRows,
    errors, warnings: [...new Set(warnings)], unsupportedFields: unsupportedFields(),
    capacity: { current: currentAnimalCount, limit: null, requested: newAnimals.length, remaining: null, exceeded: false },
    dateFormat, animalRefs: refs, animalMetadata: metadata, newAnimals, pcr, feedings, events,
    reproductions, offspring, finance, inventory,
  };
}

export async function processQueuedSnakeBeeImport(jobId: string, userId: string, leaseToken: string): Promise<void> {
  const job = await prisma.importJob.findFirst({
    where: { id: jobId, userId, entityType: "snakebee", status: "processing", leaseToken },
  });
  if (!job) return;
  const report = readReport(job.report);
  await prisma.$transaction(async (tx) => {
    // All imported animal profiles and linked registers are atomic; quota is rechecked under the account lock.
    await assertAnimalCapacity(tx, userId, report.capacity.requested);
    const created: Record<string, string[]> = {};
    const add = (kind: string, id: string) => { (created[kind] ??= []).push(id); };
    const animalIds = new Map<string, string>();
    const cycleIds = new Map<string, string>();
    const batchIds = new Map<string, string>();
    const resolveId = (key: string | null | undefined): string | null => {
      if (!key) return null;
      return animalIds.get(key) ?? report.animalRefs.find((ref) => ref.key === key)?.existingId ?? null;
    };

    for (const animal of report.newAnimals.filter((item) => item.source === "Rettili")) {
      const id = await tx.animal.create({ data: {
        userId, name: String(animal.data.name), species: String(animal.data.species), category: "reptiles",
        sex: String(animal.data.sex), morph: (animal.data.morph as string | null) ?? null,
        birthDate: animal.data.birthDate ? new Date(String(animal.data.birthDate) + "T00:00:00.000Z") : null,
        previousOwner: (animal.data.previousOwner as string | null) ?? null,
        feedingIntervalDays: (animal.data.feedingIntervalDays as number | null) ?? null,
        status: String(animal.data.status), domainProfile: animal.data.domainProfile as Prisma.InputJsonValue,
        motherDescription: (animal.data.motherDescription as string | null) ?? null,
        fatherDescription: (animal.data.fatherDescription as string | null) ?? null,
        notes: [
          (animal.data.notes as string | null) ?? null,
          animal.birthWeight && animal.birthWeight > 0 && !animal.data.birthDate
            ? "Peso alla nascita: " + animal.birthWeight + " g (data non disponibile, quindi non creato come pesata datata)." : null,
        ].filter(Boolean).join("\n\n").slice(0, 10_000) || null,
      }, select: { id: true } });
      animalIds.set(animal.key, id.id);
      add("adultAnimals", id.id);
    }

    // Create reproduction cycles before newborn animals. Their year-only source date is explicitly approximate.
    for (const cycle of report.reproductions) {
      const year = Number(cycle.year);
      const id = await tx.reproductionCycle.create({ data: {
        userId,
        name: (String(cycle.species) + " · " + String(cycle.combination || "Riproduzione SnakeBee")).slice(0, 160),
        startedOn: new Date(Date.UTC(year, 0, 1)), endedOn: new Date(Date.UTC(year, 11, 31)), status: "completed",
        parentAAnimalId: resolveId(cycle.motherKey as string | null),
        parentBAnimalId: resolveId(cycle.fatherKey as string | null),
        notes: makeNote([
          ["Anno riproduzione", String(year)], ["Combinazione Morph", String(cycle.combination ?? "")],
          ["Morph maschio", String(cycle.maleMorph ?? "")], ["Morph femmina", String(cycle.femaleMorph ?? "")],
          ["Nascita vivipara", cycle.liveBirth === true ? "Sì" : cycle.liveBirth === false ? "No" : ""],
          ["Uova / piccoli totali", cycle.totalEggs == null ? "" : String(cycle.totalEggs)],
          ["Uova fertili", cycle.fertileEggs == null ? "" : String(cycle.fertileEggs)],
          ["Schiusi / nati", cycle.hatched == null ? "" : String(cycle.hatched)],
          ["Esito", String(cycle.outcome ?? "")], ["Eventi riproduttivi SnakeBee", String(cycle.reproductiveEvents ?? "")],
          ["Note", String(cycle.notes ?? "")],
          ["Precisazione data", "Il file contiene solo l'anno: 1 gennaio e 31 dicembre sono date tecniche del ciclo."],
        ]).slice(0, 20_000),
      }, select: { id: true } });
      cycleIds.set(String(cycle.cycleKey), id.id);
      add("reproductionCycles", id.id);
    }

    // One batch per reproduction cycle. The exact hatch date is used when available; otherwise 1 January is a technical date.
    const offspringByCycle = new Map<string, typeof report.offspring>();
    for (const item of report.offspring) {
      const values = offspringByCycle.get(item.cycleKey) ?? [];
      values.push(item);
      offspringByCycle.set(item.cycleKey, values);
    }
    for (const [cycleKey, items] of offspringByCycle) {
      const cycle = report.reproductions.find((item) => item.cycleKey === cycleKey);
      const cycleId = cycleIds.get(cycleKey);
      if (!cycle || !cycleId) continue;
      const dates = items.map((item) => String(item.birthDate ?? "")).filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)).sort();
      const bornOn = dates[0] ?? (String(cycle.year) + "-01-01");
      const batch = await tx.offspringBatch.create({
        data: { cycleId, bornOn: new Date(bornOn + "T00:00:00.000Z"), count: items.length,
          notes: dates.length ? "Gruppo di nascita importato da SnakeBee." : "Data di nascita non presente; 1 gennaio usato come data tecnica." },
        select: { id: true },
      });
      batchIds.set(cycleKey, batch.id);
      add("offspringBatches", batch.id);
    }

    // Newborns may also appear in Rettili. Link those already created profiles
    // to the birth batch without creating a second animal row.
    for (const animal of report.newAnimals.filter((item) => item.source === "Rettili" && item.cycleKey)) {
      const animalId = animalIds.get(animal.key);
      const batchId = animal.cycleKey ? batchIds.get(animal.cycleKey) : null;
      if (!animalId || !batchId) continue;
      await tx.animal.update({ where: { id: animalId }, data: {
        originOffspringBatchId: batchId,
        motherAnimalId: resolveId(animal.motherKey),
        fatherAnimalId: resolveId(animal.fatherKey),
      } });
      add("offspringReptileAnimals", animalId);
      created.adultAnimals = (created.adultAnimals ?? []).filter((id) => id !== animalId);
      if (created.adultAnimals.length === 0) delete created.adultAnimals;
      if (animal.birthWeight && animal.birthWeight > 0 && animal.data.birthDate) {
        const weight = await tx.weightMeasurement.create({ data: {
          animalId, measuredAt: new Date(String(animal.data.birthDate) + "T12:00:00.000Z"),
          weightG: animal.birthWeight, notes: "Peso alla nascita importato da SnakeBee.",
        }, select: { id: true } });
        add("weightMeasurements", weight.id);
      }
    }

    for (const animal of report.newAnimals.filter((item) => item.source === "Cuccioli")) {
      const id = await tx.animal.create({ data: {
        userId, name: String(animal.data.name), species: String(animal.data.species), category: "reptiles",
        sex: String(animal.data.sex), morph: (animal.data.morph as string | null) ?? null,
        birthDate: animal.data.birthDate ? new Date(String(animal.data.birthDate) + "T00:00:00.000Z") : null,
        status: "active", domainProfile: {}, motherAnimalId: resolveId(animal.motherKey),
        fatherAnimalId: resolveId(animal.fatherKey),
        motherDescription: (animal.data.motherDescription as string | null) ?? null,
        fatherDescription: (animal.data.fatherDescription as string | null) ?? null,
        originOffspringBatchId: animal.cycleKey ? batchIds.get(animal.cycleKey) ?? null : null,
        notes: (animal.data.notes as string | null) ?? null,
      }, select: { id: true } });
      animalIds.set(animal.key, id.id);
      add("offspringAnimals", id.id);
      if (animal.birthWeight && animal.birthWeight > 0 && animal.data.birthDate) {
        const weight = await tx.weightMeasurement.create({ data: {
          animalId: id.id, measuredAt: new Date(String(animal.data.birthDate) + "T12:00:00.000Z"),
          weightG: animal.birthWeight, notes: "Peso alla nascita importato da SnakeBee.",
        }, select: { id: true } });
        add("weightMeasurements", weight.id);
      }
    }

    // Adult parent links can now resolve both newly imported and pre-existing parents.
    for (const animal of report.newAnimals.filter((item) => item.source === "Rettili")) {
      const id = animalIds.get(animal.key);
      if (!id) continue;
      const motherId = resolveId(animal.motherKey), fatherId = resolveId(animal.fatherKey);
      if (motherId || fatherId) await tx.animal.update({ where: { id }, data: { motherAnimalId: motherId, fatherAnimalId: fatherId } });
    }

    // Import animal-only metadata for new and already-existing matching reptiles.
    for (const meta of report.animalMetadata) {
      const animalId = resolveId(meta.animalKey);
      if (!animalId) continue;
      for (const identifier of meta.identifiers) {
        const exists = await tx.animalIdentifier.findFirst({
          where: { userId, identifierType: identifier.type, value: identifier.value },
          select: { id: true },
        });
        if (!exists) {
          const saved = await tx.animalIdentifier.create({ data: {
            userId, animalId, identifierType: identifier.type, value: identifier.value, note: identifier.note,
          }, select: { id: true } });
          add("animalIdentifiers", saved.id);
        }
      }
      if (meta.transfer) {
        const transferredAt = new Date(meta.transfer.transferredAt);
        const duplicate = await tx.animalTransfer.findFirst({
          where: { userId, animalId, transferredAt, recipientName: meta.transfer.recipientName, transferType: meta.transfer.transferType },
          select: { id: true },
        });
        if (!duplicate) {
          const saved = await tx.animalTransfer.create({ data: {
            userId, animalId, transferType: meta.transfer.transferType, recipientName: meta.transfer.recipientName,
            transferredAt, priceCents: null, notes: meta.transfer.notes,
          }, select: { id: true } });
          add("animalTransfers", saved.id);
        }
      }
      if (meta.tagName) {
        const tagSlug = slug(meta.tagName);
        let tag = await tx.animalTag.findUnique({ where: { userId_slug: { userId, slug: tagSlug } }, select: { id: true } });
        if (!tag) {
          tag = await tx.animalTag.create({ data: {
            userId, name: meta.tagName, slug: tagSlug, color: meta.tagColor ?? "#64748b",
          }, select: { id: true } });
          add("animalTags", tag.id);
        }
        const assignment = await tx.animalTagAssignment.findUnique({
          where: { animalId_tagId: { animalId, tagId: tag.id } }, select: { id: true },
        });
        if (!assignment) {
          const saved = await tx.animalTagAssignment.create({ data: { userId, animalId, tagId: tag.id }, select: { id: true } });
          add("animalTagAssignments", saved.id);
        }
      }
      if (meta.nextFeedingAt) {
        const exists = await tx.task.findFirst({
          where: { userId, animalId, category: "feeding", status: "open", dueAt: new Date(meta.nextFeedingAt) },
          select: { id: true },
        });
        if (!exists) {
          const task = await tx.task.create({ data: {
            userId, animalId, title: "Prossima alimentazione", category: "feeding",
            dueAt: new Date(meta.nextFeedingAt), status: "open", description: "Promemoria importato da SnakeBee.",
          }, select: { id: true } });
          add("tasks", task.id);
        }
      }
    }

    for (const item of report.pcr) {
      const animalId = resolveId(item.animalKey);
      if (!animalId) throw new Error("SnakeBee PCR animal reference unresolved");
      const saved = await tx.healthRecord.create({ data: {
        animalId, recordType: "checkup", status: "resolved", occurredAt: new Date(String(item.occurredAt)),
        title: ("Test PCR · " + String(item.pathogen)).slice(0, 160),
        diagnosis: String(item.pathogen).slice(0, 5_000),
        notes: makeNote([["Risultato", String(item.result ?? "")], ["Note", String(item.notes ?? "")]]) || null,
      }, select: { id: true } });
      add("healthRecords", saved.id);
    }

    const feedingGroups = new Map<string, typeof report.feedings>();
    for (const item of report.feedings) {
      const key = String(item.performedAt), values = feedingGroups.get(key) ?? [];
      values.push(item); feedingGroups.set(key, values);
    }
    for (const [performedAt, entries] of feedingGroups) {
      const session = await tx.feedingSession.create({
        data: { userId, performedAt: new Date(performedAt), notes: "Importazione SnakeBee" }, select: { id: true },
      });
      add("feedingSessions", session.id);
      for (const item of entries) {
        const animalId = resolveId(item.animalKey);
        if (!animalId) throw new Error("SnakeBee feeding animal reference unresolved");
        const saved = await tx.feedingEntry.create({ data: {
          sessionId: session.id, animalId, outcome: String(item.outcome),
          foodType: (item.foodType as string | null) ?? null,
          foodWeightG: (item.foodWeightG as number | null) ?? null,
          notes: (item.notes as string | null) ?? null,
        }, select: { id: true } });
        add("feedingEntries", saved.id);
        if (item.nextFeedingAt) {
          const dueAt = new Date(String(item.nextFeedingAt));
          const exists = await tx.task.findFirst({
            where: { userId, animalId, category: "feeding", status: "open", dueAt }, select: { id: true },
          });
          if (!exists) {
            const task = await tx.task.create({ data: {
              userId, animalId, title: "Prossima alimentazione", category: "feeding",
              dueAt, status: "open", description: "Promemoria importato da SnakeBee.",
            }, select: { id: true } });
            add("tasks", task.id);
          }
        }
      }
    }

    for (const event of report.events) {
      const animalId = resolveId(event.animalKey);
      if (!animalId) throw new Error("SnakeBee event animal reference unresolved");
      const kind = normalize(String(event.eventType));
      const eventNotes = makeNote([
        ["Note", String(event.notes ?? "")],
        ["Costo (vedi foglio Finanze)", event.cost == null ? "" : String(event.cost) + " " + String(event.costCurrency ?? "")],
        ["Descrizione costo", String(event.costDescription ?? "")],
      ]) || null;
      if (event.weightG != null && Number(event.weightG) > 0) {
        const weight = await tx.weightMeasurement.create({ data: {
          animalId, measuredAt: new Date(String(event.occurredAt)), weightG: Number(event.weightG),
          notes: eventNotes ?? "Pesata importata da SnakeBee.",
        }, select: { id: true } });
        add("weightMeasurements", weight.id);
      }
      if (kind.includes("muta") || kind.includes("shed")) {
        const shed = await tx.shedRecord.create({ data: {
          animalId, occurredAt: new Date(String(event.occurredAt)),
          outcome: kind.includes("parzial") || kind.includes("incomplet") ? "partial" : "complete", notes: eventNotes,
        }, select: { id: true } });
        add("shedRecords", shed.id);
      } else if (kind.includes("visita") || kind.includes("veterin")) {
        const visit = await tx.healthRecord.create({ data: {
          animalId, recordType: "visit", status: "resolved", occurredAt: new Date(String(event.occurredAt)),
          title: String(event.eventType).slice(0, 160), notes: eventNotes,
        }, select: { id: true } });
        add("healthRecords", visit.id);
      } else if (!kind.includes("muta") && !kind.includes("shed")
        && event.weightG == null && !kind.includes("pesat") && !kind.includes("weight")) {
        const note = await tx.animalNote.create({ data: {
          animalId, occurredAt: new Date(String(event.occurredAt)),
          title: String(event.eventType).slice(0, 160), category: kind.includes("fec") ? "feces" : "event",
          body: (eventNotes || String(event.eventType)).slice(0, 20_000),
        }, select: { id: true } });
        add("animalNotes", note.id);
      }
    }

    for (const item of report.finance) {
      const saved = await tx.financeEntry.create({ data: {
        userId, entryType: String(item.entryType),
        occurredOn: new Date(String(item.occurredOn) + "T00:00:00.000Z"),
        amountCents: BigInt(Number(item.amountCents)), currency: String(item.currency),
        category: String(item.category), description: String(item.description),
      }, select: { id: true } });
      add("financeEntries", saved.id);
    }

    for (const item of report.inventory) {
      const createdAt = item.createdAt ? new Date(String(item.createdAt) + "T12:00:00.000Z") : new Date();
      const saved = await tx.inventoryItem.create({ data: {
        userId, name: String(item.name), category: "food", unit: "unità",
        quantityOnHand: Number(item.quantity), notes: (item.notes as string | null) ?? null,
        createdAt, updatedAt: createdAt,
      }, select: { id: true } });
      add("inventoryItems", saved.id);
      if (Number(item.quantity) > 0) {
        const movement = await tx.stockMovement.create({ data: {
          itemId: saved.id, movementType: "in", quantity: Number(item.quantity),
          unitCostCents: String(item.currency ?? "EUR").toUpperCase() !== "EUR"
            || item.unitCost == null || Number(item.unitCost) < 0
            || !Number.isSafeInteger(Math.round(Number(item.unitCost) * 100))
            || Math.round(Number(item.unitCost) * 100) > 2_147_483_647
            ? null : Math.round(Number(item.unitCost) * 100),
          occurredAt: createdAt, reference: "Import SnakeBee", notes: "Giacenza iniziale importata da SnakeBee.",
        }, select: { id: true } });
        add("stockMovements", movement.id);
      }
    }

    const createdRecords = Object.entries(created).map(([kind, ids]) => ({ kind, ids }));
    const createdCount = Object.values(created).reduce((sum, ids) => sum + ids.length, 0);
    const importedAnimalCount = (created.adultAnimals?.length ?? 0) + (created.offspringAnimals?.length ?? 0)
      + (created.offspringReptileAnimals?.length ?? 0);
    const finalReport = { ...report, createdRecords, createdCount, importedAnimalCount };
    await tx.auditEvent.create({
      data: { userId, action: "snakebee_import.confirmed", entityType: "import_job", entityId: jobId,
        metadata: { createdCount, importedAnimalCount, errors: report.invalidRows } },
    });
    const updated = await tx.importJob.updateMany({
      where: { id: jobId, userId, status: "processing", leaseToken },
      data: { status: "completed", createdCount, skippedCount: report.invalidRows, errorCount: report.invalidRows,
        processingStartedAt: null, leaseToken: null, lastErrorCode: null,
        report: JSON.parse(JSON.stringify(finalReport)) as never },
    });
    if (updated.count !== 1) throw new Error("SnakeBee import lease lost before commit");
  }, { maxWait: 10_000, timeout: 120_000 });
}

export function createSnakeBeeImportRouter() {
  const router = Router();
  router.post("/", requireSession, persistentRateLimit(5, "snakebee-import-preview"), uploadBody, async (req, res, next) => {
    if (req.query.entity !== "snakebee") { next(); return; }
    const auth = res.locals.auth as AuthContext;
    const uploadBodyValue: unknown = req.body;
    if (
      typeof uploadBodyValue !== "object" ||
      uploadBodyValue === null ||
      Array.isArray(uploadBodyValue) ||
      !Buffer.isBuffer(uploadBodyValue)
    ) {
      throw new AppError(400, "IMPORT_FILE_REQUIRED", "Carica l'XLSX esportato da SnakeBee.");
    }
    const mime = (req.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    const files = parseAnimalWorkbook(uploadBodyValue, mime);
    const existing = await prisma.animal.findMany({
      where: { userId: auth.userId, category: "reptiles" },
      select: { id: true, name: true, species: true, morph: true, sex: true },
    });
    const entitlements = await getUserEntitlements(auth.userId);
    const dateFormat = req.query.dateFormat === "MDY" ? "MDY" : "DMY";
    const report = buildReport(files, existing, entitlements.animalsUsed, dateFormat);
    const remaining = entitlements.maxAnimals === null ? null : Math.max(0, entitlements.maxAnimals - entitlements.animalsUsed);
    report.capacity = {
      current: entitlements.animalsUsed, limit: entitlements.maxAnimals,
      requested: report.newAnimals.length, remaining,
      exceeded: remaining !== null && report.newAnimals.length > remaining,
    };
    const job = await prisma.importJob.create({
      data: { userId: auth.userId, entityType: "snakebee", storageKey: "database-preview-report",
        status: "preview", totalRows: report.totalRows, skippedCount: report.invalidRows,
        errorCount: report.invalidRows, expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        report: JSON.parse(JSON.stringify(report)) as never },
      select: { id: true, status: true, expiresAt: true },
    });
    const sample = report.newAnimals.slice(0, 20).map((item) => ({
      rowNumber: item.rowNumber, record: {
        name: item.data.name, species: item.data.species, morph: item.data.morph, sex: item.data.sex,
      },
    }));
    res.status(201).json({
      importId: job.id, entityType: "snakebee", status: job.status, fileType: "xlsx",
      headers: [], unmappedHeaders: [], mappedHeaders: {},
      availableFields: ["name", "species", "morph", "sex"], requiredFields: [], missingFields: [],
      sheets: files.map((file) => file.selectedSheet ?? ""), selectedSheet: "SnakeBee",
      totalRows: report.totalRows, validRows: report.validRows, invalidRows: report.invalidRows,
      errors: report.errors, preview: sample, sheetSummary: report.sheetSummary,
      warnings: report.warnings, unsupportedFields: report.unsupportedFields,
      newAnimals: report.newAnimals.length, existingAnimals: report.animalRefs.filter((ref) => Boolean(ref.existingId)).length,
      capacity: report.capacity, dateFormat: report.dateFormat, expiresAt: job.expiresAt,
    });
  });

  router.post("/:id/confirm", requireSession, persistentRateLimit(20, "snakebee-import-confirm"), async (req, res, next) => {
    const auth = res.locals.auth as AuthContext;
    const parsedId = z.string().uuid().safeParse(req.params.id);
    if (!parsedId.success) { next(); return; }
    const current = await prisma.importJob.findFirst({ where: { id: parsedId.data, userId: auth.userId } });
    if (!current || current.entityType !== "snakebee") { next(); return; }
    if (current.status !== "preview" || current.expiresAt <= new Date())
      throw new AppError(409, "IMPORT_NOT_CONFIRMABLE", "L'anteprima SnakeBee è scaduta o già confermata.");
    const report = readReport(current.report);
    await prisma.$transaction(async (tx) => {
      await assertAnimalCapacity(tx, auth.userId, report.capacity.requested);
      const queued = await tx.importJob.updateMany({
        where: { id: current.id, userId: auth.userId, entityType: "snakebee", status: "preview", expiresAt: { gt: new Date() } },
        data: { status: "queued", attempts: 0, processingStartedAt: null, leaseToken: null,
          lastErrorCode: null, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) },
      });
      if (queued.count !== 1) throw new AppError(409, "IMPORT_NOT_CONFIRMABLE", "L'importazione è stata già confermata o è scaduta.");
    }, { maxWait: 10_000, timeout: 20_000 });
    res.status(202).json({ importId: current.id, entityType: "snakebee", status: "queued",
      createdCount: 0, skippedCount: current.errorCount, errorCount: current.errorCount });
  });

  router.post("/:id/undo", requireSession, persistentRateLimit(10, "snakebee-import-undo"), async (req, res, next) => {
    const auth = res.locals.auth as AuthContext;
    const parsedId = z.string().uuid().safeParse(req.params.id);
    if (!parsedId.success) { next(); return; }
    const outcome = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe<Array<{ status: string; entity_type: string; report: unknown }>>(
        "SELECT status, entity_type, report FROM import_jobs WHERE id = $1::uuid AND user_id = $2::uuid FOR UPDATE",
        parsedId.data, auth.userId,
      );
      const current = rows[0];
      if (!current || current.entity_type !== "snakebee") return null;
      if (current.status === "preview" || current.status === "queued") {
        await tx.importJob.update({ where: { id: parsedId.data }, data: {
          status: "cancelled", leaseToken: null, processingStartedAt: null,
        } });
        await tx.auditEvent.create({ data: { userId: auth.userId, action: "snakebee_import.cancelled",
          entityType: "import_job", entityId: parsedId.data } });
        return { status: "cancelled", deletedCount: 0 };
      }
      if (current.status !== "completed") throw new AppError(409, "IMPORT_NOT_UNDOABLE", "Solo un'importazione completata può essere annullata.");
      const report = readReport(current.report);
      const manifest = report.createdRecords;
      if (!manifest) throw new AppError(409, "IMPORT_ROLLBACK_UNAVAILABLE", "Manifesto di annullamento non disponibile.");
      const ids = (kind: string) => manifest.find((entry) => entry.kind === kind)?.ids ?? [];

      await tx.task.deleteMany({ where: { id: { in: ids("tasks") }, userId: auth.userId } });
      await tx.feedingEntry.deleteMany({ where: { id: { in: ids("feedingEntries") } } });
      await tx.feedingSession.deleteMany({ where: { id: { in: ids("feedingSessions") }, userId: auth.userId } });
      await tx.weightMeasurement.deleteMany({ where: { id: { in: ids("weightMeasurements") } } });
      await tx.shedRecord.deleteMany({ where: { id: { in: ids("shedRecords") } } });
      await tx.animalNote.deleteMany({ where: { id: { in: ids("animalNotes") } } });
      await tx.healthRecord.deleteMany({ where: { id: { in: ids("healthRecords") } } });
      await tx.financeEntry.deleteMany({ where: { id: { in: ids("financeEntries") }, userId: auth.userId } });
      await tx.animalTransfer.deleteMany({ where: { id: { in: ids("animalTransfers") }, userId: auth.userId } });
      await tx.animalIdentifier.deleteMany({ where: { id: { in: ids("animalIdentifiers") }, userId: auth.userId } });
      await tx.animalTagAssignment.deleteMany({ where: { id: { in: ids("animalTagAssignments") }, userId: auth.userId } });
      // Break only parent links owned by the imported cycles. This avoids a
      // restrict-FK cycle when a newborn from this workbook also parents another
      // imported reproduction cycle.
      await tx.reproductionCycle.updateMany({
        where: { id: { in: ids("reproductionCycles") }, userId: auth.userId },
        data: { parentAAnimalId: null, parentBAnimalId: null },
      });
      await tx.animal.deleteMany({ where: { id: { in: ids("offspringAnimals") }, userId: auth.userId } });
      // Some offspring are repeated in the Rettili worksheet. Delete those before
      // their batch too, because origin_offspring_batch_id uses ON DELETE RESTRICT.
      await tx.animal.deleteMany({ where: { id: { in: ids("offspringReptileAnimals") }, userId: auth.userId } });
      await tx.offspringBatch.deleteMany({ where: { id: { in: ids("offspringBatches") }, cycle: { is: { userId: auth.userId } } } });
      await tx.reproductionCycle.deleteMany({ where: { id: { in: ids("reproductionCycles") }, userId: auth.userId } });
      await tx.animal.deleteMany({ where: { id: { in: ids("adultAnimals") }, userId: auth.userId } });

      const inventoryIds = ids("inventoryItems");
      if (inventoryIds.length) {
        const movements = await tx.stockMovement.findMany({
          where: { itemId: { in: inventoryIds } }, select: { id: true, reference: true },
        });
        if (movements.some((movement) => movement.reference !== "Import SnakeBee"))
          throw new AppError(409, "IMPORT_ROLLBACK_CONFLICT", "Un articolo importato è stato utilizzato dopo l'importazione; annullamento rifiutato.");
        if (await tx.inventoryLot.count({ where: { itemId: { in: inventoryIds } } }))
          throw new AppError(409, "IMPORT_ROLLBACK_CONFLICT", "Un articolo importato contiene lotti aggiunti successivamente; annullamento rifiutato.");
        await tx.stockMovement.deleteMany({ where: { id: { in: ids("stockMovements") } } });
        await tx.inventoryItem.deleteMany({ where: { id: { in: inventoryIds }, userId: auth.userId } });
      }
      const tagIds = ids("animalTags");
      if (tagIds.length) {
        const assignmentCount = await tx.animalTagAssignment.count({ where: { tagId: { in: tagIds } } });
        if (assignmentCount > 0)
          throw new AppError(409, "IMPORT_ROLLBACK_CONFLICT", "Un tag creato dall'importazione è stato riutilizzato dopo l'import; annullamento rifiutato.");
        await tx.animalTag.deleteMany({ where: { id: { in: tagIds }, userId: auth.userId } });
      }
      await tx.importJob.update({ where: { id: parsedId.data }, data: { status: "rolled_back" } });
      await tx.auditEvent.create({ data: { userId: auth.userId, action: "snakebee_import.rolled_back",
        entityType: "import_job", entityId: parsedId.data } });
      return { status: "rolled_back", deletedCount: manifest.reduce((sum, entry) => sum + entry.ids.length, 0) };
    }, { maxWait: 10_000, timeout: 120_000 });
    if (!outcome) { next(); return; }
    res.status(200).json({ importId: parsedId.data, ...outcome });
  });
  return router;
}
