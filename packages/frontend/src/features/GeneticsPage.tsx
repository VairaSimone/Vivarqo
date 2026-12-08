import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import type { Locale } from "../lib/domain";
import { Alert, Badge, Button, Field, LoadingState, PageHeader, Panel, PanelHeader, Input, Select, Textarea } from "../components/ui";
import { requestConfirmation } from "../components/GlobalDialogHost";

type Allele = { id: string; symbol: string; name: string; isReference: boolean; description?: string | null };
type Locus = { id: string; symbol: string; name: string; inheritanceMode: string; description?: string | null; phenotypeRules?: Record<string, string> | null; alleles: Allele[] };
type Gene = { id: string; species: string; symbol: string; name: string; description?: string | null; loci: Locus[] };
type StarterPackSummary = {
  id: string; name: string; scientificName: string; aliases: string[];
  description: Record<"it" | "en", string>; evidence: Record<"it" | "en", string>;
  caveats: Record<"it" | "en", string>; sources: Array<{ title: string; url: string }>;
  geneSymbols: string[]; geneCount: number; locusCount: number; alleleCount: number;
};
type Animal = { id: string; name: string; species: string; sex: "female" | "male" | "unknown" };
type Trait = {
  id: string; animalId: string; traitName: string; traitValue: string;
  genotype: string | null; theoreticalGenotype: string | null; observedPhenotype: string | null;
  confirmedGenotype: string | null; certainty: string; locusId: string | null;
  inheritanceMode?: string | null; confidenceNote?: string | null;
  phenotypeRules?: Record<string, string> | null;
  sourceAnimal?: { id: string; name: string; identifier: string | null; species: string } | null;
  sourceAnimalId?: string | null;
};
type LocusOption = Locus & { geneName: string; species: string; geneSymbol: string };
type Inbreeding = { coefficient: number | null; completeness: "complete" | "partial" | "unknown"; knownAncestors: number; missingParentLinks: number; generations: number; note: string };
type Pedigree = {
  nodes: Array<{ id: string; name: string; species: string; generation: number }>;
  edges: Array<{ childId: string; parentId: string; role: "mother" | "father" }>;
  missingParents: Array<{ childId: string; role: string; description: string | null }>;
  generations?: number;
};
type HistoryItem = { id: string; changedAt: string; snapshot: Record<string, unknown> };
type Calculation = {
  status: "complete" | "incomplete";
  assumptions: string[];
  loci: Array<{ locusId: string; name: string; outcomes: Array<{ genotype: string; probability: number; phenotype: string | null }> }>;
  combined: Array<{ genotypes: Record<string, string>; probability: number }>;
};
type TraitForm = {
  locusId: string; traitName: string; traitValue: string; genotype: string;
  theoreticalGenotype: string; observedPhenotype: string; confirmedGenotype: string;
  certainty: string; inheritanceMode: string; confidenceNote: string;
  sourceAnimalId: string;
};
type CatalogEdit = { kind: "gene" | "locus" | "allele"; id: string; value: string };

const modes = ["autosomal_recessive", "dominant", "incomplete_dominant", "codominant"];
const modeLabels: Record<string, string> = {
  autosomal_recessive: "Recessiva autosomica",
  dominant: "Dominante",
  incomplete_dominant: "Dominanza incompleta",
  codominant: "Codominante",
};
const certaintyLabels: Record<string, { it: string; en: string }> = {
  confirmed: { it: "Confermato", en: "Confirmed" },
  visual: { it: "Visuale", en: "Visual" },
  possible: { it: "Possibile", en: "Possible" },
  carrier: { it: "Carrier registrato", en: "Recorded carrier" },
  unverified: { it: "Non verificato", en: "Unverified" },
};
const emptyTraitForm: TraitForm = {
  locusId: "", traitName: "", traitValue: "", genotype: "", theoreticalGenotype: "",
  observedPhenotype: "", confirmedGenotype: "", certainty: "unverified",
  inheritanceMode: "", confidenceNote: "", sourceAnimalId: "",
};

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
}

function sameSpecies(first: string, second: string, packs: StarterPackSummary[]): boolean {
  const left = normalize(first);
  const right = normalize(second);
  if (!left || !right) return false;
  if (left === right) return true;
  return packs.some((pack) => {
    const aliases = [pack.scientificName, ...pack.aliases].map(normalize);
    return aliases.includes(left) && aliases.includes(right);
  });
}

function genotypeParts(value: string): string[] | null {
  const clean = value.trim();
  if (!clean) return null;
  const parts = clean.includes("|") ? clean.split("|").map((part) => part.trim()) : [...clean];
  if (parts.length !== 2 || parts.some((part) => !/^(?:[A-Za-z][A-Za-z0-9_-]{0,11}|\\?)$/.test(part))) return null;
  return parts;
}

function validateGenotype(value: string, locus: LocusOption | undefined): string | null {
  if (!value.trim()) return null;
  const parts = genotypeParts(value);
  if (!parts) return "Inserisci due alleli, ad esempio A|a oppure Aa.";
  const allowed = locus?.alleles.map((allele) => allele.symbol) ?? [];
  if (allowed.length && parts.some((part) => part !== "?" && !allowed.includes(part))) {
    return "Il genotipo contiene un allele non definito nel catalogo del locus.";
  }
  return null;
}

function parsePhenotypeRules(value: string): { rules: Record<string, string> | null; error: string | null } {
  if (!value.trim()) return { rules: null, error: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return { rules: null, error: "JSON non valido. Usa un oggetto con genotipo come chiave e fenotipo come valore testuale." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { rules: null, error: "Il JSON deve essere un oggetto, non un array o un valore singolo." };
  }
  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.some(([key, item]) => !genotypeParts(key) || typeof item !== "string" || !item.trim())) {
    return { rules: null, error: "Ogni chiave deve contenere due alleli e ogni valore deve essere un fenotipo testuale non vuoto." };
  }
  return { rules: Object.fromEntries(entries.map(([key, item]) => [key.trim(), String(item).trim()])), error: null };
}

function certaintyTone(value: string): "success" | "info" | "warning" | "primary" | "neutral" {
  if (value === "confirmed") return "success";
  if (value === "visual") return "info";
  if (value === "possible") return "warning";
  if (value === "carrier") return "primary";
  return "neutral";
}

function certaintyLabel(value: string, en: boolean): string {
  const label = certaintyLabels[value];
  return label ? (en ? label.en : label.it) : value;
}

function formatProbability(value: number, locale: Locale): string {
  return value.toLocaleString(locale === "it" ? "it-IT" : "en-GB", { maximumFractionDigits: 4 }) + "%";
}

function CalculationResults({ calculation, locale, loci }: { calculation: Calculation; locale: Locale; loci: LocusOption[] }) {
  const en = locale === "en";
  const locusNames = new Map(loci.map((locus) => [locus.id, locus.name + " (" + locus.symbol + ")"]));
  return <div className="genetics-calculation-results" aria-live="polite">
    <div className="genetics-result-heading">
      <strong>{en ? "Theoretical result" : "Risultato teorico"}</strong>
      <Badge tone={calculation.status === "complete" ? "success" : "warning"}>{calculation.status === "complete" ? (en ? "Complete inputs" : "Dati completi") : (en ? "Incomplete inputs" : "Dati incompleti")}</Badge>
    </div>
    {calculation.loci.map((locus) => <section className="genetics-outcome-card" key={locus.locusId}>
      <h4>{locus.name}</h4>
      {locus.outcomes.length ? <div className="genetics-outcome-list">{locus.outcomes.map((outcome) => <div className="genetics-outcome-row" key={outcome.genotype}>
        <strong>{outcome.genotype}</strong><span>{formatProbability(outcome.probability, locale)}</span><small>{outcome.phenotype || (en ? "Phenotype not mapped" : "Fenotipo non associato")}</small>
      </div>)}</div> : <p className="muted-note">{en ? "The parental genotype is missing, partial or incompatible with the catalog. No probability is shown for this locus." : "Il genotipo parentale manca, è parziale o non è compatibile con il catalogo. Per questo locus non viene mostrata alcuna probabilità."}</p>}
    </section>)}
    {calculation.combined.length > 0 && <details className="genetics-combined-results">
      <summary>{en ? "Combined theoretical outcomes" : "Combinazioni teoriche complessive"} · {calculation.combined.length}</summary>
      <div className="genetics-combined-list">{calculation.combined.slice(0, 32).map((outcome, index) => <div className="genetics-combined-row" key={index}>
        <span>{Object.entries(outcome.genotypes).map(([id, genotype]) => (locusNames.get(id) || id) + ": " + genotype).join(" · ") || (en ? "No computable loci" : "Nessun locus calcolabile")}</span>
        <strong>{formatProbability(outcome.probability, locale)}</strong>
      </div>)}</div>
      {calculation.combined.length > 32 && <p className="muted-note">{en ? "Showing the first 32 combinations." : "Sono mostrate le prime 32 combinazioni."}</p>}
    </details>}
    {calculation.assumptions.length > 0 && <div className="genetics-assumptions"><strong>{en ? "Assumptions and limitations" : "Assunzioni e limiti"}</strong><ul>{calculation.assumptions.map((assumption, index) => <li key={index}>{assumption}</li>)}</ul></div>}
  </div>;
}

export function GeneticsPage({ locale, navigate }: { locale: Locale; navigate: (path: string) => void }) {
  const en = locale === "en";
  const [genes, setGenes] = useState<Gene[]>([]);
  const [starterPacks, setStarterPacks] = useState<StarterPackSummary[]>([]);
  const [catalogNotice, setCatalogNotice] = useState("");
  const [installingPackId, setInstallingPackId] = useState("");
  const [animals, setAnimals] = useState<Animal[]>([]);
  const [animalId, setAnimalId] = useState(() => new URLSearchParams(window.location.search).get("animalId") ?? "");
  const [traits, setTraits] = useState<Trait[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [inbreeding, setInbreeding] = useState<Inbreeding | null>(null);
  const [pedigree, setPedigree] = useState<Pedigree | null>(null);
  const [activeSection, setActiveSection] = useState<"record" | "pedigree" | "calculator" | "catalog">("record");
  const [traitForm, setTraitForm] = useState<TraitForm>(emptyTraitForm);
  const [editingTraitId, setEditingTraitId] = useState<string | null>(null);
  const [phenotypeRulesText, setPhenotypeRulesText] = useState("{}");
  const [geneForm, setGeneForm] = useState({ species: "", symbol: "", name: "" });
  const [locusForm, setLocusForm] = useState({ geneId: "", symbol: "", name: "", inheritanceMode: "autosomal_recessive" });
  const [alleleForm, setAlleleForm] = useState({ locusId: "", symbol: "", name: "", isReference: false });
  const [catalogEdit, setCatalogEdit] = useState<CatalogEdit | null>(null);
  const [locusPhenotypeRulesText, setLocusPhenotypeRulesText] = useState("{}");
  const [pair, setPair] = useState({ motherAnimalId: "", fatherAnimalId: "" });
  const [selectedLocusIds, setSelectedLocusIds] = useState<string[]>([]);
  const [calculation, setCalculation] = useState<Calculation | null>(null);
  const [manualInput, setManualInput] = useState({ locusId: "", motherGenotype: "", fatherGenotype: "" });
  const [manualCalculation, setManualCalculation] = useState<Calculation | null>(null);
  const [error, setError] = useState("");
  const [traitError, setTraitError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  async function loadCatalog() {
    const result = await api.get<{ genes: Gene[] }>("/genetics/catalog");
    setGenes(result.genes);
  }

  async function loadAnimalData(id: string) {
    if (!id) {
      setTraits([]); setHistory([]); setInbreeding(null); setPedigree(null);
      return;
    }
    const [traitResult, historyResult, inbreedingResult, pedigreeResult] = await Promise.all([
      api.get<{ traits: Trait[] }>("/animals/" + id + "/genetic-traits?page=1&pageSize=100"),
      api.get<{ history: HistoryItem[] }>("/animals/" + id + "/genetic-history"),
      api.get<{ inbreeding: Inbreeding }>("/animals/" + id + "/inbreeding"),
      api.get<Pedigree>("/animals/" + id + "/pedigree"),
    ]);
    setTraits(traitResult.traits);
    setHistory(historyResult.history);
    setInbreeding(inbreedingResult.inbreeding);
    setPedigree(pedigreeResult);
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get<{ animals: Animal[] }>("/animals?page=1&pageSize=100&status=all"),
      api.get<{ genes: Gene[] }>("/genetics/catalog"),
      api.get<{ packs: StarterPackSummary[] }>("/genetics/catalog/packs"),
    ]).then(([animalResult, catalogResult, packResult]) => {
      if (!active) return;
      setAnimals(animalResult.animals);
      setGenes(catalogResult.genes);
      setStarterPacks(packResult.packs);
      const requestedId = animalId;
      setAnimalId(animalResult.animals.some((animal) => animal.id === requestedId)
        ? requestedId
        : animalResult.animals[0]?.id ?? "");
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof ApiError ? reason.message : (en ? "Could not load genetics data." : "Impossibile caricare i dati genetici."));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (!animalId) {
      setTraits([]); setHistory([]); setInbreeding(null); setPedigree(null);
      return () => { active = false; };
    }
    Promise.all([
      api.get<{ traits: Trait[] }>("/animals/" + animalId + "/genetic-traits?page=1&pageSize=100"),
      api.get<{ history: HistoryItem[] }>("/animals/" + animalId + "/genetic-history"),
      api.get<{ inbreeding: Inbreeding }>("/animals/" + animalId + "/inbreeding"),
      api.get<Pedigree>("/animals/" + animalId + "/pedigree"),
    ]).then(([traitResult, historyResult, inbreedingResult, pedigreeResult]) => {
      if (!active) return;
      setTraits(traitResult.traits); setHistory(historyResult.history);
      setInbreeding(inbreedingResult.inbreeding); setPedigree(pedigreeResult);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof ApiError ? reason.message : (en ? "Could not load this animal's genetic data." : "Impossibile caricare i dati genetici dell'animale."));
    });
    return () => { active = false; };
  }, [animalId]);

  const loci = useMemo<LocusOption[]>(() => genes.flatMap((gene) => gene.loci.map((locus) => ({
    ...locus, geneName: gene.name, geneSymbol: gene.symbol, species: gene.species,
  }))), [genes]);
  const selectedAnimal = animals.find((animal) => animal.id === animalId);
  const animalLoci = useMemo(() => loci.filter((locus) => selectedAnimal && sameSpecies(locus.species, selectedAnimal.species, starterPacks)), [loci, selectedAnimal?.species, starterPacks]);
  const mother = animals.find((animal) => animal.id === pair.motherAnimalId);
  const father = animals.find((animal) => animal.id === pair.fatherAnimalId);
  const pairSpeciesMismatch = Boolean(mother && father && !sameSpecies(mother.species, father.species, starterPacks));
  const pairLoci = useMemo(() => mother && father && !pairSpeciesMismatch
    ? loci.filter((locus) => sameSpecies(locus.species, mother.species, starterPacks))
    : [], [loci, mother?.species, father?.species, pairSpeciesMismatch, starterPacks]);
  const manualLocus = loci.find((locus) => locus.id === manualInput.locusId);
  const rulesValidation = parsePhenotypeRules(phenotypeRulesText);

  useEffect(() => {
    if (!animalLoci.length) {
      setTraitForm((value) => ({ ...value, locusId: "" }));
      return;
    }
    setTraitForm((value) => animalLoci.some((locus) => locus.id === value.locusId)
      ? value
      : { ...value, locusId: animalLoci[0]!.id });
  }, [selectedAnimal?.species, loci.length]);

  useEffect(() => {
    const validIds = new Set(pairLoci.map((locus) => locus.id));
    setSelectedLocusIds((current) => {
      const retained = current.filter((id) => validIds.has(id));
      return retained.length ? retained.slice(0, 12) : pairLoci.slice(0, 1).map((locus) => locus.id);
    });
  }, [mother?.species, father?.species, loci.length]);

  async function runCatalogAction(action: () => Promise<unknown>) {
    setBusy(true); setError("");
    try {
      await action();
      await loadCatalog();
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (en ? "Catalog operation failed." : "Operazione sul catalogo non riuscita."));
    } finally { setBusy(false); }
  }

  async function createTrait(event: FormEvent) {
    event.preventDefault();
    if (!selectedAnimal) return;
    const locus = animalLoci.find((item) => item.id === traitForm.locusId);
    const genotypeError = validateGenotype(traitForm.genotype, locus)
      || validateGenotype(traitForm.theoreticalGenotype, locus)
      || validateGenotype(traitForm.confirmedGenotype, locus);
    if (genotypeError) { setTraitError(genotypeError); return; }
    if (traitForm.confirmedGenotype.trim() && traitForm.certainty !== "confirmed") {
      setTraitError(en ? "A confirmed genotype requires the certainty level 'Confirmed'." : "Un genotipo confermato richiede il livello di attendibilità «Confermato».");
      return;
    }
    if (rulesValidation.error) { setTraitError(rulesValidation.error); return; }
    if (traitForm.sourceAnimalId === animalId) {
      setTraitError(en ? "An animal cannot be its own genetic source." : "Un animale non può essere la propria fonte genetica.");
      return;
    }
    setBusy(true); setTraitError(""); setError("");
    const payload = {
      locusId: traitForm.locusId || null,
      traitName: traitForm.traitName.trim(),
      traitValue: traitForm.traitValue.trim(),
      genotype: traitForm.genotype.trim() || null,
      theoreticalGenotype: traitForm.theoreticalGenotype.trim() || null,
      observedPhenotype: traitForm.observedPhenotype.trim() || null,
      confirmedGenotype: traitForm.confirmedGenotype.trim() || null,
      certainty: traitForm.certainty,
      inheritanceMode: traitForm.inheritanceMode || null,
      confidenceNote: traitForm.confidenceNote.trim() || null,
      sourceAnimalId: traitForm.sourceAnimalId || null,
      phenotypeRules: rulesValidation.rules,
    };
    try {
      if (editingTraitId) await api.patch("/genetic-traits/" + editingTraitId, payload);
      else await api.post("/animals/" + animalId + "/genetic-traits", payload);
      await loadAnimalData(animalId);
      setTraitForm(emptyTraitForm); setPhenotypeRulesText("{}"); setEditingTraitId(null);
    } catch (reason) {
      setTraitError(reason instanceof ApiError ? reason.message : (en ? "Could not save this trait." : "Impossibile salvare il carattere genetico."));
    } finally { setBusy(false); }
  }

  function editTrait(trait: Trait) {
    setEditingTraitId(trait.id);
    setTraitError("");
    setTraitForm({
      locusId: trait.locusId ?? "", traitName: trait.traitName, traitValue: trait.traitValue,
      genotype: trait.genotype ?? "", theoreticalGenotype: trait.theoreticalGenotype ?? "",
      observedPhenotype: trait.observedPhenotype ?? "", confirmedGenotype: trait.confirmedGenotype ?? "",
      certainty: trait.certainty || "unverified", inheritanceMode: trait.inheritanceMode ?? "",
      confidenceNote: trait.confidenceNote ?? "", sourceAnimalId: trait.sourceAnimalId ?? "",
    });
    setPhenotypeRulesText(JSON.stringify(trait.phenotypeRules ?? {}, null, 2));
  }

  async function deleteTrait(trait: Trait) {
    const confirmed = await requestConfirmation({
      title: en ? "Delete animal genetic trait" : "Elimina carattere genetico",
      description: en
        ? <>Delete <strong>{trait.traitName}</strong> from the animal's genetic record?</>
        : <>Vuoi eliminare <strong>{trait.traitName}</strong> dalla scheda genetica dell'animale?</>,
      confirmLabel: en ? "Delete trait" : "Elimina carattere",
      cancelLabel: en ? "Cancel" : "Annulla"
    });
    if (!confirmed) return;
    setBusy(true); setError("");
    try { await api.delete("/genetic-traits/" + trait.id); await loadAnimalData(animalId); }
    catch (reason) { setError(reason instanceof ApiError ? reason.message : (en ? "Could not delete the trait." : "Impossibile eliminare il carattere.")); }
    finally { setBusy(false); }
  }

  async function installStarterPack(packId: string) {
    setBusy(true); setError(""); setCatalogNotice(""); setInstallingPackId(packId);
    try {
      const result = await api.post<{ pack: { name: string }; installation: { created: { genes: number; loci: number; alleles: number } } }>(
        "/genetics/catalog/packs/" + encodeURIComponent(packId) + "/install",
      );
      await loadCatalog();
      const { genes: geneCount, loci: locusCount, alleles: alleleCount } = result.installation.created;
      setCatalogNotice(en
        ? result.pack.name + ": added " + geneCount + " genes, " + locusCount + " loci and " + alleleCount + " alleles. Existing custom entries were kept."
        : result.pack.name + ": aggiunti " + geneCount + " geni, " + locusCount + " loci e " + alleleCount + " alleli. Le voci già personalizzate sono state mantenute.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (en ? "Could not install this starter pack." : "Impossibile installare il pacchetto genetico."));
    } finally { setBusy(false); setInstallingPackId(""); }
  }

  async function createGene(event: FormEvent) {
    event.preventDefault();
    await runCatalogAction(async () => {
      await api.post("/genetics/genes", geneForm);
      setGeneForm({ species: "", symbol: "", name: "" });
    });
  }

  async function createLocus(event: FormEvent, geneId: string) {
    event.preventDefault();
    await runCatalogAction(async () => {
      await api.post("/genetics/genes/" + geneId + "/loci", {
        symbol: locusForm.geneId === geneId ? locusForm.symbol : "",
        name: locusForm.geneId === geneId ? locusForm.name : "",
        inheritanceMode: locusForm.inheritanceMode,
      });
      setLocusForm({ geneId, symbol: "", name: "", inheritanceMode: "autosomal_recessive" });
    });
  }

  async function createAllele(event: FormEvent, locusId: string) {
    event.preventDefault();
    await runCatalogAction(async () => {
      await api.post("/genetics/loci/" + locusId + "/alleles", {
        symbol: alleleForm.locusId === locusId ? alleleForm.symbol : "",
        name: alleleForm.locusId === locusId ? alleleForm.name : "",
        isReference: alleleForm.locusId === locusId && alleleForm.isReference,
      });
      setAlleleForm({ locusId, symbol: "", name: "", isReference: false });
    });
  }

  async function saveCatalogEdit(event: FormEvent) {
    event.preventDefault();
    if (!catalogEdit?.value.trim()) return;
    const endpoint = catalogEdit.kind === "gene" ? "/genetics/genes/" : catalogEdit.kind === "locus" ? "/genetics/loci/" : "/genetics/alleles/";
    if (catalogEdit.kind === "locus") {
      const parsed = parsePhenotypeRules(locusPhenotypeRulesText);
      if (parsed.error) { setError(en ? "Invalid phenotype rules JSON. Check that each key is a two-allele genotype and each value is non-empty text." : parsed.error); return; }
      await runCatalogAction(async () => {
        await api.patch(endpoint + catalogEdit.id, { name: catalogEdit.value.trim(), phenotypeRules: parsed.rules });
        setCatalogEdit(null);
      });
      return;
    }
    await runCatalogAction(async () => {
      await api.patch(endpoint + catalogEdit.id, { name: catalogEdit.value.trim() });
      setCatalogEdit(null);
    });
  }

  async function deleteCatalogItem(kind: CatalogEdit["kind"], id: string) {
    const label = kind === "gene" ? (en ? "gene and its loci/alleles" : "gene e i relativi loci/alleli") : kind;
    const confirmed = await requestConfirmation({
      title: en ? "Delete genetic catalogue item" : "Elimina elemento del catalogo genetico",
      description: en
        ? <>Delete this <strong>{label}</strong>? Related genetic references may no longer be available.</>
        : <>Vuoi eliminare questo elemento <strong>{label}</strong>? I riferimenti genetici collegati potrebbero non essere più disponibili.</>,
      confirmLabel: en ? "Delete item" : "Elimina elemento",
      cancelLabel: en ? "Cancel" : "Annulla"
    });
    if (!confirmed) return;
    const endpoint = kind === "gene" ? "/genetics/genes/" : kind === "locus" ? "/genetics/loci/" : "/genetics/alleles/";
    await runCatalogAction(() => api.delete(endpoint + id));
  }

  async function calculatePairing(event: FormEvent) {
    event.preventDefault();
    if (!mother || !father || mother.sex !== "female" || father.sex !== "male" || pairSpeciesMismatch || !selectedLocusIds.length) return;
    setBusy(true); setError(""); setCalculation(null);
    try {
      const result = await api.post<{ calculation: Calculation }>("/genetics/calculate-pairing", {
        motherAnimalId: mother.id, fatherAnimalId: father.id, locusIds: selectedLocusIds,
      });
      setCalculation(result.calculation);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (en ? "Pairing calculation failed." : "Calcolo dell'incrocio non riuscito."));
    } finally { setBusy(false); }
  }

  async function calculateManual(event: FormEvent) {
    event.preventDefault();
    const genotypeError = validateGenotype(manualInput.motherGenotype, manualLocus)
      || validateGenotype(manualInput.fatherGenotype, manualLocus);
    if (genotypeError || !manualInput.locusId) {
      setError(genotypeError || (en ? "Select a locus." : "Seleziona un locus."));
      return;
    }
    setBusy(true); setError(""); setManualCalculation(null);
    try {
      const result = await api.post<{ calculation: Calculation }>("/genetics/calculate", {
        loci: [{ locusId: manualInput.locusId, motherGenotype: manualInput.motherGenotype.trim(), fatherGenotype: manualInput.fatherGenotype.trim() }],
      });
      setManualCalculation(result.calculation);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (en ? "Manual calculation failed." : "Calcolo manuale non riuscito."));
    } finally { setBusy(false); }
  }

  if (loading) return <LoadingState />;

  const sectionTabs = [
    { id: "record" as const, label: en ? "Animal record" : "Scheda animale" },
    { id: "pedigree" as const, label: en ? "Pedigree" : "Genealogia" },
    { id: "calculator" as const, label: en ? "Cross calculator" : "Calcolatore" },
    { id: "catalog" as const, label: en ? "Advanced catalog" : "Catalogo avanzato" },
  ];

  return <div className="page-stack genetics-page">
    <PageHeader title={en ? "Genetics" : "Genetica"} description={en
      ? "Keep recorded evidence separate from theoretical inheritance calculations."
      : "Distingui i dati documentati dell'animale dalle simulazioni teoriche degli incroci."} />
    {error && <Alert tone="danger">{error}</Alert>}
    <nav className="genetics-tabs" aria-label={en ? "Genetics sections" : "Sezioni genetica"}>
      {sectionTabs.map((tab) => <Button key={tab.id} variant={activeSection === tab.id ? "secondary" : "ghost"} aria-pressed={activeSection === tab.id} onClick={() => setActiveSection(tab.id)}>{tab.label}</Button>)}
    </nav>

    {activeSection === "record" && <div className="genetics-section-stack">
      <Panel>
        <PanelHeader title={en ? "Animal genetic record" : "Scheda genetica animale"} description={en ? "Select an animal to review or edit the evidence recorded for it." : "Seleziona un animale per consultare e modificare le evidenze genetiche registrate."} />
        <Field label={en ? "Animal" : "Animale"}>
          <Select value={animalId} onChange={(event) => { setAnimalId(event.target.value); setEditingTraitId(null); setTraitForm(emptyTraitForm); }}>
            <option value="">{en ? "Select an animal" : "Seleziona un animale"}</option>
            {animals.map((animal) => <option key={animal.id} value={animal.id}>{animal.name} · {animal.species} · {animal.sex === "female" ? (en ? "female" : "femmina") : animal.sex === "male" ? (en ? "male" : "maschio") : (en ? "sex unknown" : "sesso non noto")}</option>)}
          </Select>
        </Field>
        {!selectedAnimal && <p className="muted-note">{en ? "No animals are available in this account." : "Non risultano animali disponibili nell'account."}</p>}
        {selectedAnimal && <div className="genetics-animal-summary">
          <div><span>{en ? "Selected animal" : "Animale selezionato"}</span><strong>{selectedAnimal.name}</strong><small>{selectedAnimal.species}</small></div>
          <Badge tone="info">{selectedAnimal.sex === "female" ? (en ? "Female" : "Femmina") : selectedAnimal.sex === "male" ? (en ? "Male" : "Maschio") : (en ? "Sex unknown" : "Sesso non noto")}</Badge>
        </div>}
      </Panel>

      {selectedAnimal && <Panel>
        <PanelHeader title={en ? "Evidence and recorded traits" : "Evidenze e caratteri registrati"} description={en ? "Theoretical genotype, observed phenotype and confirmed genotype are kept as separate values." : "Genotipo teorico, fenotipo osservato e genotipo confermato restano campi distinti."} />
        <div className="genetics-certainty-legend" aria-label={en ? "Certainty legend" : "Legenda attendibilità"}>
          {(["confirmed", "visual", "possible", "carrier", "unverified"] as const).map((value) => <div key={value}><Badge tone={certaintyTone(value)}>{certaintyLabel(value, en)}</Badge><small>{value === "confirmed" ? (en ? "A genotype is explicitly confirmed." : "Genotipo esplicitamente confermato.") : value === "visual" ? (en ? "Phenotype observed visually; not a genetic test." : "Fenotipo osservato, non equivale a test genetico.") : value === "possible" ? (en ? "Hypothesis, not a confirmed result." : "Ipotesi, non risultato confermato.") : value === "carrier" ? (en ? "Carrier status explicitly recorded." : "Stato carrier registrato esplicitamente.") : (en ? "Not verified yet." : "Dato non ancora verificato.")}</small></div>)}
        </div>
        {traits.length ? <div className="genetics-trait-list">{traits.map((trait) => <article className="genetics-trait-card" key={trait.id}>
          <div className="genetics-trait-card-heading"><div><h3>{trait.traitName}</h3><p>{trait.traitValue}</p></div><Badge tone={certaintyTone(trait.certainty)}>{certaintyLabel(trait.certainty, en)}</Badge></div>
          <dl className="genetics-trait-values">
            <div><dt>{en ? "Theoretical genotype" : "Genotipo teorico"}</dt><dd>{trait.theoreticalGenotype || "—"}</dd></div>
            <div><dt>{en ? "Observed phenotype" : "Fenotipo osservato"}</dt><dd>{trait.observedPhenotype || "—"}</dd></div>
            <div><dt>{en ? "Confirmed genotype" : "Genotipo confermato"}</dt><dd>{trait.confirmedGenotype || "—"}</dd></div>
            <div><dt>{en ? "Recorded genotype / carrier" : "Genotipo registrato / carrier"}</dt><dd>{trait.genotype || "—"}</dd></div>
            <div><dt>{en ? "Locus" : "Locus"}</dt><dd>{loci.find((locus) => locus.id === trait.locusId)?.name || "—"}</dd></div>
          </dl>
          {trait.confidenceNote && <p className="muted-note">{trait.confidenceNote}</p>}
          <div className="genetics-card-actions"><Button size="sm" variant="secondary" onClick={() => editTrait(trait)}>{en ? "Edit" : "Modifica"}</Button><Button size="sm" variant="danger" onClick={() => void deleteTrait(trait)} disabled={busy}>{en ? "Delete" : "Elimina"}</Button></div>
        </article>)}</div> : <p className="muted-note">{en ? "No genetic traits have been recorded for this animal yet." : "Non sono ancora stati registrati caratteri genetici per questo animale."}</p>}
      </Panel>}

      {selectedAnimal && <Panel>
        <PanelHeader title={editingTraitId ? (en ? "Edit genetic evidence" : "Modifica evidenza genetica") : (en ? "Add genetic evidence" : "Aggiungi evidenza genetica")} description={en ? "Only values entered here are stored on the animal profile. Calculations never write to this record." : "Solo i valori inseriti qui vengono salvati nella scheda. I calcoli non modificano mai questo record."} />
        <form className="form-grid genetics-form-grid" onSubmit={(event) => void createTrait(event)}>
          {traitError && <div className="field-span-full"><Alert tone="danger">{traitError}</Alert></div>}
          <Field label={en ? "Trait name" : "Nome carattere"} required><Input required maxLength={160} value={traitForm.traitName} onChange={(event) => setTraitForm({ ...traitForm, traitName: event.target.value })} /></Field>
          <Field label={en ? "Recorded value" : "Valore registrato"} required><Input required maxLength={240} value={traitForm.traitValue} onChange={(event) => setTraitForm({ ...traitForm, traitValue: event.target.value })} /></Field>
          <Field label={en ? "Locus" : "Locus"} hint={en ? "Only loci defined for this animal's species are selectable." : "Sono selezionabili solo i loci definiti per la specie di questo animale."}>
            <Select value={traitForm.locusId} onChange={(event) => setTraitForm({ ...traitForm, locusId: event.target.value })}>
              <option value="">{en ? "No locus linked" : "Nessun locus collegato"}</option>
              {animalLoci.map((locus) => <option key={locus.id} value={locus.id}>{locus.geneName} / {locus.name}</option>)}
            </Select>
          </Field>
          <Field label={en ? "Inheritance mode" : "Modalità di ereditarietà"}>
            <Select value={traitForm.inheritanceMode} onChange={(event) => setTraitForm({ ...traitForm, inheritanceMode: event.target.value })}>
              <option value="">{en ? "Not specified" : "Non specificata"}</option>
              {modes.map((mode) => <option value={mode} key={mode}>{modeLabels[mode]}</option>)}
            </Select>
          </Field>
          <Field label={en ? "Theoretical genotype" : "Genotipo teorico"} hint={en ? "A hypothesis or a value derived from a cross; it is not confirmed evidence." : "Ipotesi o valore derivato da un incrocio: non è un'evidenza confermata."}>
            <Input maxLength={64} placeholder="A|a oppure A|?" value={traitForm.theoreticalGenotype} onChange={(event) => setTraitForm({ ...traitForm, theoreticalGenotype: event.target.value })} />
          </Field>
          <Field label={en ? "Observed phenotype" : "Fenotipo osservato"} hint={en ? "Describe what is actually visible." : "Descrivi ciò che è effettivamente osservabile."}>
            <Input maxLength={240} value={traitForm.observedPhenotype} onChange={(event) => setTraitForm({ ...traitForm, observedPhenotype: event.target.value })} />
          </Field>
          <Field label={en ? "Confirmed genotype" : "Genotipo confermato"} hint={en ? "Use only when the genotype has been confirmed; the certainty must be Confirmed." : "Usalo solo se il genotipo è stato confermato; l'attendibilità deve essere «Confermato»."}>
            <Input maxLength={64} placeholder="A|a" value={traitForm.confirmedGenotype} onChange={(event) => setTraitForm({ ...traitForm, confirmedGenotype: event.target.value })} />
          </Field>
          <Field label={en ? "Recorded genotype (for carrier status)" : "Genotipo registrato (per carrier)"}>
            <Input maxLength={32} placeholder="A|a" value={traitForm.genotype} onChange={(event) => setTraitForm({ ...traitForm, genotype: event.target.value })} />
          </Field>
          <Field label={en ? "Certainty" : "Attendibilità"}>
            <Select value={traitForm.certainty} onChange={(event) => setTraitForm({ ...traitForm, certainty: event.target.value })}>
              {(["confirmed", "visual", "possible", "carrier", "unverified"] as const).map((value) => <option key={value} value={value}>{certaintyLabel(value, en)}</option>)}
            </Select>
          </Field>
          <Field label={en ? "Genetic source animal" : "Animale fonte del dato"}>
            <Select value={traitForm.sourceAnimalId} onChange={(event) => setTraitForm({ ...traitForm, sourceAnimalId: event.target.value })}>
              <option value="">{en ? "Not specified" : "Non specificato"}</option>
              {animals.filter((animal) => animal.id !== animalId).map((animal) => <option key={animal.id} value={animal.id}>{animal.name} · {animal.species}</option>)}
            </Select>
          </Field>
          <Field label={en ? "Confidence note" : "Nota sull'attendibilità"}>
            <Textarea rows={2} maxLength={10000} value={traitForm.confidenceNote} onChange={(event) => setTraitForm({ ...traitForm, confidenceNote: event.target.value })} />
          </Field>
          <div className="field-span-full genetics-advanced-json">
            <details>
              <summary>{en ? "Advanced: phenotype rules (JSON)" : "Avanzate: regole fenotipo (JSON)"}</summary>
              <p className="muted-note">{en ? "Map a diploid genotype to a phenotype label. These rules describe your catalog and are not laboratory evidence." : "Associa un genotipo diploide a un'etichetta fenotipica. Sono regole del tuo catalogo, non una prova di laboratorio."}</p>
              <pre className="genetics-json-example">{"{\n  \"A|A\": \"Normale\",\n  \"A|a\": \"Carrier\",\n  \"a|a\": \"Espresso\"\n}"}</pre>
              <Textarea className="genetics-json-editor" rows={8} spellCheck={false} value={phenotypeRulesText} onChange={(event) => setPhenotypeRulesText(event.target.value)} />
              {rulesValidation.error && <small className="field-error" role="alert">{rulesValidation.error}</small>}
              {!rulesValidation.error && <small className="field-hint" role="status">{en ? "Valid JSON object." : "Oggetto JSON valido."}</small>}
            </details>
          </div>
          <div className="field-span-full modal-actions">
            {editingTraitId && <Button variant="secondary" type="button" onClick={() => { setEditingTraitId(null); setTraitForm(emptyTraitForm); setPhenotypeRulesText("{}"); setTraitError(""); }}>{en ? "Cancel edit" : "Annulla modifica"}</Button>}
            <Button type="submit" disabled={busy || !traitForm.traitName.trim() || !traitForm.traitValue.trim()}>{busy ? (en ? "Saving…" : "Salvataggio…") : editingTraitId ? (en ? "Save changes" : "Salva modifiche") : (en ? "Save on animal record" : "Registra sulla scheda")}</Button>
          </div>
        </form>
      </Panel>}
    </div>}

    {activeSection === "pedigree" && <div className="genetics-section-stack">
      <Panel>
        <PanelHeader title={en ? "Pedigree and completeness" : "Genealogia e completezza"} description={en ? "Missing parent links remain visible; an incomplete pedigree is not treated as proof of unrelatedness." : "I collegamenti mancanti restano visibili: una genealogia incompleta non dimostra l'assenza di parentela."} />
        <Field label={en ? "Animal" : "Animale"}>
          <Select value={animalId} onChange={(event) => setAnimalId(event.target.value)}>
            <option value="">{en ? "Select an animal" : "Seleziona un animale"}</option>
            {animals.map((animal) => <option key={animal.id} value={animal.id}>{animal.name} · {animal.species}</option>)}
          </Select>
        </Field>
        {!selectedAnimal && <p className="muted-note">{en ? "Select an animal to display its pedigree." : "Seleziona un animale per visualizzare la genealogia."}</p>}
        {selectedAnimal && <div className="genetics-inbreeding-summary">
          <div className="genetics-inbreeding-metric"><span>{en ? "Pedigree completeness" : "Completezza genealogica"}</span><strong>{inbreeding?.completeness === "complete" ? (en ? "Complete" : "Completa") : inbreeding?.completeness === "partial" ? (en ? "Partial" : "Parziale") : (en ? "Unknown" : "Sconosciuta")}</strong></div>
          <div className="genetics-inbreeding-metric"><span>{en ? "Inbreeding estimate" : "Stima consanguineità"}</span><strong>{inbreeding?.coefficient == null ? "—" : (inbreeding.coefficient * 100).toLocaleString(en ? "en-GB" : "it-IT", { maximumFractionDigits: 2 }) + "%"}</strong></div>
          <div className="genetics-inbreeding-metric"><span>{en ? "Known ancestors" : "Antenati noti"}</span><strong>{inbreeding?.knownAncestors ?? "—"}</strong></div>
          <div className="genetics-inbreeding-metric"><span>{en ? "Missing links" : "Collegamenti mancanti"}</span><strong>{inbreeding?.missingParentLinks ?? "—"}</strong></div>
        </div>}
        {selectedAnimal && inbreeding && (inbreeding.completeness !== "complete" || inbreeding.coefficient === null) && <Alert tone="warning">{en ? "There is not enough complete pedigree data to publish a reliable coefficient. The number is intentionally withheld." : "I dati genealogici non sono sufficienti per pubblicare un coefficiente affidabile. La percentuale viene intenzionalmente omessa."}</Alert>}
        {selectedAnimal && inbreeding?.note && <p className="muted-note">{inbreeding.note}</p>}
      </Panel>
      {selectedAnimal && <Panel>
        <PanelHeader title={en ? "Family tree" : "Albero genealogico"} description={en ? "The indented tree is also presented as a readable parent-by-parent list." : "L'albero indentato è accompagnato da una lista testuale con i genitori di ogni nodo."} />
        {pedigree?.nodes?.length ? <ol className="genetics-pedigree-list" aria-label={en ? "Pedigree list" : "Lista genealogica"}>
          {[...pedigree.nodes].sort((a, b) => a.generation - b.generation || a.name.localeCompare(b.name)).map((node) => {
            const parents = pedigree.edges.filter((edge) => edge.childId === node.id);
            const missing = pedigree.missingParents.filter((entry) => entry.childId === node.id);
            return <li key={node.id} className="genetics-pedigree-node" style={{ marginInlineStart: Math.min(node.generation, 8) * 12 }}>
              <div className="genetics-pedigree-node-main">
                <span className="genetics-pedigree-generation">{node.generation === 0 ? (en ? "Selected" : "Selezionato") : (en ? "Generation " : "Generazione ") + node.generation}</span>
                <strong>{node.name}</strong><small>{node.species}</small>
                <Button size="sm" variant="ghost" onClick={() => navigate("/animals/" + node.id)}>{en ? "Open profile" : "Apri scheda"}</Button>
              </div>
              <div className="genetics-pedigree-parents">
                {(["mother", "father"] as const).map((role) => {
                  const link = parents.find((entry) => entry.role === role);
                  const unknown = missing.find((entry) => entry.role === role);
                  const parentNode = link ? pedigree.nodes.find((entry) => entry.id === link.parentId) : undefined;
                  return <div className={link ? "is-known" : "is-missing"} key={role}>
                    <span>{role === "mother" ? (en ? "Mother" : "Madre") : (en ? "Father" : "Padre")}</span>
                    {parentNode ? <strong>{parentNode.name}</strong> : <span>{unknown?.description || (en ? "Not recorded" : "Non registrato")}</span>}
                  </div>;
                })}
              </div>
            </li>;
          })}
        </ol> : <p className="muted-note">{en ? "No pedigree links are recorded for this animal." : "Non risultano collegamenti genealogici registrati per questo animale."}</p>}
      </Panel>}
      {selectedAnimal && <Panel>
        <PanelHeader title={en ? "Genetic history" : "Storico genetico"} description={en ? "History snapshots of saved trait changes." : "Snapshot delle modifiche ai caratteri genetici salvati."} />
        {history.length ? <ol className="genetics-history-list">{history.map((item) => <li key={item.id}>
          <time dateTime={item.changedAt}>{new Date(item.changedAt).toLocaleString(en ? "en-GB" : "it-IT")}</time>
          <strong>{String(item.snapshot.traitName ?? (en ? "Genetic trait" : "Carattere genetico"))}</strong>
          <span>{String(item.snapshot.traitValue ?? "")}</span>
          {item.snapshot.certainty != null && <Badge tone={certaintyTone(String(item.snapshot.certainty))}>{certaintyLabel(String(item.snapshot.certainty), en)}</Badge>}
        </li>)}</ol> : <p className="muted-note">{en ? "No genetic changes have been archived yet." : "Non sono ancora presenti modifiche nello storico genetico."}</p>}
      </Panel>}
    </div>}

    {activeSection === "calculator" && <div className="genetics-section-stack">
      <Panel>
        <PanelHeader title={en ? "Parent pairing calculator" : "Calcolatore incrocio tra genitori"} description={en ? "Uses eligible genotypes already recorded on both animal profiles." : "Utilizza i genotipi idonei già registrati nelle schede dei due animali."} />
        <Alert tone="info">{en ? "The output is a theoretical simulation. It is not a recorded offspring result and never changes either animal profile." : "Il risultato è una simulazione teorica. Non è un risultato registrato sulla prole e non modifica le schede dei genitori."}</Alert>
        <form className="genetics-calculator-form" onSubmit={(event) => void calculatePairing(event)}>
          <div className="genetics-parent-grid">
            <Field label={en ? "Mother (female)" : "Madre (femmina)"} required>
              <Select required value={pair.motherAnimalId} onChange={(event) => { setPair({ ...pair, motherAnimalId: event.target.value }); setCalculation(null); }}>
                <option value="">{en ? "Choose a female" : "Scegli una femmina"}</option>
                {animals.filter((animal) => animal.sex === "female").map((animal) => <option key={animal.id} value={animal.id}>{animal.name} · {animal.species}</option>)}
              </Select>
            </Field>
            <Field label={en ? "Father (male)" : "Padre (maschio)"} required>
              <Select required value={pair.fatherAnimalId} onChange={(event) => { setPair({ ...pair, fatherAnimalId: event.target.value }); setCalculation(null); }}>
                <option value="">{en ? "Choose a male" : "Scegli un maschio"}</option>
                {animals.filter((animal) => animal.sex === "male").map((animal) => <option key={animal.id} value={animal.id}>{animal.name} · {animal.species}</option>)}
              </Select>
            </Field>
          </div>
          {pairSpeciesMismatch && <Alert tone="danger">{en ? "The two parents belong to different species. Choose compatible parents." : "I due genitori appartengono a specie diverse. Seleziona genitori compatibili."}</Alert>}
          {mother && father && !pairSpeciesMismatch && <p className="muted-note">{en ? "Species matched:" : "Specie compatibile:"} {mother.species}</p>}
          <fieldset className="form-fieldset genetics-locus-picker">
            <legend>{en ? "Loci to include (max 12)" : "Loci da includere (massimo 12)"}</legend>
            {pairLoci.length ? pairLoci.map((locus) => <label className="genetics-locus-option" key={locus.id}>
              <input type="checkbox" checked={selectedLocusIds.includes(locus.id)} disabled={!selectedLocusIds.includes(locus.id) && selectedLocusIds.length >= 12} onChange={(event) => setSelectedLocusIds((current) => event.target.checked ? [...current, locus.id].slice(0, 12) : current.filter((id) => id !== locus.id))} />
              <span><strong>{locus.geneName} / {locus.name}</strong><small>{locus.symbol} · {modeLabels[locus.inheritanceMode] ?? locus.inheritanceMode} · {locus.alleles.length ? locus.alleles.map((allele) => allele.symbol).join(", ") : (en ? "Alleles not catalogued" : "Alleli non catalogati")}</small></span>
            </label>) : <p className="muted-note">{en ? "Choose a female and a male of the same species to see compatible loci." : "Seleziona una femmina e un maschio della stessa specie per vedere i loci compatibili."}</p>}
          </fieldset>
          <Button type="submit" disabled={busy || !mother || !father || mother.id === father.id || mother.sex !== "female" || father.sex !== "male" || pairSpeciesMismatch || !selectedLocusIds.length}>{en ? "Calculate pairing" : "Calcola incrocio"}</Button>
        </form>
        {calculation && <CalculationResults calculation={calculation} locale={locale} loci={pairLoci} />}
      </Panel>
      <Panel>
        <PanelHeader title={en ? "Manual single-locus calculation" : "Calcolo manuale di un locus"} description={en ? "Enter the two genotypes directly without selecting animal records." : "Inserisci direttamente i due genotipi senza selezionare schede animali."} />
        <Alert tone="info">{en ? "This calculation is temporary: it does not create, edit or confirm any animal genetic record." : "Questo calcolo è temporaneo: non crea, modifica o conferma alcun dato nelle schede animali."}</Alert>
        <form className="genetics-manual-form" onSubmit={(event) => void calculateManual(event)}>
          <Field label={en ? "Locus" : "Locus"} required>
            <Select required value={manualInput.locusId} onChange={(event) => { setManualInput({ ...manualInput, locusId: event.target.value }); setManualCalculation(null); }}>
              <option value="">{en ? "Select a locus" : "Seleziona un locus"}</option>
              {loci.map((locus) => <option key={locus.id} value={locus.id}>{locus.species} · {locus.geneName} / {locus.name}</option>)}
            </Select>
          </Field>
          <div className="genetics-parent-grid">
            <Field label={en ? "Mother genotype" : "Genotipo madre"} required hint={manualLocus?.alleles.length ? (en ? "Allowed alleles: " : "Alleli ammessi: ") + manualLocus.alleles.map((allele) => allele.symbol).join(", ") : undefined}>
              <Input required maxLength={64} placeholder="A|a" value={manualInput.motherGenotype} onChange={(event) => setManualInput({ ...manualInput, motherGenotype: event.target.value })} />
            </Field>
            <Field label={en ? "Father genotype" : "Genotipo padre"} required>
              <Input required maxLength={64} placeholder="A|a" value={manualInput.fatherGenotype} onChange={(event) => setManualInput({ ...manualInput, fatherGenotype: event.target.value })} />
            </Field>
          </div>
          <Button type="submit" disabled={busy || !manualInput.locusId || !manualInput.motherGenotype.trim() || !manualInput.fatherGenotype.trim()}>{en ? "Calculate this locus" : "Calcola questo locus"}</Button>
        </form>
        {manualCalculation && <CalculationResults calculation={manualCalculation} locale={locale} loci={manualLocus ? [manualLocus] : []} />}
      </Panel>
    </div>}

    {activeSection === "catalog" && <div className="genetics-section-stack">
      <Panel>
        <PanelHeader title={en ? "Species starter packs" : "Pacchetti genetici per specie"}
          description={en ? "Install a curated starting catalogue. The data is copied into your private catalogue and stays editable." : "Installa un catalogo iniziale selezionato. I dati vengono copiati nel tuo catalogo personale e restano modificabili."} />
        {catalogNotice && <Alert tone="success">{catalogNotice}</Alert>}
        <div className="genetics-catalog">
          {starterPacks.map((pack) => {
            const alreadyPresent = pack.geneSymbols.every((symbol) =>
              genes.some((gene) => gene.symbol === symbol && sameSpecies(gene.species, pack.scientificName, starterPacks)),
            );
            return <article className="genetics-starter-pack" key={pack.id}>
              <header className="genetics-catalog-heading">
                <div>
                  <h3>{pack.name}</h3>
                  <small>{pack.scientificName} · {pack.geneCount} {en ? "genes" : "geni"} · {pack.locusCount} loci · {pack.alleleCount} {en ? "alleles" : "alleli"}</small>
                </div>
                <Button type="button" disabled={busy} onClick={() => void installStarterPack(pack.id)}>
                  {installingPackId === pack.id ? (en ? "Installing…" : "Installazione…")
                    : alreadyPresent ? (en ? "Complete / restore pack data" : "Completa / ripristina dati")
                    : (en ? "Install pack" : "Installa pacchetto")}
                </Button>
              </header>
              <p>{pack.description[locale]}</p>
              <p className="muted-note">{pack.evidence[locale]}</p>
              <details>
                <summary>{en ? "Scope, limitations and sources" : "Ambito, limiti e fonti"}</summary>
                <p>{pack.caveats[locale]}</p>
                <ul>{pack.sources.map((source) => <li key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.title}</a></li>)}</ul>
              </details>
            </article>;
          })}
        </div>
      </Panel>
      <Panel>
        <PanelHeader title={en ? "Advanced gene catalog" : "Catalogo avanzato dei geni"} description={en ? "Manage the species, genes, loci, inheritance modes and allowed alleles used by validations and calculators." : "Gestisci specie, geni, loci, modalità ereditarie e alleli ammessi usati da validazioni e calcolatori."} />
        <form className="form-grid genetics-form-grid" onSubmit={(event) => void createGene(event)}>
          <Field label={en ? "Species" : "Specie"} required><Input required maxLength={160} value={geneForm.species} onChange={(event) => setGeneForm({ ...geneForm, species: event.target.value })} /></Field>
          <Field label={en ? "Gene symbol" : "Simbolo gene"} required><Input required maxLength={40} value={geneForm.symbol} onChange={(event) => setGeneForm({ ...geneForm, symbol: event.target.value })} /></Field>
          <Field label={en ? "Gene name" : "Nome gene"} required><Input required maxLength={160} value={geneForm.name} onChange={(event) => setGeneForm({ ...geneForm, name: event.target.value })} /></Field>
          <div className="genetics-form-action"><Button type="submit" disabled={busy}>{en ? "Add gene" : "Aggiungi gene"}</Button></div>
        </form>
      </Panel>
      <Panel>
        <PanelHeader title={en ? "Genes, loci and alleles" : "Geni, loci e alleli"} />
        {genes.length ? <div className="genetics-catalog">{genes.map((gene) => <section key={gene.id}>
          <header className="genetics-catalog-heading">
            <div><h3>{gene.name} <small>({gene.symbol}) · {gene.species}</small></h3></div>
            <div className="inline-actions">
              <Button type="button" variant="ghost" size="sm" onClick={() => setCatalogEdit({ kind: "gene", id: gene.id, value: gene.name })}>{en ? "Edit" : "Modifica"}</Button>
              <Button type="button" variant="danger" size="sm" onClick={() => void deleteCatalogItem("gene", gene.id)}>{en ? "Delete" : "Elimina"}</Button>
            </div>
          </header>
          {catalogEdit?.kind === "gene" && catalogEdit.id === gene.id && <form className="genetics-inline-edit" onSubmit={(event) => void saveCatalogEdit(event)}>
            <Field label={en ? "Gene name" : "Nome gene"}><Input autoFocus value={catalogEdit.value} onChange={(event) => setCatalogEdit({ ...catalogEdit, value: event.target.value })} /></Field>
            <Button type="submit" size="sm" disabled={busy}>{en ? "Save" : "Salva"}</Button><Button type="button" size="sm" variant="ghost" onClick={() => setCatalogEdit(null)}>{en ? "Cancel" : "Annulla"}</Button>
          </form>}
          <form className="form-grid genetics-form-grid genetics-catalog-add" onSubmit={(event) => void createLocus(event, gene.id)}>
            <Field label={en ? "Locus symbol" : "Simbolo locus"} required><Input required value={locusForm.geneId === gene.id ? locusForm.symbol : ""} onChange={(event) => setLocusForm({ ...locusForm, geneId: gene.id, symbol: event.target.value })} /></Field>
            <Field label={en ? "Locus name" : "Nome locus"} required><Input required value={locusForm.geneId === gene.id ? locusForm.name : ""} onChange={(event) => setLocusForm({ ...locusForm, geneId: gene.id, name: event.target.value })} /></Field>
            <Field label={en ? "Inheritance" : "Ereditarietà"}>
              <Select value={locusForm.inheritanceMode} onChange={(event) => setLocusForm({ ...locusForm, geneId: gene.id, inheritanceMode: event.target.value })}>
                {modes.map((mode) => <option key={mode} value={mode}>{modeLabels[mode]}</option>)}
              </Select>
            </Field>
            <div className="genetics-form-action"><Button type="submit" disabled={busy}>{en ? "Add locus" : "Aggiungi locus"}</Button></div>
          </form>
          {gene.loci.map((locus) => <div className="genetics-locus" key={locus.id}>
            <header className="genetics-locus-heading">
              <div><strong>{locus.name} ({locus.symbol})</strong><small>{modeLabels[locus.inheritanceMode] ?? locus.inheritanceMode}</small></div>
              <div className="inline-actions">
                <Button type="button" size="sm" variant="ghost" onClick={() => { setCatalogEdit({ kind: "locus", id: locus.id, value: locus.name }); setLocusPhenotypeRulesText(JSON.stringify(locus.phenotypeRules ?? {}, null, 2)); }}>{en ? "Edit" : "Modifica"}</Button>
                <Button type="button" size="sm" variant="danger" onClick={() => void deleteCatalogItem("locus", locus.id)}>{en ? "Delete" : "Elimina"}</Button>
              </div>
            </header>
            {catalogEdit?.kind === "locus" && catalogEdit.id === locus.id && <form className="genetics-inline-edit" onSubmit={(event) => void saveCatalogEdit(event)}>
              <Field label={en ? "Locus name" : "Nome locus"}><Input autoFocus value={catalogEdit.value} onChange={(event) => setCatalogEdit({ ...catalogEdit, value: event.target.value })} /></Field>
              <Field label={en ? "Genotype → phenotype rules (JSON)" : "Regole genotipo → fenotipo (JSON)"}>
                <Textarea rows={5} value={locusPhenotypeRulesText} onChange={(event) => setLocusPhenotypeRulesText(event.target.value)} />
              </Field>
              <p className="muted-note">{en ? 'Example: {"WT|alb":"Carrier Albino","alb|alb":"Albino"}' : 'Esempio: {"WT|alb":"Portatore Albino","alb|alb":"Albino"}'}</p>
              <Button type="submit" size="sm" disabled={busy}>{en ? "Save" : "Salva"}</Button><Button type="button" size="sm" variant="ghost" onClick={() => setCatalogEdit(null)}>{en ? "Cancel" : "Annulla"}</Button>
            </form>}
            {locus.alleles.length ? <ul className="genetics-allele-list">{locus.alleles.map((allele) => <li key={allele.id}>
              <span><strong>{allele.symbol}</strong> — {allele.name}{allele.isReference && <Badge tone="info">{en ? "Reference" : "Riferimento"}</Badge>}</span>
              <span className="inline-actions">
                <Button type="button" size="sm" variant="ghost" onClick={() => setCatalogEdit({ kind: "allele", id: allele.id, value: allele.name })}>{en ? "Edit" : "Modifica"}</Button>
                <Button type="button" size="sm" variant="danger" onClick={() => void deleteCatalogItem("allele", allele.id)}>{en ? "Delete" : "Elimina"}</Button>
              </span>
              {catalogEdit?.kind === "allele" && catalogEdit.id === allele.id && <form className="genetics-inline-edit" onSubmit={(event) => void saveCatalogEdit(event)}>
                <Field label={en ? "Allele name" : "Nome allele"}><Input autoFocus value={catalogEdit.value} onChange={(event) => setCatalogEdit({ ...catalogEdit, value: event.target.value })} /></Field>
                <Button type="submit" size="sm" disabled={busy}>{en ? "Save" : "Salva"}</Button><Button type="button" size="sm" variant="ghost" onClick={() => setCatalogEdit(null)}>{en ? "Cancel" : "Annulla"}</Button>
              </form>}
            </li>)}</ul> : <p className="muted-note">{en ? "No alleles are defined for this locus." : "Non sono ancora definiti alleli per questo locus."}</p>}
            <form className="form-grid genetics-form-grid genetics-catalog-add" onSubmit={(event) => void createAllele(event, locus.id)}>
              <Field label={en ? "Allele symbol" : "Simbolo allele"} required><Input required maxLength={24} value={alleleForm.locusId === locus.id ? alleleForm.symbol : ""} onChange={(event) => setAlleleForm({ ...alleleForm, locusId: locus.id, symbol: event.target.value })} /></Field>
              <Field label={en ? "Allele name" : "Nome allele"} required><Input required maxLength={120} value={alleleForm.locusId === locus.id ? alleleForm.name : ""} onChange={(event) => setAlleleForm({ ...alleleForm, locusId: locus.id, name: event.target.value })} /></Field>
              <label className="checkbox-field genetics-reference-checkbox"><input type="checkbox" checked={alleleForm.locusId === locus.id && alleleForm.isReference} onChange={(event) => setAlleleForm({ ...alleleForm, locusId: locus.id, isReference: event.target.checked })} /><span>{en ? "Reference allele" : "Allele di riferimento"}</span></label>
              <div className="genetics-form-action"><Button type="submit" disabled={busy}>{en ? "Add allele" : "Aggiungi allele"}</Button></div>
            </form>
          </div>)}
        </section>)}</div> : <p className="muted-note">{en ? "The catalog is empty. Add a gene to get started." : "Il catalogo è vuoto. Aggiungi un gene per iniziare."}</p>}
      </Panel>
    </div>}
  </div>;
}
