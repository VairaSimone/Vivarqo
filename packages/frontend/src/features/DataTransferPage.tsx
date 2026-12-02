import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import { formatDateTime, getArray, getString } from "../lib/domain";
import type { Locale } from "../lib/domain";
import { translate } from "../lib/i18n";
import { useResource } from "../hooks/useResource";
import { Alert, Badge, Button, Field, Icon, Input, LoadingState, PageHeader, Panel, PanelHeader, Select, useToast } from "../components/ui";
import "./DataTransferPage.css";

type Item = Record<string, unknown>;

const importEntities = [
  "animals", "weights", "sheds", "notes", "feedings", "finance", "inventory",
  "reproductionCycles", "reproductiveEvents", "clutches", "eggs", "incubationLogs", "offspringBatches"
];

const animalPreviewFields = ["name", "identifier", "species", "sex", "morph", "birthDate", "locationLabel"];

export function DataTransferPage({ locale, mode }: { locale: Locale; mode: "import" | "export" }) {
  return mode === "import" ? <ImportPage locale={locale} /> : <ExportPage locale={locale} />;
}

function ImportPage({ locale }: { locale: Locale }) {
  const t = (key: string) => translate(locale, key);
  const copy = locale === "it" ? {
    stepsLabel: "Passaggi di importazione",
    steps: ["File", "Foglio", "Mappatura", "Controllo", "Conferma", "Esito"],
    chooseData: "1. Scegli i dati e il file",
    chooseDataHint: "Seleziona il modulo Vivarqo e carica il file sorgente.",
    fileHint: "Formati supportati: CSV e XLSX. Dimensione massima: 5 MB.",
    selectedFile: "File selezionato",
    chooseSheet: "2. Seleziona il foglio",
    chooseSheetHint: "Il file contiene più fogli. Scegli quello da cui leggere intestazioni e righe.",
    sheetSelected: "Foglio selezionato",
    continue: "Continua",
    back: "Indietro",
    mappingStep: "3. Verifica la mappatura",
    mappingHint: "Controlla ogni associazione: colonna del file a sinistra, campo Vivarqo a destra.",
    fileColumn: "Colonna file",
    targetField: "Campo Vivarqo",
    mapped: "Mappata automaticamente",
    notMapped: "Non mappata",
    previewStep: "4. Controlla righe ed errori",
    previewHint: "Le righe con errori non saranno importate. Per correggerle, modifica il file originale e caricalo di nuovo.",
    noRowErrors: "Nessun errore di validazione rilevato.",
    noDuplicates: "Non sono stati rilevati possibili duplicati.",
    duplicateTitle: "Possibili duplicati",
    duplicateText: "Controlla le corrispondenze. Il consenso qui sotto consente di importare anche queste righe: non vengono aggiornati i record esistenti.",
    duplicateConsent: "Ho controllato le corrispondenze e autorizzo esplicitamente l'importazione anche di queste righe.",
    duplicateOf: "Possibile duplicato della riga",
    noValidRows: "Non ci sono righe valide da importare. Correggi il file originale e genera una nuova anteprima.",
    confirmStep: "5. Riepilogo e conferma",
    confirmHint: "Verifica esattamente cosa verrà creato e cosa resterà escluso prima di avviare il job.",
    rowsToImport: "Righe da importare",
    rowsExcluded: "Righe escluse per errori",
    duplicatesIncluded: "Possibili duplicati inclusi",
    newRecords: "Nuovi record attesi",
    noUpdates: "L'importazione crea nuovi record: non aggiorna quelli già presenti.",
    confirmSummary: "Vivarqo invierà al job tutte le righe valide. Le righe con errori resteranno escluse automaticamente.",
    undoScope: "Ambito dell'annullamento",
    undoPending: "Prima che inizi l'elaborazione puoi annullare la preview o il job in coda.",
    undoCompleted: "Dopo il completamento, l'undo elimina soltanto gli ID registrati nel manifest dell'importazione. Non è un ripristino generale: vincoli e utilizzi successivi possono impedire alcune eliminazioni; per l'inventario il rollback è rifiutato se l'articolo ha movimenti successivi o lotti.",
    jobExpiry: "Scadenza del job e del report",
    finalStep: "6. Stato dell'importazione",
    finalHint: "Il job viene elaborato in background. Puoi lasciare questa pagina e tornare a controllarne l'esito.",
    lastCheck: "Ultimo controllo nel browser",
    reportDownload: "Scarica report JSON",
    cancelPreview: "Annulla anteprima",
    cancelQueued: "Annulla job in coda",
    rollbackImport: "Annulla importazione",
    rollbackNotice: "Elimina soltanto i record creati e inclusi nel manifest; non annulla modifiche successive.",
    downloadReportError: "Il report non è disponibile per questo job.",
    mappingRequired: "Completa la mappatura dei campi obbligatori prima di procedere.",
    fixMapping: "Applica mappatura e ricalcola",
    reviewCount: "Valide",
    invalidCount: "Con errori",
    duplicateCount: "Duplicati",
    firstRows: "Prime",
    rowsWord: "righe valide mostrate",
    rowLabel: "Riga file",
    columnLabel: "Colonna file",
    sourceField: "Campo atteso",
    moreErrors: "Altri errori non mostrati:",
    noPreviewRows: "Nessuna riga valida da mostrare.",
    importStarted: "Importazione accodata.",
    importCancelled: "Importazione in coda annullata.",
    previewCancelled: "Anteprima annullata.",
    rollbackDone: "Undo completato. Record eliminati dal manifest:",
    statusPreview: "Anteprima pronta",
    statusQueued: "In coda",
    statusProcessing: "In elaborazione",
    statusCompleted: "Completata",
    statusFailed: "Non riuscita",
    statusCancelled: "Annullata",
    statusRolledBack: "Annullata tramite undo",
    statusExpired: "Scaduta",
    queuedMessage: "Il job è in attesa di un worker.",
    processingMessage: "Il worker sta elaborando il file. L'API non espone una percentuale intermedia affidabile.",
    completedMessage: "Elaborazione terminata. Controlla i conteggi e scarica il report.",
    failedMessage: "Il job non è riuscito. Consulta il codice errore e il report, se disponibile.",
    unknownMessage: "Stato non disponibile. Aggiorna per rileggere il job.",
    attempts: "Tentativi",
    total: "Totali",
    invalidReasonRequired: "Campo obbligatorio",
    invalidReasonInput: "Valore non valido",
    invalidReasonAnimal: "Animale non trovato in questo account",
    invalidReasonDate: "Inserisci data e ora con il fuso orario.",
    fileColumnFallback: "Campo",
    fileUploadFailed: "Impossibile caricare il file.",
    tooLarge: "Il file supera il limite API di 5 MB.",
    startOver: "Nuova importazione"
  } : {
    stepsLabel: "Import steps",
    steps: ["File", "Sheet", "Mapping", "Review", "Confirm", "Status"],
    chooseData: "1. Choose data and file",
    chooseDataHint: "Select the Vivarqo module and upload the source file.",
    fileHint: "Supported formats: CSV and XLSX. Maximum size: 5 MB.",
    selectedFile: "Selected file",
    chooseSheet: "2. Select worksheet",
    chooseSheetHint: "The workbook contains multiple sheets. Choose the one to read.",
    sheetSelected: "Selected worksheet",
    continue: "Continue",
    back: "Back",
    mappingStep: "3. Verify column mapping",
    mappingHint: "Review each match: file column on the left, Vivarqo field on the right.",
    fileColumn: "File column",
    targetField: "Vivarqo field",
    mapped: "Automatically mapped",
    notMapped: "Not mapped",
    previewStep: "4. Review rows and errors",
    previewHint: "Rows with validation errors will not be imported. To fix them, edit the source file and upload it again.",
    noRowErrors: "No validation errors found.",
    noDuplicates: "No possible duplicates were detected.",
    duplicateTitle: "Possible duplicates",
    duplicateText: "Review the matches. The consent below allows these rows to be imported too; existing records are not updated.",
    duplicateConsent: "I reviewed the matches and explicitly allow these rows to be imported too.",
    duplicateOf: "Possible duplicate of row",
    noValidRows: "There are no valid rows to import. Fix the source file and generate a new preview.",
    confirmStep: "5. Summary and confirmation",
    confirmHint: "Review exactly what will be created and excluded before starting the job.",
    rowsToImport: "Rows to import",
    rowsExcluded: "Rows excluded due to errors",
    duplicatesIncluded: "Possible duplicates included",
    newRecords: "Expected new records",
    noUpdates: "Import creates new records; it does not update existing ones.",
    confirmSummary: "Vivarqo will send every valid row to the import job. Rows with errors will remain excluded automatically.",
    undoScope: "Undo scope",
    undoPending: "Before processing starts, you can cancel the preview or queued job.",
    undoCompleted: "After completion, undo deletes only IDs recorded in the import manifest. It is not a general restore: constraints and subsequent usage can prevent deletion; inventory rollback is rejected if the item has later movements or lots.",
    jobExpiry: "Job and report expiry",
    finalStep: "6. Import status",
    finalHint: "The job runs in the background. You can leave this page and return to check its result.",
    lastCheck: "Last checked in this browser",
    reportDownload: "Download JSON report",
    cancelPreview: "Cancel preview",
    cancelQueued: "Cancel queued job",
    rollbackImport: "Undo import",
    rollbackNotice: "Deletes only records created by this import and included in its manifest; it does not undo later changes.",
    downloadReportError: "The report is not available for this job.",
    mappingRequired: "Complete the required field mapping before continuing.",
    fixMapping: "Apply mapping and recalculate",
    reviewCount: "Valid",
    invalidCount: "With errors",
    duplicateCount: "Duplicates",
    firstRows: "First",
    rowsWord: "valid rows shown",
    rowLabel: "File row",
    columnLabel: "File column",
    sourceField: "Expected field",
    moreErrors: "More errors not shown:",
    noPreviewRows: "No valid rows to display.",
    importStarted: "Import queued.",
    importCancelled: "Queued import cancelled.",
    previewCancelled: "Preview cancelled.",
    rollbackDone: "Undo completed. Records deleted from manifest:",
    statusPreview: "Preview ready",
    statusQueued: "Queued",
    statusProcessing: "Processing",
    statusCompleted: "Completed",
    statusFailed: "Failed",
    statusCancelled: "Cancelled",
    statusRolledBack: "Undone",
    statusExpired: "Expired",
    queuedMessage: "The job is waiting for a worker.",
    processingMessage: "The worker is processing the file. The API does not expose a reliable intermediate percentage.",
    completedMessage: "Processing finished. Review the counts and download the report.",
    failedMessage: "The job failed. Check the error code and the report, if available.",
    unknownMessage: "Status unavailable. Refresh to load the job again.",
    attempts: "Attempts",
    total: "Total",
    invalidReasonRequired: "Required field",
    invalidReasonInput: "Invalid value",
    invalidReasonAnimal: "Animal not found in this account",
    invalidReasonDate: "Enter a date and time with a timezone offset.",
    fileColumnFallback: "Field",
    fileUploadFailed: "The file could not be uploaded.",
    tooLarge: "The file exceeds the API 5 MB limit.",
    startOver: "Start a new import"
  };

  const [entity, setEntity] = useState("animals");
  const [file, setFile] = useState<File | null>(null);
  const [jobId, setJobId] = useState("");
  const [jobStatus, setJobStatus] = useState("preview");
  const [preview, setPreview] = useState<Item | null>(null);
  const [allowDuplicates, setAllowDuplicates] = useState(false);
  const [selectedSheet, setSelectedSheet] = useState("");
  const [sheetDirty, setSheetDirty] = useState(false);
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [mappingDirty, setMappingDirty] = useState(false);
  const [activeStep, setActiveStep] = useState(1);
  const [maxStep, setMaxStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lastCheckedAt, setLastCheckedAt] = useState("");
  const jobResource = useResource<Item>(jobId ? "/imports/" + encodeURIComponent(jobId) + "?statusOnly=true" : null);
  const { toast, show } = useToast();

  const jobData = getString(jobResource.data, "importId") === jobId && jobId ? jobResource.data : null;
  const status = getString(jobData, "status", jobStatus);
  const expiresAt = activeStep === 6
    ? getString(jobData, "expiresAt", getString(preview, "expiresAt"))
    : getString(preview, "expiresAt");

  useEffect(() => {
    if (!jobId || !jobData) return;
    setJobStatus(getString(jobData, "status", "preview"));
    setLastCheckedAt(new Date().toISOString());
  }, [jobData, jobId]);

  useEffect(() => {
    if (activeStep !== 6 || ["completed", "failed", "cancelled", "rolled_back", "expired"].includes(status)) return;
    const timer = window.setInterval(jobResource.reload, 8_000);
    return () => window.clearInterval(timer);
  }, [activeStep, status, jobResource.reload]);

  const labels: Record<string, string> = locale === "it" ? {
    animals: "Animali", weights: "Pesate", sheds: "Mute", notes: "Note", feedings: "Alimentazioni",
    finance: "Registro economico", inventory: "Inventario", reproductionCycles: "Cicli riproduttivi",
    reproductiveEvents: "Eventi riproduttivi", clutches: "Covate", eggs: "Uova",
    incubationLogs: "Registri incubazione", offspringBatches: "Gruppi di nascita"
  } : {
    animals: "Animals", weights: "Weights", sheds: "Sheds", notes: "Notes", feedings: "Feedings",
    finance: "Financial entries", inventory: "Inventory", reproductionCycles: "Reproduction cycles",
    reproductiveEvents: "Reproductive events", clutches: "Clutches", eggs: "Eggs",
    incubationLogs: "Incubation logs", offspringBatches: "Offspring batches"
  };

  const fieldLabels: Record<string, string> = locale === "it" ? {
    name: "Nome", identifier: "Identificativo", species: "Specie", animalType: "Tipo cane/gatto", sex: "Sesso", morph: "Morph",
    geneticsNotes: "Note genetiche", birthDate: "Data di nascita", birthDateEstimated: "Nascita stimata",
    acquiredDate: "Data acquisizione", originDescription: "Provenienza", previousBreeder: "Allevatore precedente",
    locationLabel: "Posizione", status: "Stato", notes: "Note", animalId: "ID animale",
    animalIdentifier: "Identificativo animale", measuredAt: "Data pesata", weightG: "Peso animale",
    occurredAt: "Data evento", outcome: "Esito", category: "Categoria", body: "Testo",
    title: "Titolo", performedAt: "Data alimentazione", foodType: "Tipo alimento", foodSize: "Dimensione",
    foodWeightG: "Peso alimento", entryType: "Tipo movimento", occurredOn: "Data operazione",
    amountCents: "Importo in centesimi", amountEUR: "Importo in euro", currency: "Valuta",
    description: "Descrizione", unit: "Unità", quantityOnHand: "Giacenza", minimumQuantity: "Scorta minima",
    isActive: "Attivo", startedOn: "Data inizio", endedOn: "Data fine", parentAAnimalId: "ID genitore A",
    parentAAnimalIdentifier: "Identificativo genitore A", parentBAnimalId: "ID genitore B",
    parentBAnimalIdentifier: "Identificativo genitore B", cycleId: "ID ciclo", eventType: "Tipo evento",
    details: "Dettagli", temperatureC: "Temperatura °C", humidityPct: "Umidità %",
    laidOn: "Data deposizione", eggCount: "Numero uova", incubatorLabel: "Incubatrice",
    incubationStartedAt: "Inizio incubazione", clutchId: "ID covata", code: "Codice",
    recordedAt: "Data registrazione", bornOn: "Data nascita", count: "Numero piccoli",
    documentId: "ID documento", unitCostCents: "Costo unitario in centesimi", reference: "Riferimento"
  } : {
    name: "Name", identifier: "Identifier", species: "Species", animalType: "Dog/cat type", sex: "Sex", morph: "Morph",
    geneticsNotes: "Genetic notes", birthDate: "Birth date", birthDateEstimated: "Estimated birth date",
    acquiredDate: "Acquired date", originDescription: "Origin", previousBreeder: "Previous breeder",
    locationLabel: "Location", status: "Status", notes: "Notes", animalId: "Animal ID",
    animalIdentifier: "Animal identifier", measuredAt: "Weigh-in date", weightG: "Animal weight",
    occurredAt: "Event date", outcome: "Outcome", category: "Category", body: "Text",
    title: "Title", performedAt: "Feeding date", foodType: "Food type", foodSize: "Food size",
    foodWeightG: "Food weight", entryType: "Entry type", occurredOn: "Operation date",
    amountCents: "Amount in cents", amountEUR: "Amount in EUR", currency: "Currency",
    description: "Description", unit: "Unit", quantityOnHand: "Quantity on hand", minimumQuantity: "Minimum stock",
    isActive: "Active", startedOn: "Start date", endedOn: "End date", parentAAnimalId: "Parent A ID",
    parentAAnimalIdentifier: "Parent A identifier", parentBAnimalId: "Parent B ID",
    parentBAnimalIdentifier: "Parent B identifier", cycleId: "Cycle ID", eventType: "Event type",
    details: "Details", temperatureC: "Temperature °C", humidityPct: "Humidity %",
    laidOn: "Laying date", eggCount: "Egg count", incubatorLabel: "Incubator",
    incubationStartedAt: "Incubation start", clutchId: "Clutch ID", code: "Code",
    recordedAt: "Recorded at", bornOn: "Birth date", count: "Offspring count",
    documentId: "Document ID", unitCostCents: "Unit cost in cents", reference: "Reference"
  };

  function mapFromResponse(value: unknown): Record<string, string> {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter((entry): entry is [string, string] => typeof entry[1] === "string")
      .map(([field, header]) => [header, field]));
  }

  function mapAssignments(value: unknown): Record<string, string> {
    const result = mapFromResponse(
      value && typeof value === "object" ? (value as Record<string, unknown>).mappedHeaders : null,
    );
    for (const header of getArray<string>(value, "unmappedHeaders")) {
      if (!(header in result)) result[header] = "";
    }
    return result;
  }

  function fieldLabel(field: string) {
    return fieldLabels[field] || field.replace(/([a-z])([A-Z])/g, "$1 $2");
  }

  function resolveFileColumn(field: string) {
    const mappedHeader = Object.entries(assignments).find((entry) => entry[1] === field)?.[0];
    return mappedHeader || fieldLabel(field);
  }

  function localizeReason(reason: string) {
    const known: Record<string, string> = {
      Required: copy.invalidReasonRequired,
      "Invalid input": copy.invalidReasonInput,
      "Animal not found in this account": copy.invalidReasonAnimal,
      "Use a date and time including a timezone offset": copy.invalidReasonDate,
      "This identifier already exists in your account": locale === "it" ? "Questo identificativo è già presente nel tuo account" : reason,
      "Duplicate identifier in this file": locale === "it" ? "Identificativo duplicato nel file" : reason,
      "This identifier already exists in your account at confirmation time": locale === "it" ? "Questo identificativo è stato inserito nel frattempo" : reason
    };
    return known[reason] || reason;
  }

  async function uploadPreview(event?: FormEvent, nextStep?: number) {
    event?.preventDefault();
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError(copy.tooLarge);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const selectedMapping = Object.fromEntries(Object.entries(assignments)
        .filter(([, field]) => Boolean(field))
        .map(([header, field]) => [field, header]));
      const ignoredHeaders = Object.entries(assignments)
        .filter(([, field]) => !field)
        .map(([header]) => header);
      const params = new URLSearchParams({ entity });
      if (selectedSheet) params.set("sheet", selectedSheet);
      if (Object.keys(selectedMapping).length || ignoredHeaders.length) {
        params.set("mapping", JSON.stringify({ fields: selectedMapping, ignoredHeaders }));
      }
      const result = await api.upload<Item>("/imports?" + params.toString(), file);
      const nextId = getString(result, "importId");
      const nextSheets = getArray<string>(result, "sheets");
      const step = nextStep ?? (nextSheets.length > 1 ? 2 : 3);
      setPreview(result);
      setJobId(nextId);
      setJobStatus(getString(result, "status", "preview"));
      setSelectedSheet(getString(result, "selectedSheet"));
      setSheetDirty(false);
      setAssignments(mapAssignments(result));
      setMappingDirty(false);
      setAllowDuplicates(false);
      setActiveStep(step);
      setMaxStep((current) => Math.max(current, step));
      show(t("previewReady"));
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : copy.fileUploadFailed);
    } finally {
      setBusy(false);
    }
  }

  function selectFile(nextFile: File | null) {
    setFile(nextFile);
    setPreview(null);
    setJobId("");
    setJobStatus("preview");
    setSelectedSheet("");
    setSheetDirty(false);
    setAssignments({});
    setMappingDirty(false);
    setAllowDuplicates(false);
    setActiveStep(1);
    setMaxStep(1);
    setLastCheckedAt("");
    setError("");
  }

  function changeEntity(nextEntity: string) {
    setEntity(nextEntity);
    setPreview(null);
    setJobId("");
    setJobStatus("preview");
    setSelectedSheet("");
    setSheetDirty(false);
    setAssignments({});
    setMappingDirty(false);
    setAllowDuplicates(false);
    setActiveStep(1);
    setMaxStep(1);
    setLastCheckedAt("");
    setError("");
  }

  function changeAssignment(header: string, field: string) {
    setAssignments((current) => ({ ...current, [header]: field }));
    setMappingDirty(true);
  }

  function advanceTo(step: number) {
    setActiveStep(step);
    setMaxStep((current) => Math.max(current, step));
    setError("");
  }

  const headers = getArray<string>(preview, "headers");
  const sheets = getArray<string>(preview, "sheets");
  const availableFields = getArray<string>(preview, "availableFields");
  const requiredFields = getArray<string[]>(preview, "requiredFields");
  const missingFields = getArray<string[]>(preview, "missingFields");
  const unmappedHeaders = getArray<string>(preview, "unmappedHeaders");
  const errors = getArray<Item>(preview, "errors");
  const duplicates = getArray<Item>(preview, "possibleDuplicates");
  const previewRows = getArray<Item>(preview, "preview");
  const validRowCount = Number(preview?.validRows ?? 0);
  const invalidRowCount = Number(preview?.invalidRows ?? errors.length);
  const totalRowCount = Number(preview?.totalRows ?? validRowCount + invalidRowCount);
  const missingLabels = missingFields.map((group) => group.map(fieldLabel).join(" / "));
  const hasMultipleSheets = sheets.length > 1;
  const canConfirm = Boolean(jobId) && status === "preview" && !busy && !mappingDirty && !sheetDirty
    && missingFields.length === 0 && validRowCount > 0 && !(duplicates.length > 0 && !allowDuplicates);
  const stepLabels = copy.steps;
  const terminalStatuses = ["completed", "failed", "cancelled", "rolled_back", "expired"];
  const statusLabels: Record<string, string> = {
    preview: copy.statusPreview, queued: copy.statusQueued, processing: copy.statusProcessing,
    completed: copy.statusCompleted, failed: copy.statusFailed, cancelled: copy.statusCancelled,
    rolled_back: copy.statusRolledBack, expired: copy.statusExpired
  };
  const statusTone = status === "completed" ? "success"
    : status === "failed" ? "danger"
    : status === "cancelled" || status === "rolled_back" || status === "expired" ? "warning" : "info";
  const firstPreviewRecord = previewRows[0]
    ? ((previewRows[0].animal ?? previewRows[0].record ?? previewRows[0]) as Item)
    : {};
  const rawPreviewFields = entity === "animals" ? animalPreviewFields : Object.keys(firstPreviewRecord).slice(0, 7);
  const previewFields = rawPreviewFields.filter((field) => availableFields.includes(field));
  const previewIsTerminal = terminalStatuses.includes(status);

  async function confirmImport() {
    if (!canConfirm || !jobId) return;
    setBusy(true);
    setError("");
    try {
      await api.post("/imports/" + encodeURIComponent(jobId) + "/confirm",
        { allowPossibleDuplicates: allowDuplicates });
      setJobStatus("queued");
      advanceTo(6);
      jobResource.reload();
      show(copy.importStarted);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function undoImport() {
    if (!jobId) return;
    const wasPreview = status === "preview";
    const wasCompleted = status === "completed";
    const expiryText = expiresAt ? formatDateTime(expiresAt, locale) : "";
    const message = wasCompleted
      ? (locale === "it"
        ? "L'undo eliminerà soltanto i record creati da questa importazione e presenti nel manifest. Non è un ripristino generale; l'operazione può essere rifiutata se i dati sono stati usati o hanno relazioni non eliminabili. Scadenza del job: " + (expiryText || "non disponibile") + ". Continuare?"
        : "Undo deletes only records created by this import and listed in its manifest. It is not a general restore; the operation can be rejected if data has been used or has protected relations. Job expiry: " + (expiryText || "unavailable") + ". Continue?")
      : (locale === "it" ? "Annullare il job prima che inizi l'elaborazione? Se il worker lo ha già preso in carico, l'API rifiuterà la richiesta." : "Cancel the job before processing starts? If a worker has already claimed it, the API will reject the request.");
    if (!window.confirm(message)) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.post<Item>("/imports/" + encodeURIComponent(jobId) + "/undo", {});
      const nextStatus = getString(result, "status");
      setJobStatus(nextStatus || (wasCompleted ? "rolled_back" : "cancelled"));
      if (wasPreview && nextStatus === "cancelled") {
        setPreview(null);
        setJobId("");
        setSelectedSheet("");
        setAssignments({});
        setActiveStep(1);
        setMaxStep(1);
        show(copy.previewCancelled);
      } else {
        jobResource.reload();
        if (nextStatus === "rolled_back") {
          show(copy.rollbackDone + " " + Number(result.deletedCount ?? 0));
        } else {
          show(copy.importCancelled);
        }
      }
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function downloadReport() {
    if (!jobId) return;
    setBusy(true);
    setError("");
    try {
      const fullJob = await api.get<Item>("/imports/" + encodeURIComponent(jobId));
      if (!fullJob.report || typeof fullJob.report !== "object") throw new Error(copy.downloadReportError);
      const payload = JSON.stringify(fullJob, null, 2);
      const url = URL.createObjectURL(new Blob([payload], { type: "application/json;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "vivarqo-import-report-" + jobId + ".json";
      anchor.rel = "noopener";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : reason instanceof Error ? reason.message : copy.downloadReportError);
    } finally {
      setBusy(false);
    }
  }

  function previewRecord(row: Item): Item {
    return (row.animal ?? row.record ?? row) as Item;
  }

  function previewValue(value: unknown): string {
    if (value === null || value === undefined || value === "") return "—";
    if (typeof value === "boolean") return value ? (locale === "it" ? "Sì" : "Yes") : "No";
    if (typeof value === "object") return JSON.stringify(value);
    return String(value);
  }

  return <div className="page-stack import-wizard">
    <PageHeader eyebrow={t("navAdmin")} title={t("importTitle")} description={t("importGuidedDescription")} />
    <nav className="import-progress" aria-label={copy.stepsLabel}>
      <ol>
        {stepLabels.map((label, index) => {
          const number = index + 1;
          const done = number < activeStep;
          const current = number === activeStep;
          return <li key={label} className={current ? "is-current" : done ? "is-complete" : ""}>
            <button type="button" onClick={() => advanceTo(number)} disabled={number > maxStep || number >= activeStep}
              aria-current={current ? "step" : undefined} aria-label={label + ", " + number + " di 6"}>
              <span className="import-progress-number">{done ? <Icon name="checkCircle" size={16} /> : number}</span>
              <span className="import-progress-label">{label}</span>
            </button>
          </li>;
        })}
      </ol>
    </nav>

    {error && <Alert tone="danger">{error}</Alert>}

    {activeStep === 1 && <Panel className="import-step-panel">
      <PanelHeader title={copy.chooseData} description={copy.chooseDataHint} />
      {entity === "animals" && <div className="animal-import-intro">
        <div className="animal-import-icon"><Icon name="file" size={22} /></div>
        <div>
          <h3>{locale === "it" ? "Trasferisci le schede animali da Excel" : "Bring your animal records from Excel"}</h3>
          <p>{locale === "it" ? "Vivarqo riconosce le intestazioni più comuni e ti consente di verificare le righe prima di creare nuove schede." : "Vivarqo recognises common headers and lets you review rows before creating new profiles."}</p>
          <div className="animal-import-points">
            <span><Icon name="checkCircle" size={14} /> CSV / XLSX</span>
            <span><Icon name="table" size={14} /> {locale === "it" ? "Mappatura colonne" : "Column mapping"}</span>
            <span><Icon name="shield" size={14} /> {locale === "it" ? "Conferma esplicita" : "Explicit confirmation"}</span>
          </div>
        </div>
      </div>}
      <form className="form-stack" onSubmit={(event) => void uploadPreview(event)}>
        <div className="form-grid">
          <Field label={t("entityType")}>
            <Select value={entity} onChange={(event) => changeEntity(event.target.value)} disabled={busy}>
              {importEntities.map((value) => <option value={value} key={value}>{labels[value]}</option>)}
            </Select>
            <div className="row-actions">
              <Button type="button" variant="secondary" size="sm"
                onClick={() => void api.download("/imports/templates/" + encodeURIComponent(entity), "vivarqo-" + entity + "-template.csv")}>
                <Icon name="download" size={15} />{locale === "it" ? "Scarica modello CSV" : "Download CSV template"}
              </Button>
            </div>
          </Field>
          <Field label={t("chooseFile")} hint={copy.fileHint}>
            <Input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              required onChange={(event) => selectFile(event.target.files?.[0] ?? null)} disabled={busy} />
          </Field>
        </div>
        {file && <div className="import-selected-file"><Icon name="file" size={17} /><span><small>{copy.selectedFile}</small><strong>{file.name}</strong></span><span>{(file.size / 1024 / 1024).toFixed(2)} MB</span></div>}
        <div className="import-step-actions">
          <Button type="submit" disabled={!file || busy}>
            <Icon name="upload" />{busy ? t("loading") : t("preview")}
          </Button>
        </div>
      </form>
    </Panel>}

    {activeStep === 2 && preview && <Panel className="import-step-panel">
      <PanelHeader title={copy.chooseSheet} description={copy.chooseSheetHint} />
      <Field label={t("selectWorksheet")} hint={t("worksheetHint")}>
        <Select value={selectedSheet} onChange={(event) => {
          setSelectedSheet(event.target.value);
          setSheetDirty(event.target.value !== getString(preview, "selectedSheet"));
          setAssignments({});
          setMappingDirty(false);
        }} disabled={busy}>
          {sheets.map((sheet) => <option key={sheet} value={sheet}>{sheet}</option>)}
        </Select>
      </Field>
      <div className="import-sheet-details">
        <span><Icon name="file" size={17} />{file?.name || (locale === "it" ? "File caricato" : "Uploaded file")}</span>
        <span>{copy.sheetSelected}: <strong>{selectedSheet || "—"}</strong></span>
      </div>
    </Panel>}

    {activeStep === 3 && preview && <Panel className="import-step-panel">
      <PanelHeader title={copy.mappingStep} description={copy.mappingHint} />
      <div className="metric-grid import-metrics">
        <MiniMetric label={t("validRows")} value={validRowCount} />
        <MiniMetric label={t("invalidRows")} value={invalidRowCount} />
        <MiniMetric label={t("columns")} value={headers.length} />
      </div>
      {requiredFields.length > 0 && <p className="muted-note"><strong>{t("requiredFields")}:</strong> {requiredFields.map((group) => group.map(fieldLabel).join(" / ")).join(" · ")}</p>}
      {missingLabels.length > 0 && <Alert tone="danger">{copy.mappingRequired}: {missingLabels.join(" · ")}</Alert>}
      {unmappedHeaders.length > 0 && <Alert tone="warning">{t("unmappedColumns")}: {unmappedHeaders.join(" · ")}</Alert>}
      <div className="import-mapping-head"><span>{copy.fileColumn}</span><span aria-hidden="true">→</span><span>{copy.targetField}</span></div>
      <div className="import-mapping-list">
        {headers.map((header) => {
          const assigned = assignments[header] || "";
          const targetAlreadyUsed = (field: string) => Object.entries(assignments)
            .some(([otherHeader, otherField]) => otherHeader !== header && otherField === field);
          return <div className={"import-mapping-row " + (assigned ? "is-mapped" : "is-unmapped")} key={header}>
            <div className="import-mapping-source">
              <strong>{header}</strong>
              <small>{assigned ? copy.mapped : copy.notMapped}</small>
            </div>
            <span className="import-mapping-arrow" aria-hidden="true"><Icon name="arrow" size={16} /></span>
            <Field label={copy.targetField}>
              <Select value={assigned} onChange={(event) => changeAssignment(header, event.target.value)} disabled={busy}>
                <option value="">{t("ignoreColumn")}</option>
                {availableFields.map((field) => <option key={field} value={field} disabled={targetAlreadyUsed(field)}>
                  {fieldLabel(field)}{requiredFields.some((group) => group.includes(field)) ? " *" : ""}
                </option>)}
              </Select>
            </Field>
          </div>;
        })}
      </div>
      {mappingDirty && <Alert tone="warning">{t("mappingChangedHint")}</Alert>}
    </Panel>}

    {activeStep === 4 && preview && <Panel className="import-step-panel import-review-panel">
      <PanelHeader title={copy.previewStep} description={copy.previewHint} />
      <div className="metric-grid import-metrics">
        <MiniMetric label={t("validRows")} value={validRowCount} />
        <MiniMetric label={t("invalidRows")} value={invalidRowCount} />
        <MiniMetric label={t("duplicates")} value={duplicates.length} />
      </div>

      {errors.length > 0 ? <section className="import-errors" aria-labelledby="import-errors-title">
        <div className="subsection-heading">
          <h3 id="import-errors-title">{t("invalidRows")}</h3>
          <span>{errors.length}</span>
        </div>
        <div className="import-error-list">
          {errors.slice(0, 50).map((item, index) => {
            const field = getString(item, "column");
            const fileColumn = resolveFileColumn(field);
            return <article className="import-error-row" key={String(item.row ?? index) + "-" + field + "-" + index}>
              <Icon name="alert" size={18} />
              <div>
                <strong>{copy.rowLabel} {String(item.row ?? "—")} · {copy.columnLabel}: “{fileColumn}”</strong>
                <small>{copy.sourceField}: {fieldLabel(field)}</small>
                <p>{localizeReason(getString(item, "reason"))}</p>
              </div>
            </article>;
          })}
        </div>
        {errors.length > 50 && <p className="muted-note">{copy.moreErrors} {errors.length - 50}</p>}
      </section> : <Alert tone="success">{copy.noRowErrors}</Alert>}

      {duplicates.length > 0 ? <section className="import-duplicates">
        <div className="subsection-heading">
          <h3>{copy.duplicateTitle}</h3>
          <Badge tone="warning">{duplicates.length}</Badge>
        </div>
        <Alert tone="warning">{copy.duplicateText}</Alert>
        <div className="import-duplicate-list">
          {duplicates.slice(0, 30).map((duplicate, index) => {
            const matches = Array.isArray(duplicate.matches) ? duplicate.matches as Item[] : [];
            const detail = matches.map((match) => [getString(match, "name"), getString(match, "identifier"), getString(match, "species")].filter(Boolean).join(" · ")).filter(Boolean).join(" / ");
            const duplicateOf = getString(duplicate, "duplicateOf");
            const label = [getString(duplicate, "name"), getString(duplicate, "species")].filter(Boolean).join(" · ");
            return <div key={String(duplicate.row ?? index)}>
              <strong>{copy.rowLabel} {String(duplicate.row ?? "—")}{label ? ": " + label : ""}</strong>
              <small>{detail || (duplicateOf ? copy.duplicateOf + " " + duplicateOf : (locale === "it" ? "Corrispondenza da verificare" : "Match to review"))}</small>
            </div>;
          })}
        </div>
        {duplicates.length > 30 && <p className="muted-note">{locale === "it" ? "Altre corrispondenze non mostrate:" : "More matches not shown:"} {duplicates.length - 30}</p>}
        <label className="checkbox-field import-duplicate-consent">
          <input type="checkbox" checked={allowDuplicates} onChange={(event) => setAllowDuplicates(event.target.checked)} />
          <span>{copy.duplicateConsent}</span>
        </label>
      </section> : <Alert tone="success">{copy.noDuplicates}</Alert>}

      {previewRows.length > 0 ? <section className="import-preview">
        <div className="subsection-heading">
          <h3>{locale === "it" ? "Anteprima dei dati" : "Data preview"}</h3>
          <span>{copy.firstRows} {previewRows.length} {copy.rowsWord}</span>
        </div>
        <div className="import-preview-table-wrap" role="region" aria-label={locale === "it" ? "Anteprima tabellare: scorrimento orizzontale" : "Table preview: horizontal scrolling"} tabIndex={0}>
          <table className="import-preview-table">
            <thead><tr>
              <th scope="col">{copy.rowLabel}</th>
              {previewFields.map((field) => <th scope="col" key={field}>{fieldLabel(field)}</th>)}
            </tr></thead>
            <tbody>{previewRows.slice(0, 20).map((row, index) => {
              const record = previewRecord(row);
              return <tr key={String(row.rowNumber ?? index)}>
                <td>{String(row.rowNumber ?? index + 1)}</td>
                {previewFields.map((field) => <td key={field}>{previewValue(record[field])}</td>)}
              </tr>;
            })}</tbody>
          </table>
        </div>
        <p className="import-table-scroll-hint"><Icon name="arrow" size={14} />{locale === "it" ? "Su schermi stretti la tabella scorre in orizzontale; su mobile trovi anche la vista a schede." : "On narrow screens the table scrolls horizontally; a card view is also available on mobile."}</p>
        <div className="import-preview-cards">
          {previewRows.slice(0, 20).map((row, index) => {
            const record = previewRecord(row);
            return <article className="import-preview-card" key={String(row.rowNumber ?? index)}>
              <header><strong>{copy.rowLabel} {String(row.rowNumber ?? index + 1)}</strong><Badge tone="success">{locale === "it" ? "Valida" : "Valid"}</Badge></header>
              <dl>{previewFields.map((field) => <div key={field}>
                <dt>{fieldLabel(field)}</dt><dd>{previewValue(record[field])}</dd>
              </div>)}</dl>
            </article>;
          })}
        </div>
      </section> : <Alert tone="warning">{copy.noPreviewRows}</Alert>}
    </Panel>}

    {activeStep === 5 && preview && <Panel className="import-step-panel">
      <PanelHeader title={copy.confirmStep} description={copy.confirmHint} />
      <div className="import-confirm-grid">
        <div><span>{copy.total}</span><strong>{totalRowCount}</strong></div>
        <div><span>{copy.rowsToImport}</span><strong>{validRowCount}</strong></div>
        <div><span>{copy.rowsExcluded}</span><strong>{invalidRowCount}</strong></div>
        <div><span>{copy.duplicatesIncluded}</span><strong>{allowDuplicates ? duplicates.length : 0}</strong></div>
      </div>
      <Alert tone="info">{copy.confirmSummary} {copy.noUpdates}</Alert>
      <div className="import-final-summary">
        <div><Icon name="checkCircle" size={18} /><span>{copy.newRecords}</span><strong>{validRowCount}</strong></div>
        <p>{locale === "it"
          ? "Il job creerà i record corrispondenti alle righe valide nel modulo " + labels[entity] + ". Le righe non valide non verranno inviate al worker."
          : "The job will create records for valid rows in " + labels[entity] + ". Invalid rows will not be sent to the worker."}</p>
      </div>
      {duplicates.length > 0 && !allowDuplicates && <Alert tone="warning">{copy.duplicateConsent}</Alert>}
      {!validRowCount && <Alert tone="danger">{copy.noValidRows}</Alert>}
      <section className="import-undo-scope">
        <h3>{copy.undoScope}</h3>
        <p>{copy.undoPending}</p>
        <p>{copy.undoCompleted}</p>
        {expiresAt && <p><strong>{copy.jobExpiry}:</strong> {formatDateTime(expiresAt, locale)}</p>}
      </section>
      {status === "preview" && <div className="import-preview-cancel">
        <Button type="button" variant="ghost" size="sm" onClick={() => void undoImport()} disabled={busy}>
          <Icon name="undo-2" size={15} />{copy.cancelPreview}
        </Button>
      </div>}
    </Panel>}

    {activeStep === 6 && <Panel className="import-step-panel import-job-panel">
      <PanelHeader title={copy.finalStep} description={copy.finalHint} action={
        <Button variant="ghost" size="sm" onClick={jobResource.reload} disabled={jobResource.loading}>
          <Icon name="refresh" size={15} />{t("refresh")}
        </Button>
      } />
      {jobResource.loading && !jobData ? <LoadingState /> : jobResource.error && !jobData
        ? <Alert tone="danger">{jobResource.error.message}</Alert>
        : <>
          <div className="import-job-status-row">
            <Badge tone={statusTone}>{statusLabels[status] || status}</Badge>
            <span>{getString(jobData, "entityType") ? labels[getString(jobData, "entityType")] || getString(jobData, "entityType") : labels[entity]}</span>
            <small>{copy.lastCheck}: {formatDateTime(lastCheckedAt, locale)}</small>
          </div>
          <div className={"import-job-progress " + (status === "processing" || status === "queued" ? "is-running" : "")}
            role="progressbar" aria-label={copy.finalStep} aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={status === "completed" || status === "rolled_back" ? 100 : status === "failed" ? 0 : undefined}
            aria-valuetext={statusLabels[status] || status}>
            <span className={status === "completed" || status === "rolled_back" ? "is-complete" : status === "failed" ? "is-failed" : ""} />
          </div>
          <p className="import-job-message">
            {status === "queued" ? copy.queuedMessage
              : status === "processing" ? copy.processingMessage
              : status === "completed" ? copy.completedMessage
              : status === "failed" ? copy.failedMessage : copy.unknownMessage}
          </p>
          <div className="metric-grid import-metrics">
            <MiniMetric label={t("created")} value={Number(jobData?.createdCount ?? 0)} />
            <MiniMetric label={t("errors")} value={Number(jobData?.errorCount ?? 0)} />
            <MiniMetric label={t("skipped")} value={Number(jobData?.skippedCount ?? 0)} />
            <MiniMetric label={copy.attempts} value={Number(jobData?.attempts ?? 0)} />
          </div>
          {getString(jobData, "lastErrorCode") && <Alert tone="danger">{getString(jobData, "lastErrorCode")}</Alert>}
          {expiresAt && <p className="muted-note"><strong>{copy.jobExpiry}:</strong> {formatDateTime(expiresAt, locale)}</p>}
          <div className="import-job-actions">
            {["preview", "queued", "completed"].includes(status) && <Button variant="secondary" size="sm" onClick={() => void undoImport()} disabled={busy}>
              <Icon name="undo-2" size={15} />{status === "completed" ? copy.rollbackImport : status === "queued" ? copy.cancelQueued : copy.cancelPreview}
            </Button>}
            {previewIsTerminal && <Button variant="secondary" size="sm" onClick={() => void downloadReport()} disabled={busy}>
              <Icon name="download" size={15} />{busy ? t("loading") : copy.reportDownload}
            </Button>}
            <Button size="sm" onClick={() => {
              setPreview(null); setFile(null); setJobId(""); setJobStatus("preview");
              setSelectedSheet(""); setSheetDirty(false); setAssignments({}); setMappingDirty(false);
              setAllowDuplicates(false); setActiveStep(1); setMaxStep(1); setLastCheckedAt(""); setError("");
            }}>
              <Icon name="plus" size={15} />{copy.startOver}
            </Button>
          </div>
          <p className="muted-note">{copy.rollbackNotice}</p>
        </>}
    </Panel>}

    {activeStep === 2 && <div className="import-mobile-cta">
      <span>{validRowCount} {copy.reviewCount.toLowerCase()} · {invalidRowCount} {copy.invalidCount.toLowerCase()}</span>
      <div className="import-mobile-cta-actions">
        <Button type="button" variant="secondary" onClick={() => advanceTo(1)}>{copy.back}</Button>
        <Button type="button" onClick={() => sheetDirty ? void uploadPreview(undefined, 3) : advanceTo(3)} disabled={busy || !selectedSheet}>
          {busy ? t("loading") : copy.continue}
        </Button>
      </div>
    </div>}

    {activeStep === 3 && <div className="import-mobile-cta">
      <span>{validRowCount} {copy.reviewCount.toLowerCase()} · {invalidRowCount} {copy.invalidCount.toLowerCase()}</span>
      <div className="import-mobile-cta-actions">
        <Button type="button" variant="secondary" onClick={() => advanceTo(hasMultipleSheets ? 2 : 1)}>{copy.back}</Button>
        <Button type="button" onClick={() => mappingDirty ? void uploadPreview(undefined, 3) : advanceTo(4)}
          disabled={busy || missingFields.length > 0 || sheetDirty}>
          {busy ? t("loading") : mappingDirty ? copy.fixMapping : copy.continue}
        </Button>
      </div>
    </div>}

    {activeStep === 4 && <div className="import-mobile-cta">
      <span>{validRowCount} {copy.reviewCount.toLowerCase()} · {invalidRowCount} {copy.invalidCount.toLowerCase()} · {duplicates.length} {copy.duplicateCount.toLowerCase()}</span>
      <div className="import-mobile-cta-actions">
        <Button type="button" variant="secondary" onClick={() => advanceTo(3)}>{copy.back}</Button>
        <Button type="button" onClick={() => advanceTo(5)} disabled={!canConfirm}>
          {copy.continue}
        </Button>
      </div>
    </div>}

    {activeStep === 5 && <div className="import-mobile-cta">
      <span>{validRowCount} {copy.rowsToImport.toLowerCase()} · {invalidRowCount} {copy.rowsExcluded.toLowerCase()}</span>
      <div className="import-mobile-cta-actions">
        <Button type="button" variant="secondary" onClick={() => advanceTo(4)}>{copy.back}</Button>
        <Button type="button" onClick={() => void confirmImport()} disabled={!canConfirm}>
          <Icon name="checkCircle" size={16} />{busy ? t("loading") : t("confirmImport")}
        </Button>
      </div>
    </div>}

    {toast}
  </div>;
}

function ExportPage({ locale }: { locale: Locale }) {
  const t = (key: string) => translate(locale, key);
  const [includeDocuments, setIncludeDocuments] = useState(true);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreError, setRestoreError] = useState("");
  const [modules, setModules] = useState<string[]>(["animals", "feedings", "reproduction", "finance", "inventory"]);
  const [exportId, setExportId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const resource = useResource<{ export: Item; ready: boolean }>(exportId ? "/exports/" + encodeURIComponent(exportId) : null);
  const job = resource.data?.export;
  const status = getString(job, "status");
  const { toast, show } = useToast();

  useEffect(() => {
    if (status !== "pending" && status !== "processing") return;
    const timer = window.setInterval(resource.reload, 15_000);
    return () => window.clearInterval(timer);
  }, [status, resource.reload]);

  async function restoreBackup() {
    if (!restoreFile) return;
    const confirmed = window.confirm(locale === "it"
      ? "Il ripristino è consentito solo su un account senza dati gestionali. I dati gestionali verranno associati a questo account. Email, password, sessioni e abbonamento Stripe non vengono trasferiti. Il ripristino non può essere annullato. Continuare?"
      : "Restore is allowed only on an account with no existing business data. Backup business data will be assigned to this account. Email, password, sessions and Stripe subscription are not transferred. Restore cannot be undone. Continue?");
    if (!confirmed) return;
    setRestoreBusy(true);
    setRestoreError("");
    try {
      const result = await api.upload<{ restoredRecords: number }>("/exports/restore", restoreFile, { "Content-Type": "application/zip" });
      show(locale === "it" ? "Ripristino completato: " + result.restoredRecords + " record." : "Restore completed: " + result.restoredRecords + " records.");
      setRestoreFile(null);
    } catch (reason) {
      setRestoreError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally {
      setRestoreBusy(false);
    }
  }

  async function start() {
    setBusy(true);
    setError("");
    try {
      const result = await api.post<{ export: Item }>("/exports", { includeDocuments, modules });
      setExportId(getString(result.export, "id"));
      show(t("queued"));
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally {
      setBusy(false);
    }
  }

  return <div className="page-stack">
    <PageHeader eyebrow={t("navAdmin")} title={t("exportTitle")} description={locale === "it" ? "L'archivio viene preparato in background. Puoi continuare a usare Vivarqo." : "The archive is generated in the background, so you can keep using Vivarqo."} />
    <Panel>
      <div className="export-intro"><span className="export-symbol"><Icon name="download" size={25} /></span><div><h2>{t("exportTitle")}</h2><p>{locale === "it" ? "Richiedi una copia dei dati associati al tuo account." : "Request a copy of the data associated with your account."}</p></div></div>
      <fieldset className="form-stack" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend><strong>{locale === "it" ? "Sezioni da esportare" : "Data sections to export"}</strong></legend>
        {([
          ["animals", locale === "it" ? "Animali e schede" : "Animals and profiles"],
          ["feedings", locale === "it" ? "Alimentazioni e registri di cura" : "Feedings and care records"],
          ["reproduction", locale === "it" ? "Riproduzione, covate e piccoli" : "Reproduction, clutches and offspring"],
          ["finance", locale === "it" ? "Finanze" : "Finances"],
          ["inventory", locale === "it" ? "Inventario, fornitori e lotti" : "Inventory, suppliers and lots"],
        ] as const).map(([key, label]) => <label className="checkbox-field" key={key}>
          <input type="checkbox" checked={modules.includes(key)} onChange={(event) => setModules((current) => event.target.checked ? [...current, key] : current.filter((value) => value !== key))} />
          {label}
        </label>)}
      </fieldset>
      <label className="checkbox-field"><input type="checkbox" checked={includeDocuments} onChange={(event) => setIncludeDocuments(event.target.checked)} />{t("includeDocuments")}</label>
      <p className="muted-note">{locale === "it" ? "Selezionando tutte le sezioni ottieni un backup completo dei dati CSV. Per poter ripristinare anche documenti e immagini, lascia attiva l'opzione allegati." : "Select every section for a complete CSV data backup. Keep attachments enabled to restore documents and images too."}</p>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button onClick={() => void start()} disabled={busy || modules.length === 0}><Icon name="download" />{busy ? t("loading") : t("startExport")}</Button>
    </Panel>
    <Panel>
      <PanelHeader title={locale === "it" ? "Ripristina da backup ZIP" : "Restore from ZIP backup"} />
      <p className="muted-note">{locale === "it"
        ? "Carica un backup Vivarqo completo, con tutte le sezioni e gli allegati. Per sicurezza il ripristino è consentito solo su un account senza dati gestionali: non sovrascrive né unisce dati esistenti. Gli ID devono inoltre essere liberi: se i record originali sono ancora presenti in questo database, usa un database pulito o rimuovi prima quei record. Email, password, sessioni e abbonamento Stripe restano quelli dell’account di destinazione e non vengono ripristinati."
        : "Upload a complete Vivarqo backup with all sections and attachments. For safety, restore is allowed only on an account with no existing business data; it never overwrites or merges existing records. IDs must also be free: if the original records still exist in this database, use a clean database or remove those records first. The destination account keeps its own email, password, sessions and Stripe subscription; these are not restored."}</p>
      <Field label={locale === "it" ? "Archivio ZIP" : "ZIP archive"}>
        <Input type="file" accept=".zip,application/zip" onChange={(event) => { setRestoreFile(event.target.files?.[0] ?? null); setRestoreError(""); }} />
      </Field>
      {restoreError && <Alert tone="danger">{restoreError}</Alert>}
      <Button variant="secondary" onClick={() => void restoreBackup()} disabled={!restoreFile || restoreBusy}>
        <Icon name="database" />{restoreBusy ? t("loading") : (locale === "it" ? "Verifica e ripristina" : "Verify and restore")}
      </Button>
    </Panel>
    {exportId && <Panel>
      <PanelHeader title={t("exportTitle")} action={<Button variant="ghost" size="sm" onClick={resource.reload}><Icon name="refresh" />{t("refresh")}</Button>} />
      {resource.loading && !resource.data ? <LoadingState /> : resource.error ? <Alert tone="danger">{resource.error.message}</Alert> : <>
        <div className="status-row"><Badge tone={resource.data?.ready ? "success" : status === "failed" ? "danger" : "info"}>{resource.data?.ready ? t("exportReady") : t(status || "queued")}</Badge><small>{formatDateTime(getString(job, "createdAt"), locale)}</small></div>
        {status === "failed" && <Alert tone="danger">{getString(job, "lastErrorCode") || t("operationFailed")}</Alert>}
        {resource.data?.ready && <Button onClick={() => void api.download("/exports/" + exportId + "/download", "vivarqo-export-" + exportId + ".zip")}><Icon name="download" />{t("download")}</Button>}
      </>}
    </Panel>}
    {toast}
  </div>;
}

function MiniMetric({ label, value }: { label: string; value: number }) {
  return <div className="metric-card"><div><span className="metric-label">{label}</span><strong>{value}</strong></div></div>;
}
