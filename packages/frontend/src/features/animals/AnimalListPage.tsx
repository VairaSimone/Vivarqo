import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AnimalProductivityPanel } from "./AnimalProductivityPanel";
import { api, ApiError } from "../../lib/api";
import { qrMatrix } from "../../lib/qr";
import { dateForInput, formatDate, formatDateTime, formatWeight, getArray, getString, gramsToWeight, queryString, todayDate, weightToGrams, weightUnitLabel } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import type { AnimalDto } from "@vivarqo/contracts/animals";
import { AnimalListControls, type AnimalFilterDraft } from "./AnimalListControls";
import { AnimalListCard } from "./AnimalListCard";
import { QrTemplateDialog, type QrTemplateBatchItem } from "./QrTemplateDialog";
import { calculateAnimalCompleteness } from "../../lib/animal-completeness";
import { requestConfirmation, requestTextInput } from "../../components/GlobalDialogHost";

import { translate } from "../../lib/i18n";
import { useResource } from "../../hooks/useResource";
import { RemoteSelect } from "../../components/RemoteSelect";
import { Alert, Badge, Button, DataTable, EmptyState, ErrorState, Field, Icon, IconButton, Input, LoadingState, Modal, PageHeader, WorkflowGuide, Pagination, Panel, Select, Textarea, useToast } from "../../components/ui";
type AnimalIdentifierValues = { microchip: string; ring: string; cites: string; individual: string };
type AnimalBulkQrResponseItem = {
  animalId: string; name: string; identifier: string | null; species: string | null; morph: string | null;
  sex: string | null; birthDate: string | null; path: string; visibleFields?: string[];
  publicDescription?: string | null; photoAvailable?: boolean;
};
type AnimalBulkQrResponse = { kind: "internal" | "public"; items: AnimalBulkQrResponseItem[] };
type AnimalBulkQrContext = { animalIds: string[]; kind: "internal" | "public" };
const BULK_QR_CHECKOUT_KEY = "vivarqo.qr-bulk-checkout";

function mapAnimalBulkQrItems(items: AnimalBulkQrResponseItem[], locale: Locale): QrTemplateBatchItem[] {
  return items.map((item) => ({
    animalId: item.animalId,
    value: window.location.origin + item.path,
    filename: `vivarqo-${item.animalId}.svg`,
    details: {
      name: item.name,
      identifier: item.identifier,
      species: item.species,
      morph: item.morph,
      sex: item.sex ? translate(locale, item.sex) : null,
      birthDate: item.birthDate ? formatDate(item.birthDate, locale) : null,
    },
    visibleFields: item.visibleFields,
    publicDescription: item.publicDescription ?? null,
    photoAvailable: item.photoAvailable ?? false,
  }));
}

type BirdProfileForm = { ringType: string; ringYear: string; citesAnnex: string; citesAuthority: string; citesIssuedAt: string; citesExpiresAt: string; notes: string };
type GeneticTraitDraft = { traitName: string; traitValue: string; locusId: string; inheritanceMode: string; genotype: string; theoreticalGenotype: string; observedPhenotype: string; confirmedGenotype: string; certainty: string; sourceAnimalId: string; confidenceNote: string };
type GeneticLocusOption = { id: string; name: string; symbol: string; geneName: string; species: string; inheritanceMode: string };
type SelectOption = { id: string; name: string };
type AnimalDocumentDraft = { id: string; file: File; category: string; expiresAt: string; reminderDays: string };
const healthProfileKeysByCategory: Record<string, string[]> = {
  reptiles: ["reptileVeterinarian", "reptileClinic", "reptileVetPhone", "reptileVetEmail", "knownHealthIssues", "healthNotes"],
  birds: ["avianVeterinarian", "avianClinic", "avianVetPhone", "avianVetEmail", "knownHealthIssues", "vaccinationNotes", "healthNotes"],
  dogs_cats: ["veterinarianName", "veterinaryClinic", "veterinaryPhone", "veterinaryEmail", "veterinaryAddress", "allergies", "chronicConditions", "sterilized", "vaccinationStatus"],
};
const emptyBirdProfile: BirdProfileForm = { ringType: "none", ringYear: "", citesAnnex: "", citesAuthority: "", citesIssuedAt: "", citesExpiresAt: "", notes: "" };
const emptyGeneticTrait = (): GeneticTraitDraft => ({ traitName: "", traitValue: "", locusId: "", inheritanceMode: "", genotype: "", theoreticalGenotype: "", observedPhenotype: "", confirmedGenotype: "", certainty: "unverified", sourceAnimalId: "", confidenceNote: "" });
type AnimalForm = {
  name: string; identifier: string; species: string; speciesId: string; category: string; domainProfile: Record<string, unknown>;
  identifiers: AnimalIdentifierValues; birdProfile: BirdProfileForm; feedingIntervalDays: string;
  sex: string; morph: string; motherAnimalId: string; fatherAnimalId: string; motherDescription: string; fatherDescription: string; geneticsNotes: string;
  birthDate: string; birthDateEstimated: boolean; acquiredDate: string; collectionEntryDate: string;
  originType: string; originScope: string; acquisitionValue: string; originPlace: string; previousOwner: string; originDescription: string;
  previousBreeder: string; locationId: string; locationLabel: string; status: string; notes: string;
};
type ProductivityTemplate = { id: string; name: string; category: string; species: string; speciesId?: string | null; defaults: Record<string, unknown> };
type ProductivityField = { id: string; category: string; speciesTemplateId?: string | null; key: string; label: string; fieldType: "text" | "number" | "date" | "select" | "multi_select" | "boolean"; options?: string[] | null; unit?: string | null; isRequired: boolean; isSearchable: boolean };
type ProductivityTag = { id: string; name: string; color: string };
type InitialReminderDraft = { id: string; title: string; category: string; intervalDays: string; nextDueAt: string };
const newInitialReminderDraft = (): InitialReminderDraft => ({ id: "reminder-" + Math.random().toString(36).slice(2) + Date.now().toString(36), title: "", category: "health", intervalDays: "30", nextDueAt: "" });
type BulkAnimalRow = { rowId: string; name: string; species: string; speciesId: string; category: string; sex: string; morph: string; locationId: string; templateId: string; feedingIntervalDays: string; domainProfile: Record<string, unknown> };
type AnimalListCountResponse = { pagination?: { total?: number } };

type AnimalDeletionBlocker = { key: string; count: number };
type AnimalDeletionIssue = { animalName: string; blockers: AnimalDeletionBlocker[] };
const animalDeletionGuidance: Record<string, { it: { title: string; instruction: string }; en: { title: string; instruction: string } }> = {
  feedingEntries: {
    it: { title: "Registrazioni alimentari", instruction: "Apri la scheda dell'animale, sezione Alimentazione, ed elimina le registrazioni associate." },
    en: { title: "Feeding records", instruction: "Open the animal profile, go to Feeding, and delete the linked records." },
  },
  weightMeasurements: {
    it: { title: "Pesature", instruction: "Apri la scheda dell'animale e rimuovi i record di peso dallo storico." },
    en: { title: "Weight records", instruction: "Open the animal profile and remove its weight records from the history." },
  },
  shedRecords: {
    it: { title: "Mute", instruction: "Apri la scheda dell'animale, sezione Salute/Storico, ed elimina i record di muta." },
    en: { title: "Shed records", instruction: "Open the animal profile, go to Health/History, and delete the shed records." },
  },
  notesHistory: {
    it: { title: "Note dello storico", instruction: "Apri lo storico della scheda animale ed elimina le note collegate." },
    en: { title: "History notes", instruction: "Open the animal profile history and delete the linked notes." },
  },
  reminderRules: {
    it: { title: "Regole dei promemoria", instruction: "Apri Attività > Promemoria e premi Rimuovi sulla regola collegata. Le attività già registrate vengono conservate, mentre le occorrenze aperte vengono ignorate e scollegate dall'animale." },
    en: { title: "Reminder rules", instruction: "Open Tasks > Reminders and choose Remove on the linked rule. Existing task history is retained; open occurrences are dismissed and detached from the animal." },
  },
  tasks: {
    it: { title: "Attività", instruction: "Apri Attività, filtra per questo animale ed elimina le attività o rimuovi il collegamento all'animale. Per le attività ricorrenti, rimuovi prima la relativa regola." },
    en: { title: "Tasks", instruction: "Open Tasks, filter by this animal, and delete the tasks or remove their animal association. For recurring tasks, remove the reminder rule first." },
  },
  parentCyclesA: {
    it: { title: "Cicli riproduttivi (genitore A)", instruction: "Apri Riproduzione, modifica i cicli indicati e rimuovi l'associazione a questo animale come genitore A; in alternativa elimina il ciclo se creato per errore." },
    en: { title: "Reproduction cycles (parent A)", instruction: "Open Reproduction, edit the linked cycles, and remove this animal as parent A, or delete a cycle created by mistake." },
  },
  parentCyclesB: {
    it: { title: "Cicli riproduttivi (genitore B)", instruction: "Apri Riproduzione, modifica i cicli indicati e rimuovi l'associazione a questo animale come genitore B; in alternativa elimina il ciclo se creato per errore." },
    en: { title: "Reproduction cycles (parent B)", instruction: "Open Reproduction, edit the linked cycles, and remove this animal as parent B, or delete a cycle created by mistake." },
  },
  reproductiveEvents: {
    it: { title: "Eventi riproduttivi", instruction: "Apri Riproduzione ed elimina l'evento collegato oppure correggi l'animale associato." },
    en: { title: "Reproductive events", instruction: "Open Reproduction and delete the linked event or correct its associated animal." },
  },
  documents: {
    it: { title: "Documenti", instruction: "Apri i Documenti dell'animale e rimuovi i documenti collegati. Se un documento deve restare, scollega prima l'animale." },
    en: { title: "Documents", instruction: "Open the animal's Documents and remove the linked documents. If a document must be kept, unlink the animal first." },
  },
  financeEntries: {
    it: { title: "Movimenti finanziari", instruction: "Apri Finanze, individua i movimenti collegati e correggi o elimina l'associazione all'animale. Non cancellare registrazioni contabili da conservare: in quel caso archivia l'animale." },
    en: { title: "Finance entries", instruction: "Open Finances, find the linked entries, and correct or remove their animal association. Do not delete accounting records that must be retained; archive the animal instead." },
  },
  geneticTraits: {
    it: { title: "Caratteristiche genetiche", instruction: "Apri la sezione Genetica della scheda animale ed elimina le caratteristiche associate." },
    en: { title: "Genetic traits", instruction: "Open the Genetics section of the animal profile and delete the linked traits." },
  },
  traitsAsSource: {
    it: { title: "Caratteristiche che usano questo animale come fonte", instruction: "Apri le schede degli animali che riportano questo soggetto come fonte genetica e modifica o rimuovi quel riferimento." },
    en: { title: "Traits sourced from this animal", instruction: "Open the profiles using this animal as a genetic source and edit or remove that reference." },
  },
  companionReproductionsAsFemale: {
    it: { title: "Riproduzioni (femmina)", instruction: "Apri Riproduzione per cani e gatti, modifica o elimina le riproduzioni associate a questa femmina." },
    en: { title: "Reproductions (female)", instruction: "Open dog and cat Reproduction, then edit or delete the reproductions linked to this female." },
  },
  companionReproductionsAsMale: {
    it: { title: "Riproduzioni (maschio)", instruction: "Apri Riproduzione per cani e gatti, modifica o elimina le riproduzioni associate a questo maschio." },
    en: { title: "Reproductions (male)", instruction: "Open dog and cat Reproduction, then edit or delete the reproductions linked to this male." },
  },
  transfers: {
    it: { title: "Cessioni e trasferimenti", instruction: "È una registrazione storica di cessione/trasferimento e non va rimossa come un semplice collegamento. Per conservare la tracciabilità, archivia l'animale." },
    en: { title: "Sales and transfers", instruction: "This is a historical sale/transfer record, not a disposable link. Keep the audit trail and archive the animal." },
  },
  healthRecords: {
    it: { title: "Schede sanitarie", instruction: "Apri la sezione Salute della scheda animale ed elimina i trattamenti o i record sanitari associati." },
    en: { title: "Health records", instruction: "Open the Health section of the animal profile and delete the linked treatments or health records." },
  },
  breedingPairsAsFemale: {
    it: { title: "Coppie riproduttive (femmina)", instruction: "Apri la gestione delle coppie riproduttive e rimuovi questa femmina dalla coppia o elimina la coppia se errata." },
    en: { title: "Breeding pairs (female)", instruction: "Open breeding-pair management and remove this female from the pair, or delete the pair if it is incorrect." },
  },
  breedingPairsAsMale: {
    it: { title: "Coppie riproduttive (maschio)", instruction: "Apri la gestione delle coppie riproduttive e rimuovi questo maschio dalla coppia o elimina la coppia se errata." },
    en: { title: "Breeding pairs (male)", instruction: "Open breeding-pair management and remove this male from the pair, or delete the pair if it is incorrect." },
  },
  childrenAsMother: {
    it: { title: "Discendenti con questa madre", instruction: "Apri le schede dei discendenti e, in Modifica, svuota il campo Madre prima di riprovare." },
    en: { title: "Offspring linked to this mother", instruction: "Open the offspring profiles and clear the Mother field in Edit before retrying." },
  },
  childrenAsFather: {
    it: { title: "Discendenti con questo padre", instruction: "Apri le schede dei discendenti e, in Modifica, svuota il campo Padre prima di riprovare." },
    en: { title: "Offspring linked to this father", instruction: "Open the offspring profiles and clear the Father field in Edit before retrying." },
  },
  publicShare: {
    it: { title: "Condivisione pubblica", instruction: "Rimuovi la condivisione pubblica dalla scheda dell'animale." },
    en: { title: "Public share", instruction: "Remove the public share from the animal profile." },
  },
  hatchedEgg: {
    it: { title: "Uovo collegato", instruction: "Apri la covata in Riproduzione e scollega l'animale dal relativo uovo schiuso." },
    en: { title: "Linked egg", instruction: "Open the clutch in Reproduction and unlink the animal from the hatched egg." },
  },
  companionLitterPuppy: {
    it: { title: "Cucciolo collegato a una cucciolata", instruction: "Apri la cucciolata nella sezione Riproduzione e scollega la scheda animale dal cucciolo corrispondente." },
    en: { title: "Puppy linked to a litter", instruction: "Open the litter in Reproduction and unlink the animal profile from the corresponding puppy." },
  },
};
function animalDeletionCopy(key: string, locale: Locale) {
  const item = animalDeletionGuidance[key];
  return item ? item[locale === "it" ? "it" : "en"] : {
    title: key,
    instruction: locale === "it" ? "Apri il modulo che contiene il collegamento e rimuovilo prima di riprovare." : "Open the module containing this link and remove it before retrying.",
  };
}
const newBulkAnimalRow = (category: string): BulkAnimalRow => ({
  rowId: "row-" + Math.random().toString(36).slice(2) + Date.now().toString(36),
  name: "", species: category === "dogs_cats" ? "Canis lupus familiaris" : "", speciesId: "", category,
  sex: "unknown", morph: "", locationId: "", templateId: "", feedingIntervalDays: "",
  domainProfile: category === "dogs_cats" ? { animalType: "dog" } : {},
});
type SpeciesSuggestion = { id: string; scientificName: string; commonName: string; category: string; synonyms: Array<{ name: string }> };
type AnimalLocationOption = { id: string; parentId: string | null; kind: string; name: string; isActive: boolean; environmentProfile?: { temperatureMinC?: number | null; temperatureMaxC?: number | null; humidityMinPct?: number | null; humidityMaxPct?: number | null; lighting?: string | null; photoperiodHours?: number | null; notes?: string | null } | null };
const emptyAnimal: AnimalForm = {
  name: "", identifier: "", species: "", speciesId: "", category: "reptiles", domainProfile: {},
  identifiers: { microchip: "", ring: "", cites: "", individual: "" }, birdProfile: { ...emptyBirdProfile }, feedingIntervalDays: "",
  sex: "unknown", morph: "", motherAnimalId: "", fatherAnimalId: "", motherDescription: "", fatherDescription: "", geneticsNotes: "", birthDate: "",
  birthDateEstimated: false, acquiredDate: "", collectionEntryDate: "", originType: "", originScope: "", acquisitionValue: "", originPlace: "", previousOwner: "", originDescription: "",
  previousBreeder: "", locationId: "", locationLabel: "", status: "active", notes: ""
};

const locationLevelsByCategory: Record<string, string[][]> = {
  reptiles: [["room"], ["rack"], ["shelf"], ["container"]],
  birds: [["structure"], ["aviary"], ["cage"]],
  fish: [["room"], ["aquarium"], ["tank"]],
  dogs_cats: [["home"], ["room", "area"]],
};

function getAnimalLocationPath(locationId: string, locations: AnimalLocationOption[]): AnimalLocationOption[] {
  const byId = new Map(locations.map((location) => [location.id, location]));
  const path: AnimalLocationOption[] = [];
  const visited = new Set<string>();
  let current = byId.get(locationId);
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    path.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return path;
}

function calculateAge(date: string, locale: Locale): string {
  if (!date) return "";
  const birth = new Date(date + "T00:00:00.000Z");
  const now = new Date();
  if (Number.isNaN(birth.getTime()) || birth > now) return "";
  let years = now.getUTCFullYear() - birth.getUTCFullYear();
  let months = now.getUTCMonth() - birth.getUTCMonth();
  if (now.getUTCDate() < birth.getUTCDate()) months -= 1;
  if (months < 0) { years -= 1; months += 12; }
  return locale === "it"
    ? (years > 0 ? `${years} ${years === 1 ? "anno" : "anni"}` : "") + (years > 0 && months > 0 ? " e " : "") + (months > 0 ? `${months} ${months === 1 ? "mese" : "mesi"}` : (years === 0 ? "meno di un mese" : ""))
    : (years > 0 ? `${years} ${years === 1 ? "year" : "years"}` : "") + (years > 0 && months > 0 ? " and " : "") + (months > 0 ? `${months} ${months === 1 ? "month" : "months"}` : (years === 0 ? "under a month" : ""));
}

type CompanionType = "dog" | "cat";

function getCompanionType(species: string, profile: Record<string, unknown>): CompanionType {
  if (profile.animalType === "dog" || profile.animalType === "cat") return profile.animalType;
  return /felis|gatt|cat/i.test(species) ? "cat" : "dog";
}

function getCompanionSpecies(type: CompanionType): string {
  return type === "cat" ? "Felis catus" : "Canis lupus familiaris";
}

const animalDomainProfileKeys: Record<string, readonly string[]> = {"reptiles":["subspecies","enclosure","brumation","feedingType","usualPreyType","preySize","preyWeightG","feedingNotes","seasonalNotes","reptileVeterinarian","reptileClinic","reptileVetPhone","reptileVetEmail","knownHealthIssues","healthNotes"],"fish":["commonName","aquariumId","waterType","temperament","maxSizeCm","shoaling","diet","compatibilityNotes"],"birds":["aviaryId","diet","tameness","flightStatus","behavioralNotes","avianVeterinarian","avianClinic","avianVetPhone","avianVetEmail","knownHealthIssues","vaccinationNotes","healthNotes"],"dogs_cats":["animalType","breed","veterinarianName","veterinaryClinic","veterinaryPhone","veterinaryEmail","veterinaryAddress","allergies","chronicConditions","sterilized","vaccinationStatus","coatColor","indoorOutdoor","activityLevel","size","socialization","trainingAndEducation","behavioralNeeds","habitualFood","otherAnimalCohabitation","litterHabits","feedingHabits","weightKg"]};

const animalCategoryCards: Array<{
  key: string;
  category: string;
  animalType?: CompanionType;
  emoji: string;
  title: { it: string; en: string };
  description: { it: string; en: string };
}> = [
  { key: "reptiles", category: "reptiles", emoji: "🐍", title: { it: "Rettili", en: "Reptiles" }, description: { it: "Serpenti, sauri, tartarughe e altre specie.", en: "Snakes, lizards, turtles and other reptiles." } },
  { key: "birds", category: "birds", emoji: "🐦", title: { it: "Uccelli", en: "Birds" }, description: { it: "Pappagalli, piccoli uccelli e altre specie.", en: "Parrots, small birds and other species." } },
  { key: "fish", category: "fish", emoji: "🐠", title: { it: "Pesci", en: "Fish" }, description: { it: "Pesci ornamentali e specie acquatiche.", en: "Ornamental fish and aquatic species." } },
  { key: "dog", category: "dogs_cats", animalType: "dog", emoji: "🐕", title: { it: "Cani", en: "Dogs" }, description: { it: "Cani domestici.", en: "Domestic dogs." } },
  { key: "cat", category: "dogs_cats", animalType: "cat", emoji: "🐈", title: { it: "Gatti", en: "Cats" }, description: { it: "Gatti domestici.", en: "Domestic cats." } },
];

export function AnimalListPage({ locale, navigate, path }: { locale: Locale; navigate: (path: string) => void; path: string }) {
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const query = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?")) : "");
  const requestedEditId = query.get("edit");
  // The return destination is derived from the requested animal ID, never
  // accepted as an arbitrary URL from the query string.
  const editorReturnPath = requestedEditId ? `/animals/${encodeURIComponent(requestedEditId)}` : "";
  const openEditRef = useRef<(animal: AnimalDto) => void>(() => {});
  const [q, setQ] = useState(query.get("q") ?? "");
  const [search, setSearch] = useState(q);
  const [species, setSpecies] = useState("");
  const [morph, setMorph] = useState("");
  const [location, setLocation] = useState("");
  const [parentFilter, setParentFilter] = useState(query.get("parent") ?? "");
  const [completeness, setCompleteness] = useState(query.get("completeness") ?? "");
  const [sex, setSex] = useState("");
  const [category, setCategory] = useState(query.get("category") ?? "");
  const [enabledCategories, setEnabledCategories] = useState<string[]>([]);
  const [status, setStatus] = useState("active");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [sort, setSort] = useState("updatedAt");
  const [page, setPage] = useState(1);
  const [selectedSavedFilterId, setSelectedSavedFilterId] = useState("");
  const [modal, setModal] = useState(false);
  const [bulkModal, setBulkModal] = useState(false);
  const [bulkRows, setBulkRows] = useState<BulkAnimalRow[]>([]);
  const [bulkSharedLocationId, setBulkSharedLocationId] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [weightQuickModal, setWeightQuickModal] = useState(false);
  const [quickAnimalId, setQuickAnimalId] = useState("");
  const [quickWeight, setQuickWeight] = useState("");
  const [quickDate, setQuickDate] = useState(todayDate());
  const [quickNotes, setQuickNotes] = useState("");
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickError, setQuickError] = useState("");
  const [selectedAnimalIds, setSelectedAnimalIds] = useState<string[]>([]);
  const [selectedAnimalCategories, setSelectedAnimalCategories] = useState<Record<string, string>>({});
  const [selectedAnimalNames, setSelectedAnimalNames] = useState<Record<string, string>>({});
  const [bulkQrKind, setBulkQrKind] = useState<"internal" | "public">("internal");
  const [bulkQrBusy, setBulkQrBusy] = useState(false);
  const [bulkQrError, setBulkQrError] = useState("");
  const [qrBatchItems, setQrBatchItems] = useState<QrTemplateBatchItem[] | null>(null);
  const [bulkQrCheckout, setBulkQrCheckout] = useState<{ status: "success" | "cancelled"; sessionId: string | null } | null>(null);
  const [bulkCareModal, setBulkCareModal] = useState(false);
  const [bulkCareKind, setBulkCareKind] = useState<"weight" | "shed">("weight");
  const [bulkCareDate, setBulkCareDate] = useState(todayDate());
  const [bulkCareWeights, setBulkCareWeights] = useState<Record<string, string>>({});
  const [bulkCareOutcome, setBulkCareOutcome] = useState("complete");
  const [bulkCareNotes, setBulkCareNotes] = useState("");
  const [bulkCareBusy, setBulkCareBusy] = useState(false);
  const [bulkCareError, setBulkCareError] = useState("");
  const [bulkMoveModal, setBulkMoveModal] = useState(false);
  const [bulkMoveLocationId, setBulkMoveLocationId] = useState("");
  const [bulkMoveBusy, setBulkMoveBusy] = useState(false);
  const [bulkMoveError, setBulkMoveError] = useState("");

  const [editing, setEditing] = useState<AnimalDto | null>(null);
  const [form, setForm] = useState<AnimalForm>(emptyAnimal);
  const [productivityTemplates, setProductivityTemplates] = useState<ProductivityTemplate[]>([]);
  const [productivityFields, setProductivityFields] = useState<ProductivityField[]>([]);
  const [productivityTags, setProductivityTags] = useState<ProductivityTag[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, unknown>>({});
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [initialReminders, setInitialReminders] = useState<InitialReminderDraft[]>([]);
  const [bulkTagModal, setBulkTagModal] = useState(false);
  const [bulkTagSelection, setBulkTagSelection] = useState<string[]>([]);
  const [bulkTagBusy, setBulkTagBusy] = useState(false);
  const [bulkTagError, setBulkTagError] = useState("");
  const [duplicateSource, setDuplicateSource] = useState<AnimalDto | null>(null);
  const [duplicateOptions, setDuplicateOptions] = useState({ species: true, category: true, location: true, housing: true, feeding: true, morph: false, parents: false, tags: false, customFields: false });
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [documentFiles, setDocumentFiles] = useState<AnimalDocumentDraft[]>([]);
  const [configureHealthProfile, setConfigureHealthProfile] = useState(false);
  const [initialTherapyTitle, setInitialTherapyTitle] = useState("");
  const [initialTherapyMedication, setInitialTherapyMedication] = useState("");
  const [initialTherapyDosage, setInitialTherapyDosage] = useState("");
  const [initialTherapyFrequency, setInitialTherapyFrequency] = useState("");
  const [initialTherapyNotes, setInitialTherapyNotes] = useState("");
  const [initialTherapySaved, setInitialTherapySaved] = useState(false);
  const [wizardStep, setWizardStep] = useState<0 | 1 | 2>(0);
  const [wizardStepError, setWizardStepError] = useState("");
  const [initialWeight, setInitialWeight] = useState("");
  const [initialWeightDate, setInitialWeightDate] = useState(todayDate());
  const [initialWeightSaved, setInitialWeightSaved] = useState(false);
  const [initialWeightNotes, setInitialWeightNotes] = useState("");
  const [initialLength, setInitialLength] = useState("");
  const [initialHeight, setInitialHeight] = useState("");
  const [initialCustomMeasurementType, setInitialCustomMeasurementType] = useState("wingspan");
  const [initialCustomMeasurementValue, setInitialCustomMeasurementValue] = useState("");
  const [initialCustomMeasurementUnit, setInitialCustomMeasurementUnit] = useState("cm");
  const [geneticTraits, setGeneticTraits] = useState<GeneticTraitDraft[]>([]);
  const [geneticLoci, setGeneticLoci] = useState<GeneticLocusOption[]>([]);
  const [geneticCatalogError, setGeneticCatalogError] = useState("");
  const [aviaryOptions, setAviaryOptions] = useState<SelectOption[]>([]);
  const [aquariumOptions, setAquariumOptions] = useState<SelectOption[]>([]);
  const [speciesSuggestions, setSpeciesSuggestions] = useState<SpeciesSuggestion[]>([]);
  const [locations, setLocations] = useState<AnimalLocationOption[]>([]);
  const [locationsError, setLocationsError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { toast, show } = useToast();
  const [deletionIssue, setDeletionIssue] = useState<AnimalDeletionIssue | null>(null);
  const isCompanion = form.category === "dogs_cats";
  const companionType: CompanionType = form.domainProfile.animalType === "cat" ? "cat" : "dog";
  const selectedCategoryCard = animalCategoryCards.find((card) =>
    card.category === form.category && (!card.animalType || card.animalType === companionType),
  );
  const locationLevels = locationLevelsByCategory[form.category] ?? [];
  const selectedLocationPath = useMemo(
    () => form.locationId ? getAnimalLocationPath(form.locationId, locations) : [],
    [form.locationId, locations],
  );

  useEffect(() => {
    let active = true;
    api.get<{ locations: AnimalLocationOption[] }>("/animals/locations")
      .then((result) => { if (active) setLocations(result.locations); })
      .catch((reason) => { if (active) setLocationsError(reason instanceof ApiError ? reason.message : "Unable to load locations"); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    api.get<{ genes: Array<{ id: string; name: string; species: string; loci: Array<{ id: string; name: string; symbol: string; inheritanceMode: string }> }> }>("/genetics/catalog")
      .then(({ genes }) => {
        if (!active) return;
        setGeneticLoci(genes.flatMap((gene) => gene.loci.map((locus) => ({ ...locus, geneName: gene.name, species: gene.species }))));
      })
      .catch(() => { if (active) setGeneticCatalogError(locale === "it" ? "Catalogo genetico non disponibile: puoi comunque inserire note e morph." : "Genetics catalogue unavailable; morph notes can still be saved."); });
    api.get<{ aviaries: Array<{ id: string; name: string }> }>("/aviaries")
      .then(({ aviaries }) => { if (active) setAviaryOptions(aviaries.map(({ id, name }) => ({ id, name }))); })
      .catch(() => { if (active) setAviaryOptions([]); });
    api.get<{ aquariums: Array<{ id: string; name: string }> }>("/aquariums")
      .then(({ aquariums }) => { if (active) setAquariumOptions(aquariums.map(({ id, name }) => ({ id, name }))); })
      .catch(() => { if (active) setAquariumOptions([]); });
    return () => { active = false; };
  }, [locale]);

  useEffect(() => {
    const queryText = form.species.trim();
    if (form.category === "dogs_cats" || queryText.length < 2) {
      setSpeciesSuggestions([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams({ q: queryText, category: form.category });
      api.get<{ species: SpeciesSuggestion[] }>(`/species?${query.toString()}`)
        .then((result) => { if (active) setSpeciesSuggestions(result.species); })
        .catch(() => { if (active) setSpeciesSuggestions([]); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [form.species, form.category]);

  function updateGeneticTrait(index: number, patch: Partial<GeneticTraitDraft>) {
    setGeneticTraits((current) => current.map((trait, itemIndex) => itemIndex === index ? { ...trait, ...patch } : trait));
  }
  function addGeneticTrait() {
    setGeneticTraits((current) => current.length < 50 ? [...current, emptyGeneticTrait()] : current);
  }

  function selectAnimalCategory(category: string, animalType?: CompanionType) {
    setForm((current) => ({
      ...current,
      category,
      species: category === "dogs_cats" ? getCompanionSpecies(animalType ?? "dog") : "",
      speciesId: "",
      identifiers: { microchip: "", ring: "", cites: "", individual: "" },
      birdProfile: { ...emptyBirdProfile },
      feedingIntervalDays: "",
      locationId: "",
      domainProfile: category === "dogs_cats" ? { animalType: animalType ?? "dog" } : {},
      morph: "",
      geneticsNotes: "",
      motherAnimalId: "",
      fatherAnimalId: "",
      motherDescription: "",
      fatherDescription: "",
      locationLabel: "",
    }));
    setInitialWeight("");
    setInitialWeightDate(todayDate());
    setInitialWeightSaved(false);
    setInitialWeightNotes("");
    setInitialLength("");
    setInitialHeight("");
    setInitialCustomMeasurementValue("");
    setGeneticTraits([]);
    setWizardStepError("");
  }

  useEffect(() => {
    let active = true;
    // The active workspace, not the collaborator's personal account, defines
    // which animal categories are available in this view.
    api.get<{ categories: string[] }>("/collaborators/context")
      .then((context) => {
        if (!active) return;
        const categories = context.categories.filter((value) => ["reptiles", "fish", "birds", "dogs_cats"].includes(value));
        setEnabledCategories(categories);
        setCategory((current) => current && categories.includes(current) ? current : "");
        setForm((current) => {
          const nextCategory = current.category && categories.includes(current.category) ? current.category : categories[0] ?? "";
          if (nextCategory === "dogs_cats" && !current.domainProfile.animalType) {
            return { ...current, category: nextCategory, species: current.species || getCompanionSpecies("dog"), domainProfile: { ...current.domainProfile, animalType: "dog" } };
          }
          return { ...current, category: nextCategory };
        });
      })
      .catch(() => {
        if (!active) return;
        // Fail closed: never offer categories based on a personal-account
        // fallback when the active workspace context cannot be determined.
        setEnabledCategories([]);
        setCategory("");
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { setQ(search); setPage(1); }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (query.get("create") === "1" && enabledCategories.length > 0) openCreate();
    if (query.get("weigh") === "1") setWeightQuickModal(true);
  }, [path, enabledCategories]);

  const url = "/animals" + queryString({ page, pageSize: 25, q, category, species, morph, location, parent: parentFilter, completeness, sex, tagId: tagFilter, status: status || "all", sort });
  const resource = useResource<{ animals: AnimalDto[]; pagination: { page: number; pageSize: number; total: number; totalPages: number } }>(url);
  const allCountResource = useResource<AnimalListCountResponse>("/animals" + queryString({ page: 1, pageSize: 1, status: "all" }));
  const activeCountResource = useResource<AnimalListCountResponse>("/animals" + queryString({ page: 1, pageSize: 1, status: "active" }));
  const archivedCountResource = useResource<AnimalListCountResponse>("/animals" + queryString({ page: 1, pageSize: 1, status: "archived" }));
  const animals = resource.data?.animals ?? [];
  const pager = resource.data?.pagination;
  const selectableAnimals = animals.filter((animal) => animal.status === "active");
  const allVisibleAnimalsSelected = selectableAnimals.length > 0 && selectableAnimals.every((animal) => selectedAnimalIds.includes(animal.id));
  const canBulkShed = selectedAnimalIds.length > 0 && selectedAnimalIds.every((id) => selectedAnimalCategories[id] === "reptiles");
  const selectedMoveCategories = selectedAnimalIds.map((id) => selectedAnimalCategories[id]).filter(Boolean);
  const canBulkMove = selectedAnimalIds.length > 0 && selectedMoveCategories.length === selectedAnimalIds.length;
  const bulkMoveLocations = locations.filter((candidate) => {
    if (!candidate.isActive || !canBulkMove) return false;
    const pathKinds = getAnimalLocationPath(candidate.id, locations).map((item) => item.kind);
    return selectedMoveCategories.every((category) => {
      const levels = locationLevelsByCategory[category] ?? [];
      return pathKinds.length > 0 && pathKinds.length <= levels.length && pathKinds.every((kind, index) => levels[index]?.includes(kind));
    });
  });
  const totalAnimalCount = allCountResource.data?.pagination?.total ?? pager?.total ?? 0;
  const activeAnimalCount = activeCountResource.data?.pagination?.total ?? (status === "active" ? pager?.total ?? 0 : 0);
  const archivedAnimalCount = archivedCountResource.data?.pagination?.total ?? (status === "archived" ? pager?.total ?? 0 : 0);
  function reloadAnimalResources() {
    resource.reload();
    allCountResource.reload();
    activeCountResource.reload();
    archivedCountResource.reload();
  }
  const appliedTemplate = productivityTemplates.find((template) => template.id === selectedTemplateId);
  const visibleCustomFieldKeys = Array.isArray(appliedTemplate?.defaults.visibleFields)
    ? appliedTemplate.defaults.visibleFields.filter((value): value is string => typeof value === "string")
    : null;

  useEffect(() => {
    if (!canBulkShed) setBulkCareKind("weight");
  }, [canBulkShed]);
  const savedFiltersResource = useResource<{ filters: Array<{ id: string; name: string; filters: Record<string, unknown> }> }>("/animals/filters");
  async function reloadProductivity() {
    const [templatesResult, fieldsResult, tagsResult] = await Promise.all([
      api.get<{ templates: ProductivityTemplate[] }>("/animal-productivity/templates"),
      api.get<{ fields: ProductivityField[] }>("/animal-productivity/custom-fields"),
      api.get<{ tags: ProductivityTag[] }>("/animal-productivity/tags"),
    ]);
    setProductivityTemplates(templatesResult.templates);
    setProductivityFields(fieldsResult.fields);
    setProductivityTags(tagsResult.tags);
  }
  useEffect(() => {
    let active = true;
    Promise.all([
      api.get<{ templates: ProductivityTemplate[] }>("/animal-productivity/templates"),
      api.get<{ fields: ProductivityField[] }>("/animal-productivity/custom-fields"),
      api.get<{ tags: ProductivityTag[] }>("/animal-productivity/tags"),
    ]).then(([templatesResult, fieldsResult, tagsResult]) => {
      if (!active) return;
      setProductivityTemplates(templatesResult.templates);
      setProductivityFields(fieldsResult.fields);
      setProductivityTags(tagsResult.tags);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);


  async function saveCurrentFilter() {
    const name = await requestTextInput({
      title: locale === "it" ? "Salva filtro" : "Save filter",
      description: locale === "it" ? "Scegli un nome riconoscibile per le condizioni di ricerca correnti." : "Choose a clear name for the current search conditions.",
      label: locale === "it" ? "Nome filtro" : "Filter name",
      confirmLabel: locale === "it" ? "Salva filtro" : "Save filter",
      cancelLabel: t("cancel"),
      maxLength: 80,
      required: true
    });
    if (!name?.trim()) return;
    try {
      await api.post("/animals/filters", { name: name.trim(), filters: { q, category, species, morph, location, parent: parentFilter, completeness, sex, tagId: tagFilter, status, sort } });
      savedFiltersResource.reload();
      show(locale === "it" ? "Filtro salvato." : "Filter saved.");
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"));
    }
  }

  async function deleteSavedFilter(filterId: string) {
    if (!filterId) return;
    const savedFilterName = savedFiltersResource.data?.filters.find((item) => item.id === filterId)?.name
      ?? (locale === "it" ? "Filtro salvato" : "Saved filter");
    const confirmed = await requestConfirmation({
      title: locale === "it" ? "Elimina filtro salvato" : "Delete saved filter",
      description: locale === "it"
        ? <>Vuoi eliminare il filtro <strong>{savedFilterName}</strong>? Le condizioni di ricerca non verranno più salvate.</>
        : <>Delete the <strong>{savedFilterName}</strong> filter? Its saved search conditions will be removed.</>,
      confirmLabel: locale === "it" ? "Elimina filtro" : "Delete filter",
      cancelLabel: t("cancel")
    });
    if (!confirmed) return;
    try {
      await api.delete(`/animals/filters/${encodeURIComponent(filterId)}`);
      if (selectedSavedFilterId === filterId) setSelectedSavedFilterId("");
      savedFiltersResource.reload();
      show(locale === "it" ? "Filtro eliminato." : "Saved filter deleted.");
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"));
    }
  }

  function applySavedFilter(filterId: string) {
    const saved = savedFiltersResource.data?.filters.find((item) => item.id === filterId);
    if (!saved) return;
    const value = saved.filters;
    setSearch(String(value.q ?? ""));
    setQ(String(value.q ?? ""));
    setCategory(String(value.category ?? ""));
    setSpecies(String(value.species ?? ""));
    setMorph(String(value.morph ?? ""));
    setLocation(String(value.location ?? ""));
    setParentFilter(String(value.parent ?? ""));
    setCompleteness(String(value.completeness ?? ""));
    setSex(String(value.sex ?? ""));
    setTagFilter(String(value.tagId ?? ""));
    setStatus(String(value.status ?? "active"));
    setSort(String(value.sort ?? "updatedAt"));
    setPage(1);
  }

  function openCreate() {
    setEditing(null);
    setSelectedTemplateId("");
    setCustomFieldValues({});
    setSelectedTagIds([]);
    setInitialReminders([]);
    const requestedCategory = query.get("category") ?? "";
    const initialCategory = enabledCategories.includes(requestedCategory)
      ? requestedCategory
      : enabledCategories.includes(category) ? category : enabledCategories[0] ?? "";
    setForm({
      ...emptyAnimal,
      category: initialCategory,
      species: initialCategory === "dogs_cats" ? getCompanionSpecies("dog") : "",
      speciesId: "",
      identifiers: { microchip: "", ring: "", cites: "", individual: "" },
      birdProfile: { ...emptyBirdProfile },
      feedingIntervalDays: "",
      locationId: "",
      domainProfile: initialCategory === "dogs_cats" ? { animalType: "dog" } : {},
    });
    setPhotoFile(null);
    setDocumentFiles([]);
    setConfigureHealthProfile(false);
    setInitialTherapyTitle("");
    setInitialTherapyMedication("");
    setInitialTherapyDosage("");
    setInitialTherapyFrequency("");
    setInitialTherapyNotes("");
    setInitialTherapySaved(false);
    setWizardStep(0);
    setWizardStepError("");
    setInitialWeight("");
    setInitialWeightDate(todayDate());
    setInitialWeightSaved(false);
    setInitialWeightNotes("");
    setInitialLength("");
    setInitialHeight("");
    setInitialCustomMeasurementValue("");
    setGeneticTraits([]);
    setError("");
    setModal(true);
  }
  function applySpeciesTemplate(templateId: string) {
    setSelectedTemplateId(templateId);
    if (!templateId) return;
    const template = productivityTemplates.find((item) => item.id === templateId);
    if (!template) return;
    const defaults = template.defaults ?? {};
    const defaultProfile = typeof defaults.domainProfile === "object" && defaults.domainProfile !== null && !Array.isArray(defaults.domainProfile)
      ? defaults.domainProfile as Record<string, unknown> : {};
    const defaultCustomFields = typeof defaults.customFields === "object" && defaults.customFields !== null && !Array.isArray(defaults.customFields)
      ? defaults.customFields as Record<string, unknown> : {};
    const fieldValues: Record<string, unknown> = {};
    for (const field of productivityFields) {
      if (field.category === template.category && (!field.speciesTemplateId || field.speciesTemplateId === template.id)
        && Object.prototype.hasOwnProperty.call(defaultCustomFields, field.key)) fieldValues[field.id] = defaultCustomFields[field.key];
    }
    setCustomFieldValues(fieldValues);
    setForm((current) => ({
      ...current, category: template.category, species: template.species, speciesId: template.speciesId ?? "",
      morph: typeof defaults.morph === "string" ? defaults.morph : current.morph,
      feedingIntervalDays: defaults.feedingIntervalDays !== undefined ? String(defaults.feedingIntervalDays) : current.feedingIntervalDays,
      locationId: typeof defaults.locationId === "string" ? defaults.locationId : current.locationId,
      locationLabel: "", notes: typeof defaults.notes === "string" ? defaults.notes : current.notes,
      domainProfile: { ...current.domainProfile, ...defaultProfile },
    }));
    setSelectedTagIds(Array.isArray(defaults.tagIds) ? defaults.tagIds.filter((value): value is string => typeof value === "string") : []);
  }

  function openEdit(animal: AnimalDto) {
    setEditing(animal);
    const productivityAnimal = animal as AnimalDto & {
      speciesTemplateId?: string | null;
      tags?: Array<{ tagId?: string; tag?: { id: string } }>;
      customFieldValues?: Array<{ fieldId: string; value: unknown }>;
    };
    setSelectedTemplateId(productivityAnimal.speciesTemplateId ?? "");
    setSelectedTagIds((productivityAnimal.tags ?? []).map((assignment) => assignment.tagId ?? assignment.tag?.id ?? "").filter(Boolean));
    setCustomFieldValues(Object.fromEntries((productivityAnimal.customFieldValues ?? []).map((item) => [item.fieldId, item.value])));
    setInitialReminders([]);
    setPhotoFile(null);
    setDocumentFiles([]);
    const animalWithDomain = animal as AnimalDto & { category?: string; domainProfile?: Record<string, unknown> | null };
    const animalCategory = animalWithDomain.category ?? "reptiles";
    const domainProfile = { ...(animalWithDomain.domainProfile ?? {}) };
    // Bird identifiers now live only in BirdProfile. Strip the old JSON field
    // before submitting the full domainProfile during edits of legacy animals.
    if (animalCategory === "birds") delete domainProfile.ringNumber;
    if (animalCategory === "dogs_cats") {
      domainProfile.animalType = getCompanionType(getString(animal, "species"), domainProfile);
    }
    setConfigureHealthProfile((healthProfileKeysByCategory[animalCategory] ?? []).some((key) => domainProfile[key] !== undefined && domainProfile[key] !== null && domainProfile[key] !== ""));
    setInitialTherapyTitle("");
    setInitialTherapyMedication("");
    setInitialTherapyDosage("");
    setInitialTherapyFrequency("");
    setInitialTherapyNotes("");
    setInitialTherapySaved(true);
    const legacyMicrochip = domainProfile.microchip;
    delete domainProfile.microchip;
    const savedIdentifiers = (animal as AnimalDto & { identifiers?: Array<{ identifierType: string; value: string }> }).identifiers ?? [];
    setWizardStep(0);
    setWizardStepError("");
    setInitialWeight("");
    setInitialWeightDate(todayDate());
    setInitialWeightSaved(false);
    setInitialWeightNotes("");
    setInitialLength("");
    setInitialHeight("");
    setInitialCustomMeasurementValue("");
    setGeneticTraits([]);
    setForm({
      name: getString(animal, "name"), identifier: getString(animal, "identifier"),
      species: getString(animal, "species") || (animalCategory === "dogs_cats" ? getCompanionSpecies(getCompanionType("", domainProfile)) : ""),
      speciesId: getString(animal, "speciesId"),
      category: animalCategory, domainProfile, birdProfile: { ...emptyBirdProfile },
      feedingIntervalDays: getString(animal, "feedingIntervalDays"),
      identifiers: {
        microchip: savedIdentifiers.find((item) => item.identifierType === "microchip")?.value ?? String(legacyMicrochip ?? ""),
        ring: savedIdentifiers.find((item) => item.identifierType === "ring")?.value ?? "",
        cites: savedIdentifiers.find((item) => item.identifierType === "cites")?.value ?? "",
        individual: savedIdentifiers.find((item) => item.identifierType === "individual")?.value ?? "",
      },
      sex: getString(animal, "sex", "unknown"), morph: getString(animal, "morph"), motherAnimalId: getString(animal, "motherAnimalId"), fatherAnimalId: getString(animal, "fatherAnimalId"), motherDescription: getString(animal, "motherDescription"), fatherDescription: getString(animal, "fatherDescription"), geneticsNotes: getString(animal, "geneticsNotes"),
      birthDate: dateForInput(getString(animal, "birthDate") || null), birthDateEstimated: Boolean(animal.birthDateEstimated),
      acquiredDate: dateForInput(getString(animal, "acquiredDate") || null),
      collectionEntryDate: dateForInput(getString(animal, "collectionEntryDate") || null),
      originType: getString(animal, "originType"), originScope: getString(animal, "originScope"), acquisitionValue: "", originPlace: getString(animal, "originPlace"), previousOwner: getString(animal, "previousOwner"),
      originDescription: getString(animal, "originDescription"),
      previousBreeder: getString(animal, "previousBreeder"), locationId: getString(animal, "locationId"), locationLabel: getString(animal, "locationLabel"),
      status: getString(animal, "status", "active"), notes: getString(animal, "notes")
    });
    setError(""); setModal(true);
  }

  openEditRef.current = openEdit;

  function closeAnimalEditor() {
    setModal(false);
    if (editorReturnPath) navigate(editorReturnPath);
  }

  useEffect(() => {
    if (!requestedEditId) return;
    const controller = new AbortController();
    api.get<{ animal: AnimalDto }>("/animals/" + encodeURIComponent(requestedEditId), { signal: controller.signal })
      .then(({ animal }) => {
        if (!controller.signal.aborted) openEditRef.current(animal);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setError(reason instanceof ApiError ? reason.message : t("operationFailed"));
      });
    return () => controller.abort();
  }, [requestedEditId, locale]);

  function openDuplicate(animal: AnimalDto) {
    setDuplicateSource(animal);
    setDuplicateOptions({ species: true, category: true, location: true, housing: true, feeding: true, morph: false, parents: false, tags: false, customFields: false });
  }
  function createDuplicateDraft() {
    if (!duplicateSource) return;
    const source = duplicateSource as AnimalDto & {
      domainProfile?: Record<string, unknown> | null; speciesTemplateId?: string | null;
      tags?: Array<{ tagId?: string; tag?: { id: string } }>;
      customFieldValues?: Array<{ fieldId: string; value: unknown }>;
    };
    const nextCategory = duplicateOptions.category ? source.category : (enabledCategories[0] ?? "reptiles");
    setEditing(null);
    setSelectedTemplateId(duplicateOptions.feeding || duplicateOptions.customFields ? source.speciesTemplateId ?? "" : "");
    setSelectedTagIds(duplicateOptions.tags ? (source.tags ?? []).map((item) => item.tagId ?? item.tag?.id ?? "").filter(Boolean) : []);
    setCustomFieldValues(duplicateOptions.customFields ? Object.fromEntries((source.customFieldValues ?? []).map((item) => [item.fieldId, item.value])) : {});
    setForm({
      ...emptyAnimal, category: nextCategory,
      species: duplicateOptions.species ? getString(source, "species") : (nextCategory === "dogs_cats" ? getCompanionSpecies("dog") : ""),
      speciesId: duplicateOptions.species ? getString(source, "speciesId") : "",
      locationId: duplicateOptions.location ? getString(source, "locationId") : "",
      locationLabel: duplicateOptions.location ? getString(source, "locationLabel") : "",
      domainProfile: (() => {
        const housingKeys: Record<string, string[]> = {
          reptiles: ["enclosure", "brumation"],
          fish: ["aquariumId", "waterType", "shoaling"],
          birds: ["aviaryId", "tameness", "flightStatus"],
          dogs_cats: ["animalType", "indoorOutdoor", "activityLevel", "size", "socialization", "trainingAndEducation", "behavioralNeeds", "otherAnimalCohabitation", "litterHabits"],
        };
        const feedingKeys: Record<string, string[]> = {
          reptiles: ["feedingType", "usualPreyType", "preySize", "preyWeightG", "feedingNotes", "seasonalNotes"],
          fish: ["diet"],
          birds: ["diet"],
          dogs_cats: ["habitualFood", "feedingHabits"],
        };
        const keys = [
          ...(duplicateOptions.housing ? (housingKeys[nextCategory] ?? []) : []),
          ...(duplicateOptions.feeding ? (feedingKeys[nextCategory] ?? []) : []),
        ];
        const copied = Object.fromEntries(keys
          .filter((key) => Object.prototype.hasOwnProperty.call(source.domainProfile ?? {}, key))
          .map((key) => [key, source.domainProfile?.[key]]));
        return Object.keys(copied).length ? copied : (nextCategory === "dogs_cats" ? { animalType: "dog" } : {});
      })(),
      feedingIntervalDays: duplicateOptions.feeding ? getString(source, "feedingIntervalDays") : "",
      morph: duplicateOptions.morph ? getString(source, "morph") : "",
      motherAnimalId: duplicateOptions.parents ? getString(source, "motherAnimalId") : "",
      fatherAnimalId: duplicateOptions.parents ? getString(source, "fatherAnimalId") : "",
      motherDescription: duplicateOptions.parents ? getString(source, "motherDescription") : "",
      fatherDescription: duplicateOptions.parents ? getString(source, "fatherDescription") : "",
      sex: "unknown", name: "", identifier: "", notes: "",
      identifiers: { microchip: "", ring: "", cites: "", individual: "" },
    });
    setPhotoFile(null); setDocumentFiles([]);
    setInitialReminders([]);
    setInitialWeight(""); setInitialWeightNotes(""); setInitialWeightSaved(false);
    setInitialLength(""); setInitialHeight(""); setInitialCustomMeasurementValue("");
    setInitialTherapyTitle(""); setInitialTherapyMedication(""); setInitialTherapyDosage("");
    setInitialTherapyFrequency(""); setInitialTherapyNotes(""); setInitialTherapySaved(false);
    setGeneticTraits([]);
    setWizardStep(0); setWizardStepError(""); setError("");
    setDuplicateSource(null); setModal(true);
  }


  function validateWizardStep(step: 0 | 1 | 2): boolean {
    const fail = (message: string) => {
      setWizardStepError(message);
      return false;
    };
    setWizardStepError("");

    if (step === 0) {
      if (!form.name.trim()) return fail(locale === "it" ? "Inserisci il nome dell'animale." : "Enter the animal's name.");
      if (!form.category || !enabledCategories.includes(form.category)) {
        return fail(locale === "it" ? "Seleziona una categoria abilitata nel tuo account." : "Choose a category enabled for your account.");
      }
      if (form.category !== "dogs_cats" && !form.species.trim()) {
        return fail(locale === "it" ? "La specie è obbligatoria per questa categoria." : "Species is required for this category.");
      }
    }

    if (step === 1) {
      if (initialWeight.trim()) {
        const numericWeight = Number(initialWeight);
        const grams = form.category === "dogs_cats" ? numericWeight * 1000 : (() => { try { return weightToGrams(initialWeight); } catch { return NaN; } })();
        if (!Number.isFinite(grams)) return fail(locale === "it" ? "Inserisci un peso numerico valido." : "Enter a valid numeric weight.");
        if (!Number.isFinite(grams) || grams <= 0 || grams > 100_000_000) {
          return fail(locale === "it" ? "Il peso deve essere un numero maggiore di zero e in un intervallo valido." : "Weight must be greater than zero and within the supported range.");
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(initialWeightDate)) {
          return fail(locale === "it" ? "Inserisci una data valida per la pesatura." : "Enter a valid weighing date.");
        }
      }
      for (const [label, value] of [["lunghezza", initialLength], ["altezza", initialHeight], ["misura", initialCustomMeasurementValue]] as Array<[string, string]>) {
        if (value.trim() && (!Number.isFinite(Number(value)) || Number(value) <= 0 || Number(value) > 100_000)) {
          return fail(locale === "it" ? `La ${label} deve essere un valore maggiore di zero.` : `${label} must be a value greater than zero.`);
        }
      }
      if ((initialLength || initialHeight || initialCustomMeasurementValue) && !/^\d{4}-\d{2}-\d{2}$/.test(initialWeightDate)) {
        return fail(locale === "it" ? "Inserisci una data valida per le misurazioni." : "Enter a valid measurement date.");
      }
      if (form.locationId && form.category === "fish" && !selectedLocationPath.some((node) => node.kind === "aquarium")) {
        return fail(locale === "it" ? "Per i pesci seleziona almeno un acquario." : "Select at least an aquarium for fish.");
      }
      if (form.category === "fish" && form.domainProfile.maxSizeCm !== undefined && form.domainProfile.maxSizeCm !== "") {
        const size = Number(form.domainProfile.maxSizeCm);
        if (!Number.isFinite(size) || size <= 0 || size > 500) {
          return fail(locale === "it" ? "La dimensione adulta deve essere compresa tra 0 e 500 cm." : "Adult size must be between 0 and 500 cm.");
        }
      }
      if (form.category === "dogs_cats" && form.domainProfile.weightKg !== undefined && form.domainProfile.weightKg !== "") {
        const weight = Number(form.domainProfile.weightKg);
        if (!Number.isFinite(weight) || weight <= 0 || weight > 250) {
          return fail(locale === "it" ? "Il peso deve essere compreso tra 0 e 250 kg." : "Weight must be between 0 and 250 kg.");
        }
      }
    }

    if (step === 2) {
      if (form.motherAnimalId && form.motherAnimalId === form.fatherAnimalId) {
        return fail(locale === "it" ? "Lo stesso animale non può essere selezionato come entrambi i genitori." : "The same animal cannot be selected as both parents.");
      }
      if (form.originType === "purchased" && form.acquisitionValue.trim()) {
        const acquisitionValue = Number(form.acquisitionValue.replace(",", "."));
        if (!Number.isFinite(acquisitionValue) || acquisitionValue <= 0 || acquisitionValue > 1_000_000_000) {
          return fail(locale === "it" ? "Il valore di acquisto deve essere maggiore di zero e non superare 1.000.000.000 €." : "Purchase value must be greater than zero and at most €1,000,000,000.");
        }
      }
    }
    if (step === 1 && configureHealthProfile) {
      const emailKey = form.category === "dogs_cats" ? "veterinaryEmail" : form.category === "birds" ? "avianVetEmail" : "reptileVetEmail";
      const veterinaryEmail = String(form.domainProfile[emailKey] ?? "").trim();
      if (veterinaryEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(veterinaryEmail)) {
        return fail(locale === "it" ? "L'indirizzo email del veterinario non è valido." : "The veterinarian email address is invalid.");
      }
    }
    return true;
  }

  function validateAllWizardSteps(): boolean {
    for (const step of [0, 1, 2] as const) {
      if (!validateWizardStep(step)) {
        setWizardStep(step);
        return false;
      }
    }
    return true;
  }

  function goToNextWizardStep() {
    if (!validateWizardStep(wizardStep)) return;
    if (wizardStep < 2) setWizardStep((current) => (current + 1) as 1 | 2);
  }

  function handleWizardSubmit(event: FormEvent) {
    event.preventDefault();
    if (wizardStep < 2) goToNextWizardStep();
    else void save();
  }

  async function save() {
    const invalidReminder = initialReminders.find((item) => item.title.trim() && (!item.intervalDays.trim() || !Number.isInteger(Number(item.intervalDays)) || Number(item.intervalDays) < 1 || Number(item.intervalDays) > 3650));
    if (!editing && invalidReminder) {
      setError(locale === "it" ? "Ogni promemoria con titolo deve avere un intervallo valido tra 1 e 3650 giorni." : "Every named reminder needs a valid interval between 1 and 3650 days.");
      return;
    }
    if (!validateAllWizardSteps()) return;
    const allowedProfileKeys = new Set(animalDomainProfileKeys[form.category] ?? []);
    const medicalKeys = healthProfileKeysByCategory[form.category] ?? [];
    const profileForSave = { ...form.domainProfile };
    if (!configureHealthProfile) {
      for (const key of medicalKeys) {
        if (editing || Object.prototype.hasOwnProperty.call(profileForSave, key)) profileForSave[key] = null;
      }
    }
    const cleanDomainProfile = Object.fromEntries(
      Object.entries(profileForSave).filter(([key, value]) => allowedProfileKeys.has(key) && value !== "" && value !== null && value !== undefined),
    );
    const profilePatch = Object.fromEntries(
      Object.entries(profileForSave).filter(([key]) => allowedProfileKeys.has(key))
        .map(([key, value]) => [key, value === "" ? null : value]),
    );
    const { acquisitionValue: _acquisitionValue, ...formValues } = form;
    void _acquisitionValue;
    const wasCreating = !editing;
    setBusy(true);
    setError("");
    const body = {
      ...formValues,
      domainProfile: editing ? (Object.keys(profilePatch).length ? profilePatch : undefined) : cleanDomainProfile,
      acquisitionValueCents: wasCreating && form.originType === "purchased" && form.acquisitionValue.trim()
        ? Math.round(Number(form.acquisitionValue.replace(",", ".")) * 100)
        : undefined,
      ...(!editing ? {
        templateId: selectedTemplateId || null,
        customFieldValues: Object.entries(customFieldValues).map(([fieldId, value]) => ({ fieldId, value })),
        tagIds: selectedTagIds,
        initialReminders: initialReminders.filter((item) => item.title.trim()).map((item) => ({
          title: item.title.trim(),
          category: item.category,
          intervalDays: Number(item.intervalDays),
          ...(item.nextDueAt ? { nextDueAt: new Date(item.nextDueAt + "T12:00:00").toISOString() } : {}),
        })),
      } : {}),
      identifier: form.identifier || null,
      morph: form.category === "reptiles" ? (form.morph || null) : undefined,
      motherAnimalId: form.motherAnimalId || null, fatherAnimalId: form.fatherAnimalId || null,
      motherDescription: form.motherDescription || null, fatherDescription: form.fatherDescription || null,
      geneticsNotes: form.geneticsNotes || null, birthDate: form.birthDate || null,
      acquiredDate: form.acquiredDate || null, originDescription: form.originDescription || null,
      previousBreeder: form.previousBreeder || null,
      status: form.status === "archived" ? undefined : form.status,
      notes: form.notes || null,
      speciesId: form.category === "dogs_cats" ? null : (form.speciesId || null),
      feedingIntervalDays: form.category === "reptiles" && form.feedingIntervalDays.trim() ? Number(form.feedingIntervalDays) : null,
      birdProfile: !editing && form.category === "birds" ? {
        ringType: form.birdProfile.ringType || "none",
        ringYear: form.birdProfile.ringYear.trim() ? Number(form.birdProfile.ringYear) : null,
        citesAnnex: form.birdProfile.citesAnnex || null,
        citesAuthority: form.birdProfile.citesAuthority || null,
        citesIssuedAt: form.birdProfile.citesIssuedAt || null,
        citesExpiresAt: form.birdProfile.citesExpiresAt || null,
        notes: form.birdProfile.notes || null,
      } : undefined,
      ...(!editing && form.category === "reptiles" ? {
        initialGeneticTraits: geneticTraits.filter((trait) => trait.traitName.trim() && trait.traitValue.trim()).map((trait) => ({
          traitName: trait.traitName.trim(), traitValue: trait.traitValue.trim(),
          locusId: trait.locusId || null, inheritanceMode: trait.inheritanceMode || null,
          genotype: trait.genotype || null, theoreticalGenotype: trait.theoreticalGenotype || null,
          observedPhenotype: trait.observedPhenotype || null, confirmedGenotype: trait.confirmedGenotype || null,
          certainty: trait.certainty, sourceAnimalId: trait.sourceAnimalId || null,
          confidenceNote: trait.confidenceNote || null,
        })),
      } : {}),
      locationId: form.locationId || null,
      locationLabel: form.locationId ? null : (form.locationLabel || null),
      collectionEntryDate: form.collectionEntryDate || null,
      originScope: form.originScope || null,
      originType: form.originType || null,
      originPlace: form.originPlace || null,
      previousOwner: form.previousOwner || null,
      identifiers: (Object.entries(form.identifiers) as Array<[keyof AnimalIdentifierValues, string]>)
        .filter(([, value]) => value.trim())
        .map(([type, value]) => ({ type, value: value.trim() })),
      ...(!editing && initialWeight.trim() ? {
        initialWeight: {
          weightG: form.category === "dogs_cats" ? Number(initialWeight) * 1000 : weightToGrams(initialWeight),
          measuredAt: new Date(initialWeightDate + "T12:00:00").toISOString(),
          notes: initialWeightNotes.trim() || null,
        },
      } : {}),
      ...(!editing ? {
        initialMeasurements: [
          ...(initialLength.trim() ? [{ type: "length", value: Number(initialLength), unit: "cm", measuredAt: new Date(initialWeightDate + "T12:00:00").toISOString() }] : []),
          ...(initialHeight.trim() ? [{ type: "height", value: Number(initialHeight), unit: "cm", measuredAt: new Date(initialWeightDate + "T12:00:00").toISOString() }] : []),
          ...(initialCustomMeasurementValue.trim() ? [{ type: initialCustomMeasurementType, value: Number(initialCustomMeasurementValue), unit: initialCustomMeasurementUnit, measuredAt: new Date(initialWeightDate + "T12:00:00").toISOString() }] : []),
        ],
      } : {}),
    };
    let targetAnimal = editing;
    try {
      if (editing) {
        const animalId = getString(editing, "id");
        await api.patch("/animals/" + animalId, body);
        await api.put("/animal-productivity/animals/" + animalId + "/tags", { tagIds: selectedTagIds });
        await api.put("/animal-productivity/animals/" + animalId + "/custom-fields", {
          values: Object.entries(customFieldValues).filter(([, value]) => value !== "" && value !== null && value !== undefined).map(([fieldId, value]) => ({ fieldId, value })),
        });
      } else {
        const created = await api.post<{ animal: AnimalDto }>("/animals", body);
        targetAnimal = created.animal;
        // The API saved weight and additional measurements in the same transaction as the animal.
        if (initialWeight.trim()) setInitialWeightSaved(true);
        setInitialWeight("");
        setInitialLength("");
        setInitialHeight("");
        setInitialCustomMeasurementValue("");
        // Keep the created id when a subsequent file upload needs to be retried.
        setEditing(created.animal);
      }
      if (editing && initialWeight.trim() && !initialWeightSaved && targetAnimal) {
        await api.post("/animals/" + getString(targetAnimal, "id") + "/weights", {
          measuredAt: new Date(initialWeightDate + "T12:00:00").toISOString(),
          weightG: form.category === "dogs_cats" ? Number(initialWeight) * 1000 : weightToGrams(initialWeight),
          notes: initialWeightNotes.trim() || null,
        });
        setInitialWeightSaved(true);
      }
      if (editing && targetAnimal) {
        const measurements = [
          ...(initialLength.trim() ? [{ type: "length", value: Number(initialLength), unit: "cm" }] : []),
          ...(initialHeight.trim() ? [{ type: "height", value: Number(initialHeight), unit: "cm" }] : []),
          ...(initialCustomMeasurementValue.trim() ? [{ type: initialCustomMeasurementType, value: Number(initialCustomMeasurementValue), unit: initialCustomMeasurementUnit }] : []),
        ];
        for (const measurement of measurements) {
          await api.post("/animals/" + getString(targetAnimal, "id") + "/measurements", {
            ...measurement, measuredAt: new Date(initialWeightDate + "T12:00:00").toISOString(),
          });
          if (measurement.type === "length") setInitialLength("");
          else if (measurement.type === "height") setInitialHeight("");
          else setInitialCustomMeasurementValue("");
        }
      }
      if (targetAnimal && !initialTherapySaved) {
        const title = initialTherapyTitle.trim() || initialTherapyMedication.trim();
        if (title && configureHealthProfile && ["dogs_cats", "reptiles", "birds"].includes(form.category)) {
          const occurredAt = new Date().toISOString();
          const veterinarianKey = form.category === "dogs_cats" ? "veterinarianName" : form.category === "birds" ? "avianVeterinarian" : "reptileVeterinarian";
          const clinicKey = form.category === "dogs_cats" ? "veterinaryClinic" : form.category === "birds" ? "avianClinic" : "reptileClinic";
          await api.post(`/animals/${getString(targetAnimal, "id")}/health-records`, {
            recordType: "treatment",
            status: "ongoing",
            occurredAt,
            title,
            veterinarian: String(form.domainProfile[veterinarianKey] ?? "").trim() || null,
            clinic: String(form.domainProfile[clinicKey] ?? "").trim() || null,
            medication: initialTherapyMedication.trim() || null,
            dosage: initialTherapyDosage.trim() || null,
            frequency: initialTherapyFrequency.trim() || null,
            treatmentStartAt: occurredAt,
            notes: initialTherapyNotes.trim() || null,
          });
        }
        setInitialTherapySaved(true);
      }
      if (photoFile && targetAnimal) {
        await api.upload("/animals/" + getString(targetAnimal, "id") + "/photo", photoFile);
        setPhotoFile(null);
      }
      if (targetAnimal && documentFiles.length) {
        for (const draft of documentFiles) {
          const headers: Record<string, string> = {
            "X-Animal-Id": getString(targetAnimal, "id"),
            "X-Document-Category": draft.category,
            "X-Document-Name": draft.file.name,
          };
          if (draft.expiresAt) {
            headers["X-Document-Expires-At"] = draft.expiresAt;
            headers["X-Document-Reminder-Days"] = String(Math.max(0, Math.min(3650, Number.isFinite(Number(draft.reminderDays)) ? Number(draft.reminderDays) : 30)));
          }
          await api.upload("/documents", draft.file, headers);
          setDocumentFiles((current) => current.filter((item) => item.id !== draft.id));
        }
      }
      setModal(false);
      setPhotoFile(null);
      reloadAnimalResources();
      show(editing ? t("animalUpdated") : t("animalCreated"));
      if (editorReturnPath) navigate(editorReturnPath);
    } catch (reason) {
      if (targetAnimal && !editing) reloadAnimalResources();
      setError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function removePhoto() {
    if (!editing || !getString(editing, "photoUrl")) return;
    const confirmed = await requestConfirmation({
      title: locale === "it" ? "Rimuovi foto animale" : "Remove animal photo",
      description: locale === "it"
        ? <>Vuoi rimuovere la foto dalla scheda di <strong>{getString(editing, "name")}</strong>? La scheda e gli altri dati resteranno invariati.</>
        : <>Remove the photo from <strong>{getString(editing, "name")}</strong>? The profile and its other data will remain unchanged.</>,
      confirmLabel: locale === "it" ? "Rimuovi foto" : "Remove photo",
      cancelLabel: t("cancel")
    });
    if (!confirmed) return;
    setBusy(true);
    setError("");
    try {
      await api.delete("/animals/" + getString(editing, "id") + "/photo");
      setEditing({ ...editing, photoUrl: null });
      setPhotoFile(null);
      reloadAnimalResources();
      show(t("photoRemoved"));
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally {
      setBusy(false);
    }
  }

  function selectPhoto(file: File | null) {
    if (!file) { setPhotoFile(null); return; }
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (file.size > 5 * 1024 * 1024 || (file.type && !allowed.includes(file.type))) {
      setPhotoFile(null);
      setError(t("photoValidation"));
      return;
    }
    setError("");
    setPhotoFile(file);
  }

  useEffect(() => {
    const currentUrl = new URL(window.location.href);
    const checkoutStatus = currentUrl.searchParams.get("qr_template_checkout");
    if (checkoutStatus !== "success" && checkoutStatus !== "cancelled") return;
    const sessionId = currentUrl.searchParams.get("session_id");
    const stored = sessionStorage.getItem(BULK_QR_CHECKOUT_KEY);
    currentUrl.searchParams.delete("qr_template_checkout");
    currentUrl.searchParams.delete("session_id");
    window.history.replaceState(window.history.state, "", currentUrl.pathname + currentUrl.search + currentUrl.hash);
    if (!stored) {
      setBulkQrError(locale === "it"
        ? "Non trovo più gli animali selezionati per riaprire la stampa dopo il pagamento. Riapri la selezione QR dalla lista."
        : "The selected animals could not be restored after checkout. Reopen QR printing from the animal list.");
      return;
    }
    let context: AnimalBulkQrContext;
    try {
      const parsed = JSON.parse(stored) as Partial<AnimalBulkQrContext>;
      if (!Array.isArray(parsed.animalIds) || parsed.animalIds.length < 1 || parsed.animalIds.length > 500 ||
          parsed.animalIds.some((id) => typeof id !== "string") ||
          (parsed.kind !== "internal" && parsed.kind !== "public")) throw new Error("INVALID_QR_BATCH_CONTEXT");
      context = { animalIds: parsed.animalIds, kind: parsed.kind };
    } catch {
      sessionStorage.removeItem(BULK_QR_CHECKOUT_KEY);
      setBulkQrError(locale === "it" ? "La selezione QR salvata non è valida. Riprova dalla lista animali." : "The saved QR selection is invalid. Start again from the animal list.");
      return;
    }
    setBulkQrKind(context.kind);
    void (async () => {
      setBulkQrBusy(true);
      setBulkQrError("");
      try {
        const response = await api.post<AnimalBulkQrResponse>("/animals/qr/bulk", context);
        setQrBatchItems(mapAnimalBulkQrItems(response.items, locale));
        setBulkQrCheckout({
          status: checkoutStatus,
          sessionId: checkoutStatus === "success" ? sessionId : null,
        });
      } catch (reason) {
        sessionStorage.removeItem(BULK_QR_CHECKOUT_KEY);
        setBulkQrError(reason instanceof ApiError ? reason.message : (locale === "it"
          ? "Impossibile ripristinare le etichette QR selezionate."
          : "Could not restore the selected QR labels."));
      } finally {
        setBulkQrBusy(false);
      }
    })();
  }, [locale]);

  async function openBulkQrPrint(): Promise<void> {
    if (bulkQrBusy || selectedAnimalIds.length === 0) return;
    if (selectedAnimalIds.length > 500) {
      setBulkQrError(locale === "it" ? "Puoi stampare al massimo 500 animali per volta." : "You can print up to 500 animals at a time.");
      return;
    }
    setBulkQrBusy(true);
    setBulkQrError("");
    setBulkQrCheckout(null);
    try {
      const context: AnimalBulkQrContext = { animalIds: selectedAnimalIds, kind: bulkQrKind };
      const response = await api.post<AnimalBulkQrResponse>("/animals/qr/bulk", context);
      const items = mapAnimalBulkQrItems(response.items, locale);
      if (items.length !== selectedAnimalIds.length) throw new Error("QR_BATCH_INCOMPLETE");
      sessionStorage.setItem(BULK_QR_CHECKOUT_KEY, JSON.stringify(context));
      setQrBatchItems(items);
    } catch (reason) {
      const code = reason instanceof ApiError ? reason.message : "";
      setBulkQrError(code || (locale === "it"
        ? "Impossibile preparare i QR degli animali selezionati. Controlla che siano attivi e che le schede pubbliche siano abilitate."
        : "Could not prepare the selected animals' QR codes. Check that they are active and public profiles are enabled."));
    } finally {
      setBulkQrBusy(false);
    }
  }

  function closeBulkQrPrint(): void {
    sessionStorage.removeItem(BULK_QR_CHECKOUT_KEY);
    setQrBatchItems(null);
    setBulkQrCheckout(null);
  }

  function updateAnimalSelection(animal: AnimalDto, checked: boolean) {
    if (checked) {
      setSelectedAnimalIds((current) => current.includes(animal.id) ? current : [...current, animal.id]);
      setSelectedAnimalCategories((current) => ({ ...current, [animal.id]: animal.category }));
      setSelectedAnimalNames((current) => ({ ...current, [animal.id]: animal.name }));
      return;
    }
    setSelectedAnimalIds((current) => current.filter((id) => id !== animal.id));
    setSelectedAnimalCategories((current) => {
      const next = { ...current };
      delete next[animal.id];
      return next;
    });
    setSelectedAnimalNames((current) => {
      const next = { ...current };
      delete next[animal.id];
      return next;
    });
  }

  function updatePageSelection(checked: boolean) {
    const pageIds = new Set(selectableAnimals.map((animal) => animal.id));
    setSelectedAnimalIds((current) => checked
      ? [...new Set([...current, ...pageIds])]
      : current.filter((id) => !pageIds.has(id)));
    setSelectedAnimalCategories((current) => {
      const next = { ...current };
      for (const animal of selectableAnimals) {
        if (checked) next[animal.id] = animal.category;
        else delete next[animal.id];
      }
      return next;
    });
    setSelectedAnimalNames((current) => {
      const next = { ...current };
      for (const animal of selectableAnimals) {
        if (checked) next[animal.id] = animal.name;
        else delete next[animal.id];
      }
      return next;
    });
  }

  async function updateStatus(animal: AnimalDto, action: "archive" | "restore" | "delete") {
    const label = action === "archive"
      ? (locale === "it" ? `Archiviare "${animal.name}"? La scheda e lo storico resteranno disponibili e potrai ripristinarla in seguito.` : `Archive "${animal.name}"? Its profile and history will remain available and you can restore it later.`)
      : action === "restore"
        ? (locale === "it" ? `Ripristinare "${animal.name}"?` : `Restore "${animal.name}"?`)
        : (locale === "it"
          ? `Eliminare definitivamente "${animal.name}"? Se esistono record da preservare o collegamenti ancora attivi, Vivarqo ti mostrerà quali sono e come rimuoverli prima di riprovare.`
          : `Permanently delete "${animal.name}"? If records must be preserved or links are still active, Vivarqo will show exactly what is blocking deletion and how to remove the link.`);
    const confirmed = await requestConfirmation({
      title: action === "delete"
        ? (locale === "it" ? "Eliminazione definitiva animale" : "Permanently delete animal")
        : action === "archive"
          ? (locale === "it" ? "Archivia animale" : "Archive animal")
          : (locale === "it" ? "Ripristina animale" : "Restore animal"),
      description: <><strong>{animal.name}</strong><p>{label}</p></>,
      confirmLabel: action === "delete"
        ? (locale === "it" ? "Elimina definitivamente" : "Delete permanently")
        : action === "archive"
          ? (locale === "it" ? "Archivia animale" : "Archive animal")
          : (locale === "it" ? "Ripristina animale" : "Restore animal"),
      cancelLabel: t("cancel"),
      danger: action !== "restore"
    });
    if (!confirmed) return;
    try {
      if (action === "delete") await api.delete(`/animals/${getString(animal, "id")}`);
      else await api.post(`/animals/${getString(animal, "id")}/${action}`);
      reloadAnimalResources();
      if (action === "archive" || action === "delete") updateAnimalSelection(animal, false);
      show(action === "archive" ? t("animalArchived") : action === "restore" ? t("animalRestored") : t("animalDeleted"));
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "ANIMAL_HAS_HISTORY") {
        const details = reason.details && typeof reason.details === "object"
          ? reason.details as { blockers?: unknown }
          : null;
        const blockers = Array.isArray(details?.blockers)
          ? details.blockers.filter((item): item is AnimalDeletionBlocker =>
              typeof item === "object" && item !== null
              && typeof (item as AnimalDeletionBlocker).key === "string"
              && Number.isInteger((item as AnimalDeletionBlocker).count)
              && (item as AnimalDeletionBlocker).count > 0)
          : [];
        if (blockers.length) setDeletionIssue({ animalName: animal.name, blockers });
        else show(reason.message);
      } else {
        show(reason instanceof ApiError ? reason.message : t("operationFailed"));
      }
    }
  }

  const showMorphColumn = animals.some((animal) => animal.category === "reptiles");
  const reviewSpecificValues = form.category === "reptiles"
    ? [form.morph, form.domainProfile.subspecies, form.domainProfile.enclosure, form.geneticsNotes]
    : form.category === "birds"
      ? [form.identifiers.ring, form.identifiers.cites, form.domainProfile.aviaryId, form.domainProfile.tameness, form.domainProfile.flightStatus]
      : form.category === "fish"
        ? [form.domainProfile.commonName, form.domainProfile.aquariumId, form.domainProfile.waterType, form.domainProfile.temperament]
        : [form.domainProfile.breed, form.domainProfile.vaccinationStatus, form.domainProfile.veterinaryClinic, form.domainProfile.allergies];
  const reviewFeedingValues = form.category === "reptiles"
    ? [form.feedingIntervalDays, form.domainProfile.feedingType, form.domainProfile.usualPreyType, form.domainProfile.preySize, form.domainProfile.preyWeightG]
    : form.category === "dogs_cats"
      ? [form.domainProfile.habitualFood, form.domainProfile.feedingHabits]
      : [form.domainProfile.diet];
  const reviewSpecificSummary = reviewSpecificValues.filter((value) => value !== null && value !== undefined && String(value).trim()).map(String).join(" · ");
  const reviewFeedingSummary = reviewFeedingValues.filter((value) => value !== null && value !== undefined && String(value).trim()).map(String).join(" · ");
  const reviewGenealogySummary = [
    form.motherAnimalId ? (locale === "it" ? "Madre collegata" : "Mother linked") : form.motherDescription,
    form.fatherAnimalId ? (locale === "it" ? "Padre collegato" : "Father linked") : form.fatherDescription,
  ].filter(Boolean).join(" · ");
  const reviewPhotoSummary = photoFile?.name || (editing?.photoUrl ? (locale === "it" ? "Fotografia già presente" : "Existing photo") : (locale === "it" ? "Non inserita" : "Not added"));
  const missingOptionalReviewItems = [
    !photoFile && !editing?.photoUrl ? (locale === "it" ? "Fotografia" : "Photo") : "",
    !initialWeight.trim() && !form.domainProfile.weightKg ? (locale === "it" ? "Peso iniziale" : "Initial weight") : "",
    !reviewGenealogySummary ? (locale === "it" ? "Genitori" : "Parents") : "",
    !reviewFeedingSummary ? (locale === "it" ? "Informazioni alimentari" : "Feeding information") : "",
    !reviewSpecificSummary ? (locale === "it" ? "Informazioni specifiche" : "Category details") : "",
    documentFiles.length === 0 ? (locale === "it" ? "Documenti" : "Documents") : "",
  ].filter(Boolean);

  const rows = animals.map((animal) => {
    const id = animal.id;
    const completion = calculateAnimalCompleteness(animal, locale);
    return [
      <input
        type="checkbox"
        aria-label={locale === "it" ? `Seleziona ${animal.name}` : `Select ${animal.name}`}
        checked={selectedAnimalIds.includes(id)}
        disabled={animal.status !== "active"}
        onChange={(event) => updateAnimalSelection(animal, event.target.checked)}
      />,
      <button className="animal-name-cell" onClick={() => navigate(`/animals/${id}`)}><span className="animal-avatar">{getString(animal, "photoUrl") ? <img className="animal-avatar-image" src={getString(animal, "photoUrl")} alt="" loading="lazy" /> : <Icon name="snake" size={16} />}</span><span><strong>{getString(animal, "name")}</strong><small>{getString(animal, "identifier") || getString(animal, "species")}</small><small className="animal-completeness-inline">{completion.percentage}% · {completion.complete ? (locale === "it" ? "Profilo completo" : "Profile complete") : (locale === "it" ? "Da completare" : "To complete")}</small>{(animal as AnimalDto & { tags?: Array<{ tag?: ProductivityTag }> }).tags?.length ? <span className="animal-card-tags">{(animal as AnimalDto & { tags: Array<{ tag?: ProductivityTag }> }).tags.map((assignment) => assignment.tag).filter((tag): tag is ProductivityTag => Boolean(tag)).map((tag) => <span key={tag.id} style={{ borderColor: tag.color, color: tag.color }}>{tag.name}</span>)}</span> : null}</span></button>,
      <span>{getString(animal, "species")}</span>,
      ...(showMorphColumn ? [<span>{animal.category === "reptiles" ? (getString(animal, "morph") || "—") : "—"}</span>] : []),
      <span>{getString(animal, "sex") ? t(getString(animal, "sex")) : "—"}</span>,
      <span>{getString(animal, "locationLabel") || "—"}</span>,
      <Badge tone={getString(animal, "status") === "active" ? "success" : "neutral"}>{t(`animalStatus_${getString(animal, "status")}`)}</Badge>,
      <div className="row-actions"><IconButton label={locale === "it" ? "Duplica scheda animale" : "Duplicate animal profile"} onClick={() => openDuplicate(animal)}><Icon name="copy" size={16} /></IconButton><IconButton label={t("edit")} onClick={() => openEdit(animal)}><Icon name="edit" size={16} /></IconButton>{getString(animal, "status") === "archived" ? <IconButton label={t("restore")} onClick={() => void updateStatus(animal, "restore")}><Icon name="restore" size={16} /></IconButton> : <IconButton label={t("archive")} onClick={() => void updateStatus(animal, "archive")}><Icon name="archive" size={16} /></IconButton>}<IconButton label={t("delete")} onClick={() => void updateStatus(animal, "delete")}><Icon name="trash" size={16} /></IconButton></div>
    ];
  });

  const activeFilterChips: Array<{ key: string; label: string; clear: () => void }> = [];
  if (search.trim()) activeFilterChips.push({ key: "search", label: `${locale === "it" ? "Ricerca" : "Search"}: ${search.trim()}`, clear: () => { setSearch(""); setQ(""); setPage(1); } });
  if (category) activeFilterChips.push({ key: "category", label: `${locale === "it" ? "Categoria" : "Category"}: ${category === "dogs_cats" ? (locale === "it" ? "Cani e gatti" : "Dogs and cats") : category === "reptiles" ? (locale === "it" ? "Rettili" : "Reptiles") : category === "fish" ? (locale === "it" ? "Pesci" : "Fish") : (locale === "it" ? "Uccelli" : "Birds")}`, clear: () => { setCategory(""); setPage(1); } });
  if (species) activeFilterChips.push({ key: "species", label: `${t("species")}: ${species}`, clear: () => { setSpecies(""); setPage(1); } });
  if (sex) activeFilterChips.push({ key: "sex", label: `${t("sex")}: ${t(sex)}`, clear: () => { setSex(""); setPage(1); } });
  if (location) activeFilterChips.push({ key: "location", label: `${t("location")}: ${location}`, clear: () => { setLocation(""); setPage(1); } });
  if (morph) activeFilterChips.push({ key: "morph", label: `${t("morph")}: ${morph}`, clear: () => { setMorph(""); setPage(1); } });
  if (parentFilter) activeFilterChips.push({ key: "parents", label: `${locale === "it" ? "Genitori" : "Parents"}: ${parentFilter}`, clear: () => { setParentFilter(""); setPage(1); } });
  if (completeness) activeFilterChips.push({ key: "completeness", label: completeness === "complete" ? (locale === "it" ? "Profilo completo" : "Complete profile") : (locale === "it" ? "Profilo da completare" : "Incomplete profile"), clear: () => { setCompleteness(""); setPage(1); } });
  if (tagFilter) activeFilterChips.push({ key: "tag", label: `${locale === "it" ? "Etichetta" : "Tag"}: ${productivityTags.find((tag) => tag.id === tagFilter)?.name ?? tagFilter}`, clear: () => { setTagFilter(""); setPage(1); } });
  if (!["active", "all", "archived"].includes(status)) activeFilterChips.push({ key: "status", label: `${locale === "it" ? "Stato" : "Status"}: ${t(`animalStatus_${status}`)}`, clear: () => { setStatus("active"); setPage(1); } });
  const activeFilterCount = activeFilterChips.length;
  const animalFilters: AnimalFilterDraft = { category, species, sex, location, morph, parent: parentFilter, completeness, tagId: tagFilter, status, sort };

  function clearAllFilters() {
    setSearch(""); setQ(""); setCategory(""); setStatus("active"); setSex(""); setSpecies("");
    setMorph(""); setLocation(""); setParentFilter(""); setCompleteness(""); setTagFilter("");
    setSort("updatedAt"); setSelectedSavedFilterId(""); setPage(1);
  }

  function updateAnimalFilter(key: keyof AnimalFilterDraft, value: string) {
    switch (key) {
      case "category": setCategory(value); break;
      case "species": setSpecies(value); break;
      case "sex": setSex(value); break;
      case "location": setLocation(value); break;
      case "morph": setMorph(value); break;
      case "parent": setParentFilter(value); break;
      case "completeness": setCompleteness(value); break;
      case "tagId": setTagFilter(value); break;
      case "status": setStatus(value); break;
      case "sort": setSort(value); break;
    }
    setSelectedSavedFilterId("");
    setPage(1);
  }

  return <div className="page-stack animal-list-page">
    <PageHeader
      eyebrow={t("navAnimals")}
      title={t("animalsTitle")}
      description={`${totalAnimalCount} ${locale === "it" ? "animali in collezione" : "animals in collection"} · ${activeAnimalCount} ${locale === "it" ? "attivi" : "active"}`}
      action={<Button onClick={openCreate} disabled={enabledCategories.length === 0}><Icon name="plus" size={16} />{t("animalNew")}</Button>}
    />

    <AnimalListControls
      locale={locale}
      t={t}
      search={search}
      onSearchChange={(value) => { setSearch(value); if (!value) setQ(""); setPage(1); }}
      viewMode={viewMode}
      onViewModeChange={setViewMode}
      filters={animalFilters}
      onFilterChange={updateAnimalFilter}
      enabledCategories={enabledCategories}
      tags={productivityTags}
      counts={{ total: totalAnimalCount, active: activeAnimalCount, archived: archivedAnimalCount }}
      filterChips={activeFilterChips}
      onClearAllFilters={clearAllFilters}
      savedFilters={savedFiltersResource.data?.filters ?? []}
      selectedSavedFilterId={selectedSavedFilterId}
      onSavedFilterIdChange={setSelectedSavedFilterId}
      onApplySavedFilter={() => applySavedFilter(selectedSavedFilterId)}
      onSaveCurrentFilter={() => void saveCurrentFilter()}
      onDeleteSavedFilter={(id) => void deleteSavedFilter(id)}
      onBulkCreate={() => { setBulkError(""); setBulkRows([newBulkAnimalRow(enabledCategories[0] ?? "reptiles")]); setBulkSharedLocationId(""); setBulkModal(true); }}
      canBulkCreate={enabledCategories.length > 0}
      selectedAnimalCount={selectedAnimalIds.length}
      onBulkCare={() => {
        setBulkCareError("");
        setBulkCareKind("weight");
        setBulkCareWeights(Object.fromEntries(selectedAnimalIds.map((id) => [id, ""])));
        setBulkCareModal(true);
      }}
      onBulkFeeding={() => navigate("/feeding" + queryString({ bulk: 1, animalIds: selectedAnimalIds.join(",") }))}
      onBulkMove={() => { setBulkMoveError(""); setBulkMoveLocationId(""); setBulkMoveModal(true); }}
      onBulkTags={() => { setBulkTagError(""); setBulkTagSelection([]); setBulkTagModal(true); }}
      canBulkTags={productivityTags.length > 0}
      onClearSelection={() => { setSelectedAnimalIds([]); setSelectedAnimalCategories({}); setSelectedAnimalNames({}); }}
      bulkQrKind={bulkQrKind}
      onBulkQrKindChange={(kind) => { setBulkQrKind(kind); setBulkQrError(""); }}
      onBulkQrPrint={() => void openBulkQrPrint()}
      bulkQrBusy={bulkQrBusy}
    />
    {bulkQrError && <Alert tone="danger">{bulkQrError}</Alert>}
    {qrBatchItems?.length ? <QrTemplateDialog
      open={true}
      onClose={closeBulkQrPrint}
      value={qrBatchItems[0]!.value}
      filename={qrBatchItems[0]!.filename}
      details={qrBatchItems[0]!.details}
      visibleFields={qrBatchItems[0]!.visibleFields}
      batchItems={qrBatchItems}
      qrVisibility={bulkQrKind}
      locale={locale}
      returnPath="/animals"
      checkoutSessionId={bulkQrCheckout?.sessionId}
      checkoutReturnStatus={bulkQrCheckout?.status}
    /> : null}

    <Panel>
      <div className="animal-results-heading">
        <div><h2>{locale === "it" ? "Collezione animali" : "Animal collection"}</h2><p>{locale === "it" ? "Apri una scheda per consultare lo storico e gestire l'esemplare." : "Open a profile to review its history and manage the animal."}</p></div>
        <span className="animal-results-count">{pager?.total ?? totalAnimalCount} {locale === "it" ? "risultati" : "results"}</span>
      </div>
      {animals.length > 0 && <label className="checkbox-field animal-select-page">
        <input type="checkbox" checked={allVisibleAnimalsSelected} disabled={selectableAnimals.length === 0} onChange={(event) => updatePageSelection(event.target.checked)} />
        {locale === "it" ? `Seleziona tutti gli animali attivi in questa pagina (${selectableAnimals.length})` : `Select all active animals on this page (${selectableAnimals.length})`}
      </label>}
      {resource.loading && !resource.data ? <LoadingState /> : resource.error ? <ErrorState message={resource.error.message} retry={resource.reload} /> :
        rows.length === 0 && (pager?.total ?? 0) === 0
          ? status === "active" && !activeFilterCount
            ? <EmptyState title={locale === "it" ? "Non hai ancora aggiunto animali" : "You haven't added any animals yet"} description={locale === "it" ? "Crea la prima scheda oppure importa la collezione da Excel per iniziare." : "Create the first profile or import your collection from Excel to get started."} nextStep={locale === "it" ? "Per iniziare bastano nome, specie e sesso. Posizione, identificativi e dettagli avanzati possono essere aggiunti dopo." : "Start with name, species and sex. Location, identifiers and advanced details can be added later."} action={<Button onClick={openCreate} disabled={enabledCategories.length === 0}><Icon name="plus" size={15} />{t("animalNew")}</Button>} />
            : <EmptyState title={locale === "it" ? "Nessun animale trovato" : "No animals found"} description={locale === "it" ? "Prova a modificare i filtri o a cancellare la ricerca." : "Try changing the filters or clearing the search."} action={<Button variant="secondary" onClick={clearAllFilters}>{locale === "it" ? "Azzera filtri" : "Clear filters"}</Button>} />
          : viewMode === "cards" ? <div className="animal-card-grid">{animals.map((animal) => {
            const completion = calculateAnimalCompleteness(animal, locale);
            const tags = (animal as AnimalDto & { tags?: Array<{ tag?: ProductivityTag }> }).tags
              ?.map((assignment) => assignment.tag).filter((tag): tag is ProductivityTag => Boolean(tag)) ?? [];
            return <AnimalListCard
              key={animal.id}
              animal={animal}
              locale={locale}
              t={t}
              selected={selectedAnimalIds.includes(animal.id)}
              completionPercentage={completion.percentage}
              onSelect={(checked) => updateAnimalSelection(animal, checked)}
              onOpen={() => navigate("/animals/" + animal.id)}
              onDuplicate={() => openDuplicate(animal)}
              onEdit={() => openEdit(animal)}
              onStatusAction={(action) => void updateStatus(animal, action)}
            />;
          })}</div> : <DataTable headers={[locale === "it" ? "Seleziona" : "Select", t("name"), t("species"), ...(showMorphColumn ? [t("morph")] : []), t("sex"), t("location"), t("status"), t("actions")]} rows={rows} empty={t("noAnimals")} />}
      {pager && <Pagination page={pager.page} totalPages={pager.totalPages} onChange={setPage} label={t("page")} />}
    </Panel>

    <details className="animal-collection-tools">
      <summary>{locale === "it" ? "Guida e strumenti per gli animali" : "Animal guide and tools"}<Icon name="chevron" size={16} /></summary>
      <div className="animal-collection-tools-content">
        <WorkflowGuide
          label={locale === "it" ? "COME FUNZIONA" : "HOW IT WORKS"}
          title={locale === "it" ? "Dalla registrazione alla gestione quotidiana" : "From registration to daily care"}
          description={locale === "it" ? "La scheda è il punto di partenza: da qui colleghi posizione, documenti e attività senza duplicare le informazioni." : "The profile is the starting point: keep location, documents and care records connected in one place."}
          steps={locale === "it" ? [{ title: "Crea la scheda", description: "Scegli categoria e specie, poi inserisci nome e identificativi." }, { title: "Organizza l’animale", description: "Aggiungi posizione, dati specifici e documenti utili." }, { title: "Registra la routine", description: "Apri la scheda per alimentazioni, peso, mute, salute e storico." }] : [{ title: "Create the profile", description: "Choose a category and species, then add a name and identifiers." }, { title: "Organize the animal", description: "Add its location, specific details and useful documents." }, { title: "Record the routine", description: "Open the profile for feedings, weight, sheds, health and history." }]}
        />
        <AnimalProductivityPanel locale={locale} onChange={() => { void reloadProductivity(); }} />
      </div>
    </details>

    {bulkCareModal && <Modal title={locale === "it" ? "Registrazione multipla" : "Bulk care record"} onClose={() => setBulkCareModal(false)} wide>
      <form className="form-stack" onSubmit={async (event) => {
        event.preventDefault();
        setBulkCareBusy(true); setBulkCareError("");
        try {
          const payload = bulkCareKind === "weight"
            ? {
                kind: "weight" as const,
                entries: selectedAnimalIds.map((animalId) => ({
                  animalId,
                  weightG: weightToGrams(bulkCareWeights[animalId] ?? ""),
                })),
                measuredAt: new Date(bulkCareDate + "T12:00:00").toISOString(),
                notes: bulkCareNotes || null,
              }
            : {
                kind: "shed" as const,
                animalIds: selectedAnimalIds,
                occurredAt: new Date(bulkCareDate + "T12:00:00").toISOString(),
                outcome: bulkCareOutcome as "complete" | "partial" | "unknown",
                notes: bulkCareNotes || null,
              };
          const result = await api.post<{ createdCount: number }>("/care-records/bulk", payload);
          setBulkCareModal(false);
          setSelectedAnimalIds([]);
          setSelectedAnimalCategories({});
          setSelectedAnimalNames({});
          reloadAnimalResources();
          setBulkCareWeights({});
          setBulkCareNotes("");
          show(locale === "it" ? `Registrazione salvata atomicamente su ${result.createdCount} animali.` : `Record saved atomically for ${result.createdCount} animals.`);
        } catch (error) {
          setBulkCareError(error instanceof ApiError ? error.message : (locale === "it" ? "Il server non ha confermato la registrazione. Verifica lo storico prima di riprovare." : "The server did not confirm the operation. Check the record history before retrying."));
        } finally {
          setBulkCareBusy(false);
        }
      }}>
        {bulkCareError && <Alert tone="danger">{bulkCareError}</Alert>}
        <p>{locale === "it" ? `L'operazione verrà applicata a ${selectedAnimalIds.length} animali. La registrazione è atomica: se il server rifiuta la richiesta, non viene salvato alcun record.` : `This operation applies to ${selectedAnimalIds.length} animals. The operation is atomic: if the server rejects the request, no records are saved.`}</p>
        <div className="animal-bulk-review">
          <strong>{locale === "it" ? "Animali coinvolti" : "Animals included"} · {selectedAnimalIds.length}</strong>
          <ul>{selectedAnimalIds.map((id) => <li key={id}>{selectedAnimalNames[id] ?? id}</li>)}</ul>
        </div>
        <Field label={locale === "it" ? "Tipo di registrazione" : "Record type"}><Select value={bulkCareKind} onChange={(event) => setBulkCareKind(event.target.value as "weight" | "shed")}><option value="weight">{locale === "it" ? "Pesatura" : "Weight"}</option>{canBulkShed && <option value="shed">{locale === "it" ? "Muta" : "Shed"}</option>}</Select></Field>
        <Field label={locale === "it" ? "Data" : "Date"}><Input type="date" required value={bulkCareDate} onChange={(event) => setBulkCareDate(event.target.value)} /></Field>
        {bulkCareKind === "weight" ? <div className="animal-bulk-weight-grid" aria-label={locale === "it" ? "Peso per animale" : "Weight per animal"}>
          {selectedAnimalIds.map((id) => <Field key={id} label={(selectedAnimalNames[id] ?? id) + " · " + weightUnitLabel()}>
            <Input type="number" min="0.01" max="100000000" step="0.01" required value={bulkCareWeights[id] ?? ""} onChange={(event) => setBulkCareWeights((current) => ({ ...current, [id]: event.target.value }))} />
          </Field>)}
        </div> : <Field label={locale === "it" ? "Esito muta" : "Shed outcome"}><Select value={bulkCareOutcome} onChange={(event) => setBulkCareOutcome(event.target.value)}><option value="complete">{locale === "it" ? "Completa" : "Complete"}</option><option value="partial">{locale === "it" ? "Parziale" : "Partial"}</option><option value="unknown">{locale === "it" ? "Non noto" : "Unknown"}</option></Select></Field>}
        <Field label={t("notes")}><Textarea rows={2} value={bulkCareNotes} onChange={(event) => setBulkCareNotes(event.target.value)} /></Field>
        <div className="modal-actions"><Button type="button" variant="secondary" onClick={() => setBulkCareModal(false)} disabled={bulkCareBusy}>{t("cancel")}</Button><Button type="submit" disabled={bulkCareBusy || selectedAnimalIds.length === 0 || (bulkCareKind === "weight" && selectedAnimalIds.some((id) => !bulkCareWeights[id] || !Number.isFinite(Number(bulkCareWeights[id])) || Number(bulkCareWeights[id]) <= 0))}>{bulkCareBusy ? t("loading") : (locale === "it" ? "Registra" : "Save records")}</Button></div>
      </form>
    </Modal>}
    {bulkMoveModal && <Modal title={locale === "it" ? "Sposta più animali" : "Move multiple animals"} onClose={() => { if (!bulkMoveBusy) setBulkMoveModal(false); }}>
      <form className="form-stack" onSubmit={async (event) => {
        event.preventDefault();
        if (!canBulkMove || bulkMoveBusy) return;
        setBulkMoveBusy(true); setBulkMoveError("");
        try {
          const result = await api.post<{ movedCount: number }>("/animals/move", {
            animalIds: selectedAnimalIds,
            toLocationId: bulkMoveLocationId || null,
            reason: "Spostamento multiplo dalla collezione animali",
          });
          setBulkMoveModal(false);
          setSelectedAnimalIds([]); setSelectedAnimalCategories({}); setSelectedAnimalNames({});
          reloadAnimalResources();
          show(locale === "it" ? result.movedCount + " animali spostati." : result.movedCount + " animals moved.");
        } catch (reason) {
          setBulkMoveError(reason instanceof ApiError ? reason.message : t("operationFailed"));
        } finally { setBulkMoveBusy(false); }
      }}>
        {bulkMoveError && <Alert tone="danger">{bulkMoveError}</Alert>}
        <p>{locale === "it" ? "La posizione verrà aggiornata per tutti gli animali selezionati e ogni spostamento sarà registrato nello storico." : "The location will be updated for all selected animals and each move will be recorded in their history."}</p>
        <div className="animal-bulk-review"><strong>{locale === "it" ? "Animali coinvolti" : "Animals included"} · {selectedAnimalIds.length}</strong><ul>{selectedAnimalIds.map((id) => <li key={id}>{selectedAnimalNames[id] ?? id}</li>)}</ul></div>
        <Field label={locale === "it" ? "Nuova posizione" : "New location"}>
          <Select value={bulkMoveLocationId} onChange={(event) => setBulkMoveLocationId(event.target.value)}>
            <option value="">{locale === "it" ? "Non assegnata" : "Unassigned"}</option>
            {bulkMoveLocations.map((location) => <option key={location.id} value={location.id}>{getAnimalLocationPath(location.id, locations).map((item) => item.name).join(" / ")}</option>)}
          </Select>
        </Field>
        {!canBulkMove && <Alert tone="warning">{locale === "it" ? "Attendi il caricamento dei dati degli animali selezionati." : "Wait for the selected animals to finish loading."}</Alert>}
        <div className="modal-actions"><Button type="button" variant="secondary" disabled={bulkMoveBusy} onClick={() => setBulkMoveModal(false)}>{t("cancel")}</Button><Button type="submit" disabled={bulkMoveBusy || !canBulkMove || Boolean(bulkMoveLocationId && !bulkMoveLocations.some((location) => location.id === bulkMoveLocationId))}>{bulkMoveBusy ? t("loading") : (locale === "it" ? "Conferma spostamento" : "Confirm move")}</Button></div>
      </form>
    </Modal>}
    {bulkTagModal && <Modal title={locale === "it" ? "Assegna etichette agli animali selezionati" : "Assign tags to selected animals"} onClose={() => setBulkTagModal(false)}>
      <form className="form-stack" onSubmit={async (event) => {
        event.preventDefault();
        if (!bulkTagSelection.length) { setBulkTagError(locale === "it" ? "Seleziona almeno un'etichetta." : "Select at least one tag."); return; }
        setBulkTagBusy(true); setBulkTagError("");
        try {
          await api.put("/animal-productivity/tags/assign", { animalIds: selectedAnimalIds, tagIds: bulkTagSelection });
          setBulkTagModal(false); setSelectedAnimalIds([]); setSelectedAnimalCategories({}); setSelectedAnimalNames({});
          reloadAnimalResources();
          show(locale === "it" ? "Etichette assegnate agli animali selezionati." : "Tags assigned to selected animals.");
        } catch (reason) { setBulkTagError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
        finally { setBulkTagBusy(false); }
      }}>
        <p>{locale === "it" ? `Le etichette selezionate verranno aggiunte a ${selectedAnimalIds.length} animali; quelle già presenti saranno mantenute.` : `Selected tags will be added to ${selectedAnimalIds.length} animals; existing tags will be kept.`}</p>
        <div className="animal-bulk-review">
          <strong>{locale === "it" ? "Verifica gli animali selezionati" : "Review selected animals"} · {selectedAnimalIds.length}</strong>
          <ul>{selectedAnimalIds.map((id) => <li key={id}>{selectedAnimalNames[id] ?? id}</li>)}</ul>
        </div>
        {bulkTagError && <Alert tone="danger">{bulkTagError}</Alert>}
        {productivityTags.map((tag) => <label key={tag.id} className="inline-actions"><input type="checkbox" checked={bulkTagSelection.includes(tag.id)} onChange={(event) => setBulkTagSelection((current) => event.target.checked ? [...current, tag.id] : current.filter((id) => id !== tag.id))} /><span style={{ borderBottom: "2px solid " + tag.color }}>{tag.name}</span></label>)}
        <div className="modal-actions"><Button type="button" variant="secondary" disabled={bulkTagBusy} onClick={() => setBulkTagModal(false)}>{t("cancel")}</Button><Button type="submit" disabled={bulkTagBusy || !bulkTagSelection.length}>{bulkTagBusy ? t("loading") : (locale === "it" ? "Assegna etichette" : "Assign tags")}</Button></div>
      </form>
    </Modal>}
    {bulkModal && <Modal title={locale === "it" ? "Inserimento multiplo rapido" : "Quick bulk creation"} onClose={() => setBulkModal(false)} wide>
      <form className="form-stack" onSubmit={async (event) => {
        event.preventDefault();
        const invalidIndex = bulkRows.findIndex((row) => !row.name.trim() || !row.species.trim() || !enabledCategories.includes(row.category));
        if (invalidIndex >= 0) { setBulkError((locale === "it" ? "Riga " : "Row ") + (invalidIndex + 1) + (locale === "it" ? ": nome, specie e categoria abilitata sono obbligatori." : ": name, species and an enabled category are required.")); return; }
        setBulkBusy(true); setBulkError("");
        const payload = bulkRows.map((row) => {
          const template = productivityTemplates.find((item) => item.id === row.templateId);
          const defaults = template?.defaults ?? {};
          const defaultCustomFields = typeof defaults.customFields === "object" && defaults.customFields !== null && !Array.isArray(defaults.customFields)
            ? defaults.customFields as Record<string, unknown> : {};
          const customFieldValues = productivityFields
            .filter((field) => field.category === row.category && (!field.speciesTemplateId || field.speciesTemplateId === row.templateId))
            .filter((field) => Object.prototype.hasOwnProperty.call(defaultCustomFields, field.key))
            .map((field) => ({ fieldId: field.id, value: defaultCustomFields[field.key] }));
          const tagIds = Array.isArray(defaults.tagIds) ? defaults.tagIds.filter((value): value is string => typeof value === "string") : [];
          return {
            name: row.name.trim(), species: row.species.trim(), speciesId: row.speciesId || template?.speciesId || null,
            templateId: row.templateId || null, customFieldValues, tagIds,
            category: row.category, sex: row.sex,
            morph: row.category === "reptiles" ? row.morph.trim() || null : null,
            locationId: row.locationId || null,
            feedingIntervalDays: row.category === "reptiles" && row.feedingIntervalDays.trim() ? Number(row.feedingIntervalDays) : null,
            domainProfile: row.domainProfile,
          };
        });
        try {
          await api.post("/animals/bulk", { animals: payload });
          setBulkModal(false); setBulkRows([]); reloadAnimalResources();
          show(t("bulkAnimalsCreated", { count: payload.length }));
        } catch (reason) { setBulkError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
        finally { setBulkBusy(false); }
      }}>
        {bulkError && <Alert tone="danger">{bulkError}</Alert>}
        <div className="inline-actions">
          <Field label={locale === "it" ? "Posizione condivisa" : "Shared location"}>
            <Select value={bulkSharedLocationId} onChange={(event) => setBulkSharedLocationId(event.target.value)}>
              <option value="">{locale === "it" ? "Non applicare" : "Do not apply"}</option>
              {locations.filter((location) => location.isActive).map((location) => <option key={location.id} value={location.id}>{getAnimalLocationPath(location.id, locations).map((item) => item.name).join(" / ")}</option>)}
            </Select>
          </Field>
          <Button type="button" variant="secondary" disabled={!bulkSharedLocationId || !bulkRows.length} onClick={() => setBulkRows((current) => current.map((row) => ({ ...row, locationId: bulkSharedLocationId })))}>{locale === "it" ? "Applica a tutte le righe" : "Apply to all rows"}</Button>
          <Button type="button" onClick={() => setBulkRows((current) => [...current, newBulkAnimalRow(enabledCategories[0] ?? "reptiles")])}>{locale === "it" ? "Aggiungi riga" : "Add row"}</Button>
        </div>
        <p className="animal-bulk-scroll-hint">{locale === "it" ? "Su schermi piccoli, scorri orizzontalmente la tabella per raggiungere tutte le colonne." : "On small screens, scroll the table horizontally to reach every column."}</p>
        <div className="table-scroll animal-bulk-table-scroll">
          <table className="data-table">
            <thead><tr><th>Nome *</th><th>Specie *</th><th>Categoria *</th><th>Sesso</th><th>Morph</th><th>Posizione</th><th>Modello</th><th /></tr></thead>
            <tbody>{bulkRows.map((row, index) => {
              const rowTemplates = productivityTemplates.filter((template) => template.category === row.category);
              const rowValid = Boolean(row.name.trim() && row.species.trim() && enabledCategories.includes(row.category));
              return <tr key={row.rowId} data-invalid={!rowValid ? "true" : undefined}>
                <td><Input aria-label={"Nome riga " + (index + 1)} aria-invalid={!row.name.trim()} value={row.name} onChange={(event) => setBulkRows((current) => current.map((item) => item.rowId === row.rowId ? { ...item, name: event.target.value } : item))} /></td>
                <td><Input aria-label={"Specie riga " + (index + 1)} aria-invalid={!row.species.trim()} value={row.species} onChange={(event) => setBulkRows((current) => current.map((item) => item.rowId === row.rowId ? { ...item, species: event.target.value } : item))} /></td>
                <td><Select aria-label={"Categoria riga " + (index + 1)} value={row.category} onChange={(event) => setBulkRows((current) => current.map((item) => {
                  if (item.rowId !== row.rowId || item.category === event.target.value) return item;
                  return {
                    ...item,
                    category: event.target.value,
                    species: event.target.value === "dogs_cats" ? getCompanionSpecies("dog") : "",
                    speciesId: "",
                    templateId: "",
                    feedingIntervalDays: "",
                    domainProfile: event.target.value === "dogs_cats" ? { animalType: "dog" } : {},
                  };
                }))}>
                  {enabledCategories.map((value) => <option key={value} value={value}>{value === "dogs_cats" ? "Cani e gatti" : value === "reptiles" ? "Rettili" : value === "fish" ? "Pesci" : "Uccelli"}</option>)}
                </Select></td>
                <td><Select aria-label={"Sesso riga " + (index + 1)} value={row.sex} onChange={(event) => setBulkRows((current) => current.map((item) => item.rowId === row.rowId ? { ...item, sex: event.target.value } : item))}><option value="unknown">{t("unknown")}</option><option value="female">{t("female")}</option><option value="male">{t("male")}</option></Select></td>
                <td><Input aria-label={"Morph riga " + (index + 1)} value={row.morph} disabled={row.category !== "reptiles"} onChange={(event) => setBulkRows((current) => current.map((item) => item.rowId === row.rowId ? { ...item, morph: event.target.value } : item))} /></td>
                <td><Select aria-label={"Posizione riga " + (index + 1)} value={row.locationId} onChange={(event) => setBulkRows((current) => current.map((item) => item.rowId === row.rowId ? { ...item, locationId: event.target.value } : item))}><option value="">—</option>{locations.filter((location) => location.isActive).map((location) => <option key={location.id} value={location.id}>{getAnimalLocationPath(location.id, locations).map((item) => item.name).join(" / ")}</option>)}</Select></td>
                <td><Select aria-label={"Modello riga " + (index + 1)} value={row.templateId} onChange={(event) => {
                  const template = rowTemplates.find((item) => item.id === event.target.value);
                  const defaults = template?.defaults ?? {};
                  const profile = typeof defaults.domainProfile === "object" && defaults.domainProfile !== null && !Array.isArray(defaults.domainProfile) ? defaults.domainProfile as Record<string, unknown> : {};
                  setBulkRows((current) => current.map((item) => item.rowId === row.rowId ? {
                    ...item, templateId: event.target.value, species: template?.species ?? item.species,
                    speciesId: template?.speciesId ?? "", feedingIntervalDays: defaults.feedingIntervalDays !== undefined ? String(defaults.feedingIntervalDays) : item.feedingIntervalDays,
                    morph: typeof defaults.morph === "string" ? defaults.morph : item.morph,
                    locationId: typeof defaults.locationId === "string" ? defaults.locationId : item.locationId,
                    domainProfile: { ...item.domainProfile, ...profile },
                  } : item));
                }}><option value="">—</option>{rowTemplates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</Select></td>
                <td><div className="row-actions">
                  <IconButton label="Duplica riga" onClick={() => setBulkRows((current) => [...current.slice(0, index + 1), { ...row, rowId: newBulkAnimalRow(row.category).rowId, name: "" }, ...current.slice(index + 1)])}><Icon name="copy" size={15} /></IconButton>
                  <IconButton label="Rimuovi riga" disabled={bulkRows.length === 1} onClick={() => setBulkRows((current) => current.filter((item) => item.rowId !== row.rowId))}><Icon name="trash" size={15} /></IconButton>
                </div></td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        <div className="inline-actions">
          <span className="muted-note">{bulkRows.filter((row) => row.name.trim() && row.species.trim() && enabledCategories.includes(row.category)).length} / {bulkRows.length} {locale === "it" ? "righe valide · anteprima di creazione" : "valid rows · creation preview"}</span>
          <Button type="submit" disabled={bulkBusy || bulkRows.length === 0 || bulkRows.some((row) => !row.name.trim() || !row.species.trim() || !enabledCategories.includes(row.category))}>{bulkBusy ? (locale === "it" ? "Creazione..." : "Creating...") : (locale === "it" ? "Conferma creazione" : "Confirm creation")}</Button>
          <Button type="button" variant="secondary" onClick={() => setBulkModal(false)}>{t("cancel")}</Button>
        </div>
      </form>
    </Modal>}
    {duplicateSource && <Modal title={locale === "it" ? "Duplica scheda animale" : "Duplicate animal profile"} onClose={() => setDuplicateSource(null)}>
      <div className="form-stack">
        <p>{locale === "it" ? "Nuova scheda da " + getString(duplicateSource, "name") + ". Nome, identificativi, foto, peso, sesso, documenti e dati personali non verranno copiati." : "New profile based on " + getString(duplicateSource, "name") + ". Name, identifiers, photo, weight, sex, documents and personal data will not be copied."}</p>
        {([
          ["category", locale === "it" ? "Categoria" : "Category"],
          ["species", locale === "it" ? "Specie" : "Species"],
          ["location", locale === "it" ? "Posizione" : "Location"],
          ["housing", locale === "it" ? "Parametri comuni di stabulazione" : "Shared housing parameters"],
          ["feeding", locale === "it" ? "Impostazioni alimentari e modello" : "Feeding settings and template"],
          ["morph", "Morph"],
          ["parents", locale === "it" ? "Genitori" : "Parents"],
          ["tags", locale === "it" ? "Etichette" : "Tags"],
          ["customFields", locale === "it" ? "Campi personalizzati" : "Custom fields"],
        ] as Array<[keyof typeof duplicateOptions, string]>).map(([key,label]) => <label key={key} className="inline-actions"><input type="checkbox" checked={duplicateOptions[key]} onChange={(event) => setDuplicateOptions((current) => ({ ...current, [key]: event.target.checked }))} />{label}</label>)}
        <div className="modal-actions"><Button onClick={createDuplicateDraft}>{locale === "it" ? "Continua con la copia" : "Continue with copy"}</Button><Button variant="secondary" onClick={() => setDuplicateSource(null)}>{t("cancel")}</Button></div>
      </div>
    </Modal>}
    {modal && <Modal title={editing ? t("animalEdit") : t("animalNew")} onClose={closeAnimalEditor} wide>
      <form className="form-stack animal-editor animal-wizard" onSubmit={handleWizardSubmit}>
        <div className="animal-editor-intro animal-wizard-intro">
          <span className="animal-editor-mark"><Icon name="snake" size={22} /></span>
          <div>
            <p className="animal-editor-kicker">{locale === "it" ? "NUOVO ANIMALE" : "NEW ANIMAL"}</p>
            <p>{editing
              ? (locale === "it" ? "Modifica la scheda seguendo i tre passaggi. La categoria dell'animale esistente resta bloccata." : "Update the profile across three steps. The existing animal category stays locked.")
              : (locale === "it" ? "Crea una scheda ordinata. Puoi aggiungere i dettagli adesso oppure completarli in seguito." : "Create a structured profile. Add details now or complete them later.")}</p>
          </div>
        </div>

        <nav className="animal-wizard-progress" aria-label={locale === "it" ? "Passaggi della procedura" : "Wizard steps"}>
          {[
            { number: "01", title: locale === "it" ? "Identità" : "Identity", description: locale === "it" ? "Riconoscimento" : "Identification" },
            { number: "02", title: locale === "it" ? "Gestione" : "Management", description: locale === "it" ? "Posizione e cura" : "Housing and care" },
            { number: "03", title: locale === "it" ? "Dettagli" : "Details", description: locale === "it" ? "Origine e note" : "Origin and notes" },
          ].map((item, index) => <div key={item.number} className={"animal-wizard-progress-step" + (wizardStep === index ? " current" : wizardStep > index ? " complete" : "")} aria-current={wizardStep === index ? "step" : undefined}>
            <span className="animal-wizard-progress-number">{wizardStep > index ? <Icon name="check" size={14} /> : item.number}</span>
            <span className="animal-wizard-progress-copy"><strong>{item.title}</strong><small>{item.description}</small></span>
          </div>)}
        </nav>

        {error && <Alert tone="danger">{error}</Alert>}
        {wizardStepError && <Alert tone="danger">{wizardStepError}</Alert>}

        {wizardStep === 0 && <>
          {!editing && <section className="animal-editor-section animal-wizard-section">
            <div className="animal-editor-section-heading"><span className="animal-editor-section-icon"><Icon name="layers" size={17} /></span><div>
              <h3>{locale === "it" ? "Modello di specie (facoltativo)" : "Species template (optional)"}</h3>
              <p>{locale === "it" ? "Precompila suggerimenti modificabili: non sono dati verificati dell'animale." : "Prefill editable suggestions; they are not verified animal facts."}</p>
            </div></div>
            <Field label={locale === "it" ? "Applica un modello" : "Apply a template"}>
              <Select value={selectedTemplateId} onChange={(event) => applySpeciesTemplate(event.target.value)}>
                <option value="">{locale === "it" ? "Nessun modello" : "No template"}</option>
                {productivityTemplates.filter((template) => enabledCategories.includes(template.category)).map((template) => <option key={template.id} value={template.id}>{template.name} · {template.species}</option>)}
              </Select>
            </Field>
            {selectedTemplateId && <p className="muted-note">{locale === "it" ? "Controlla ogni valore precompilato prima di salvare." : "Review every prefilled value before saving."}</p>}
          </section>}

          <section className="animal-editor-section animal-wizard-section">
            <div className="animal-editor-section-heading">
              <span className="animal-editor-section-icon"><Icon name="fingerprint" size={17} /></span>
              <div>
                <h3>{locale === "it" ? "Identificazione dell'animale" : "Animal identification"}</h3>
                <p>{locale === "it" ? "Seleziona la categoria, poi inserisci i dati essenziali dell'esemplare." : "Choose the category, then enter the animal's essential details."}</p>
              </div>
              <span className="animal-editor-required">{locale === "it" ? "Nome e categoria obbligatori" : "Name and category required"}</span>
            </div>

            <div className="animal-category-grid" role="group" aria-label={locale === "it" ? "Categoria animale" : "Animal category"}>
              {(editing
                ? animalCategoryCards.filter((card) => card.category === form.category && (!card.animalType || card.animalType === companionType))
                : animalCategoryCards.filter((card) => enabledCategories.includes(card.category))
              ).map((card) => {
                const selected = card.category === form.category && (!card.animalType || card.animalType === companionType);
                return <button
                  key={card.key}
                  type="button"
                  className={"animal-category-card" + (selected ? " selected" : "")}
                  aria-pressed={selected}
                  disabled={Boolean(editing)}
                  onClick={() => selectAnimalCategory(card.category, card.animalType)}
                >
                  <span className="animal-category-emoji" aria-hidden="true">{card.emoji}</span>
                  <span className="animal-category-copy"><strong>{card.title[locale]}</strong><small>{card.description[locale]}</small></span>
                  <span className="animal-category-check" aria-hidden="true">{selected ? <Icon name="checkCircle" size={18} /> : null}</span>
                </button>;
              })}
              {!editing && enabledCategories.length === 0 && <Alert tone="warning">{locale === "it" ? "Non hai categorie abilitate. Attivane almeno una nelle impostazioni prima di creare un animale." : "No animal categories are enabled. Enable at least one in settings before creating an animal."}</Alert>}
            </div>
            {editing && <p className="animal-wizard-locked-note">{locale === "it" ? "La categoria non si modifica dalla scheda: le conversioni richiedono una procedura separata per proteggere i dati specifici." : "The category cannot be changed from the profile editor. Conversions use a separate flow to protect category-specific data."}</p>}
          </section>

          <section className="animal-editor-section animal-wizard-section">
            <div className="animal-editor-section-heading">
              <span className="animal-editor-section-icon"><Icon name="fingerprint" size={17} /></span>
              <div>
                <h3>{locale === "it" ? "Dati anagrafici" : "Core details"}</h3>
                <p>{locale === "it" ? "Nome, specie, sesso e identificativo condivisi da tutte le categorie." : "Name, species, sex and identifier shared by every category."}</p>
              </div>
            </div>
            <div className="form-grid">
              <Field label={locale === "it" ? "Nome" : "Name"} required><Input required maxLength={120} autoComplete="off" placeholder={locale === "it" ? "Es. Nala" : "e.g. Nala"} value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} /></Field>
              {isCompanion
                ? <Field label={locale === "it" ? "Specie" : "Species"} hint={locale === "it" ? "Impostata automaticamente dalla scelta Cane o Gatto; la razza è un dato separato." : "Set automatically from Dog or Cat; breed is stored separately."}><Input value={form.species} readOnly /></Field>
                : <Field label={locale === "it" ? "Specie" : "Species"} hint={locale === "it" ? "Cerca per nome scientifico, comune o sinonimo. Puoi comunque inserire una specie personalizzata." : "Search by scientific, common or synonym name. You can still enter a custom species."}>
                    <Input required maxLength={160} list={`animal-species-${form.category}`} placeholder={locale === "it" ? "Es. Python regius o Pitone reale" : "e.g. Python regius or Ball python"} value={form.species} onChange={(event) => {
                      const value = event.target.value;
                      const normalized = value.trim().toLocaleLowerCase();
                      const match = speciesSuggestions.find((item) =>
                        [item.scientificName, item.commonName, ...item.synonyms.map((synonym) => synonym.name)]
                          .some((name) => name.toLocaleLowerCase() === normalized),
                      );
                      setForm((current) => ({ ...current, species: match?.scientificName ?? value, speciesId: match?.id ?? "", domainProfile: form.category === "fish" ? { ...current.domainProfile, commonName: match?.commonName ?? null } : current.domainProfile, motherAnimalId: "", fatherAnimalId: "" }));
                    }} />
                    <datalist id={`animal-species-${form.category}`}>
                      {speciesSuggestions.map((item) => <option key={item.id} value={item.scientificName} label={item.commonName} />)}
                      {speciesSuggestions.flatMap((item) => [item.commonName, ...item.synonyms.map((synonym) => synonym.name)].map((name) => <option key={item.id + ":" + name} value={name} label={item.scientificName} />))}
                    </datalist>
                    {speciesSuggestions.length > 0 && <div className="record-list" style={{ maxHeight: 180, overflowY: "auto" }}>
                      {speciesSuggestions.slice(0, 6).map((item) => <button key={item.id} type="button" className="record-row" style={{ width: "100%", textAlign: "left", border: 0, background: "transparent", cursor: "pointer" }} onClick={() => setForm((current) => ({ ...current, species: item.scientificName, speciesId: item.id, domainProfile: form.category === "fish" ? { ...current.domainProfile, commonName: item.commonName } : current.domainProfile, motherAnimalId: "", fatherAnimalId: "" }))}>
                        <span><strong>{item.scientificName}</strong><small>{item.commonName} · {item.category}{item.synonyms.length ? " · " + (locale === "it" ? "Sinonimi: " : "Synonyms: ") + item.synonyms.map((synonym) => synonym.name).join(", ") : ""}</small></span>
                      </button>)}
                    </div>}
                    {form.speciesId && <small className="muted-note">{locale === "it" ? "Specie collegata al catalogo" : "Species linked to catalogue"} · {speciesSuggestions.find((item) => item.id === form.speciesId)?.commonName ?? form.species}</small>}
                  </Field>}
              <Field label={locale === "it" ? "Sesso" : "Sex"}><Select value={form.sex} onChange={(event) => setForm((current) => ({ ...current, sex: event.target.value }))}><option value="unknown">{t("unknown")}</option><option value="male">{t("male")}</option><option value="female">{t("female")}</option></Select></Field>
            </div>
            <details className="form-optional-details" open={Boolean(form.identifier || form.morph || Object.values(form.identifiers).some(Boolean))}>
              <summary>{locale === "it" ? "Identificativi aggiuntivi e varianti (facoltativi)" : "Additional identifiers and variants (optional)"}</summary>
              <div className="form-grid">
              <Field label={locale === "it" ? "Identificativo interno" : "Internal identifier"} hint={locale === "it" ? "Codice assegnato da te, indipendente da microchip, anello e CITES." : "Your own code, separate from microchip, ring and CITES numbers."}><Input maxLength={120} placeholder={locale === "it" ? "Es. VRQ-001" : "e.g. VRQ-001"} value={form.identifier} onChange={(event) => setForm((current) => ({ ...current, identifier: event.target.value }))} /></Field>
              {(form.category === "reptiles" || form.category === "birds" || form.category === "dogs_cats") && <Field label={locale === "it" ? "Microchip" : "Microchip"}><Input maxLength={120} value={form.identifiers.microchip} onChange={(event) => setForm((current) => ({ ...current, identifiers: { ...current.identifiers, microchip: event.target.value } }))} /></Field>}
              {form.category === "birds" && <Field label={locale === "it" ? "Numero anello" : "Ring number"}><Input maxLength={120} value={form.identifiers.ring} onChange={(event) => setForm((current) => ({ ...current, identifiers: { ...current.identifiers, ring: event.target.value } }))} /></Field>}
              {(form.category === "reptiles" || form.category === "birds") && <Field label={locale === "it" ? "Certificato CITES" : "CITES certificate"} hint={locale === "it" ? "Il numero del certificato può essere condiviso quando documenta più esemplari." : "A certificate number can be shared when it covers multiple specimens."}><Input maxLength={120} value={form.identifiers.cites} onChange={(event) => setForm((current) => ({ ...current, identifiers: { ...current.identifiers, cites: event.target.value } }))} /></Field>}
              {form.category === "fish" && <Field label={locale === "it" ? "Identificazione individuale" : "Individual identification"}><Input maxLength={120} value={form.identifiers.individual} onChange={(event) => setForm((current) => ({ ...current, identifiers: { ...current.identifiers, individual: event.target.value } }))} /></Field>}
              {form.category === "reptiles" && <Field label={locale === "it" ? "Morph / variante" : "Morph / variant"} hint={locale === "it" ? "Solo per le specie per cui è significativo; puoi aggiungerlo in seguito." : "Only for species where it is meaningful; you can add it later."}><Input maxLength={200} placeholder={locale === "it" ? "Es. Pastel, Albino…" : "e.g. Pastel, Albino…"} value={form.morph} onChange={(event) => setForm((current) => ({ ...current, morph: event.target.value }))} /></Field>}
              </div>
            </details>
          </section>

          <details className="form-optional-details" open={Boolean(photoFile || editing?.photoUrl)}>
            <summary>{locale === "it" ? "Aggiungi fotografia (facoltativa)" : "Add a photograph (optional)"}</summary>
          <section className="animal-editor-section animal-wizard-section">
            <div className="animal-editor-section-heading">
              <span className="animal-editor-section-icon"><Icon name="camera" size={17} /></span>
              <div>
                <h3>{locale === "it" ? "Fotografia" : "Photograph"}</h3>
                <p>{locale === "it" ? "Aggiungi l'immagine principale per riconoscere subito l'esemplare." : "Add a main image to identify the animal at a glance."}</p>
              </div>
              <span className="animal-editor-optional">{locale === "it" ? "Facoltativa" : "Optional"}</span>
            </div>
            <div className="animal-editor-photo">
              {editing?.photoUrl && !photoFile
                ? <img src={editing.photoUrl} alt={t("animalPhoto")} />
                : <span className="animal-editor-photo-placeholder"><Icon name="image" size={23} /></span>}
              <div className="animal-editor-photo-copy">
                <strong>{photoFile ? photoFile.name : (locale === "it" ? "Nessuna immagine selezionata" : "No image selected")}</strong>
                <span>{locale === "it" ? "JPG, PNG o WebP · massimo 5 MB" : "JPG, PNG or WebP · 5 MB maximum"}</span>
                <Field label={locale === "it" ? "Fotografia" : "Photograph"}><Input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => selectPhoto(event.target.files?.[0] ?? null)} /></Field>
              </div>
              {editing?.photoUrl && <Button type="button" size="sm" variant="danger" disabled={busy} onClick={() => void removePhoto()}>{t("removePhoto")}</Button>}
            </div>
            <p className="animal-editor-photo-hint">{t("animalPhotoHint")}</p>
          </section>
          </details>
        </>}

        {wizardStep === 1 && <>
          {!editing && <details className="form-optional-details" open={initialReminders.length > 0}><summary>{locale === "it" ? "Aggiungi promemoria iniziali (facoltativo)" : "Add initial reminders (optional)"}</summary><section className="animal-editor-section animal-wizard-section">
            <div className="animal-editor-section-heading"><span className="animal-editor-section-icon"><Icon name="calendar-clock" size={17} /></span><div>
              <h3>{locale === "it" ? "Promemoria iniziali" : "Initial reminders"}</h3>
              <p>{locale === "it" ? "Crea regole ricorrenti collegate all'animale; quelle equivalenti già attive non verranno duplicate." : "Create recurring rules linked to this animal; equivalent active rules are not duplicated."}</p>
            </div></div>
            {form.category === "reptiles" && form.feedingIntervalDays.trim() && <p className="muted-note">{locale === "it" ? "L'intervallo alimentare genera automaticamente un promemoria Alimentazione." : "The feeding interval automatically creates a Feeding reminder."}</p>}
            <div className="form-stack">
              {initialReminders.map((item, index) => <div className="form-grid" key={item.id}>
                <Field label={(locale === "it" ? "Titolo promemoria " : "Reminder title ") + (index + 1)}><Input value={item.title} onChange={(event) => setInitialReminders((current) => current.map((entry) => entry.id === item.id ? { ...entry, title: event.target.value } : entry))} placeholder={locale === "it" ? "Es. Vaccinazione annuale" : "e.g. Annual vaccination"} /></Field>
                <Field label={locale === "it" ? "Tipo" : "Type"}><Select value={item.category} onChange={(event) => setInitialReminders((current) => current.map((entry) => entry.id === item.id ? { ...entry, category: event.target.value } : entry))}>{[["weighing", "Pesatura"], ["cleaning", "Manutenzione"], ["document", "Documenti"], ["health", "Sanitario / veterinario"], ["reproduction", "Riproduzione"], ["incubation", "Incubazione"], ["custom", "Personalizzato"], ["feeding", "Alimentazione"]].map(([value,label]) => <option key={value} value={value}>{locale === "it" ? label : value}</option>)}</Select></Field>
                <Field label={locale === "it" ? "Intervallo in giorni" : "Interval in days"}><Input type="number" min={1} max={3650} value={item.intervalDays} onChange={(event) => setInitialReminders((current) => current.map((entry) => entry.id === item.id ? { ...entry, intervalDays: event.target.value } : entry))} /></Field>
                <Field label={locale === "it" ? "Prima scadenza (facoltativa)" : "First due date (optional)"}><Input type="date" value={item.nextDueAt} onChange={(event) => setInitialReminders((current) => current.map((entry) => entry.id === item.id ? { ...entry, nextDueAt: event.target.value } : entry))} /></Field>
                <div className="inline-actions"><Button type="button" variant="ghost" onClick={() => setInitialReminders((current) => current.filter((entry) => entry.id !== item.id))}>{locale === "it" ? "Rimuovi promemoria" : "Remove reminder"}</Button></div>
              </div>)}
              <div><Button type="button" variant="secondary" disabled={initialReminders.length >= 20} onClick={() => setInitialReminders((current) => [...current, newInitialReminderDraft()])}>{locale === "it" ? "Aggiungi promemoria" : "Add reminder"}</Button></div>
              {initialReminders.length === 0 && <p className="muted-note">{locale === "it" ? "Nessun promemoria aggiuntivo. Puoi aggiungere più regole, per esempio vaccini e antiparassitari." : "No additional reminders. Add multiple rules, such as vaccination and parasite prevention."}</p>}
            </div>
           </section></details>}

          <details className="form-optional-details" open={Boolean(form.locationId || form.locationLabel)}>
            <summary>{locale === "it" ? "Imposta posizione e sistemazione (facoltativo)" : "Set location and housing (optional)"}</summary>
          <section className="animal-editor-section animal-wizard-section">
            <div className="animal-editor-section-heading">
              <span className="animal-editor-section-icon"><Icon name="home" size={17} /></span>
              <div>
                <h3>{locale === "it" ? "Posizione e sistemazione" : "Location and housing"}</h3>
                <p>{locale === "it" ? "Indica dove si trova l'animale. La descrizione cambia in base alla categoria." : "Record where the animal lives. The hint adapts to its category."}</p>
              </div>
            </div>
            <p className="muted-note">{locale === "it" ? "Seleziona una posizione già organizzata oppure usa una descrizione libera." : "Select an existing structured location or enter a free-text position."}</p>
            {locationsError && <Alert tone="warning">{locale === "it" ? "Non riesco a caricare le posizioni salvate." : "Saved locations could not be loaded."}</Alert>}
            {locationLevels.map((allowedKinds, index) => {
              if (index > 0 && !selectedLocationPath[index - 1]) return null;
              const parentId = index === 0 ? null : selectedLocationPath[index - 1]!.id;
              const options = locations.filter((location) => location.isActive && allowedKinds.includes(location.kind) && location.parentId === parentId);
              const selected = selectedLocationPath[index];
              const labelsByKind: Record<string, { it: string; en: string }> = {
                room: { it: "Stanza", en: "Room" }, rack: { it: "Rack", en: "Rack" }, shelf: { it: "Ripiano", en: "Shelf" },
                container: { it: "Box / contenitore", en: "Box / container" }, structure: { it: "Struttura", en: "Structure" },
                aviary: { it: "Voliera", en: "Aviary" }, cage: { it: "Gabbia", en: "Cage" }, aquarium: { it: "Acquario", en: "Aquarium" },
                tank: { it: "Vasca", en: "Tank" }, home: { it: "Abitazione", en: "Home" }, area: { it: "Area", en: "Area" },
              };
              const levelTitle = allowedKinds.length > 1 ? (locale === "it" ? "Stanza o area" : "Room or area") : labelsByKind[allowedKinds[0]!]![locale];
              return <Field key={index} label={levelTitle}>
                <Select value={selected?.id ?? ""} onChange={(event) => {
                  const value = event.target.value;
                  const selectedOption = locations.find((location) => location.id === value);
                  setForm((current) => ({
                    ...current,
                    locationId: selectedOption?.id ?? (index > 0 ? selectedLocationPath[index - 1]!.id : ""),
                    locationLabel: "",
                  }));
                }}>
                  <option value="">{index === 0 ? (locale === "it" ? "Non assegnata" : "Unassigned") : (locale === "it" ? "Nessuna sottoposizione" : "No sub-location")}</option>
                  {options.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
                </Select>
              </Field>;
            })}
            <Field label={locale === "it" ? "Posizione libera / descrizione" : "Free-text position"}>
              <Input maxLength={160} placeholder={locale === "it" ? "Es. Terrario temporaneo, quarantena…" : "e.g. Temporary enclosure, quarantine…"} value={form.locationLabel} onChange={(event) => setForm((current) => ({ ...current, locationId: "", locationLabel: event.target.value }))} />
            </Field>
            {form.locationId && <small className="muted-note">{locale === "it" ? "Percorso selezionato" : "Selected path"}: {selectedLocationPath.map((node) => node.name).join(" / ")}</small>}
          </section>
          </details>

          <details className="form-optional-details" open={Boolean(initialWeight || initialWeightNotes || initialLength || initialHeight || initialCustomMeasurementValue)}>
            <summary>{locale === "it" ? "Aggiungi peso e misure iniziali (facoltativo)" : "Add initial weight and measurements (optional)"}</summary>
          <section className="animal-editor-section animal-wizard-section">
            <div className="animal-editor-section-heading">
              <span className="animal-editor-section-icon"><Icon name="weight" size={17} /></span>
              <div>
                <h3>{locale === "it" ? "Peso iniziale" : "Initial weight"}</h3>
                <p>{locale === "it" ? "Se lo inserisci, viene salvato nello storico delle pesature con la sua data." : "When provided, it is saved as a dated measurement in the animal's weight history."}</p>
              </div>
              <span className="animal-editor-optional">{locale === "it" ? "Facoltativo" : "Optional"}</span>
            </div>
            <div className="form-grid">
              <Field label={locale === "it" ? "Peso" : "Weight"} hint={form.category === "dogs_cats" ? (locale === "it" ? "Per cani e gatti l'unità è sempre kg." : "Dogs and cats are always recorded in kg.") : (locale === "it" ? "L'unità segue le preferenze del tuo account." : "The unit follows your account preferences.")}>
                <Input type="number" min="0.01" max={form.category === "dogs_cats" ? "250" : "100000000"} step="0.01" value={initialWeight} onChange={(event) => setInitialWeight(event.target.value)} placeholder={form.category === "dogs_cats" ? "Es. 4,5" : (locale === "it" ? "Es. 1250" : "e.g. 1250")} />
              </Field>
              <Field label={locale === "it" ? "Data delle misurazioni" : "Measurement date"}><Input type="date" value={initialWeightDate} onChange={(event) => setInitialWeightDate(event.target.value)} /></Field>
              <Field label={locale === "it" ? "Note sulla pesatura" : "Weighing notes"}><Input maxLength={2000} value={initialWeightNotes} onChange={(event) => setInitialWeightNotes(event.target.value)} /></Field>
            </div>
            <div className="form-grid" style={{ marginTop: 12 }}>
              <Field label={locale === "it" ? "Lunghezza (cm)" : "Length (cm)"}><Input type="number" min="0.1" max="100000" step="0.1" value={initialLength} onChange={(event) => setInitialLength(event.target.value)} /></Field>
              <Field label={locale === "it" ? "Altezza (cm)" : "Height (cm)"}><Input type="number" min="0.1" max="100000" step="0.1" value={initialHeight} onChange={(event) => setInitialHeight(event.target.value)} /></Field>
              <Field label={locale === "it" ? "Tipo altra misura" : "Additional measurement type"}><Select value={initialCustomMeasurementType} onChange={(event) => setInitialCustomMeasurementType(event.target.value)}><option value="wingspan">{locale === "it" ? "Apertura alare" : "Wingspan"}</option><option value="tail_length">{locale === "it" ? "Lunghezza coda" : "Tail length"}</option><option value="body_length">{locale === "it" ? "Lunghezza corpo" : "Body length"}</option><option value="other">{locale === "it" ? "Altra misura" : "Other"}</option></Select></Field>
              <Field label={locale === "it" ? "Valore" : "Value"}><Input type="number" min="0.1" max="100000" step="0.1" value={initialCustomMeasurementValue} onChange={(event) => setInitialCustomMeasurementValue(event.target.value)} /></Field>
              <Field label={locale === "it" ? "Unità" : "Unit"}><Select value={initialCustomMeasurementUnit} onChange={(event) => setInitialCustomMeasurementUnit(event.target.value)}><option value="mm">mm</option><option value="cm">cm</option><option value="m">m</option></Select></Field>
            </div>
          </section>
          </details>

          <details className="form-optional-details" open={Boolean(editing || Object.entries(form.domainProfile).some(([key, value]) => key !== "animalType" && (typeof value === "string" ? value.trim() !== "" : typeof value === "number" && value !== 0)))}>
            <summary>{locale === "it" ? "Completa i dettagli specifici della categoria (facoltativo)" : "Complete category-specific details (optional)"}</summary>
          <section className="animal-editor-section animal-wizard-section">
            <div className="animal-editor-section-heading">
              <span className="animal-editor-section-icon"><Icon name="settings" size={17} /></span>
              <div>
                <h3>{locale === "it" ? "Informazioni specifiche" : "Category-specific details"}</h3>
                <p>{form.category === "reptiles"
                  ? (locale === "it" ? "Terrario, brumazione e alimentazione. Puoi completare il profilo più avanti." : "Enclosure, brumation and feeding. Complete the profile later if needed.")
                  : form.category === "fish"
                    ? (locale === "it" ? "Acqua, dimensioni e dieta dell'esemplare." : "Water, size and diet details.")
                    : form.category === "birds"
                      ? (locale === "it" ? "Alimentazione, interazione e capacità di volo." : "Diet, tameness and flight status.")
                      : (locale === "it" ? "Razza, comportamento e informazioni veterinarie." : "Breed, behaviour and veterinary details.")}</p>
              </div>
              <span className="animal-editor-optional">{locale === "it" ? "Facoltative" : "Optional"}</span>
            </div>
            <div className="form-grid">
              {form.category === "reptiles" && <>
                <Field label={locale === "it" ? "Sottospecie" : "Subspecies"}><Input maxLength={160} value={String(form.domainProfile.subspecies ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, subspecies: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Alloggiamento / terrario" : "Enclosure"} hint={locale === "it" ? "L'ambiente condiviso si configura in Posizioni." : "Shared environmental settings are configured under Locations."}><Input maxLength={120} value={String(form.domainProfile.enclosure ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, enclosure: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Brumazione" : "Brumation"}><Select value={String(form.domainProfile.brumation ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, brumation: event.target.value } }))}><option value="">{locale === "it" ? "Non registrata" : "Not recorded"}</option><option value="not_applicable">{locale === "it" ? "Non applicabile" : "Not applicable"}</option><option value="planned">{locale === "it" ? "Pianificata" : "Planned"}</option><option value="in_progress">{locale === "it" ? "In corso" : "In progress"}</option><option value="completed">{locale === "it" ? "Completata" : "Completed"}</option></Select></Field>
                <Field label={locale === "it" ? "Tipologia alimentare" : "Diet type"}><Select value={String(form.domainProfile.feedingType ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, feedingType: event.target.value } }))}><option value="">{locale === "it" ? "Non specificata" : "Not specified"}</option>{[["carnivore","Carnivoro"],["herbivore","Erbivoro"],["omnivore","Onnivoro"],["insectivore","Insettivoro"],["piscivore","Piscivoro"],["frugivore","Frugivoro"],["other",locale === "it" ? "Altro" : "Other"]].map(([value,label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
                <Field label={locale === "it" ? "Preda abituale" : "Usual prey"}><Input maxLength={160} value={String(form.domainProfile.usualPreyType ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, usualPreyType: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Dimensione della preda" : "Prey size"}><Input maxLength={120} value={String(form.domainProfile.preySize ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, preySize: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Peso indicativo preda (g)" : "Approximate prey weight (g)"}><Input type="number" min="0.1" max="1000000" step="0.1" value={String(form.domainProfile.preyWeightG ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, preyWeightG: event.target.value === "" ? "" : Number(event.target.value) } }))} /></Field>
                <Field label={locale === "it" ? "Intervallo alimentare (giorni)" : "Feeding interval (days)"}><Input type="number" min="1" max="365" step="1" value={form.feedingIntervalDays} onChange={(event) => setForm((current) => ({ ...current, feedingIntervalDays: event.target.value }))} /></Field>
                <Field label={locale === "it" ? "Note e preferenze alimentari" : "Feeding notes and preferences"}><Textarea rows={2} value={String(form.domainProfile.feedingNotes ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, feedingNotes: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Note sulla gestione stagionale" : "Seasonal management notes"}><Textarea rows={2} value={String(form.domainProfile.seasonalNotes ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, seasonalNotes: event.target.value } }))} /></Field>
              </>}
              {form.category === "fish" && <>
                <Field label={locale === "it" ? "Nome comune" : "Common name"} hint={locale === "it" ? "Compilato automaticamente dal catalogo quando disponibile; puoi correggerlo." : "Filled from the catalogue when available; you can edit it."}><Input maxLength={160} value={String(form.domainProfile.commonName ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, commonName: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Tipo d'acqua" : "Water type"}><Select value={String(form.domainProfile.waterType ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, waterType: event.target.value } }))}><option value="">{locale === "it" ? "Non registrato" : "Not recorded"}</option><option value="freshwater">{locale === "it" ? "Dolce" : "Freshwater"}</option><option value="saltwater">{locale === "it" ? "Marina" : "Saltwater"}</option><option value="brackish">{locale === "it" ? "Salmastra" : "Brackish"}</option></Select></Field>
                <Field label={locale === "it" ? "Temperamento" : "Temperament"}><Input maxLength={120} value={String(form.domainProfile.temperament ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, temperament: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Dimensione adulta (cm)" : "Adult size (cm)"}><Input type="number" min="0.1" max="500" step="0.1" value={String(form.domainProfile.maxSizeCm ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, maxSizeCm: event.target.value === "" ? "" : Number(event.target.value) } }))} /></Field>
                <Field label={locale === "it" ? "Alimentazione" : "Diet"}><Input maxLength={160} value={String(form.domainProfile.diet ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, diet: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Acquario collegato" : "Linked aquarium"}><Select value={String(form.domainProfile.aquariumId ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, aquariumId: event.target.value || null } }))}><option value="">{locale === "it" ? "Non assegnato" : "Unassigned"}</option>{aquariumOptions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}</Select></Field>
                <Field label={locale === "it" ? "Note di compatibilità" : "Compatibility notes"}><Textarea rows={2} value={String(form.domainProfile.compatibilityNotes ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, compatibilityNotes: event.target.value } }))} /></Field>
                <label className="checkbox-field"><input type="checkbox" checked={Boolean(form.domainProfile.shoaling)} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, shoaling: event.target.checked } }))} /><span>{locale === "it" ? "Specie gregaria" : "Shoaling species"}</span></label>
              </>}
              {form.category === "birds" && <>
                <Field label={locale === "it" ? "Voliera collegata" : "Linked aviary"}><Select value={String(form.domainProfile.aviaryId ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, aviaryId: event.target.value || null } }))}><option value="">{locale === "it" ? "Non assegnata" : "Unassigned"}</option>{aviaryOptions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}</Select></Field>
{!editing && <>
                <Field label={locale === "it" ? "Tipo di anello" : "Ring type"}><Select value={form.birdProfile.ringType} onChange={(event) => setForm((current) => ({ ...current, birdProfile: { ...current.birdProfile, ringType: event.target.value } }))}><option value="none">{locale === "it" ? "Nessuno" : "None"}</option><option value="unspecified">{locale === "it" ? "Non specificato" : "Unspecified"}</option><option value="closed">{locale === "it" ? "Chiuso" : "Closed"}</option><option value="open">{locale === "it" ? "Aperto" : "Open"}</option><option value="microchip">Microchip</option></Select></Field>
                <Field label={locale === "it" ? "Anno dell'anello" : "Ring year"}><Input type="number" min="1900" max="2200" value={form.birdProfile.ringYear} onChange={(event) => setForm((current) => ({ ...current, birdProfile: { ...current.birdProfile, ringYear: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Allegato CITES" : "CITES annex"}><Input maxLength={24} value={form.birdProfile.citesAnnex} onChange={(event) => setForm((current) => ({ ...current, birdProfile: { ...current.birdProfile, citesAnnex: event.target.value } }))} placeholder="I / II / III / A / B" /></Field>
                <Field label={locale === "it" ? "Autorità emittente" : "Issuing authority"}><Input maxLength={160} value={form.birdProfile.citesAuthority} onChange={(event) => setForm((current) => ({ ...current, birdProfile: { ...current.birdProfile, citesAuthority: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Data rilascio CITES" : "CITES issue date"}><Input type="date" value={form.birdProfile.citesIssuedAt} onChange={(event) => setForm((current) => ({ ...current, birdProfile: { ...current.birdProfile, citesIssuedAt: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Scadenza CITES" : "CITES expiry"}><Input type="date" value={form.birdProfile.citesExpiresAt} onChange={(event) => setForm((current) => ({ ...current, birdProfile: { ...current.birdProfile, citesExpiresAt: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Alimentazione" : "Diet"}><Input maxLength={160} value={String(form.domainProfile.diet ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, diet: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Abitudine al contatto" : "Tameness"}><Select value={String(form.domainProfile.tameness ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, tameness: event.target.value } }))}><option value="">{locale === "it" ? "Non registrata" : "Not recorded"}</option><option value="wild">{locale === "it" ? "Selvatico" : "Wild"}</option><option value="socialized">{locale === "it" ? "Socializzato" : "Socialized"}</option><option value="tame">{locale === "it" ? "Addomesticato" : "Tame"}</option></Select></Field>
                <Field label={locale === "it" ? "Capacità di volo" : "Flight status"}><Select value={String(form.domainProfile.flightStatus ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, flightStatus: event.target.value } }))}><option value="">{locale === "it" ? "Non registrata" : "Not recorded"}</option><option value="unknown">{locale === "it" ? "Non noto" : "Unknown"}</option><option value="full_flight">{locale === "it" ? "Volo completo" : "Full flight"}</option><option value="clipped">{locale === "it" ? "Remiganti accorciate" : "Clipped"}</option></Select></Field>
                <Field label={locale === "it" ? "Note comportamentali" : "Behavioural notes"}><Textarea rows={2} value={String(form.domainProfile.behavioralNotes ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, behavioralNotes: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Note CITES" : "CITES notes"}><Textarea rows={2} value={form.birdProfile.notes} onChange={(event) => setForm((current) => ({ ...current, birdProfile: { ...current.birdProfile, notes: event.target.value } }))} /></Field>
                </>}
              </>}
              {form.category === "dogs_cats" && <>
                <Field label={locale === "it" ? "Razza" : "Breed"} hint={locale === "it" ? "La razza è distinta dalla specie scientifica." : "Breed is stored separately from the scientific species."}><Input maxLength={160} value={String(form.domainProfile.breed ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, breed: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Colore mantello" : "Coat colour"}><Input maxLength={120} value={String(form.domainProfile.coatColor ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, coatColor: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Taglia" : "Size"}><Select value={String(form.domainProfile.size ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, size: event.target.value } }))}><option value="">{locale === "it" ? "Non specificata" : "Not specified"}</option>{[["toy",locale === "it"?"Toy":"Toy"],["small",locale === "it"?"Piccola":"Small"],["medium",locale === "it"?"Media":"Medium"],["large",locale === "it"?"Grande":"Large"],["giant",locale === "it"?"Gigante":"Giant"]].map(([value,label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
                {companionType === "cat"
                  ? <>
                    <Field label={locale === "it" ? "Accesso all'esterno" : "Outdoor access"}><Select value={String(form.domainProfile.indoorOutdoor ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, indoorOutdoor: event.target.value } }))}><option value="">{locale === "it" ? "Non registrato" : "Not recorded"}</option><option value="indoor">{locale === "it" ? "Solo in casa" : "Indoor only"}</option><option value="outdoor">{locale === "it" ? "Solo esterno" : "Outdoor only"}</option><option value="both">{locale === "it" ? "Dentro e fuori" : "Indoor and outdoor"}</option></Select></Field>
                    <Field label={locale === "it" ? "Convivenza con altri animali" : "Cohabitation with other animals"}><Textarea rows={2} value={String(form.domainProfile.otherAnimalCohabitation ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, otherAnimalCohabitation: event.target.value } }))} /></Field>
                    <Field label={locale === "it" ? "Utilizzo della lettiera" : "Litter habits"}><Textarea rows={2} value={String(form.domainProfile.litterHabits ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, litterHabits: event.target.value } }))} /></Field>
                    <Field label={locale === "it" ? "Abitudini alimentari" : "Feeding habits"}><Textarea rows={2} value={String(form.domainProfile.feedingHabits ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, feedingHabits: event.target.value } }))} /></Field>
                  </>
                  : <>
                    <Field label={locale === "it" ? "Livello di attività" : "Activity level"}><Select value={String(form.domainProfile.activityLevel ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, activityLevel: event.target.value } }))}><option value="">{locale === "it" ? "Non registrato" : "Not recorded"}</option><option value="low">{locale === "it" ? "Basso" : "Low"}</option><option value="moderate">{locale === "it" ? "Moderato" : "Moderate"}</option><option value="high">{locale === "it" ? "Alto" : "High"}</option></Select></Field>
                    <Field label={locale === "it" ? "Socializzazione" : "Socialization"}><Textarea rows={2} value={String(form.domainProfile.socialization ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, socialization: event.target.value } }))} /></Field>
                    <Field label={locale === "it" ? "Educazione e addestramento" : "Training and education"}><Textarea rows={2} value={String(form.domainProfile.trainingAndEducation ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, trainingAndEducation: event.target.value } }))} /></Field>
                    <Field label={locale === "it" ? "Esigenze comportamentali" : "Behavioural needs"}><Textarea rows={2} value={String(form.domainProfile.behavioralNeeds ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, behavioralNeeds: event.target.value } }))} /></Field>
                    <Field label={locale === "it" ? "Alimentazione abituale" : "Usual diet"}><Textarea rows={2} value={String(form.domainProfile.habitualFood ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, habitualFood: event.target.value } }))} /></Field>
                  </>}


              </>}
            </div>
          </section>
          </details>

          {["dogs_cats", "reptiles", "birds"].includes(form.category) && <section className="animal-editor-section animal-wizard-section">
            <div className="animal-editor-section-heading">
              <span className="animal-editor-section-icon"><Icon name="heart-pulse" size={17} /></span>
              <div>
                <h3>{locale === "it" ? "Profilo sanitario iniziale" : "Initial health profile"}</h3>
                <p>{locale === "it" ? "Puoi completarlo ora oppure aggiungere informazioni in seguito. Terapie ed eventi restano nello storico sanitario." : "Complete it now or add information later. Treatments and events remain in the health history."}</p>
              </div>
              <span className="animal-editor-optional">{locale === "it" ? "Facoltativo" : "Optional"}</span>
            </div>
            <label className="checkbox-field"><input type="checkbox" checked={configureHealthProfile} onChange={(event) => setConfigureHealthProfile(event.target.checked)} /><span>{locale === "it" ? "Configurare subito i dati sanitari?" : "Configure health details now?"}</span></label>
            {configureHealthProfile && <div className="form-grid">
              {form.category === "dogs_cats" && <>
                <Field label={locale === "it" ? "Stato vaccinale" : "Vaccination status"}><Select value={String(form.domainProfile.vaccinationStatus ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, vaccinationStatus: event.target.value || undefined } }))}><option value="">{locale === "it" ? "Non registrato" : "Not recorded"}</option><option value="unknown">{locale === "it" ? "Non noto" : "Unknown"}</option><option value="not_up_to_date">{locale === "it" ? "Da aggiornare" : "Not up to date"}</option><option value="up_to_date">{locale === "it" ? "In regola" : "Up to date"}</option></Select></Field>
                <label className="checkbox-field"><input type="checkbox" checked={Boolean(form.domainProfile.sterilized)} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, sterilized: event.target.checked } }))} /><span>{locale === "it" ? "Sterilizzato" : "Neutered / spayed"}</span></label>
                <Field label={locale === "it" ? "Veterinario di riferimento" : "Primary veterinarian"}><Input maxLength={160} value={String(form.domainProfile.veterinarianName ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, veterinarianName: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Clinica veterinaria" : "Veterinary clinic"}><Input maxLength={160} value={String(form.domainProfile.veterinaryClinic ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, veterinaryClinic: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Telefono veterinario" : "Veterinary phone"}><Input maxLength={40} value={String(form.domainProfile.veterinaryPhone ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, veterinaryPhone: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Email veterinario" : "Veterinary email"}><Input type="email" maxLength={254} value={String(form.domainProfile.veterinaryEmail ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, veterinaryEmail: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Indirizzo veterinario" : "Veterinary address"}><Input maxLength={300} value={String(form.domainProfile.veterinaryAddress ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, veterinaryAddress: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Allergie" : "Allergies"}><Textarea rows={2} maxLength={5000} value={String(form.domainProfile.allergies ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, allergies: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Patologie croniche" : "Chronic conditions"}><Textarea rows={2} maxLength={5000} value={String(form.domainProfile.chronicConditions ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, chronicConditions: event.target.value } }))} /></Field>
              </>}
              {form.category === "reptiles" && <>
                <Field label={locale === "it" ? "Veterinario per animali esotici" : "Exotic animal veterinarian"}><Input maxLength={160} value={String(form.domainProfile.reptileVeterinarian ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, reptileVeterinarian: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Clinica" : "Clinic"}><Input maxLength={160} value={String(form.domainProfile.reptileClinic ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, reptileClinic: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Telefono di contatto" : "Contact phone"}><Input maxLength={40} value={String(form.domainProfile.reptileVetPhone ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, reptileVetPhone: event.target.value } }))} /></Field>
                <Field label="Email"><Input type="email" maxLength={254} value={String(form.domainProfile.reptileVetEmail ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, reptileVetEmail: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Problemi sanitari conosciuti" : "Known health issues"}><Textarea rows={2} maxLength={5000} value={String(form.domainProfile.knownHealthIssues ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, knownHealthIssues: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Note sanitarie" : "Health notes"}><Textarea rows={2} maxLength={5000} value={String(form.domainProfile.healthNotes ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, healthNotes: event.target.value } }))} /></Field>
              </>}
              {form.category === "birds" && <>
                <Field label={locale === "it" ? "Veterinario aviario" : "Avian veterinarian"}><Input maxLength={160} value={String(form.domainProfile.avianVeterinarian ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, avianVeterinarian: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Clinica" : "Clinic"}><Input maxLength={160} value={String(form.domainProfile.avianClinic ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, avianClinic: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Telefono di contatto" : "Contact phone"}><Input maxLength={40} value={String(form.domainProfile.avianVetPhone ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, avianVetPhone: event.target.value } }))} /></Field>
                <Field label="Email"><Input type="email" maxLength={254} value={String(form.domainProfile.avianVetEmail ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, avianVetEmail: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Problemi sanitari conosciuti" : "Known health issues"}><Textarea rows={2} maxLength={5000} value={String(form.domainProfile.knownHealthIssues ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, knownHealthIssues: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Note sulle vaccinazioni" : "Vaccination notes"}><Textarea rows={2} maxLength={2000} value={String(form.domainProfile.vaccinationNotes ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, vaccinationNotes: event.target.value } }))} /></Field>
                <Field label={locale === "it" ? "Note sanitarie" : "Health notes"}><Textarea rows={2} maxLength={5000} value={String(form.domainProfile.healthNotes ?? "")} onChange={(event) => setForm((current) => ({ ...current, domainProfile: { ...current.domainProfile, healthNotes: event.target.value } }))} /></Field>
              </>}
            </div>}
            {configureHealthProfile && !editing && <div className="animal-editor-section">
              <div className="subsection-heading"><strong>{locale === "it" ? "Terapia già in corso" : "Existing treatment"}</strong><span className="muted-note">{locale === "it" ? "Facoltativa · verrà aggiunta alla cartella sanitaria" : "Optional · added to the health record"}</span></div>
              <div className="form-grid">
                <Field label={locale === "it" ? "Nome della terapia" : "Treatment name"}><Input maxLength={160} value={initialTherapyTitle} onChange={(event) => setInitialTherapyTitle(event.target.value)} /></Field>
                <Field label={locale === "it" ? "Farmaco / prodotto" : "Medication / product"}><Input maxLength={160} value={initialTherapyMedication} onChange={(event) => setInitialTherapyMedication(event.target.value)} /></Field>
                <Field label={locale === "it" ? "Dosaggio" : "Dosage"}><Input maxLength={120} value={initialTherapyDosage} onChange={(event) => setInitialTherapyDosage(event.target.value)} /></Field>
                <Field label={locale === "it" ? "Frequenza" : "Frequency"}><Input maxLength={120} value={initialTherapyFrequency} onChange={(event) => setInitialTherapyFrequency(event.target.value)} /></Field>
              </div>
              <Field label={locale === "it" ? "Note sulla terapia" : "Treatment notes"}><Textarea rows={2} maxLength={5000} value={initialTherapyNotes} onChange={(event) => setInitialTherapyNotes(event.target.value)} /></Field>
            </div>}
            {configureHealthProfile && editing && <p className="muted-note">{locale === "it" ? "Per aggiungere o modificare una terapia, usa la cartella sanitaria: ogni evento resta nello storico." : "Add or update treatments in the health record so each event remains in the history."}</p>}
          </section>}
        </>}

        {wizardStep === 2 && <>
          <section className="animal-editor-section animal-wizard-section animal-editor-genealogy">
            <div className="animal-editor-section-heading">
              <span className="animal-editor-section-icon"><Icon name="git-branch" size={17} /></span>
              <div>
                <h3>{isCompanion ? (locale === "it" ? "Pedigree e genitori" : "Pedigree and parents") : (locale === "it" ? "Genealogia e genitori" : "Pedigree and parents")}</h3>
                <p>{locale === "it" ? "Collega animali già registrati oppure annota i genitori esterni, se conosciuti." : "Link existing animals or record external parents, when known."}</p>
              </div>
              <span className="animal-editor-optional">{locale === "it" ? "Facoltativa" : "Optional"}</span>
            </div>
            <div className="animal-editor-parent-grid">
              <div className="animal-editor-parent-card">
                <div className="animal-editor-parent-title"><span className="animal-editor-parent-symbol">♀</span><div><strong>{locale === "it" ? "Madre" : "Mother"}</strong><small>{locale === "it" ? "Femmina" : "Female"}</small></div></div>
                <RemoteSelect label={locale === "it" ? "Seleziona dalla piattaforma" : "Select from platform"} value={form.motherAnimalId} onChange={(value) => setForm((current) => ({ ...current, motherAnimalId: value, motherDescription: value ? "" : current.motherDescription }))} endpoint="/animals" responseKey="animals" secondaryKey="species" filters={{ status: "all", sex: "female", category: form.category, speciesExact: form.species, sort: "name" }} detailEndpoint={(id) => "/animals/" + encodeURIComponent(id)} detailKey="animal" locale={locale} />
                <Field label={isCompanion ? (locale === "it" ? "Oppure nome e razza" : "Or external name and breed") : (locale === "it" ? "Oppure nome e morph esterni" : "Or external name and morph")}><Input maxLength={240} placeholder={isCompanion ? (locale === "it" ? "Es. Luna · Maine Coon" : "e.g. Luna · Maine Coon") : (locale === "it" ? "Es. Luna · Pastel het Clown" : "e.g. Luna · Pastel het Clown")} value={form.motherDescription} onChange={(event) => setForm((current) => ({ ...current, motherDescription: event.target.value, motherAnimalId: "" }))} /></Field>
              </div>
              <div className="animal-editor-parent-card">
                <div className="animal-editor-parent-title"><span className="animal-editor-parent-symbol">♂</span><div><strong>{locale === "it" ? "Padre" : "Father"}</strong><small>{locale === "it" ? "Maschio" : "Male"}</small></div></div>
                <RemoteSelect label={locale === "it" ? "Seleziona dalla piattaforma" : "Select from platform"} value={form.fatherAnimalId} onChange={(value) => setForm((current) => ({ ...current, fatherAnimalId: value, fatherDescription: value ? "" : current.fatherDescription }))} endpoint="/animals" responseKey="animals" secondaryKey="species" filters={{ status: "all", sex: "male", category: form.category, speciesExact: form.species, sort: "name" }} detailEndpoint={(id) => "/animals/" + encodeURIComponent(id)} detailKey="animal" locale={locale} />
                <Field label={isCompanion ? (locale === "it" ? "Oppure nome e razza" : "Or external name and breed") : (locale === "it" ? "Oppure nome e morph esterni" : "Or external name and morph")}><Input maxLength={240} placeholder={isCompanion ? (locale === "it" ? "Es. Milo · Labrador" : "e.g. Milo · Labrador") : (locale === "it" ? "Es. Thor · Banana Pied" : "e.g. Thor · Banana Pied")} value={form.fatherDescription} onChange={(event) => setForm((current) => ({ ...current, fatherDescription: event.target.value, fatherAnimalId: "" }))} /></Field>
              </div>
            </div>
            <p className="animal-editor-genealogy-hint">{locale === "it" ? "I genitori non sono obbligatori. I collegamenti interni vengono controllati prima del salvataggio." : "Parents are optional. Internal parent links are validated before saving."}</p>
          </section>

          <section className="animal-editor-section animal-wizard-section">
            <div className="animal-editor-section-heading">
              <span className="animal-editor-section-icon"><Icon name="calendar-days" size={17} /></span>
              <div>
                <h3>{locale === "it" ? "Date e provenienza" : "Dates and origin"}</h3>
                <p>{locale === "it" ? "Quando è nato e come è entrato nella tua collezione." : "When the animal was born and how it joined your collection."}</p>
              </div>
              <span className="animal-editor-optional">{locale === "it" ? "Facoltative" : "Optional"}</span>
            </div>
            <div className="form-grid">
              <Field label={locale === "it" ? "Data di nascita" : "Birth date"}><Input type="date" value={form.birthDate} onChange={(event) => setForm((current) => ({ ...current, birthDate: event.target.value }))} /></Field>
              <Field label={t("acquiredDate")}><Input type="date" value={form.acquiredDate} onChange={(event) => setForm((current) => ({ ...current, acquiredDate: event.target.value }))} /></Field>
              <Field label={locale === "it" ? "Ingresso in collezione" : "Collection entry date"}><Input type="date" value={form.collectionEntryDate} onChange={(event) => setForm((current) => ({ ...current, collectionEntryDate: event.target.value }))} /></Field>
              <Field label={locale === "it" ? "Tipo di origine" : "Origin type"}><Select value={form.originType} onChange={(event) => setForm((current) => ({ ...current, originType: event.target.value, originScope: event.target.value === "bred_in_house" ? "internal" : ["purchased", "adopted", "rescue", "wild_caught", "transferred"].includes(event.target.value) ? "external" : current.originScope }))}><option value="">{locale === "it" ? "Non specificato" : "Not specified"}</option><option value="bred_in_house">{locale === "it" ? "Nato in allevamento" : "Bred in-house"}</option><option value="purchased">{locale === "it" ? "Acquistato" : "Purchased"}</option><option value="adopted">{locale === "it" ? "Adottato" : "Adopted"}</option><option value="rescue">{locale === "it" ? "Recupero / salvataggio" : "Rescue"}</option><option value="wild_caught">{locale === "it" ? "Prelevato in natura" : "Wild-caught"}</option><option value="transferred">{locale === "it" ? "Trasferito" : "Transferred"}</option><option value="unknown">{locale === "it" ? "Sconosciuto" : "Unknown"}</option><option value="other">{locale === "it" ? "Altro" : "Other"}</option></Select></Field>
              <Field label={locale === "it" ? "Origine interna o esterna" : "Internal or external origin"}><Select value={form.originScope} onChange={(event) => setForm((current) => ({ ...current, originScope: event.target.value }))}><option value="">{locale === "it" ? "Non specificata" : "Not specified"}</option><option value="internal">{locale === "it" ? "Interna (nata in allevamento)" : "Internal (bred in-house)"}</option><option value="external">{locale === "it" ? "Esterna (acquisto, adozione o trasferimento)" : "External (purchase, adoption or transfer)"}</option></Select></Field>
              {form.originType === "purchased" && <Field label={locale === "it" ? "Valore di acquisto (€)" : "Purchase value (€)"} hint={locale === "it" ? "Verrà registrato come uscita nel modulo finanziario, senza creare una contabilità parallela." : "Recorded as an expense in Finance; no separate accounting ledger is created."}><Input type="number" min="0.01" max="1000000000" step="0.01" value={form.acquisitionValue} onChange={(event) => setForm((current) => ({ ...current, acquisitionValue: event.target.value }))} /></Field>}
              <Field label={locale === "it" ? "Allevatore precedente" : "Previous breeder"}><Input value={form.previousBreeder} onChange={(event) => setForm((current) => ({ ...current, previousBreeder: event.target.value }))} /></Field>
              <Field label={locale === "it" ? "Proprietario precedente" : "Previous owner"}><Input value={form.previousOwner} onChange={(event) => setForm((current) => ({ ...current, previousOwner: event.target.value }))} /></Field>
              <Field label={locale === "it" ? "Luogo di provenienza" : "Origin place"}><Input maxLength={240} value={form.originPlace} onChange={(event) => setForm((current) => ({ ...current, originPlace: event.target.value }))} /></Field>
              <Field label={locale === "it" ? "Stato iniziale" : "Initial status"}><Select value={form.status === "archived" ? "active" : form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}>{["active", "sold", "transferred", "deceased"].map((value) => <option value={value} key={value}>{t("animalStatus_" + value)}</option>)}</Select></Field>
            </div>
            <label className="checkbox-field animal-editor-estimated"><input type="checkbox" checked={form.birthDateEstimated} onChange={(event) => setForm((current) => ({ ...current, birthDateEstimated: event.target.checked }))} />{locale === "it" ? "La data di nascita è stimata" : "Birth date is estimated"}</label>
            {form.birthDate && <p className="muted-note">{form.birthDateEstimated ? (locale === "it" ? "Età stimata" : "Estimated age") : (locale === "it" ? "Età calcolata" : "Calculated age")}: {calculateAge(form.birthDate, locale)}</p>}
            <Field label={t("origin")} hint={locale === "it" ? "Ad esempio: nato in allevamento, acquistato, adottato o trasferito." : "For example: captive-bred, purchased, adopted or transferred."}><Textarea rows={2} maxLength={5000} value={form.originDescription} onChange={(event) => setForm((current) => ({ ...current, originDescription: event.target.value }))} placeholder={locale === "it" ? "Descrivi la provenienza…" : "Describe the animal's origin…"} /></Field>
          </section>

          <section className="animal-editor-section animal-wizard-section">
            <div className="animal-editor-section-heading">
              <span className="animal-editor-section-icon"><Icon name="notebook-pen" size={17} /></span>
              <div>
                <h3>{isCompanion ? (locale === "it" ? "Annotazioni" : "Notes") : (locale === "it" ? "Genetica e annotazioni" : "Genetics and notes")}</h3>
                <p>{locale === "it" ? "Informazioni aggiuntive, genetica conosciuta e note utili alla gestione." : "Additional information, known genetics and care notes."}</p>
              </div>
              <span className="animal-editor-optional">{locale === "it" ? "Facoltative" : "Optional"}</span>
            </div>
            {form.category === "reptiles" && <Field label={t("geneticsNotes")}><Textarea rows={2} maxLength={10000} placeholder={locale === "it" ? "Genetica conosciuta, test e informazioni verificate…" : "Known genetics, tests and verified information…"} value={form.geneticsNotes} onChange={(event) => setForm((current) => ({ ...current, geneticsNotes: event.target.value }))} /></Field>}
            <Field label={isCompanion ? (locale === "it" ? "Note sanitarie e comportamentali" : "Health and behaviour notes") : t("animalNotes")}><Textarea rows={3} maxLength={10000} placeholder={isCompanion ? (locale === "it" ? "Comportamento, terapie, esigenze particolari…" : "Behaviour, treatments, special needs…") : (locale === "it" ? "Note generali sull'esemplare…" : "General notes about this animal…")} value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} /></Field>
          </section>

          {form.category === "reptiles" && <section className="animal-editor-section animal-wizard-section">
            <div className="animal-editor-section-heading">
              <span className="animal-editor-section-icon"><Icon name="dna" size={17} /></span>
              <div>
                <h3>{locale === "it" ? "Tratti genetici iniziali" : "Initial genetic traits"}</h3>
                <p>{locale === "it" ? "Registra ogni tratto separatamente. Morph visivo o dichiarato non significa genotipo verificato." : "Record each trait separately. A visual or declared morph is not a verified genotype."}</p>
              </div>
              <span className="animal-editor-optional">{locale === "it" ? "Facoltativi" : "Optional"}</span>
            </div>
            {geneticCatalogError && <Alert tone="warning">{geneticCatalogError}</Alert>}
            {geneticTraits.map((trait, index) => {
              const availableLoci = geneticLoci.filter((locus) => locus.species.trim().toLocaleLowerCase() === form.species.trim().toLocaleLowerCase());
              return <div className="animal-editor-section" key={index}>
                <div className="subsection-heading">
                  <strong>{locale === "it" ? "Tratto" : "Trait"} {index + 1}</strong>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setGeneticTraits((current) => current.filter((_, itemIndex) => itemIndex !== index))}>{locale === "it" ? "Rimuovi" : "Remove"}</Button>
                </div>
                <div className="form-grid">
                  <Field label={locale === "it" ? "Tratto" : "Trait"}><Input maxLength={160} value={trait.traitName} onChange={(event) => updateGeneticTrait(index, { traitName: event.target.value })} placeholder={locale === "it" ? "Es. Pastel" : "e.g. Pastel"} /></Field>
                  <Field label={locale === "it" ? "Valore / morph dichiarato" : "Value / declared morph"}><Input maxLength={240} value={trait.traitValue} onChange={(event) => updateGeneticTrait(index, { traitValue: event.target.value })} /></Field>
                  <Field label={locale === "it" ? "Locus del catalogo" : "Catalogue locus"}><Select value={trait.locusId} onChange={(event) => {
                    const locus = availableLoci.find((item) => item.id === event.target.value);
                    updateGeneticTrait(index, { locusId: event.target.value, inheritanceMode: locus?.inheritanceMode ?? trait.inheritanceMode });
                  }}><option value="">{locale === "it" ? "Non collegato" : "Not linked"}</option>{availableLoci.map((locus) => <option key={locus.id} value={locus.id}>{locus.geneName} · {locus.name}</option>)}</Select></Field>
                  <Field label={locale === "it" ? "Modalità di ereditarietà" : "Inheritance mode"}><Select value={trait.inheritanceMode} onChange={(event) => updateGeneticTrait(index, { inheritanceMode: event.target.value })}><option value="">{locale === "it" ? "Non conosciuta" : "Unknown"}</option><option value="autosomal_recessive">{locale === "it" ? "Autosomica recessiva" : "Autosomal recessive"}</option><option value="dominant">{locale === "it" ? "Dominante" : "Dominant"}</option><option value="incomplete_dominant">{locale === "it" ? "Dominanza incompleta" : "Incomplete dominance"}</option><option value="codominant">{locale === "it" ? "Codominante" : "Codominant"}</option></Select></Field>
                  <Field label={locale === "it" ? "Genotipo" : "Genotype"}><Input maxLength={32} value={trait.genotype} onChange={(event) => updateGeneticTrait(index, { genotype: event.target.value })} placeholder="A|a" /></Field>
                  <Field label={locale === "it" ? "Genotipo teorico" : "Theoretical genotype"}><Input maxLength={64} value={trait.theoreticalGenotype} onChange={(event) => updateGeneticTrait(index, { theoreticalGenotype: event.target.value })} /></Field>
                  <Field label={locale === "it" ? "Fenotipo osservato" : "Observed phenotype"}><Input maxLength={240} value={trait.observedPhenotype} onChange={(event) => updateGeneticTrait(index, { observedPhenotype: event.target.value })} /></Field>
                  <Field label={locale === "it" ? "Genotipo confermato" : "Confirmed genotype"}><Input maxLength={64} value={trait.confirmedGenotype} onChange={(event) => updateGeneticTrait(index, { confirmedGenotype: event.target.value, certainty: event.target.value ? "confirmed" : trait.certainty === "confirmed" ? "unverified" : trait.certainty })} /></Field>
                  <Field label={locale === "it" ? "Attendibilità" : "Certainty"}><Select value={trait.certainty} onChange={(event) => updateGeneticTrait(index, { certainty: event.target.value, confirmedGenotype: event.target.value === "confirmed" ? trait.confirmedGenotype : "" })}><option value="unverified">{locale === "it" ? "Non verificato" : "Unverified"}</option><option value="visual">{locale === "it" ? "Osservato visivamente" : "Visual"}</option><option value="possible">{locale === "it" ? "Possibile" : "Possible"}</option><option value="carrier">{locale === "it" ? "Portatore" : "Carrier"}</option><option value="confirmed" disabled={!trait.confirmedGenotype.trim()}>{locale === "it" ? "Confermato" : "Confirmed"}</option></Select></Field>
                  <RemoteSelect label={locale === "it" ? "Animale fonte del dato" : "Source animal"} value={trait.sourceAnimalId} onChange={(value) => updateGeneticTrait(index, { sourceAnimalId: value })} endpoint="/animals" responseKey="animals" secondaryKey="species" filters={{ status: "all", category: "reptiles", speciesExact: form.species, sort: "name" }} detailEndpoint={(id) => "/animals/" + encodeURIComponent(id)} detailKey="animal" locale={locale} />
                  <Field label={locale === "it" ? "Note sulla certezza / provenienza" : "Confidence / provenance notes"}><Textarea rows={2} maxLength={10000} value={trait.confidenceNote} onChange={(event) => updateGeneticTrait(index, { confidenceNote: event.target.value })} /></Field>
                </div>
                {trait.certainty !== "confirmed" && <p className="muted-note">{locale === "it" ? "Questo dato resta non verificato ai fini dei calcoli genetici automatici." : "This trait remains unverified for automatic genetic calculations."}</p>}
              </div>;
            })}
            <Button type="button" variant="secondary" disabled={geneticTraits.length >= 50} onClick={addGeneticTrait}>{locale === "it" ? "Aggiungi tratto genetico" : "Add genetic trait"}</Button>
          </section>}
          <section className="animal-editor-section animal-wizard-documents">
            <div className="animal-editor-section-heading">
              <span className="animal-editor-section-icon"><Icon name="file" size={17} /></span>
              <div>
                <h3>{locale === "it" ? "Documenti dell'animale" : "Animal documents"}</h3>
                <p>{locale === "it" ? "Seleziona gli allegati qui, durante la creazione: certificati CITES o di nascita, acquisto, referti, pedigree e fotografie. Ogni file viene conservato nel sistema documentale protetto." : "Select attachments here during creation: CITES or birth certificates, purchase records, reports, pedigrees and photos. Files use the existing protected document storage."}</p>
              </div>
              <span className="animal-editor-optional">{locale === "it" ? "Facoltativi" : "Optional"}</span>
            </div>
            <Field label={locale === "it" ? "Seleziona documenti" : "Choose documents"} hint={locale === "it" ? "PDF, JPG, PNG o WEBP · massimo 10 MB per file. Ogni allegato può avere categoria e scadenza proprie." : "PDF, JPG, PNG or WEBP · up to 10 MB per file. Each attachment can have its own category and expiry."}>
              <Input type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                const invalid = files.find((file) => file.size > 10 * 1024 * 1024 || !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.type));
                if (invalid) {
                  setWizardStepError(locale === "it" ? `Il file ${invalid.name} non è valido: usa PDF/JPG/PNG/WEBP fino a 10 MB.` : `${invalid.name} is not valid: use PDF/JPG/PNG/WEBP files up to 10 MB.`);
                  event.target.value = "";
                  return;
                }
                setWizardStepError("");
                setDocumentFiles((current) => {
                  const additions = files
                    .filter((file) => !current.some((item) => item.file.name === file.name && item.file.size === file.size && item.file.lastModified === file.lastModified))
                    .map((file) => ({ id: `${file.name}:${file.size}:${file.lastModified}`, file, category: "other", expiresAt: "", reminderDays: "30" }));
                  return [...current, ...additions];
                });
                event.target.value = "";
              }} />
            </Field>
            {documentFiles.length > 0
              ? <div className="record-list">{documentFiles.map((draft) => <div className="record-row" key={draft.id}>
                  <div className="animal-document-draft">
                    <strong>{draft.file.name}</strong>
                    <small>{(draft.file.size / 1024 / 1024).toFixed(2)} MB</small>
                    <div className="form-grid">
                      <Field label={locale === "it" ? "Tipo di documento" : "Document type"}>
                        <Select value={draft.category} onChange={(event) => setDocumentFiles((current) => current.map((item) => item.id === draft.id ? { ...item, category: event.target.value } : item))}>
                          <option value="other">{locale === "it" ? "Altro" : "Other"}</option>
                          <option value="cites_certificate">Certificato CITES</option>
                          <option value="birth_certificate">{locale === "it" ? "Certificato di nascita" : "Birth certificate"}</option>
                          <option value="purchase_document">{locale === "it" ? "Documento di acquisto" : "Purchase document"}</option>
                          <option value="veterinary_report">{locale === "it" ? "Referto veterinario" : "Veterinary report"}</option>
                          <option value="health_certificate">{locale === "it" ? "Certificato sanitario" : "Health certificate"}</option>
                          <option value="pedigree">Pedigree</option>
                          <option value="additional_photograph">{locale === "it" ? "Fotografia aggiuntiva" : "Additional photograph"}</option>
                        </Select>
                      </Field>
                      <Field label={locale === "it" ? "Scadenza (facoltativa)" : "Expiry date (optional)"}>
                        <Input type="date" value={draft.expiresAt} onChange={(event) => setDocumentFiles((current) => current.map((item) => item.id === draft.id ? { ...item, expiresAt: event.target.value } : item))} />
                      </Field>
                      {draft.expiresAt && <Field label={locale === "it" ? "Promemoria prima della scadenza (giorni)" : "Reminder before expiry (days)"}>
                        <Input type="number" min="0" max="3650" value={draft.reminderDays} onChange={(event) => setDocumentFiles((current) => current.map((item) => item.id === draft.id ? { ...item, reminderDays: event.target.value } : item))} />
                      </Field>}
                    </div>
                  </div>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setDocumentFiles((current) => current.filter((item) => item.id !== draft.id))}>{locale === "it" ? "Rimuovi" : "Remove"}</Button>
                </div>)}</div>
              : <p className="muted-note">{locale === "it" ? "Nessun documento selezionato. Potrai aggiungerli anche dalla scheda animale." : "No documents selected. You can also add them later from the animal profile."}</p>}
          </section>

          <section className="animal-wizard-review" aria-label={locale === "it" ? "Riepilogo animale" : "Animal summary"}>
            <div><span className="animal-wizard-review-kicker">{locale === "it" ? "RIEPILOGO" : "SUMMARY"}</span><h3>{locale === "it" ? "Controlla la scheda prima di salvarla" : "Review the profile before saving"}</h3></div>
            <div className="animal-wizard-review-grid">
              <div><small>{locale === "it" ? "Nome" : "Name"}</small><strong>{form.name.trim() || "—"}</strong></div>
              <div><small>{locale === "it" ? "Categoria" : "Category"}</small><strong>{selectedCategoryCard?.title[locale] ?? "—"}</strong></div>
              <div><small>{locale === "it" ? "Specie" : "Species"}</small><strong>{form.species || "—"}</strong></div>
              <div><small>{locale === "it" ? "Sesso" : "Sex"}</small><strong>{t(form.sex)}</strong></div>
              <div><small>{locale === "it" ? "Identificativo interno" : "Internal code"}</small><strong>{form.identifier || "—"}</strong></div>
              <div><small>{locale === "it" ? "Identificativi aggiuntivi" : "Additional identifiers"}</small><strong>{Object.values(form.identifiers).filter(Boolean).join(" · ") || "—"}</strong></div>
              <div><small>{locale === "it" ? "Posizione" : "Location"}</small><strong>{form.locationId ? selectedLocationPath.map((node) => node.name).join(" / ") : (form.locationLabel || "—")}</strong></div>
              <div><small>{locale === "it" ? "Fotografia" : "Photo"}</small><strong>{reviewPhotoSummary}</strong></div>
              <div><small>{locale === "it" ? "Peso iniziale" : "Initial weight"}</small><strong>{initialWeight ? initialWeight + " " + (isCompanion ? "kg" : weightUnitLabel()) : (form.domainProfile.weightKg ? String(form.domainProfile.weightKg) + " kg" : "—")}</strong></div>
              <div><small>{locale === "it" ? "Informazioni alimentari" : "Feeding information"}</small><strong>{reviewFeedingSummary || "—"}</strong></div>
              <div><small>{locale === "it" ? "Informazioni specifiche" : "Category-specific information"}</small><strong>{reviewSpecificSummary || "—"}</strong></div>
              <div><small>{locale === "it" ? "Genealogia" : "Genealogy"}</small><strong>{reviewGenealogySummary || "—"}</strong></div>
              <div><small>{locale === "it" ? "Documenti" : "Documents"}</small><strong>{documentFiles.length ? documentFiles.map((item) => item.file.name).join(" · ") : (locale === "it" ? "Nessun documento selezionato" : "No documents selected")}</strong></div>
              <div><small>{locale === "it" ? "Dati facoltativi mancanti" : "Missing optional data"}</small><strong>{missingOptionalReviewItems.length ? missingOptionalReviewItems.join(" · ") : (locale === "it" ? "Nessuno" : "None")}</strong></div>
              <div><small>{locale === "it" ? "Stato" : "Status"}</small><strong>{t("animalStatus_" + (form.status === "archived" ? "active" : form.status))}</strong></div>
            </div>
          </section>
          <section className="animal-editor-section animal-wizard-section">
            <div className="animal-editor-section-heading"><span className="animal-editor-section-icon"><Icon name="tags" size={17} /></span><div>
              <h3>{locale === "it" ? "Campi personalizzati ed etichette" : "Custom fields and tags"}</h3>
              <p>{locale === "it" ? "Informazioni aggiuntive, separate dai dati strutturati usati da automazioni e statistiche." : "Additional information, separate from structured data used by automations and analytics."}</p>
            </div></div>
            <div className="form-grid">
              {productivityFields.filter((field) => field.category === form.category && (!field.speciesTemplateId || field.speciesTemplateId === selectedTemplateId) && (!visibleCustomFieldKeys || visibleCustomFieldKeys.length === 0 || visibleCustomFieldKeys.includes(field.key))).map((field) => {
                const value = customFieldValues[field.id];
                const updateValue = (next: unknown) => setCustomFieldValues((current) => ({ ...current, [field.id]: next }));
                const options = field.options ?? [];
                return <Field key={field.id} label={field.label + (field.unit ? " (" + field.unit + ")" : "")} required={field.isRequired}>
                  {field.fieldType === "text" ? <Input value={typeof value === "string" ? value : ""} onChange={(event) => updateValue(event.target.value)} />
                    : field.fieldType === "number" ? <Input type="number" value={value === undefined || value === null ? "" : String(value)} onChange={(event) => updateValue(event.target.value === "" ? "" : Number(event.target.value))} />
                    : field.fieldType === "date" ? <Input type="date" value={typeof value === "string" ? value : ""} onChange={(event) => updateValue(event.target.value)} />
                    : field.fieldType === "select" ? <Select value={typeof value === "string" ? value : ""} onChange={(event) => updateValue(event.target.value)}><option value="">—</option>{options.map((option) => <option key={option} value={option}>{option}</option>)}</Select>
                    : field.fieldType === "multi_select" ? <Select multiple value={Array.isArray(value) ? value.map(String) : []} onChange={(event) => updateValue(Array.from(event.target.selectedOptions, (option) => option.value))}>{options.map((option) => <option key={option} value={option}>{option}</option>)}</Select>
                    : <Input type="checkbox" checked={value === true} onChange={(event) => updateValue(event.target.checked)} />}
                </Field>;
              })}
            </div>
            <div className="form-stack"><strong>{locale === "it" ? "Etichette dell'animale" : "Animal tags"}</strong>
              {productivityTags.length ? <div className="inline-actions">{productivityTags.map((tag) => <label key={tag.id} className="inline-actions"><input type="checkbox" checked={selectedTagIds.includes(tag.id)} onChange={(event) => setSelectedTagIds((current) => event.target.checked ? [...current, tag.id] : current.filter((id) => id !== tag.id))} /><span style={{ borderBottom: "2px solid " + tag.color, paddingBottom: 2 }}>{tag.name}</span></label>)}</div>
                : <p className="muted-note">{locale === "it" ? "Crea prima le etichette nel pannello Modelli, campi e tag." : "Create tags first in the Templates, custom fields and tags panel."}</p>}
            </div>
          </section>
        </>}

        <div className="animal-wizard-footer">
          <div className="animal-wizard-footer-back">
            {wizardStep > 0
              ? <Button type="button" variant="secondary" disabled={busy} onClick={() => { setWizardStepError(""); setWizardStep((current) => (current - 1) as 0 | 1); }}><Icon name="chevron" size={15} />{locale === "it" ? "Indietro" : "Back"}</Button>
              : <Button type="button" variant="ghost" disabled={busy} onClick={closeAnimalEditor}>{t("cancel")}</Button>}
          </div>
          <div className="animal-wizard-footer-next">
            {wizardStep === 1 && <Button type="button" variant="ghost" disabled={busy} onClick={() => { setWizardStepError(""); setWizardStep(2); }}>{locale === "it" ? "Salta gestione" : "Skip management"}<Icon name="arrow" size={15} /></Button>}
            {wizardStep === 2 && <Button type="button" variant="ghost" disabled={busy} onClick={() => void save()}>{locale === "it" ? "Salta dettagli e salva" : "Skip details and save"}</Button>}
            {wizardStep < 2
              ? <Button key="wizard-continue" type="button" disabled={busy} onClick={goToNextWizardStep}>{locale === "it" ? "Continua" : "Continue"}<Icon name="arrow" size={15} /></Button>
              : <Button key="wizard-submit" type="submit" disabled={busy}>{busy ? t("loading") : (editing ? t("save") : (locale === "it" ? "Crea animale" : "Create animal"))}</Button>}
          </div>
        </div>
      </form>
    </Modal>}
    {deletionIssue && <Modal
      title={locale === "it" ? "Impossibile eliminare l'animale" : "Animal cannot be deleted yet"}
      onClose={() => setDeletionIssue(null)}
    >
      <div className="form-stack">
        <Alert tone="danger">
          {locale === "it"
            ? <>La scheda di <strong>{deletionIssue.animalName}</strong> è collegata ai seguenti dati. Rimuovi o scollega ogni elemento indicato e poi riprova.</>
            : <>The profile for <strong>{deletionIssue.animalName}</strong> is linked to the following data. Remove or unlink each item, then try again.</>}
        </Alert>
        <div className="animal-deletion-blocker-list">
          {deletionIssue.blockers.map((blocker) => {
            const copy = animalDeletionCopy(blocker.key, locale);
            return <div className="animal-deletion-blocker" key={blocker.key}>
              <strong>{blocker.count} × {copy.title}</strong>
              <p>{copy.instruction}</p>
            </div>;
          })}
        </div>
        <p className="muted-note">
          {locale === "it"
            ? "Alcuni collegamenti sono dati storici non eliminabili senza perdere tracciabilità: in quel caso archivia l'animale. La posizione, gli identificativi e i dati tecnici eliminabili vengono invece rimossi insieme alla scheda."
            : "Some links are historical records that should not be deleted because that would break traceability; archive the animal in those cases. Location, identifiers and technical data that can be safely removed are deleted with the profile."}
        </p>
        <div className="inline-actions">
          <Button type="button" onClick={() => setDeletionIssue(null)}>{locale === "it" ? "Chiudi" : "Close"}</Button>
        </div>
      </div>
    </Modal>}
    {toast}
  </div>;
}