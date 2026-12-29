/**
 * Header and worksheet names emitted by SnakeBee's XLSX export.
 * Keep these mappings aligned with backend/controllers/ExportReptileData.js
 * in the SnakeBee repository. Headers are normalized before matching.
 */
export const snakeBeeSheetAliases: Record<string, string> = {
  rettili: "animals", reptiles: "animals", reptilien: "animals",
  testpcr: "pcr",
  alimentazione: "feedings", feedings: "feedings", futterungen: "feedings", nourrissages: "feedings",
  eventi: "events", events: "events", ereignisse: "events", evenements: "events",
  riproduzione: "reproductions", breeding: "reproductions", zucht: "reproductions", reproduction: "reproductions",
  cuccioli: "offspring", hatchlings: "offspring", jungtiere: "offspring", nouveaunes: "offspring",
  finanze: "finance",
  inventariocibo: "inventory",
};

export const snakeBeeRequiredSheets = [
  { type: "animals", name: "Rettili" },
  { type: "pcr", name: "Test PCR" },
  { type: "feedings", name: "Alimentazione" },
  { type: "events", name: "Eventi" },
  { type: "reproductions", name: "Riproduzione" },
  { type: "offspring", name: "Cuccioli" },
  { type: "finance", name: "Finanze" },
  { type: "inventory", name: "Inventario cibo" },
] as const;

export const snakeBeeColumnAliases: Record<string, readonly string[]> = {
  name: ["nome", "nomerettile"],
  species: ["specie", "species", "art", "espece"],
  morph: ["morph", "morphrettile", "reptilemorph", "reptilienmorph", "morphdureptile"],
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
  animalName: ["nomerettile", "reptilename", "namedesreptils", "nomdureptile"],
  animalMorph: ["morphrettile", "reptilemorph", "reptilienmorph", "morphdureptile"],
  pathogen: ["patogenomalattia", "patogeno", "malattia"], testDate: ["datatest"], result: ["risultato"],
  // SnakeBee currently exports the event columns as the localized generic labels "Tipo"/"Type" and "Data"/"Date".
  eventType: ["tipoevento", "tipo", "type", "typ"],
  eventDate: ["dataevento", "data", "date", "datum"],
  weight: ["pesog"], cost: ["costo", "costopasto"],
  costCurrency: ["valutacosto"], costDescription: ["descrizionecosto"], foodType: ["tipoalimento"],
  quantity: ["quantita", "quantity", "menge", "quantite"],
  unitWeight: ["pesoperunita", "pesoperunitag"], nextTryDays: ["giorniprimariprovare", "giorniprimadiriprovare"],
  ate: ["hamangiato"], supplements: ["integratori"], medication: ["nomefarmaco"],
  medicationDosage: ["dosaggiofarmaco"], medicationAdministered: ["farmacosomministrato"],
  reproductionYear: ["annoriproduzione", "anno"], morphCombination: ["combinazionemorph"],
  maleMorph: ["morphmaschio"], femaleMorph: ["morphfemmina"], liveBirth: ["nascitavivipara"],
  totalEggs: ["uovapiccolitotali", "uovaepiccolitotali"], fertileEggs: ["uovafertili"],
  hatched: ["schiusi", "nati"], reproductiveOutcome: ["esito"], reproductiveEvents: ["eventiriproduttivi"],
  offspringName: ["nome"], offspringMorph: ["morph"], offspringSex: ["sesso"],
  offspringBirthDate: ["datadinascita"], amount: ["importo"],
  currency: ["valuta"], category: ["categoria"], date: ["data"], description: ["descrizione"], origin: ["origine"],
  movementType: ["tipomovimentoentratauscita", "tipoentratauscita", "tipomovimento"],
  itemType: ["tipoalimento", "tipodicibo", "foodtype", "futtertyp", "typedenourriture"],
  itemWeight: ["pesoperunita", "pesoperunitag"], unitCost: ["costounitario"],
  totalValue: ["valoretotalescorta"], createdAt: ["creatoil"], updatedAt: ["aggiornatoil"],
};

export function normalizeSnakeBeeText(value: string): string {
  return value.toLocaleLowerCase("it-IT").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
}

const clean = (value: string | undefined) => value?.trim() || "";

export function getSnakeBeeCell(
  row: Record<string, string>,
  field: string,
  extra: string[] = [],
): string {
  const keys = [field, ...(snakeBeeColumnAliases[field] ?? []), ...extra].map(normalizeSnakeBeeText);
  for (const [header, rawValue] of Object.entries(row)) {
    if (keys.includes(normalizeSnakeBeeText(header)) && clean(rawValue)) return clean(rawValue);
  }
  return "";
}

/**
 * SnakeBee stores food stock as a count of pieces plus the weight of each piece.
 * Vivarqo has no structured per-item weight field, so include it in the inventory
 * name to keep different prey sizes selectable from the feeding form.
 */
export function formatSnakeBeeInventoryName(name: string, unitWeightG: number | null): string {
  const cleanName = name.trim();
  if (unitWeightG === null || !Number.isFinite(unitWeightG) || unitWeightG <= 0) return cleanName.slice(0, 160);
  const weight = Number.isInteger(unitWeightG) ? String(unitWeightG) : String(Number(unitWeightG.toFixed(3)));
  return (cleanName + " · " + weight + " g").slice(0, 160);
}

/** Exact provenance marker used only for one-off reminders created by the SnakeBee migration. */
export const snakeBeeImportTaskDescription = "Promemoria importato da SnakeBee.";

/** Import a reminder as an open task only while its due timestamp is still in the future. */
export function isFutureSnakeBeeReminder(dueAt: Date, now: Date): boolean {
  const dueTime = dueAt.getTime();
  return Number.isFinite(dueTime) && dueTime > now.getTime();
}
