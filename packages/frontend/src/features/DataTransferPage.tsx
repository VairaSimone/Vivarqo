import { useEffect, useState, type FormEvent } from "react";
import { applyCsvCorrections, parseCsvGrid, serializeCsvGrid, type CsvCellCorrection } from "./import-csv-corrections";
import { api, ApiError } from "../lib/api";
import { formatDateTime, getArray, getString } from "../lib/domain";
import type { Locale } from "../lib/domain";
import { translate } from "../lib/i18n";
import { useResource } from "../hooks/useResource";
import { Alert, Badge, Button, Field, Icon, Input, LoadingState, PageHeader, Panel, PanelHeader, Select, useToast } from "../components/ui";
import { requestConfirmation } from "../components/GlobalDialogHost";
import { createImportTemplateWorkbook } from "./import-template-workbook";
import { presentImportIssue } from "./import-issue-feedback";
import "./DataTransferPage.css";

type Item = Record<string, unknown>;

const importEntities = [
  "snakebee", "animals", "weights", "sheds", "notes", "feedings", "finance", "inventory",
  "reproductionCycles", "reproductiveEvents", "clutches", "eggs", "incubationLogs", "offspringBatches",
  "aquariums", "aquariumReadings", "aquariumParameterRanges", "aquariumCompatibilityRules", "aquariumWaterChanges",
  "aquariumFilterMaintenances", "aquariumProductDosages", "aquariumPopulations", "aquariumPopulationMovements",
  "aquariumQuarantines", "aquariumTreatments", "aquariumReproductions", "aquariumFeedingRecords", "aquariumPopulationIndividuals",
  "aquariumFryBatches", "aquariumFryObservations", "aquariumFryLosses", "aquariumFryIndividuals",
  "aviaries", "aviaryNotes", "aviaryMaintenance", "aviaryMovements", "aviaryBirds", "birdProfiles", "birdBreedingPairs",
  "companionCareRecords", "companionCareLogs", "companionPolicies", "companionReproductions",
  "companionLitters", "companionLitterPuppies", "companionPuppyWeights", "companionPuppyEvents",
  "healthRecords", "geneticGenes", "geneticLoci", "geneticAlleles", "animalGeneticTraits",
  "tasks", "reminderRules", "animalTags", "animalTagAssignments", "speciesTemplates",
  "customFieldDefinitions", "animalCustomFieldValues"
];

const animalPreviewFields = ["name", "identifier", "species", "sex", "morph", "birthDate", "locationLabel"];

export function DataTransferPage({ locale, mode, account }: { locale: Locale; mode: "import" | "export"; account?: ExportAccount }) {
  return mode === "import" ? <ImportPage locale={locale} /> : <ExportPage locale={locale} account={account} />;
}

function ImportPage({ locale }: { locale: Locale }) {
  const t = (key: string) => translate(locale, key);
  const copy = locale === "it" ? {
    stepsLabel: "Passaggi di importazione",
    steps: ["File", "Foglio", "Mappatura", "Controllo", "Conferma", "Esito"],
    chooseData: "1. Carica un file Excel o CSV",
    chooseDataHint: "Vivarqo riconosce automaticamente il foglio, il registro e le colonne. Controlla sempre l’anteprima prima di confermare.",
    fileHint: "Formati: CSV e XLSX. Massimo 25 MB per file. Ogni foglio viene importato come un registro, con anteprima e conferma separate.",
    snakeBeeFileHint: "Carica l'Excel completo esportato da SnakeBee (8 fogli). Non scegliere un singolo foglio: Vivarqo li leggerà tutti insieme.",
    dateFormatLabel: "Formato delle date testuali",
    dateFormatHint: "SnakeBee esporta le date come testo. Scegli il formato usato dal browser quando ha creato l'Excel.",
    dateFormatDmy: "Giorno / mese / anno (31/12/2026)",
    dateFormatMdy: "Mese / giorno / anno (12/31/2026)",
    snakeBeeSheetsTitle: "Gli otto fogli della migrazione",
    snakeBeeSheetsHint: "Vivarqo riconosce automaticamente i fogli e importa i dati collegati in un unico job.",
    snakeBeeMappingTitle: "Mappatura automatica SnakeBee → Vivarqo",
    snakeBeeMappingHint: "I campi compatibili vengono convertiti automaticamente. I dati senza un equivalente diretto sono indicati qui e conservati nelle note quando possibile.",
    unsupportedFieldsTitle: "Dati senza un campo Vivarqo equivalente",
    warningsTitle: "Avvisi da controllare",
    capacityTitle: "Limite animali del tuo piano",
    capacityExceeded: "Questa importazione supererebbe il limite del piano. Non verrà avviata: riduci il numero di nuovi animali o aumenta il limite del piano.",
    capacityAvailable: "La quota è sufficiente per importare i nuovi animali. Il backend la ricontrollerà al momento della conferma e durante l'elaborazione.",
    currentAnimals: "Animali già presenti",
    newAnimals: "Nuovi animali da creare",
    snakeBeeNewRecords: "Nuove schede animali da creare",
    animalLimit: "Limite del piano",
    sheetValid: "valide", sheetErrors: "con errori",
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
    previewHint: "Le righe con errori non saranno importate. Puoi correggere le celle CSV direttamente qui; per i file Excel resta disponibile la correzione nel foglio originale.",
    csvEditButton: "Correggi le righe CSV qui",
    csvEditTitle: "Correzione rapida del CSV",
    csvEditHint: "Modifica le celle indicate dagli errori. Vivarqo ricaricherà il CSV e genererà una nuova anteprima: nessun dato viene importato finché non confermi.",
    csvEditApply: "Applica correzioni e ricalcola",
    csvEditNoChanges: "Non hai modificato nessuna cella.",
    csvEditClose: "Chiudi editor",
    csvEditUnavailable: "Alcuni errori non sono associati a una colonna modificabile del CSV.",
    csvEditReadFailed: "Non è stato possibile leggere il CSV per correggerlo.",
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
    downloadTemplateError: "Non è stato possibile generare il modello Excel. Riprova.",
    templateTitle: "Non hai ancora un file da importare?",
    templateHint: "Scarica il modello Excel Vivarqo: contiene otto fogli con intestazioni già riconosciute. Compila solo quelli che ti servono; non ci sono righe demo.",
    templateButton: "Scarica modello Excel",
    templateInstructionsTitle: "Come compilare il modello",
    issueSuggestionTitle: "Come correggere",
    templateRules: [
      "Non rinominare i fogli o la prima riga delle colonne. Inserisci i dati dalla seconda riga e lascia vuoti i campi facoltativi. I fogli senza dati vengono ignorati.",
      "Le colonne sono già formattate come testo per evitare conversioni automatiche di Excel su date, numeri e identificativi. Non cambiare il formato delle celle: compila i valori nei formati indicati.",
      "Campi minimi: Animali (Nome, Specie, Categoria); Pesate (Identificativo animale, Data pesata, Peso); Mute (Identificativo animale, Data muta, Esito); Alimentazioni (Identificativo animale, Data alimentazione, Esito); Note (Identificativo animale, Data, Categoria, Testo).",
      "Finanze richiede Tipo, Data operazione, Importo EUR, Categoria e Descrizione. Inventario richiede Nome, Categoria, Unità e Giacenza. Cicli riproduttivi richiede Data inizio.",
      "Importa prima il foglio Animali. Poi importa i registri collegati: in Identificativo animale usa il codice già presente nella scheda Vivarqo; non il nome dell'animale.",
      "Date senza orario: AAAA-MM-GG. Date e orari di pesate, mute, alimentazioni e note: formato ISO 8601 con fuso orario, ad esempio 2026-12-30T14:30:00+01:00.",
      "Valori ammessi: Categoria animale rettili/pesci/uccelli/caniegatti; Tipo animale dog/cat; Sesso male/female/unknown; Stato animale active/sold/transferred/deceased/archived; Esito muta complete/partial/unknown; Esito alimentazione ate/refused/not_offered/unknown; Tipo finanza income/expense; Categoria inventario food/substrate/material/equipment/other; Stato ciclo planned/active/completed/cancelled."
    ],
    mappingRequired: "Completa la mappatura dei campi obbligatori prima di procedere.",
    fixMapping: "Applica mappatura e ricalcola",
    reviewCount: "Valide",
    invalidCount: "Con errori",
    validationIssues: "Problemi di validazione",
    duplicateCount: "Duplicati",
    firstRows: "Prime",
    rowsWord: "righe valide mostrate",
    rowLabel: "Riga file",
    columnLabel: "Colonna file",
    sourceField: "Campo Vivarqo",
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
    tooLarge: "Il file supera il limite di 25 MB.",
    scopeTitle: "Scegli il percorso di importazione adatto",
    scopeIntro: "Carica il tuo CSV/XLSX oppure scarica il modello Excel multi-foglio. Vivarqo riconosce registri e intestazioni e ti lascia correggere la mappatura. Per trasferire l’intero workspace, cronologie e allegati usa il ripristino backup ZIP.",
    scopeBadge: "CSV / XLSX",
    scopeAvailableTitle: "Registri importabili con CSV / XLSX",
    scopeAvailable: [
      { title: "Schede animali e registri generali", description: "Anagrafiche, pesate, mute, note, alimentazioni, finanze, inventario e registri riproduttivi generici." },
      { title: "Genetica e salute", description: "Catalogo genetico (geni, loci e alleli), caratteri genetici e genotipi degli animali, cartelle sanitarie di rettili e uccelli con visite, diagnosi, trattamenti e prossimi controlli." },
      { title: "Organizzazione e personalizzazione", description: "Attività, promemoria ricorrenti, tag e assegnazioni agli animali, modelli di specie, definizioni dei campi personalizzati e relativi valori." },
      { title: "Acquari", description: "Vasche, parametri e intervalli dell'acqua, cambi, manutenzioni filtri, dosaggi, compatibilità tra specie, popolazioni e relativi movimenti/individui, quarantene, trattamenti, riproduzioni, alimentazioni e registri individuali o di gruppo degli avannotti." },
      { title: "Voliere e registri ornitologici", description: "Voliere, note e manutenzioni, spostamenti, assegnazioni degli uccelli, profili con anello/CITES e coppie riproduttive." },
      { title: "Cani e gatti", description: "Registri clinici, alimentazioni/attività, polizze e documenti, accoppiamenti, gravidanze, cucciolate e registri individuali dei cuccioli." }
    ],
    scopeUnavailableTitle: "Non trasferibile con CSV / XLSX",
    scopeUnavailable: [
      { title: "Allegati e migrazione completa", description: "Fotografie, documenti binari e intero workspace con relazioni e cronologie: per questi dati usa il backup ZIP Vivarqo." }
    ],
    scopeRulesTitle: "Vincoli da conoscere prima di iniziare",
    scopeRules: [
      "Sono accettati CSV e XLSX fino a 25 MB e 10.000 righe per foglio. Per SnakeBee è disponibile una migrazione dedicata che legge insieme tutti gli otto fogli.",
      "L'importazione crea nuovi record e non aggiorna quelli esistenti. Usa il backup ZIP dello stesso account per unire un'esportazione Vivarqo completa.",
      "Le relazioni devono riferirsi a record già presenti nello stesso account. Crea prima animali, acquari e voliere; importa poi registri e movimenti collegati. Per i movimenti delle popolazioni, importa prima le giacenze iniziali e poi i movimenti in ordine cronologico: ogni movimento aggiorna le quantità nelle vasche. Per le cucciolate e i registri dei piccoli importa prima accoppiamenti e cucciolate.",
      "Gli identificativi e i nomi di acquari/voliere possono essere usati per collegare i record. Se un nome non è univoco, usa l'ID. Le intestazioni non riconosciute possono essere associate manualmente ai campi Vivarqo. Valori specifici e relazioni restano soggetti alla validazione del registro.",
      "Per i nuovi registri importa nell'ordine: geni → loci → alleli → caratteri genetici; tag → assegnazioni tag; modelli di specie → definizioni dei campi → valori dei campi. Le cartelle sanitarie, le attività e i promemoria richiedono prima la scheda dell'animale. Gli animali collegati possono essere identificati con ID Vivarqo o identificativo univoco."
    ],
    startOver: "Nuova importazione"
  } : {
    stepsLabel: "Import steps",
    steps: ["File", "Sheet", "Mapping", "Review", "Confirm", "Status"],
    chooseData: "1. Upload an Excel or CSV file",
    chooseDataHint: "Vivarqo automatically detects the worksheet, register and columns. Review the preview before confirming.",
    fileHint: "CSV and XLSX; maximum 25 MB per file. Each worksheet is imported as a separate register with its own preview and confirmation.",
    snakeBeeFileHint: "Upload the complete SnakeBee XLSX export (8 worksheets). Do not select a single worksheet: Vivarqo reads all of them together.",
    dateFormatLabel: "Text date format",
    dateFormatHint: "SnakeBee exports dates as text. Choose the date format used by the browser that generated the workbook.",
    dateFormatDmy: "Day / month / year (31/12/2026)",
    dateFormatMdy: "Month / day / year (12/31/2026)",
    snakeBeeSheetsTitle: "The eight migration worksheets",
    snakeBeeSheetsHint: "Vivarqo detects every worksheet and imports linked data in one job.",
    snakeBeeMappingTitle: "Automatic SnakeBee → Vivarqo mapping",
    snakeBeeMappingHint: "Compatible fields are converted automatically. Fields without a direct equivalent are listed here and preserved in notes where possible.",
    unsupportedFieldsTitle: "Data without an equivalent Vivarqo field",
    warningsTitle: "Warnings to review",
    capacityTitle: "Your plan's animal limit",
    capacityExceeded: "This import would exceed your plan's animal limit. It will not start: reduce the number of new animals or increase the plan limit.",
    capacityAvailable: "Your current quota can accommodate these new animals. The backend checks it again at confirmation and during processing.",
    currentAnimals: "Animals already in your account",
    newAnimals: "New animals to create",
    snakeBeeNewRecords: "New animal profiles to create",
    animalLimit: "Plan limit",
    sheetValid: "valid", sheetErrors: "with errors",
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
    previewHint: "Rows with validation errors will not be imported. You can correct CSV cells here; for Excel files, edit the original worksheet and upload it again.",
    csvEditButton: "Correct CSV rows here",
    csvEditTitle: "Quick CSV corrections",
    csvEditHint: "Edit the cells identified by validation errors. Vivarqo will upload the CSV again and generate a fresh preview; nothing is imported until you confirm.",
    csvEditApply: "Apply corrections and recalculate",
    csvEditNoChanges: "No cell changes were made.",
    csvEditClose: "Close editor",
    csvEditUnavailable: "Some errors are not linked to an editable CSV column.",
    csvEditReadFailed: "The CSV could not be read for correction.",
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
    downloadTemplateError: "The Excel template could not be generated. Please try again.",
    templateTitle: "Do you need a starter file?",
    templateHint: "Download the Vivarqo Excel template: it contains eight worksheets with recognised headers. Fill in only the worksheets you need; there are no demo rows.",
    templateButton: "Download Excel template",
    templateInstructionsTitle: "How to fill in the template",
    issueSuggestionTitle: "How to fix",
    templateRules: [
      "Do not rename worksheets or the first header row. Enter data from row 2 and leave optional fields blank. Empty worksheets are ignored.",
      "Columns are preformatted as text to prevent Excel from automatically converting dates, numbers and identifiers. Keep the cell format unchanged and enter values using the formats below.",
      "Minimum fields: Animals (Name, Species, Category); Weights (Animal identifier, Weigh-in date, Weight); Sheds (Animal identifier, Shed date, Outcome); Feedings (Animal identifier, Feeding date, Outcome); Notes (Animal identifier, Date, Category, Text).",
      "Finance requires Type, Operation date, Amount EUR, Category and Description. Inventory requires Name, Category, Unit and Quantity on hand. Reproduction cycles require Start date.",
      "Import Animals first. Then import linked registers: use the identifier already stored in the Vivarqo animal profile; do not use the animal's display name.",
      "Date-only fields: YYYY-MM-DD. Dates with times in weights, sheds, feedings and notes: ISO 8601 with timezone offset, for example 2026-12-30T14:30:00+01:00.",
      "Allowed values: Animal category reptiles/fish/birds/dogs_cats; Animal type dog/cat; Sex male/female/unknown; Animal status active/sold/transferred/deceased/archived; Shed outcome complete/partial/unknown; Feeding outcome ate/refused/not_offered/unknown; Finance type income/expense; Inventory category food/substrate/material/equipment/other; Cycle status planned/active/completed/cancelled."
    ],
    mappingRequired: "Complete the required field mapping before continuing.",
    fixMapping: "Apply mapping and recalculate",
    reviewCount: "Valid",
    invalidCount: "With errors",
    validationIssues: "Validation issues",
    duplicateCount: "Duplicates",
    firstRows: "First",
    rowsWord: "valid rows shown",
    rowLabel: "File row",
    columnLabel: "File column",
    sourceField: "Vivarqo field",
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
    tooLarge: "The file exceeds the 25 MB limit.",
    scopeTitle: "Choose the right import method",
    scopeIntro: "Upload your CSV/XLSX or download the multi-worksheet Excel template. Vivarqo identifies registers and headers and lets you correct the mapping. To transfer the full workspace, histories and attachments, use the ZIP backup restore.",
    scopeBadge: "CSV / XLSX",
    scopeAvailableTitle: "Registers importable with CSV / XLSX",
    scopeAvailable: [
      { title: "Animal profiles and general registers", description: "Animal profiles, weights, sheds, notes, feedings, finance, inventory and general reproduction registers." },
      { title: "Genetics and health", description: "Genetic catalogue (genes, loci and alleles), animal genetic traits and genotypes, reptile and bird health records including visits, diagnoses, treatments and next checks." },
      { title: "Organisation and customisation", description: "Tasks, recurring reminders, animal tags and assignments, species templates, custom-field definitions and their values." },
      { title: "Aquariums", description: "Tanks, water parameters and ranges, water changes, filter maintenance, product dosing, species compatibility, populations and movements/individuals, quarantine, treatments, reproduction, feeding and individual or batch fry records." },
      { title: "Aviaries and bird registers", description: "Aviaries, notes and maintenance, movements, bird assignments, ring/CITES profiles and breeding pairs." },
      { title: "Dogs and cats", description: "Clinical records, feeding/activity logs, policies and documents, matings, pregnancies, litters and individual puppy records." }
    ],
    scopeUnavailableTitle: "Not transferable through CSV / XLSX",
    scopeUnavailable: [
      { title: "Attachments and full-workspace migration", description: "Photos, binary documents and the complete workspace with its relationships and histories require a Vivarqo ZIP backup." }
    ],
    scopeRulesTitle: "Important constraints",
    scopeRules: [
      "CSV and XLSX files up to 25 MB and 10,000 rows per worksheet are accepted. SnakeBee has a dedicated migration that reads all eight worksheets together.",
      "Imports create new records and do not update existing ones. Use a ZIP backup from the same account to merge a complete Vivarqo export.",
      "Relationships must point to records already in the same account. Create animals, aquariums and aviaries first, then import linked registers and movements. For population movements, import opening balances first and then movements in chronological order; each movement updates aquarium counts. For litters and puppy records, import matings and litters first.",
      "Aquarium and aviary names or IDs can link records. Use IDs when names are not unique. Unrecognised headers can be mapped manually to Vivarqo fields. Specific values and relationships are still validated by the selected register.",
      "Import new dependent registers in this order: genes → loci → alleles → animal genetic traits; tags → tag assignments; species templates → custom-field definitions → field values. Health records, tasks and reminders require the animal profile first. Linked animals can be identified by Vivarqo ID or unique identifier."
    ],
    startOver: "Start a new import"
  };

  const [entity, setEntity] = useState("auto");
  const [dateFormat, setDateFormat] = useState<"DMY" | "MDY">("DMY");
  const [file, setFile] = useState<File | null>(null);
  const [fileInputVersion, setFileInputVersion] = useState(0);
  const [jobId, setJobId] = useState("");
  const [jobStatus, setJobStatus] = useState("preview");
  const [preview, setPreview] = useState<Item | null>(null);
  const [analysis, setAnalysis] = useState<Item | null>(null);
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
  const [csvEditorOpen, setCsvEditorOpen] = useState(false);
  const [csvEditorRows, setCsvEditorRows] = useState<string[][]>([]);
  const [csvCorrectionDrafts, setCsvCorrectionDrafts] = useState<Record<string, string>>({});
  const [csvEditorBusy, setCsvEditorBusy] = useState(false);
  const [csvEditorError, setCsvEditorError] = useState("");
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
    snakebee: "Migrazione SnakeBee", animals: "Animali", weights: "Pesate", sheds: "Mute", notes: "Note", feedings: "Alimentazioni",
    finance: "Registro economico", inventory: "Inventario", reproductionCycles: "Cicli riproduttivi",
    reproductiveEvents: "Eventi riproduttivi", clutches: "Covate", eggs: "Uova",
    incubationLogs: "Registri incubazione", offspringBatches: "Gruppi di nascita",
    aquariums: "Acquari", aquariumReadings: "Parametri acqua", aquariumParameterRanges: "Intervalli parametri", aquariumCompatibilityRules: "Compatibilità specie",
    aquariumWaterChanges: "Cambi acqua", aquariumFilterMaintenances: "Manutenzione filtri",
    aquariumProductDosages: "Dosaggi prodotti", aquariumPopulations: "Popolazioni acquario",
    aquariumPopulationMovements: "Movimenti popolazioni", aquariumPopulationIndividuals: "Pesci censiti singolarmente", aquariumQuarantines: "Quarantene acquario",
    aquariumTreatments: "Trattamenti acquario", aquariumReproductions: "Riproduzioni acquario",
    aquariumFeedingRecords: "Alimentazioni acquario", aquariumFryBatches: "Gruppi avannotti",
    aquariumFryObservations: "Osservazioni avannotti", aquariumFryLosses: "Perdite avannotti", aquariumFryIndividuals: "Avannotti censiti singolarmente",
    aviaries: "Voliere", aviaryNotes: "Note voliera", aviaryMaintenance: "Manutenzioni voliera",
    aviaryMovements: "Spostamenti voliera", aviaryBirds: "Assegnazioni uccelli",
    birdProfiles: "Profili ornitologici", birdBreedingPairs: "Coppie riproduttive",
    companionCareRecords: "Registro clinico", companionCareLogs: "Diario attività e alimentazione",
    companionPolicies: "Polizze e documenti", companionReproductions: "Accoppiamenti e gravidanze",
    companionLitters: "Cucciolate", companionLitterPuppies: "Singoli cuccioli",
    companionPuppyWeights: "Pesate cuccioli", companionPuppyEvents: "Eventi cuccioli",
    healthRecords: "Cartelle sanitarie", geneticGenes: "Catalogo genetico · geni",
    geneticLoci: "Catalogo genetico · loci", geneticAlleles: "Catalogo genetico · alleli",
    animalGeneticTraits: "Caratteri genetici degli animali", tasks: "Attività",
    reminderRules: "Promemoria ricorrenti", animalTags: "Tag animali",
    animalTagAssignments: "Associazione tag agli animali", speciesTemplates: "Modelli di specie",
    customFieldDefinitions: "Definizioni campi personalizzati", animalCustomFieldValues: "Valori campi personalizzati"
  } : {
    snakebee: "SnakeBee migration", animals: "Animals", weights: "Weights", sheds: "Sheds", notes: "Notes", feedings: "Feedings",
    finance: "Financial entries", inventory: "Inventory", reproductionCycles: "Reproduction cycles",
    reproductiveEvents: "Reproductive events", clutches: "Clutches", eggs: "Eggs",
    incubationLogs: "Incubation logs", offspringBatches: "Offspring batches",
    aquariums: "Aquariums", aquariumReadings: "Water readings", aquariumParameterRanges: "Parameter ranges", aquariumCompatibilityRules: "Species compatibility",
    aquariumWaterChanges: "Water changes", aquariumFilterMaintenances: "Filter maintenance",
    aquariumProductDosages: "Product dosing", aquariumPopulations: "Aquarium populations",
    aquariumPopulationMovements: "Population movements", aquariumPopulationIndividuals: "Individually registered fish", aquariumQuarantines: "Aquarium quarantine",
    aquariumTreatments: "Aquarium treatments", aquariumReproductions: "Aquarium reproduction",
    aquariumFeedingRecords: "Aquarium feedings", aquariumFryBatches: "Fry batches",
    aquariumFryObservations: "Fry observations", aquariumFryLosses: "Fry losses", aquariumFryIndividuals: "Individually registered fry",
    aviaries: "Aviaries", aviaryNotes: "Aviary notes", aviaryMaintenance: "Aviary maintenance",
    aviaryMovements: "Aviary movements", aviaryBirds: "Aviary bird assignments",
    birdProfiles: "Bird profiles", birdBreedingPairs: "Breeding pairs",
    companionCareRecords: "Clinical records", companionCareLogs: "Activity and feeding log",
    companionPolicies: "Policies and documents", companionReproductions: "Matings and pregnancies",
    companionLitters: "Litters", companionLitterPuppies: "Individual puppies",
    companionPuppyWeights: "Puppy weights", companionPuppyEvents: "Puppy events",
    healthRecords: "Health records", geneticGenes: "Genetic catalogue · genes",
    geneticLoci: "Genetic catalogue · loci", geneticAlleles: "Genetic catalogue · alleles",
    animalGeneticTraits: "Animal genetic traits", tasks: "Tasks",
    reminderRules: "Recurring reminders", animalTags: "Animal tags",
    animalTagAssignments: "Animal tag assignments", speciesTemplates: "Species templates",
    customFieldDefinitions: "Custom-field definitions", animalCustomFieldValues: "Custom-field values"
  };

  const fieldLabels: Record<string, string> = locale === "it" ? {
    name: "Nome", identifier: "Identificativo", species: "Specie", animalType: "Tipo cane/gatto", sex: "Sesso", morph: "Morph",
    geneticsNotes: "Note genetiche", birthDate: "Data di nascita", birthDateEstimated: "Nascita stimata",
    acquiredDate: "Data acquisizione", originDescription: "Provenienza", previousBreeder: "Allevatore precedente",
    locationLabel: "Posizione", status: "Stato", notes: "Note", animalId: "ID animale",
    animalIdentifier: "Identificativo animale", measuredAt: "Data pesata", weightG: "Peso animale",
    occurredAt: "Data evento", dueAt: "Scadenza", outcome: "Esito", category: "Categoria", body: "Testo",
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
    documentId: "ID documento", unitCostCents: "Costo unitario in centesimi", reference: "Riferimento",
    aquariumId: "ID acquario", aquariumName: "Nome acquario", waterType: "Tipo acqua", volumeLiters: "Volume in litri",
    setupDate: "Data allestimento", location: "Ubicazione", ph: "pH", ghDkh: "GH (dKH)", khDkh: "KH (dKH)",
    ammoniaMgL: "Ammoniaca (mg/l)", nitriteMgL: "Nitriti (mg/l)", nitrateMgL: "Nitrati (mg/l)",
    salinityPpt: "Salinità (ppt)", tdsPpm: "TDS (ppm)", parameter: "Parametro", speciesAKey: "Specie A", speciesBKey: "Specie B", compatibility: "Compatibilità", minValue: "Valore minimo",
    maxValue: "Valore massimo", percentage: "Percentuale", waterSource: "Fonte acqua", conditioner: "Biocondizionatore",
    filterName: "Nome filtro", action: "Azione", material: "Materiale", materialChanged: "Materiale sostituito",
    nextDueAt: "Prossima scadenza", productName: "Nome prodotto", productType: "Tipo prodotto", doseAmount: "Quantità dose",
    doseUnit: "Unità dose", targetVolumeL: "Volume trattato (l)", reason: "Motivo", speciesKey: "Specie",
    commonName: "Nome comune", scientificName: "Nome scientifico", quantity: "Quantità", movementType: "Tipo movimento",
    startedAt: "Data inizio", source: "Provenienza", observations: "Osservazioni", treatmentType: "Tipo trattamento",
    activeIngredient: "Principio attivo", targetSpecies: "Specie trattata", instructions: "Istruzioni", spawnedAt: "Data deposizione",
    hatchedAt: "Data schiusa", eggsCount: "Numero uova", hatchedCount: "Uova schiuse", survivingCount: "Sopravvissuti",
    initialCount: "Numero iniziale", currentCount: "Numero attuale", lostCount: "Numero perso", convertedCount: "Convertiti",
    populationId: "ID popolazione", reproductionId: "ID riproduzione", fryBatchId: "ID gruppo avannotti", geneId: "ID gene", speciesId: "ID specie catalogo",
    averageLengthMm: "Lunghezza media (mm)", averageWeightG: "Peso medio (g)", lostAt: "Data perdita",
    environment: "Ambiente", capacity: "Capienza", aviaryId: "ID voliera", aviaryName: "Nome voliera",
    fromAquariumId: "ID acquario origine", fromAquariumName: "Acquario origine", toAquariumId: "ID acquario destinazione",
    toAquariumName: "Acquario destinazione", fromAviaryId: "ID voliera origine", fromAviaryName: "Voliera origine",
    toAviaryId: "ID voliera destinazione", toAviaryName: "Voliera destinazione", ringType: "Tipo anello",
    ringNumber: "Numero anello", ringYear: "Anno anello", citesNumber: "Numero CITES", citesAnnex: "Allegato CITES",
    citesAuthority: "Autorità CITES", citesIssuedAt: "Data rilascio CITES", citesExpiresAt: "Scadenza CITES",
    femaleAnimalId: "ID femmina", femaleAnimalIdentifier: "Identificativo femmina", maleAnimalId: "ID maschio",
    maleAnimalIdentifier: "Identificativo maschio", pairedAt: "Data accoppiamento", separatedAt: "Data separazione",
    kind: "Tipo", clinic: "Clinica", treatmentStartAt: "Inizio terapia", treatmentEndAt: "Fine terapia",
    isOngoing: "In corso", dosage: "Dosaggio", frequency: "Frequenza", quantityUnit: "Unità quantità",
    durationMinutes: "Durata (minuti)", distanceKm: "Distanza (km)", mood: "Umore/comportamento", startsAt: "Inizio validità",
    expiresAt: "Data scadenza", reminderDays: "Giorni promemoria", matedAt: "Data monta",
    pregnancyConfirmedAt: "Gravidanza confermata il", expectedDueAt: "Data parto prevista", deliveredAt: "Data parto",
    totalBorn: "Totale nati", liveBorn: "Nati vivi", stillborn: "Nati morti", bornAt: "Data nascita cucciolata",
    litterId: "ID cucciolata", ordinal: "Numero progressivo", coat: "Mantello", stage: "Fase",
    birthWeightG: "Peso alla nascita (g)", puppyId: "ID cucciolo",
    recordType: "Tipo registrazione", symptoms: "Sintomi", diagnosis: "Diagnosi",
    suspectedCondition: "Condizione sospetta", veterinarian: "Veterinario", medication: "Farmaco",
    geneSpecies: "Specie del gene", geneSymbol: "Simbolo gene", symbol: "Simbolo",
    locusId: "ID locus", locusSymbol: "Simbolo locus", inheritanceMode: "Modalità ereditarietà",
    phenotypeRules: "Regole fenotipo", traitName: "Nome carattere", traitValue: "Valore carattere",
    sourceAnimalId: "ID animale origine", sourceAnimalIdentifier: "Identificativo animale origine",
    genotype: "Genotipo", theoreticalGenotype: "Genotipo teorico", observedPhenotype: "Fenotipo osservato",
    confirmedGenotype: "Genotipo confermato", certainty: "Attendibilità", confidenceNote: "Nota attendibilità",
    intervalDays: "Intervallo in giorni", isEnabled: "Attivo", isReference: "Allele di riferimento", tagId: "ID tag", tagName: "Nome tag",
    color: "Colore", speciesTemplateId: "ID modello specie", speciesTemplateName: "Nome modello specie",
    speciesTemplateSpecies: "Specie modello", defaults: "Valori predefiniti", fieldId: "ID campo",
    fieldCategory: "Categoria campo", fieldKey: "Chiave campo", fieldType: "Tipo campo",
    options: "Opzioni", isSearchable: "Ricercabile", isRequired: "Obbligatorio",
    sortOrder: "Ordine", value: "Valore", completedAt: "Completato il"
  } : {
    name: "Name", identifier: "Identifier", species: "Species", animalType: "Dog/cat type", sex: "Sex", morph: "Morph",
    geneticsNotes: "Genetic notes", birthDate: "Birth date", birthDateEstimated: "Estimated birth date",
    acquiredDate: "Acquired date", originDescription: "Origin", previousBreeder: "Previous breeder",
    locationLabel: "Location", status: "Status", notes: "Notes", animalId: "Animal ID",
    animalIdentifier: "Animal identifier", measuredAt: "Weigh-in date", weightG: "Animal weight",
    occurredAt: "Event date", dueAt: "Due date", outcome: "Outcome", category: "Category", body: "Text",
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
    documentId: "Document ID", unitCostCents: "Unit cost in cents", reference: "Reference",
    aquariumId: "Aquarium ID", aquariumName: "Aquarium name", waterType: "Water type", volumeLiters: "Volume (litres)",
    setupDate: "Setup date", location: "Location", ph: "pH", ghDkh: "GH (dKH)", khDkh: "KH (dKH)",
    ammoniaMgL: "Ammonia (mg/L)", nitriteMgL: "Nitrite (mg/L)", nitrateMgL: "Nitrate (mg/L)",
    salinityPpt: "Salinity (ppt)", tdsPpm: "TDS (ppm)", parameter: "Parameter", speciesAKey: "Species A", speciesBKey: "Species B", compatibility: "Compatibility", minValue: "Minimum value",
    maxValue: "Maximum value", percentage: "Percentage", waterSource: "Water source", conditioner: "Water conditioner",
    filterName: "Filter name", action: "Action", material: "Material", materialChanged: "Material changed",
    nextDueAt: "Next due date", productName: "Product name", productType: "Product type", doseAmount: "Dose amount",
    doseUnit: "Dose unit", targetVolumeL: "Treated volume (L)", reason: "Reason", speciesKey: "Species",
    commonName: "Common name", scientificName: "Scientific name", quantity: "Quantity", movementType: "Movement type",
    startedAt: "Start date", source: "Source", observations: "Observations", treatmentType: "Treatment type",
    activeIngredient: "Active ingredient", targetSpecies: "Target species", instructions: "Instructions", spawnedAt: "Spawning date",
    hatchedAt: "Hatching date", eggsCount: "Egg count", hatchedCount: "Hatched", survivingCount: "Survivors",
    initialCount: "Initial count", currentCount: "Current count", lostCount: "Lost count", convertedCount: "Converted count",
    populationId: "Population ID", reproductionId: "Reproduction ID", fryBatchId: "Fry batch ID", geneId: "Gene ID", speciesId: "Species catalogue ID",
    averageLengthMm: "Average length (mm)", averageWeightG: "Average weight (g)", lostAt: "Loss date",
    environment: "Environment", capacity: "Capacity", aviaryId: "Aviary ID", aviaryName: "Aviary name",
    fromAquariumId: "Source aquarium ID", fromAquariumName: "Source aquarium", toAquariumId: "Destination aquarium ID",
    toAquariumName: "Destination aquarium", fromAviaryId: "Source aviary ID", fromAviaryName: "Source aviary",
    toAviaryId: "Destination aviary ID", toAviaryName: "Destination aviary", ringType: "Ring type",
    ringNumber: "Ring number", ringYear: "Ring year", citesNumber: "CITES number", citesAnnex: "CITES annex",
    citesAuthority: "CITES authority", citesIssuedAt: "CITES issue date", citesExpiresAt: "CITES expiry",
    femaleAnimalId: "Female ID", femaleAnimalIdentifier: "Female identifier", maleAnimalId: "Male ID",
    maleAnimalIdentifier: "Male identifier", pairedAt: "Pairing date", separatedAt: "Separation date",
    kind: "Type", clinic: "Clinic", treatmentStartAt: "Treatment start", treatmentEndAt: "Treatment end",
    isOngoing: "Ongoing", dosage: "Dosage", frequency: "Frequency", quantityUnit: "Quantity unit",
    durationMinutes: "Duration (minutes)", distanceKm: "Distance (km)", mood: "Mood/behaviour", startsAt: "Validity start",
    expiresAt: "Expiry date", reminderDays: "Reminder days", matedAt: "Mating date",
    pregnancyConfirmedAt: "Pregnancy confirmed", expectedDueAt: "Expected delivery", deliveredAt: "Delivery date",
    totalBorn: "Total born", liveBorn: "Live-born", stillborn: "Stillborn", bornAt: "Litter birth date",
    litterId: "Litter ID", ordinal: "Ordinal", coat: "Coat", stage: "Stage",
    birthWeightG: "Birth weight (g)", puppyId: "Puppy ID",
    recordType: "Record type", symptoms: "Symptoms", diagnosis: "Diagnosis",
    suspectedCondition: "Suspected condition", veterinarian: "Veterinarian", medication: "Medication",
    geneSpecies: "Gene species", geneSymbol: "Gene symbol", symbol: "Symbol",
    locusId: "Locus ID", locusSymbol: "Locus symbol", inheritanceMode: "Inheritance mode",
    phenotypeRules: "Phenotype rules", traitName: "Trait name", traitValue: "Trait value",
    sourceAnimalId: "Source animal ID", sourceAnimalIdentifier: "Source animal identifier",
    genotype: "Genotype", theoreticalGenotype: "Theoretical genotype", observedPhenotype: "Observed phenotype",
    confirmedGenotype: "Confirmed genotype", certainty: "Certainty", confidenceNote: "Confidence note",
    intervalDays: "Interval in days", isEnabled: "Enabled", isReference: "Reference allele", tagId: "Tag ID", tagName: "Tag name",
    color: "Colour", speciesTemplateId: "Species template ID", speciesTemplateName: "Species template name",
    speciesTemplateSpecies: "Template species", defaults: "Defaults", fieldId: "Field ID",
    fieldCategory: "Field category", fieldKey: "Field key", fieldType: "Field type",
    options: "Options", isSearchable: "Searchable", isRequired: "Required",
    sortOrder: "Sort order", value: "Value", completedAt: "Completed at"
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

  function downloadTemplate() {
    try {
      const workbook = createImportTemplateWorkbook();
      const url = URL.createObjectURL(workbook);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "vivarqo-modello-importazione.xlsx";
      anchor.rel = "noopener";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    } catch {
      setError(copy.downloadTemplateError);
    }
  }

  async function uploadPreview(event?: FormEvent, nextStep?: number, sourceFile?: File) {
    event?.preventDefault();
    const selectedFile = sourceFile ?? file;
    if (!selectedFile) return;
    if (selectedFile.size > 25 * 1024 * 1024) {
      setError(copy.tooLarge);
      return;
    }
    setBusy(true);
    setError("");
    try {
      let targetEntity = entity;
      let targetSheet = selectedSheet;

      if (entity === "auto") {
        const detected = await api.upload<Item>("/imports/analyze", selectedFile);
        setAnalysis(detected);
        const analysedSheets = getArray<Item>(detected, "sheets");
        const nonEmptySheets = analysedSheets.filter((sheet) => Number(sheet.rowCount ?? 0) > 0);
        const recognisedSheets = nonEmptySheets.filter((sheet) => getArray<Item>(sheet, "candidates").length > 0);

        if (recognisedSheets.length === 0) {
          const firstSheet = nonEmptySheets[0];
          setSelectedSheet(getString(firstSheet, "sheet"));
          setEntity("animals");
          setActiveStep(2);
          setMaxStep((current) => Math.max(current, 2));
          return;
        }

        const firstSheet = recognisedSheets[0]!;
        const firstCandidate = getArray<Item>(firstSheet, "candidates")[0];
        if (!firstCandidate) throw new Error(copy.fileUploadFailed);
        targetEntity = getString(firstCandidate, "entityType");
        targetSheet = getString(firstSheet, "sheet");

        // Let the user choose when the workbook has several recognised registers
        // or the classifier cannot distinguish a register with high confidence.
        if (nonEmptySheets.length > 1 || getString(firstCandidate, "confidence") !== "high") {
          setEntity(targetEntity);
          setSelectedSheet(targetSheet);
          setActiveStep(2);
          setMaxStep((current) => Math.max(current, 2));
          return;
        }
      }

      if (!targetEntity || targetEntity === "auto") throw new Error(copy.fileUploadFailed);

      const selectedMapping = Object.fromEntries(Object.entries(assignments)
        .filter(([, field]) => Boolean(field))
        .map(([header, field]) => [field, header]));
      const ignoredHeaders = Object.entries(assignments)
        .filter(([, field]) => !field)
        .map(([header]) => header);
      const params = new URLSearchParams({ entity: targetEntity });
      if (targetEntity === "snakebee") params.set("dateFormat", dateFormat);
      if (targetSheet) params.set("sheet", targetSheet);
      if (Object.keys(selectedMapping).length || ignoredHeaders.length) {
        params.set("mapping", JSON.stringify({ fields: selectedMapping, ignoredHeaders }));
      }

      const result = await api.upload<Item>("/imports?" + params.toString(), selectedFile);
      const nextId = getString(result, "importId");
      const nextSheets = getArray<string>(result, "sheets");
      const step = nextStep ?? (targetEntity === "snakebee" && nextSheets.length > 1 ? 2 : 3);
      setEntity(targetEntity);
      setPreview(result);
      if (sourceFile) setFile(sourceFile);
      setCsvEditorOpen(false);
      setCsvEditorRows([]);
      setCsvCorrectionDrafts({});
      setCsvEditorError("");
      setAnalysis(null);
      setJobId(nextId);
      setJobStatus(getString(result, "status", "preview"));
      setSelectedSheet(getString(result, "selectedSheet", targetSheet));
      setSheetDirty(false);
      setAssignments(mapAssignments(result));
      setMappingDirty(false);
      setAllowDuplicates(false);
      setActiveStep(step);
      setMaxStep((current) => Math.max(current, step));
      show(t("previewReady"));
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : reason instanceof Error ? reason.message : copy.fileUploadFailed);
    } finally {
      setBusy(false);
    }
  }
  function selectFile(nextFile: File | null) {
    if (!nextFile) setFileInputVersion((version) => version + 1);
    setFile(nextFile);
    setCsvEditorOpen(false); setCsvEditorRows([]); setCsvCorrectionDrafts({}); setCsvEditorError("");
    setEntity((current) => current === "snakebee" ? "snakebee" : "auto");
    setAnalysis(null);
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
    setFileInputVersion((version) => version + 1);
    setFile(null);
    setCsvEditorOpen(false); setCsvEditorRows([]); setCsvCorrectionDrafts({}); setCsvEditorError("");
    setAnalysis(null);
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
  const analysisSheets = getArray<Item>(analysis, "sheets");
  const nonEmptyAnalysisSheets = analysisSheets.filter((sheet) => Number(sheet.rowCount ?? 0) > 0);
  const selectedAnalysisSheet = analysisSheets.find((sheet) => getString(sheet, "sheet") === selectedSheet) ?? nonEmptyAnalysisSheets[0] ?? null;
  const selectedAnalysisCandidates = getArray<Item>(selectedAnalysisSheet, "candidates");
  const availableFields = getArray<string>(preview, "availableFields");
  const requiredFields = getArray<string[]>(preview, "requiredFields");
  const missingFields = getArray<string[]>(preview, "missingFields");
  const unmappedHeaders = getArray<string>(preview, "unmappedHeaders");
  const errors = getArray<Item>(preview, "errors");
  const csvCorrectionTargets = errors.slice(0, 50).flatMap((item) => {
    const rowNumber = Number(item.row);
    const column = getString(item, "column");
    return Number.isInteger(rowNumber) && rowNumber >= 2 && headers.includes(column) ? [{ rowNumber, column, reason: getString(item, "reason") }] : [];
  }).filter((target, index, all) => all.findIndex((candidate) => candidate.rowNumber === target.rowNumber && candidate.column === target.column) === index);
  const duplicates = getArray<Item>(preview, "possibleDuplicates");
  const previewRows = getArray<Item>(preview, "preview");
  const validRowCount = Number(preview?.validRows ?? 0);
  const invalidRowCount = Number(preview?.invalidRows ?? errors.length);
  const totalRowCount = Number(preview?.totalRows ?? validRowCount + invalidRowCount);
  const missingLabels = missingFields.map((group) => group.map(fieldLabel).join(" / "));
  const sheetSummary = getArray<Item>(preview, "sheetSummary");
  const importWarnings = getArray<string>(preview, "warnings");
  const unsupportedFields = getArray<Item>(preview, "unsupportedFields");
  const capacity = (preview?.capacity && typeof preview.capacity === "object" ? preview.capacity : {}) as Item;
  const capacityExceeded = Boolean(capacity.exceeded);
  const hasMultipleSheets = sheets.length > 1;
  const canConfirm = Boolean(jobId) && status === "preview" && !busy && !mappingDirty && !sheetDirty
    && missingFields.length === 0 && validRowCount > 0 && !capacityExceeded && !(duplicates.length > 0 && !allowDuplicates);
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

  async function openCsvCorrectionEditor() {
    if (!file || !file.name.toLocaleLowerCase("en").endsWith(".csv")) return;
    setCsvEditorBusy(true); setCsvEditorError("");
    try {
      const rows = parseCsvGrid(await file.text());
      const sourceHeaders = rows[0] ?? [];
      if (JSON.stringify(sourceHeaders) !== JSON.stringify(headers)) throw new Error(copy.csvEditReadFailed);
      setCsvEditorRows(rows);
      setCsvCorrectionDrafts({});
      setCsvEditorOpen(true);
    } catch (reason) {
      setCsvEditorError(reason instanceof Error ? reason.message : copy.csvEditReadFailed);
    } finally { setCsvEditorBusy(false); }
  }

  async function applyCsvCorrectionEditor() {
    if (!file || !csvEditorRows.length || csvEditorBusy) return;
    try {
      const corrections: CsvCellCorrection[] = csvCorrectionTargets.flatMap((target) => {
        const columnIndex = headers.indexOf(target.column);
        const original = csvEditorRows[target.rowNumber - 1]?.[columnIndex] ?? "";
        const key = target.rowNumber + ":" + target.column;
        const value = csvCorrectionDrafts[key] ?? original;
        return value === original ? [] : [{ rowNumber: target.rowNumber, column: target.column, value }];
      });
      if (!corrections.length) { setCsvEditorError(copy.csvEditNoChanges); return; }
      const correctedRows = applyCsvCorrections(csvEditorRows, headers, corrections);
      const baseName = file.name.replace(/\.csv$/i, "");
      const correctedFile = new File([serializeCsvGrid(correctedRows)], baseName + ".corrected.csv", { type: "text/csv" });
      setCsvEditorBusy(true); setCsvEditorError("");
      await uploadPreview(undefined, 4, correctedFile);
    } catch (reason) {
      setCsvEditorError(reason instanceof Error ? reason.message : copy.csvEditReadFailed);
    } finally { setCsvEditorBusy(false); }
  }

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
    const confirmed = await requestConfirmation({
      title: wasCompleted
        ? (locale === "it" ? "Annulla importazione completata" : "Undo completed import")
        : (locale === "it" ? "Annulla importazione" : "Cancel import"),
      description: message,
      confirmLabel: wasCompleted
        ? (locale === "it" ? "Avvia undo" : "Start undo")
        : (locale === "it" ? "Annulla job" : "Cancel job"),
      cancelLabel: locale === "it" ? "Indietro" : "Go back"
    });
    if (!confirmed) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.post<Item>("/imports/" + encodeURIComponent(jobId) + "/undo", {});
      const nextStatus = getString(result, "status");
      setJobStatus(nextStatus || (wasCompleted ? "rolled_back" : "cancelled"));
      if (wasPreview && nextStatus === "cancelled") {
        setEntity((current) => current === "snakebee" ? "snakebee" : "auto");
        setPreview(null);
        setAnalysis(null);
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
    <section className="import-full-backup-callout" aria-labelledby="import-full-backup-title">
      <div>
        <span className="import-full-backup-eyebrow">{locale === "it" ? "MIGRAZIONE COMPLETA" : "COMPLETE MIGRATION"}</span>
        <h2 id="import-full-backup-title">{locale === "it" ? "Hai un backup Vivarqo? Importa tutto in una volta." : "Have a Vivarqo backup? Import everything at once."}</h2>
        <p>{locale === "it"
          ? "Un singolo ZIP completo trasferisce tutti i moduli, le relazioni, lo storico dei lotti e dei movimenti di magazzino, i dati di acquari e voliere, la gestione clinica e riproduttiva di cani e gatti, documenti e fotografie. Un backup dello stesso account aggiorna i record corrispondenti e aggiunge quelli mancanti. Nei workspace condivisi, l'operazione deve essere avviata dal proprietario."
          : "One complete ZIP transfers every module and relationship, inventory lots and movement history, aquarium and aviary data, companion clinical and breeding records, documents and photos. A backup from the same account updates matching records and adds missing ones. In shared workspaces, the owner must start the operation."}</p>
      </div>
      <a href="/exports?restore=1" className="import-full-backup-action">
        {locale === "it" ? "Importa backup completo" : "Import complete backup"}
        <span aria-hidden="true">→</span>
      </a>
    </section>
    <Panel className="import-scope-panel">
      <div className="import-scope-heading">
        <div><h2>{copy.scopeTitle}</h2><p>{copy.scopeIntro}</p></div>
        <Badge tone="neutral">{copy.scopeBadge}</Badge>
      </div>
      <div className="import-scope-grid">
        <section className="import-scope-column">
          <h3><Icon name="checkCircle" size={16} />{copy.scopeAvailableTitle}</h3>
          <ul>{copy.scopeAvailable.map((item) => <li key={item.title}><strong>{item.title}</strong><span>{item.description}</span></li>)}</ul>
        </section>
        <section className="import-scope-column">
          <h3><Icon name="alert" size={16} />{copy.scopeUnavailableTitle}</h3>
          <ul>{copy.scopeUnavailable.map((item) => <li key={item.title}><strong>{item.title}</strong><span>{item.description}</span></li>)}</ul>
        </section>
      </div>
      <div className="import-scope-rules">
        <strong>{copy.scopeRulesTitle}</strong>
        <ul>{copy.scopeRules.map((rule) => <li key={rule}>{rule}</li>)}</ul>
      </div>
    </Panel>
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
      {entity === "snakebee" && <div className="animal-import-intro">
        <div className="animal-import-icon"><Icon name="file" size={22} /></div>
        <div>
          <h3>{locale === "it" ? "Migrazione completa da SnakeBee" : "Complete migration from SnakeBee"}</h3>
          <p>{locale === "it"
            ? "Importa in un'unica operazione rettili, test PCR, alimentazioni, eventi, riproduzioni, nuovi nati, finanze e inventario cibo. Prima della conferma vedrai quota animali e campi non trasferibili."
            : "Import reptiles, PCR tests, feedings, events, breeding, offspring, finance and food inventory in one operation. Before confirmation you will see the animal quota and unsupported fields."}</p>
          <div className="animal-import-points">
            <span><Icon name="table" size={14} /> 8 {locale === "it" ? "fogli" : "worksheets"}</span>
            <span><Icon name="shield" size={14} /> {locale === "it" ? "Controllo quota" : "Quota check"}</span>
            <span><Icon name="checkCircle" size={14} /> {locale === "it" ? "Anteprima completa" : "Full preview"}</span>
          </div>
        </div>
      </div>}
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
      <div className="import-source-mode" role="group" aria-label={locale === "it" ? "Tipo di importazione" : "Import type"}>
        <Button type="button" variant={entity !== "snakebee" ? "primary" : "secondary"} onClick={() => changeEntity("auto")} disabled={busy}>
          <Icon name="file-spreadsheet" size={16} />{locale === "it" ? "Excel / CSV intelligente" : "Smart Excel / CSV"}
        </Button>
        <Button type="button" variant={entity === "snakebee" ? "primary" : "secondary"} onClick={() => changeEntity("snakebee")} disabled={busy}>
          <Icon name="repeat" size={16} />{locale === "it" ? "Migrazione SnakeBee" : "SnakeBee migration"}
        </Button>
      </div>
      {entity === "auto" && <section className="import-template-card" aria-labelledby="import-template-title">
        <div className="import-template-copy">
          <h3 id="import-template-title">{copy.templateTitle}</h3>
          <p>{copy.templateHint}</p>
          <details className="import-template-help">
            <summary>{copy.templateInstructionsTitle}</summary>
            <ul>{copy.templateRules.map((rule) => <li key={rule}>{rule}</li>)}</ul>
          </details>
        </div>
        <Button type="button" variant="secondary" onClick={downloadTemplate} disabled={busy}>
          <Icon name="download" size={16} />{copy.templateButton}
        </Button>
      </section>}
      {entity === "auto" && <div className="animal-import-intro">
        <div className="animal-import-icon"><Icon name="scan-search" size={22} /></div>
        <div>
          <h3>{locale === "it" ? "Carica il tuo Excel: al riconoscimento pensa Vivarqo" : "Upload your spreadsheet: Vivarqo detects its structure"}</h3>
          <p>{locale === "it"
            ? "Il programma analizza i fogli, riconosce il registro e abbina le colonne ai campi disponibili. Ti mostra sempre un'anteprima prima di importare."
            : "Vivarqo analyses worksheets, identifies the register and matches columns to available fields. You always review a preview before importing."}</p>
          <div className="animal-import-points">
            <span><Icon name="file-spreadsheet" size={14} /> XLSX / CSV</span>
            <span><Icon name="scan-search" size={14} /> {locale === "it" ? "Riconoscimento automatico" : "Automatic detection"}</span>
            <span><Icon name="shield" size={14} /> {locale === "it" ? "Conferma prima dell'importazione" : "Review before import"}</span>
          </div>
        </div>
      </div>}
      <form className="form-stack" onSubmit={(event) => void uploadPreview(event)}>
        <div className="form-grid">
          <Field label={t("chooseFile")} hint={entity === "snakebee" ? copy.snakeBeeFileHint : copy.fileHint}>
            <Input key={entity + "-file-" + fileInputVersion} type="file" accept={entity === "snakebee" ? ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : ".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}
              required onChange={(event) => selectFile(event.target.files?.[0] ?? null)} disabled={busy} />
          </Field>
          {entity === "snakebee" && <Field label={copy.dateFormatLabel} hint={copy.dateFormatHint}>
            <Select value={dateFormat} onChange={(event) => setDateFormat(event.target.value as "DMY" | "MDY")} disabled={busy}>
              <option value="DMY">{copy.dateFormatDmy}</option>
              <option value="MDY">{copy.dateFormatMdy}</option>
            </Select>
          </Field>}
        </div>
        {file && <div className="import-selected-file"><Icon name="file" size={17} /><span><small>{copy.selectedFile}</small><strong>{file.name}</strong></span><span>{(file.size / 1024 / 1024).toFixed(2)} MB</span></div>}
        <div className="import-step-actions">
          <Button type="submit" disabled={!file || busy}>
            <Icon name="upload" />{busy ? t("loading") : t("preview")}
          </Button>
        </div>
      </form>
    </Panel>}

    {activeStep === 2 && analysis && !preview && entity !== "snakebee" && <Panel className="import-step-panel import-detection-panel">
      <PanelHeader
        title={locale === "it" ? "Riconoscimento del foglio" : "Worksheet recognition"}
        description={locale === "it"
          ? "Vivarqo ha analizzato le intestazioni. Se il file contiene più registri, scegli quale importare adesso."
          : "Vivarqo analysed the headers. If the workbook contains multiple registers, choose which one to import now."}
      />
      {nonEmptyAnalysisSheets.length > 1 && <Alert tone="info">
        {locale === "it"
          ? "Il file contiene più fogli. Vivarqo li ha analizzati tutti; importa un registro alla volta, ciascuno con la propria anteprima e conferma. Puoi ripetere la procedura per gli altri fogli."
          : "The workbook contains several worksheets. Vivarqo analysed them all; import one register at a time, each with its own preview and confirmation. Repeat the process for the other worksheets."}
      </Alert>}
      {nonEmptyAnalysisSheets.length > 1 && <Field label={locale === "it" ? "Foglio Excel" : "Excel worksheet"}>
        <Select value={selectedSheet} onChange={(event) => {
          const nextSheet = event.target.value;
          const selected = analysisSheets.find((sheet) => getString(sheet, "sheet") === nextSheet);
          const candidates = getArray<Item>(selected, "candidates");
          setSelectedSheet(nextSheet);
          setEntity(getString(candidates[0], "entityType", "animals"));
        }} disabled={busy}>
          {nonEmptyAnalysisSheets.map((sheet, index) => {
            const name = getString(sheet, "sheet", locale === "it" ? "Foglio " + (index + 1) : "Sheet " + (index + 1));
            const candidate = getArray<Item>(sheet, "candidates")[0];
            return <option key={name} value={name}>{name} · {candidate ? labels[getString(candidate, "entityType")] || getString(candidate, "entityType") : (locale === "it" ? "Da riconoscere" : "Not recognised")}</option>;
          })}
        </Select>
      </Field>}
      {selectedAnalysisCandidates.length > 0 ? <>
        <Field label={locale === "it" ? "Registro riconosciuto" : "Detected register"}>
          <Select value={entity} onChange={(event) => setEntity(event.target.value)} disabled={busy}>
            {selectedAnalysisCandidates.map((candidate) => {
              const value = getString(candidate, "entityType");
              const confidence = getString(candidate, "confidence");
              return <option value={value} key={value}>
                {(labels[value] || value) + (confidence === "high" ? (locale === "it" ? " · corrispondenza alta" : " · high match") : (locale === "it" ? " · da verificare" : " · review"))}
              </option>;
            })}
          </Select>
        </Field>
        <div className="import-detection-fields">
          <strong>{locale === "it" ? "Colonne riconosciute" : "Recognised columns"}</strong>
          <div>{getArray<string>(selectedAnalysisCandidates.find((candidate) => getString(candidate, "entityType") === entity) ?? selectedAnalysisCandidates[0], "matchedFields")
            .map((field) => <Badge key={field} tone="success">{fieldLabel(field)}</Badge>)}</div>
          <p className="muted-note">{locale === "it"
            ? "La mappatura proposta verrà comunque controllata nella schermata successiva."
            : "The proposed mapping will still be reviewed on the next screen."}</p>
        </div>
        <details className="import-detection-manual">
          <summary>{locale === "it" ? "Il tipo di registro è diverso?" : "Is this a different register?"}</summary>
          <Field label={locale === "it" ? "Seleziona manualmente il registro" : "Choose the register manually"}>
            <Select value={entity} onChange={(event) => setEntity(event.target.value)} disabled={busy}>
              {importEntities.filter((value) => value !== "snakebee").map((value) => <option value={value} key={value}>{labels[value] || value}</option>)}
            </Select>
          </Field>
        </details>
      </> : <>
        <Alert tone="warning">{locale === "it"
          ? "Non è stato possibile riconoscere automaticamente le intestazioni. Puoi indicare il tipo di registro e correggere la mappatura manualmente."
          : "The headers could not be recognised automatically. Choose the register type and adjust the mapping manually."}</Alert>
        <Field label={locale === "it" ? "Tipo di registro" : "Register type"}>
          <Select value={entity === "auto" ? "animals" : entity} onChange={(event) => setEntity(event.target.value)} disabled={busy}>
            {importEntities.filter((value) => value !== "snakebee").map((value) => <option value={value} key={value}>{labels[value] || value}</option>)}
          </Select>
        </Field>
      </>}
      <div className="import-sheet-details">
        <span><Icon name="file" size={17} />{file?.name || (locale === "it" ? "File caricato" : "Uploaded file")}</span>
        <span><strong>{Number(selectedAnalysisSheet?.rowCount ?? 0)}</strong> {locale === "it" ? "righe dati" : "data rows"}</span>
      </div>
      <div className="import-step-actions">
        <Button type="button" variant="secondary" onClick={() => selectFile(null)} disabled={busy}>
          {locale === "it" ? "Cambia file" : "Change file"}
        </Button>
        <Button type="button" onClick={() => void uploadPreview(undefined, 3)} disabled={busy || !file || !entity || entity === "auto"}>
          <Icon name="arrow-right" />{locale === "it" ? "Continua con l'anteprima" : "Continue to preview"}
        </Button>
      </div>
    </Panel>}

    {activeStep === 2 && preview && entity === "snakebee" && <Panel className="import-step-panel">
      <PanelHeader title={copy.snakeBeeSheetsTitle} description={copy.snakeBeeSheetsHint} />
      <div className="import-snakebee-sheets">
        {sheetSummary.map((sheet) => <div className="import-snakebee-sheet" key={getString(sheet, "sheet")}>
          <div><strong>{getString(sheet, "sheet")}</strong><small>{Number(sheet.total ?? 0)} {locale === "it" ? "righe" : "rows"}</small></div>
          <div className="import-snakebee-sheet-counts">
            <Badge tone="success">{Number(sheet.valid ?? 0)} {copy.sheetValid}</Badge>
            {Number(sheet.errors ?? 0) > 0 && <Badge tone="warning">{Number(sheet.errors)} {copy.sheetErrors}</Badge>}
          </div>
        </div>)}
      </div>
      <Alert tone="info">{locale === "it"
        ? "Tutti i fogli vengono elaborati insieme. Non è necessario selezionarli né caricarli separatamente."
        : "All worksheets are processed together. You do not need to select or upload them separately."}</Alert>
    </Panel>}

    {activeStep === 2 && preview && entity !== "snakebee" && <Panel className="import-step-panel">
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

    {activeStep === 3 && preview && entity === "snakebee" && <Panel className="import-step-panel">
      <PanelHeader title={copy.snakeBeeMappingTitle} description={copy.snakeBeeMappingHint} />
      <div className="import-snakebee-mapping-summary">
        <p><strong>{locale === "it" ? "Formato date selezionato:" : "Selected date format:"}</strong> {dateFormat === "DMY" ? copy.dateFormatDmy : copy.dateFormatMdy}</p>
        <p>{locale === "it"
          ? "Le schede animali vengono riconciliate per nome, specie, morph e sesso. Le schede già presenti non vengono sovrascritte; gli altri registri possono essere collegati a quelle esistenti."
          : "Animal profiles are matched by name, species, morph and sex. Existing profiles are not overwritten; linked registers can still reference them."}</p>
      </div>
      {importWarnings.length > 0 && <section className="import-snakebee-notices">
        <h3>{copy.warningsTitle}</h3>
        <ul>{importWarnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
      </section>}
      {unsupportedFields.length > 0 && <section className="import-snakebee-notices">
        <h3>{copy.unsupportedFieldsTitle}</h3>
        <ul>{unsupportedFields.map((item, index) => <li key={index}>
          <strong>{getString(item, "sheet")} · {getString(item, "field")}</strong>
          <span>{getString(item, "reason")}</span>
        </li>)}</ul>
      </section>}
    </Panel>}

    {activeStep === 3 && preview && entity !== "snakebee" && <Panel className="import-step-panel">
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

      {entity === "snakebee" && <section className="import-snakebee-capacity">
        <h3>{copy.capacityTitle}</h3>
        <div className="import-snakebee-capacity-grid">
          <div><span>{copy.currentAnimals}</span><strong>{Number(capacity.current ?? 0)}</strong></div>
          <div><span>{copy.newAnimals}</span><strong>{Number(capacity.requested ?? preview?.newAnimals ?? 0)}</strong></div>
          <div><span>{copy.animalLimit}</span><strong>{capacity.limit == null ? "∞" : Number(capacity.limit)}</strong></div>
        </div>
        {capacityExceeded
          ? <Alert tone="danger">{copy.capacityExceeded}</Alert>
          : <Alert tone="success">{copy.capacityAvailable}</Alert>}
      </section>}

      {file?.name.toLocaleLowerCase("en").endsWith(".csv") && errors.length > 0 && <section className="import-csv-correction">
        <div className="inline-actions">
          <Button type="button" variant="secondary" size="sm" onClick={() => void openCsvCorrectionEditor()} disabled={csvEditorBusy || csvCorrectionTargets.length === 0}>
            <Icon name="edit" size={14} />{csvEditorBusy ? t("loading") : copy.csvEditButton}
          </Button>
          {csvCorrectionTargets.length === 0 && <small className="muted-note">{copy.csvEditUnavailable}</small>}
        </div>
        {csvEditorError && <Alert tone="danger">{csvEditorError}</Alert>}
        {csvEditorOpen && <div className="import-csv-correction-editor">
          <div><strong>{copy.csvEditTitle}</strong><p>{copy.csvEditHint}</p></div>
          {csvCorrectionTargets.map((target) => {
            const columnIndex = headers.indexOf(target.column);
            const original = csvEditorRows[target.rowNumber - 1]?.[columnIndex] ?? "";
            const key = target.rowNumber + ":" + target.column;
            return <Field key={key} label={copy.rowLabel + " " + target.rowNumber + " · " + target.column} hint={target.reason}>
              <Input value={csvCorrectionDrafts[key] ?? original} onChange={(event) => setCsvCorrectionDrafts((current) => ({ ...current, [key]: event.target.value }))} />
            </Field>;
          })}
          <div className="inline-actions">
            <Button type="button" variant="secondary" onClick={() => setCsvEditorOpen(false)} disabled={csvEditorBusy}>{copy.csvEditClose}</Button>
            <Button type="button" onClick={() => void applyCsvCorrectionEditor()} disabled={csvEditorBusy || csvCorrectionTargets.length === 0}>
              <Icon name="refresh" size={14} />{csvEditorBusy ? t("loading") : copy.csvEditApply}
            </Button>
          </div>
        </div>}
      </section>}

      {errors.length > 0 ? <section className="import-errors" aria-labelledby="import-errors-title">
        <div className="subsection-heading">
          <h3 id="import-errors-title">{copy.validationIssues}</h3>
          <span>{errors.length}</span>
        </div>
        <div className="import-error-list">
          {errors.slice(0, 50).map((item, index) => {
            const column = getString(item, "column");
            const issue = presentImportIssue({
              column,
              assignments,
              fieldLabels,
              reason: getString(item, "reason"),
              locale,
            });
            return <article className="import-error-row" key={String(item.row ?? index) + "-" + column + "-" + index}>
              <Icon name="alert" size={18} />
              <div>
                <strong>{getString(item, "sheet") ? getString(item, "sheet") + " · " : ""}{copy.rowLabel} {String(item.row ?? "—")} · {copy.columnLabel}: “{issue.fileColumn}”</strong>
                <small>{copy.sourceField}: {issue.targetField}</small>
                <p>{issue.reason}</p>
                <small className="import-error-suggestion"><strong>{copy.issueSuggestionTitle}:</strong> {issue.suggestion}</small>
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
      <Alert tone="info">{entity === "snakebee"
        ? (locale === "it"
          ? "La migrazione crea i record compatibili negli otto moduli. Le schede animali già esistenti non vengono sovrascritte; identificativi, tag e registri collegati mancanti possono essere aggiunti."
          : "The migration creates compatible records across the eight modules. Existing animal profiles are not overwritten; missing identifiers, tags and linked registers can be added.")
        : <>{copy.confirmSummary} {copy.noUpdates}</>}</Alert>
      <div className="import-final-summary">
        <div><Icon name="checkCircle" size={18} /><span>{entity === "snakebee" ? copy.snakeBeeNewRecords : copy.newRecords}</span><strong>{entity === "snakebee" ? Number(preview?.newAnimals ?? 0) : validRowCount}</strong></div>
        <p>{entity === "snakebee"
          ? (locale === "it"
            ? "Il job importa i registri validi e crea " + Number(preview?.newAnimals ?? 0) + " nuove schede animali. Le righe con errori di validazione vengono escluse."
            : "The job imports valid registers and creates " + Number(preview?.newAnimals ?? 0) + " new animal profiles. Rows with validation errors are excluded.")
          : (locale === "it"
            ? "Il job creerà i record corrispondenti alle righe valide nel modulo " + labels[entity] + ". Le righe non valide non verranno inviate al worker."
            : "The job will create records for valid rows in " + labels[entity] + ". Invalid rows will not be sent to the worker.")}</p>
      </div>
      {duplicates.length > 0 && !allowDuplicates && <Alert tone="warning">{copy.duplicateConsent}</Alert>}
      {!validRowCount && <Alert tone="danger">{copy.noValidRows}</Alert>}
      {entity === "snakebee" && capacityExceeded && <Alert tone="danger">{copy.capacityExceeded}</Alert>}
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
              setEntity((current) => current === "snakebee" ? "snakebee" : "auto");
              setFileInputVersion((version) => version + 1);
              setFile(null); setAnalysis(null); setPreview(null); setJobId(""); setJobStatus("preview");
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
        <Button type="button" onClick={() => entity === "snakebee" ? advanceTo(3) : (sheetDirty ? void uploadPreview(undefined, 3) : advanceTo(3))} disabled={busy || (entity !== "snakebee" && !selectedSheet)}>
          {busy ? t("loading") : copy.continue}
        </Button>
      </div>
    </div>}

    {activeStep === 3 && <div className="import-mobile-cta">
      <span>{validRowCount} {copy.reviewCount.toLowerCase()} · {invalidRowCount} {copy.invalidCount.toLowerCase()}</span>
      <div className="import-mobile-cta-actions">
        <Button type="button" variant="secondary" onClick={() => advanceTo(hasMultipleSheets ? 2 : 1)}>{copy.back}</Button>
        <Button type="button" onClick={() => entity === "snakebee" ? advanceTo(4) : (mappingDirty ? void uploadPreview(undefined, 3) : advanceTo(4))}
          disabled={busy || (entity !== "snakebee" && (missingFields.length > 0 || sheetDirty))}>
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

type ExportAccount = { displayName: string; email: string };
type BackupArchiveEntry = {
  name: string; compressedSize: number; uncompressedSize: number; localOffset: number;
  crc32: number; flags: number; method: number;
};
type LocalBackupPreview = {
  formatVersion: number; createdAt: string; sourceAccountId: string; sourceDisplayName: string;
  sourceEmail: string; modules: string[]; includeDocuments: boolean; csvTableCount: number;
  documentCount: number; animalPhotoCount: number; eggPhotoCount: number; archiveEntryCount: number;
  archiveSize: number; restorable: boolean; issues: string[];
};
const legacyBackupModules = ["animals", "feedings", "reproduction", "finance", "inventory"] as const;
const backupModules = ["animals", "feedings", "reproduction", "aquariums", "aviaries", "companion", "finance", "inventory"] as const;

function readZip64Number(view: DataView, offset: number, description: string): number {
  if (offset < 0 || offset + 8 > view.byteLength) throw new Error("Archivio ZIP64 non valido: " + description + ".");
  const value = view.getBigUint64(offset, true);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Archivio ZIP64 troppo grande o non supportato.");
  return Number(value);
}
function zipCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function readCsvFirstRows(source: string): string[][] {
  const csv = source.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [], value = "", quoted = false;
  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index]!;
    if (quoted) {
      if (character === '"') {
        if (csv[index + 1] === '"') { value += '"'; index += 1; }
        else quoted = false;
      } else value += character;
    } else if (character === '"' && value.length === 0) quoted = true;
    else if (character === ",") { row.push(value); value = ""; }
    else if (character === "\n" || character === "\r") {
      row.push(value); value = "";
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      if (character === "\r" && csv[index + 1] === "\n") index += 1;
      if (rows.length >= 2) return rows;
    } else value += character;
  }
  if (value.length > 0 || row.length > 0) {
    row.push(value);
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }
  return rows;
}
async function inspectVivarqoBackup(file: File): Promise<LocalBackupPreview> {
  if (file.size < 98) throw new Error("Il file è troppo piccolo per essere un backup ZIP64.");
  const tailBuffer = await file.slice(Math.max(0, file.size - 65_557)).arrayBuffer();
  const tail = new DataView(tailBuffer);
  let eocdOffset = -1;
  for (let offset = tail.byteLength - 22; offset >= 0; offset -= 1) {
    if (tail.getUint32(offset, true) !== 0x06054b50) continue;
    if (offset + 22 + tail.getUint16(offset + 20, true) === tail.byteLength) { eocdOffset = offset; break; }
  }
  if (eocdOffset < 20 || tail.getUint32(eocdOffset - 20, true) !== 0x07064b50) {
    throw new Error("Il file non contiene la struttura ZIP64 richiesta da Vivarqo.");
  }
  const zip64Offset = readZip64Number(tail, eocdOffset - 12, "posizione ZIP64");
  if (zip64Offset + 56 > file.size) throw new Error("Indice centrale ZIP64 fuori dai limiti del file.");
  const zip64 = new DataView(await file.slice(zip64Offset, zip64Offset + 56).arrayBuffer());
  if (zip64.getUint32(0, true) !== 0x06064b50) throw new Error("Record finale ZIP64 non valido.");
  const entryCount = readZip64Number(zip64, 32, "numero elementi");
  const centralSize = readZip64Number(zip64, 40, "dimensione indice centrale");
  const centralOffset = readZip64Number(zip64, 48, "posizione indice centrale");
  if (entryCount > 20_000 || centralSize > 16 * 1024 * 1024 ||
      centralOffset + centralSize !== zip64Offset || centralOffset + centralSize > file.size) {
    throw new Error("Indice ZIP64 fuori dai limiti supportati.");
  }
  const centralBuffer = await file.slice(centralOffset, centralOffset + centralSize).arrayBuffer();
  const central = new DataView(centralBuffer);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const entries = new Map<string, BackupArchiveEntry>();
  let offset = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > central.byteLength || central.getUint32(offset, true) !== 0x02014b50) {
      throw new Error("Indice centrale ZIP64 danneggiato.");
    }
    const flags = central.getUint16(offset + 8, true);
    const method = central.getUint16(offset + 10, true);
    const crc = central.getUint32(offset + 16, true);
    const compressed32 = central.getUint32(offset + 20, true);
    const uncompressed32 = central.getUint32(offset + 24, true);
    const nameLength = central.getUint16(offset + 28, true);
    const extraLength = central.getUint16(offset + 30, true);
    const commentLength = central.getUint16(offset + 32, true);
    const nameStart = offset + 46, extraStart = nameStart + nameLength;
    const nextOffset = extraStart + extraLength + commentLength;
    if (nextOffset > central.byteLength || (flags & 0x0001) !== 0 || (flags & ~0x0808) !== 0 || method !== 0) {
      throw new Error("Il backup usa una funzione ZIP non supportata.");
    }
    const name = decoder.decode(new Uint8Array(centralBuffer, nameStart, nameLength));
    if (!name || name.startsWith("/") || name.includes("\\") ||
        name.split("/").some((part) => part === ".." || part === "." || part === "" && !name.endsWith("/"))) {
      throw new Error("Il backup contiene un percorso non valido.");
    }
    if (entries.has(name)) throw new Error("Il backup contiene nomi di file duplicati.");
    let compressedSize = compressed32, uncompressedSize = uncompressed32;
    let localOffset = central.getUint32(offset + 42, true);
    if (compressed32 === 0xffffffff || uncompressed32 === 0xffffffff || localOffset === 0xffffffff) {
      let extraOffset = extraStart, foundZip64 = false;
      while (extraOffset + 4 <= extraStart + extraLength) {
        const tag = central.getUint16(extraOffset, true);
        const length = central.getUint16(extraOffset + 2, true);
        const dataOffset = extraOffset + 4;
        if (dataOffset + length > extraStart + extraLength) break;
        if (tag === 0x0001) {
          foundZip64 = true;
          let cursor = dataOffset;
          if (uncompressed32 === 0xffffffff) { uncompressedSize = readZip64Number(central, cursor, "dimensione elemento"); cursor += 8; }
          if (compressed32 === 0xffffffff) { compressedSize = readZip64Number(central, cursor, "dimensione compressa"); cursor += 8; }
          if (localOffset === 0xffffffff) localOffset = readZip64Number(central, cursor, "offset elemento");
          break;
        }
        extraOffset = dataOffset + length;
      }
      if (!foundZip64) throw new Error("Metadati ZIP64 mancanti.");
    }
    if (compressedSize !== uncompressedSize || localOffset + 30 > file.size || uncompressedSize > file.size) {
      throw new Error("Dimensioni o offset ZIP non validi.");
    }
    entries.set(name, { name, compressedSize, uncompressedSize, localOffset, crc32: crc, flags, method });
    offset = nextOffset;
  }
  async function readEntry(name: string, maximumBytes: number): Promise<Uint8Array> {
    const entry = entries.get(name);
    if (!entry) throw new Error("Nel backup manca " + name + ".");
    if (entry.uncompressedSize > maximumBytes) throw new Error("Metadati del backup troppo grandi.");
    const header = new DataView(await file.slice(entry.localOffset, entry.localOffset + 30).arrayBuffer());
    if (header.getUint32(0, true) !== 0x04034b50) throw new Error("Intestazione ZIP non valida per " + name + ".");
    const flags = header.getUint16(6, true), method = header.getUint16(8, true);
    const nameLength = header.getUint16(26, true), extraLength = header.getUint16(28, true);
    if (flags !== entry.flags || method !== 0) throw new Error("Metadati locali non coerenti per " + name + ".");
    const localName = await file.slice(entry.localOffset + 30, entry.localOffset + 30 + nameLength).arrayBuffer();
    if (decoder.decode(localName) !== name) throw new Error("Nome file ZIP non coerente.");
    const dataStart = entry.localOffset + 30 + nameLength + extraLength;
    const dataEnd = dataStart + entry.uncompressedSize;
    if (dataEnd > file.size) throw new Error("Contenuto ZIP fuori dai limiti del file.");
    const bytes = new Uint8Array(await file.slice(dataStart, dataEnd).arrayBuffer());
    if (zipCrc32(bytes) !== entry.crc32) throw new Error("Contenuto danneggiato: CRC non valido per " + name + ".");
    return bytes;
  }

  const manifestBytes = await readEntry("manifest.json", 1_000_000);
  let manifest: Record<string, unknown>;
  try { manifest = JSON.parse(decoder.decode(manifestBytes)) as Record<string, unknown>; }
  catch { throw new Error("Il manifest del backup non è un JSON valido."); }
  const sourceAccountBytes = await readEntry("account.csv", 2_000_000);
  const accountRows = readCsvFirstRows(decoder.decode(sourceAccountBytes));
  if (accountRows.length < 2) throw new Error("Il file account.csv non contiene i dati dell'account sorgente.");
  const accountHeaders = accountRows[0]!, sourceValues = accountRows[1]!;
  const sourceAccount = Object.fromEntries(accountHeaders.map((header, index) => [header, sourceValues[index] ?? ""]));
  const sourceAccountId = typeof manifest.accountId === "string" ? manifest.accountId : "";
  const modules = Array.isArray(manifest.modules) ? manifest.modules.filter((value): value is string => typeof value === "string") : [];
  const checksums = manifest.checksums && typeof manifest.checksums === "object" && !Array.isArray(manifest.checksums)
    ? manifest.checksums as Record<string, unknown> : {};
  const checksumKeys = Object.keys(checksums);
  const checksumValuesValid = checksumKeys.length > 0 &&
    checksumKeys.every((key) => typeof checksums[key] === "string" && /^[a-f0-9]{64}$/i.test(checksums[key] as string));
  const allChecksummedEntriesExist = checksumKeys.every((key) => entries.has(key));
  const allPayloadEntriesHaveChecksums = [...entries.keys()].every((key) =>
    key === "manifest.json" || key === "README.txt" || typeof checksums[key] === "string");
  const legacyVersion = manifest.formatVersion === 2;
  const requiredModules = legacyVersion ? legacyBackupModules : backupModules;
  const requiredModulesPresent = requiredModules.every((module) => modules.includes(module));
  const requiredFilesPresent = entries.has("account.csv") && entries.has("subscriptions.csv");
  const sourceAccountMatches = Boolean(sourceAccountId) && sourceValues[accountHeaders.indexOf("id")] === sourceAccountId;
  const formatSupported = manifest.format === "vivarqo-account-backup" && (manifest.formatVersion === 2 || manifest.formatVersion === 3);
  const includeDocuments = manifest.includeDocuments === true;
  const issues: string[] = [];
  if (!formatSupported) issues.push("Formato backup non supportato: è richiesto un backup Vivarqo versione 2 o 3.");
  if (!requiredModulesPresent) issues.push("Il backup non contiene tutti i moduli obbligatori.");
  if (!includeDocuments) issues.push("Il backup non include gli allegati: il restore richiede documenti e immagini.");
  if (!requiredFilesPresent) issues.push("Mancano i file di metadati account richiesti.");
  if (!sourceAccountMatches) issues.push("I metadati account non corrispondono al manifest.");
  if (!checksumValuesValid || !allChecksummedEntriesExist || !allPayloadEntriesHaveChecksums) {
    issues.push("L'indice dei checksum non copre tutti i file dell'archivio.");
  }
  const names = [...entries.keys()];
  const csvTableCount = names.filter((name) => name.endsWith(".csv") && name !== "account.csv" && name !== "subscriptions.csv").length;
  const createdAt = typeof manifest.createdAt === "string" && !Number.isNaN(Date.parse(manifest.createdAt)) ? manifest.createdAt : "";
  return {
    formatVersion: typeof manifest.formatVersion === "number" ? manifest.formatVersion : 0,
    createdAt, sourceAccountId,
    sourceDisplayName: typeof sourceAccount.displayName === "string" ? sourceAccount.displayName : "",
    sourceEmail: typeof sourceAccount.email === "string" ? sourceAccount.email : "",
    modules, includeDocuments, csvTableCount,
    documentCount: names.filter((name) => name.startsWith("documents/")).length,
    animalPhotoCount: names.filter((name) => name.startsWith("animal-photos/")).length,
    eggPhotoCount: names.filter((name) => name.startsWith("egg-photos/")).length,
    archiveEntryCount: entries.size, archiveSize: file.size,
    restorable: formatSupported && requiredModulesPresent && includeDocuments && requiredFilesPresent &&
      sourceAccountMatches && checksumValuesValid && allChecksummedEntriesExist && allPayloadEntriesHaveChecksums,
    issues
  };
}
function formatFileSize(bytes: number, locale: Locale): string {
  const units = ["B", "KB", "MB", "GB"];
  let size = bytes, unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) { size /= 1024; unitIndex += 1; }
  return new Intl.NumberFormat(locale, { maximumFractionDigits: unitIndex === 0 ? 0 : 2 }).format(size) + " " + units[unitIndex];
}

function ExportPage({ locale, account }: { locale: Locale; account?: ExportAccount }) {
  const t = (key: string) => translate(locale, key);
  const english = locale === "en";
  const labels: Record<string, string> = english ? {
    animals: "Animals, profiles and genetics", feedings: "Feedings and care records",
    reproduction: "Reptile and bird reproduction", aquariums: "Aquariums, water and fish populations",
    aviaries: "Aviaries, birds and breeding pairs", companion: "Dogs/cats health and reproduction",
    finance: "Finances", inventory: "Inventory, suppliers and lots"
  } : {
    animals: "Animali, schede e genetica", feedings: "Alimentazioni e registri di cura",
    reproduction: "Riproduzione di rettili e uccelli", aquariums: "Acquari, acqua e popolazioni",
    aviaries: "Voliera, uccelli e coppie riproduttive", companion: "Salute e riproduzione di cani e gatti",
    finance: "Finanze", inventory: "Inventario, fornitori e lotti"
  };
  const words = english ? {
    exportTitle: "Export a copy", exportDescription: "Choose the sections to include in a private ZIP archive.", formats: "Format: ZIP archive. Data tables are CSV; documents and photos are separate files and are included only when selected.",
    modules: "Sections to export", documents: "Include documents and attachments",
    documentsHint: "Adds private documents and animal/egg photos for every enabled category.", contents: "Archive contents",
    fullBackup: "Complete, restore-compatible backup", partialExport: "Partial export — not restorable as a complete account backup",
    fullBackupHint: "Includes all eight management modules and every document and photo required by the restore contract.",
    partialHint: "You can download this archive for data review, but Vivarqo restore requires all eight modules and all attachments.",
    createExport: "Create ZIP archive", queueHint: "You can have at most two exports queued or running at once.",
    statusTitle: "Archive generation", queued: "Queued", processing: "Processing", ready: "Ready to download",
    failed: "Failed", expired: "Expired", createdAt: "Requested", expiresAt: "Download available until",
    attempts: "Attempts", modulesIncluded: "Modules", docIncluded: "Attachments", yes: "Included", no: "Not included",
    waiting: "The export is waiting for a worker.", running: "Vivarqo is preparing the archive in the background.",
    finished: "The ZIP is ready. Download it before the expiry time.",
    failedText: "The archive could not be generated. Check the error code or request a new export.",
    expiredText: "The download window has expired. Create a new archive.", download: "Download ZIP",
    advanced: "Advanced · Restore a backup", irreversible: "Restore is not reversible",
    restoreTitle: "Restore a Vivarqo backup",
    restoreDescription: "Import a complete Vivarqo ZIP backup, including specialist modules, stock movements, breeding and clinical histories, documents and photos.",
    restoreSource: "Backup source account", restoreTarget: "Destination account", environment: "Application environment",
    file: "ZIP backup file", analyze: "Analyze archive", analyzing: "Analyzing archive…",
    fileHint: "The file is inspected locally to read its ZIP64 directory and Vivarqo manifest. No data is sent when you select or analyze it.",
    localCheck: "Local preliminary check",
    serverCheck: "The server verifies every SHA-256 checksum, record relationship, schema field and record owner. Matching IDs from this same account are updated; IDs belonging to another account are rejected. There is no separate server-side preflight endpoint.",
    restorePolicy: "A backup from this same account is merged by stable record ID: matching records are updated and missing records are added. Records not included in the backup are left untouched. For matching IDs, values from the backup take precedence. A backup from another account can only be restored to an empty destination.",
    accountPolicy: "The backup account identity is used as source metadata only. The restored records are assigned to the destination account. Login email, password, sessions and billing subscription remain those of the destination account.",
    accountEmpty: "The server checks whether the archive belongs to this account. Same-account backups can be merged; backups from another account require an empty destination.",
    confirmPhrase: "To confirm, type RESTORE", restorePhrasePlaceholder: "Type RESTORE",
    restoreAction: "Start irreversible restore", restoreBusy: "Restoring…", noFile: "Choose a ZIP archive first.",
    compatible: "The archive metadata matches the Vivarqo restore requirements. The server will still validate the complete archive.",
    incompatible: "This archive does not meet the restore contract and cannot be submitted.", noManifest: "The archive could not be inspected.",
    csvTables: "CSV data tables", documentsCount: "Documents", animalPhotos: "Animal photos", eggPhotos: "Egg photos",
    totalFiles: "Files in archive", backupDate: "Backup created", sourceIdentity: "Source identity",
    restoreSuccess: "Import completed.", startOver: "Choose another backup",
    sourceUnknown: "Not available in account metadata", errorTargetNotEmpty: "A backup from another account can only be restored into an empty account. Use a backup from this account to merge data here.",
    errorIdConflict: "A record ID in this archive belongs to another account. No data was changed.",
    errorFormat: "This is not a complete supported Vivarqo backup.", errorChecksum: "A file is missing or its checksum does not match the manifest.",
    errorLimit: "The archive exceeds a server-side file or record limit."
  } : {
    exportTitle: "Esporta una copia", exportDescription: "Scegli le sezioni da includere in un archivio ZIP privato.", formats: "Formato: archivio ZIP. Le tabelle dei dati sono CSV; documenti e fotografie sono file separati, inclusi solo se selezionati.",
    modules: "Sezioni da esportare", documents: "Includi documenti e allegati",
    documentsHint: "Aggiunge documenti privati e fotografie di animali/uova per tutte le categorie abilitate.", contents: "Contenuto dell'archivio",
    fullBackup: "Backup completo, compatibile con il ripristino", partialExport: "Esportazione parziale — non ripristinabile come backup completo",
    fullBackupHint: "Include tutti gli otto moduli gestionali e tutti i documenti e le fotografie richiesti dal ripristino.",
    partialHint: "Puoi scaricare l'archivio per consultare i dati, ma il ripristino Vivarqo richiede tutti gli otto moduli e tutti gli allegati.",
    createExport: "Crea archivio ZIP", queueHint: "Puoi avere al massimo due esportazioni in coda o in elaborazione.",
    statusTitle: "Preparazione archivio", queued: "In coda", processing: "In elaborazione", ready: "Pronto per il download",
    failed: "Fallito", expired: "Scaduto", createdAt: "Richiesto il", expiresAt: "Download disponibile fino al",
    attempts: "Tentativi", modulesIncluded: "Moduli", docIncluded: "Allegati", yes: "Inclusi", no: "Non inclusi",
    waiting: "L'esportazione è in attesa di un worker.", running: "Vivarqo sta preparando l'archivio in background.",
    finished: "Il file ZIP è pronto. Scaricalo entro la scadenza.",
    failedText: "Non è stato possibile generare l'archivio. Controlla il codice errore o richiedi una nuova esportazione.",
    expiredText: "La finestra di download è scaduta. Crea un nuovo archivio.", download: "Scarica ZIP",
    advanced: "Avanzate · Ripristina un backup", irreversible: "Il ripristino non è reversibile",
    restoreTitle: "Ripristina un backup Vivarqo",
    restoreDescription: "Importa un backup ZIP completo di Vivarqo, inclusi moduli specialistici, movimenti di magazzino, cronologie riproduttive e cliniche, documenti e fotografie.",
    restoreSource: "Account sorgente del backup", restoreTarget: "Account di destinazione", environment: "Ambiente applicativo",
    file: "Archivio ZIP", analyze: "Analizza archivio", analyzing: "Analisi archivio…",
    fileHint: "Il file viene ispezionato localmente per leggere indice ZIP64 e manifest Vivarqo. La selezione e l'analisi non inviano dati al server.",
    localCheck: "Controllo preliminare locale",
    serverCheck: "Il server verifica tutti i checksum SHA-256, le relazioni tra record, i campi dello schema e la proprietà dei record. Gli ID già presenti nello stesso account vengono aggiornati; gli ID appartenenti a un altro account vengono rifiutati. Non esiste un endpoint separato di preflight server-side.",
    restorePolicy: "Un backup dello stesso account viene unito tramite ID stabili: i record corrispondenti vengono aggiornati e quelli mancanti aggiunti. I record non presenti nel backup restano intatti. Per gli ID corrispondenti prevalgono i valori del backup. Un backup di un altro account può essere ripristinato soltanto su una destinazione vuota.",
    accountPolicy: "L'identità dell'account nel backup serve solo come metadato sorgente. I record ripristinati vengono associati all'account di destinazione. Email di accesso, password, sessioni e abbonamento restano quelli dell'account di destinazione.",
    accountEmpty: "Il server verifica se l'archivio appartiene a questo account. I backup dello stesso account possono essere uniti; quelli di un altro account richiedono una destinazione vuota.",
    confirmPhrase: "Per confermare, digita RIPRISTINA", restorePhrasePlaceholder: "Digita RIPRISTINA",
    restoreAction: "Avvia ripristino irreversibile", restoreBusy: "Ripristino in corso…", noFile: "Seleziona prima un archivio ZIP.",
    compatible: "I metadati dell'archivio corrispondono ai requisiti Vivarqo. Il server dovrà comunque validare l'intero archivio.",
    incompatible: "Questo archivio non rispetta il contratto di ripristino e non può essere inviato.", noManifest: "Non è stato possibile analizzare l'archivio.",
    csvTables: "Tabelle dati CSV", documentsCount: "Documenti", animalPhotos: "Foto animali", eggPhotos: "Foto uova",
    totalFiles: "File nell'archivio", backupDate: "Backup creato il", sourceIdentity: "Identità sorgente",
    restoreSuccess: "Importazione completata.", startOver: "Scegli un altro backup",
    sourceUnknown: "Non disponibile nei metadati account", errorTargetNotEmpty: "Un backup di un altro account può essere ripristinato soltanto su un account vuoto. Per unire i dati qui, usa un backup creato da questo account.",
    errorIdConflict: "Un ID dell'archivio appartiene a un altro account. Nessun dato è stato modificato.",
    errorFormat: "Il file non è un backup Vivarqo completo e supportato.", errorChecksum: "Un file manca oppure il checksum non corrisponde al manifest.",
    errorLimit: "L'archivio supera un limite server-side di dimensione o numero di record."
  };

  const [includeDocuments, setIncludeDocuments] = useState(true);
  const [modules, setModules] = useState<string[]>([...backupModules]);
  const [exportId, setExportId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const resource = useResource<{ export: Item; ready: boolean }>(exportId ? "/exports/" + encodeURIComponent(exportId) : null);
  const job = resource.data?.export;
  const status = getString(job, "status");
  const { toast, show } = useToast();

  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restorePreview, setRestorePreview] = useState<LocalBackupPreview | null>(null);
  const [restoreAnalyzing, setRestoreAnalyzing] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreError, setRestoreError] = useState("");
  const [restoreSuccess, setRestoreSuccess] = useState<{ restoredRecords: number; updatedRecords: number } | null>(null);
  const [restorePhrase, setRestorePhrase] = useState("");

  useEffect(() => {
    if (status !== "pending" && status !== "processing") return;
    const timer = window.setInterval(resource.reload, 8_000);
    return () => window.clearInterval(timer);
  }, [status, resource.reload]);

  const selectedModules = backupModules.filter((module) => modules.includes(module));
  const isCompleteBackup = backupModules.every((module) => modules.includes(module)) && includeDocuments;
  const statusLabels: Record<string, string> = {
    pending: words.queued, processing: words.processing, completed: words.ready, failed: words.failed, expired: words.expired
  };
  const downloadReady = Boolean(resource.data?.ready) && status === "completed";
  const accountName = account?.displayName || (english ? "Signed-in account" : "Account autenticato");
  const accountEmail = account?.email || (english ? "Current session" : "Sessione attuale");

  async function startExport() {
    setBusy(true); setError("");
    try {
      const result = await api.post<{ export: Item }>("/exports", { includeDocuments, modules: selectedModules });
      setExportId(getString(result.export, "id"));
      show(t("queued"));
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "EXPORT_QUEUE_LIMIT") {
        setError(english ? "Two exports are already queued or running for this account." : "Ci sono già due esportazioni in coda o in elaborazione per questo account.");
      } else setError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally { setBusy(false); }
  }
  async function analyzeRestoreFile() {
    if (!restoreFile) { setRestoreError(words.noFile); return; }
    setRestoreAnalyzing(true); setRestoreError(""); setRestorePreview(null); setRestoreSuccess(null); setRestorePhrase("");
    try { setRestorePreview(await inspectVivarqoBackup(restoreFile)); }
    catch (reason) { setRestoreError(reason instanceof Error ? reason.message : words.noManifest); }
    finally { setRestoreAnalyzing(false); }
  }
  async function restoreBackup() {
    if (!restoreFile || !restorePreview?.restorable ||
        restorePhrase.trim().toLocaleUpperCase() !== (english ? "RESTORE" : "RIPRISTINA")) return;
    setRestoreBusy(true); setRestoreError(""); setRestoreSuccess(null);
    try {
      const result = await api.upload<{ restoredRecords: number; updatedRecords?: number; merged?: boolean; sourceAccountId: string }>(
        "/exports/restore", restoreFile, { "Content-Type": "application/zip" }
      );
      setRestoreSuccess({ restoredRecords: Number(result.restoredRecords ?? 0), updatedRecords: Number(result.updatedRecords ?? 0) });
      setRestoreFile(null); setRestorePreview(null); setRestorePhrase("");
      show(english ? "Backup restore completed." : "Ripristino del backup completato.");
    } catch (reason) {
      if (reason instanceof ApiError) {
        const localized: Record<string, string> = {
          BACKUP_TARGET_NOT_EMPTY: words.errorTargetNotEmpty, BACKUP_ID_CONFLICT: words.errorIdConflict,
          BACKUP_FORMAT_UNSUPPORTED: words.errorFormat, BACKUP_CHECKSUM_MISMATCH: words.errorChecksum,
          BACKUP_ZIP_UNSUPPORTED: words.errorFormat, BACKUP_ROW_LIMIT: words.errorLimit, BACKUP_SIZE_INVALID: words.errorLimit
        };
        setRestoreError(localized[reason.code] || reason.message);
      } else setRestoreError(reason instanceof Error ? reason.message : t("operationFailed"));
    } finally { setRestoreBusy(false); }
  }
  const moduleLabel = (module: string) => labels[module] || module;

  return <div className="page-stack export-wizard">
    <PageHeader eyebrow={t("navAdmin")} title={t("exportTitle")}
      description={english
        ? "Create a private copy of your Vivarqo data. Restoring a backup is a separate advanced operation."
        : "Crea una copia privata dei tuoi dati Vivarqo. Il ripristino di un backup è un'operazione avanzata e separata."} />
    <Panel className="export-create-panel">
      <div className="export-section-heading">
        <span className="export-section-icon"><Icon name="download" size={22} /></span>
        <div><h2>{words.exportTitle}</h2><p>{words.exportDescription}</p></div>
      </div>
      <fieldset className="export-module-fieldset">
        <legend>{words.modules}</legend>
        <div className="export-module-grid">
          {backupModules.map((module) => <label className="checkbox-field" key={module}>
            <input type="checkbox" checked={modules.includes(module)}
              onChange={(event) => setModules((current) => event.target.checked
                ? [...current, module] : current.filter((value) => value !== module))} />
            <span>{moduleLabel(module)}</span>
          </label>)}
        </div>
      </fieldset>
      <label className="checkbox-field export-document-option">
        <input type="checkbox" checked={includeDocuments}
          onChange={(event) => setIncludeDocuments(event.target.checked)} />
        <span><strong>{words.documents}</strong><small>{words.documentsHint}</small></span>
      </label>
      <section className="export-content-summary">
        <div className="export-summary-heading">
          <h3>{words.contents}</h3>
          <Badge tone={isCompleteBackup ? "success" : "warning"}>{isCompleteBackup ? words.fullBackup : words.partialExport}</Badge>
        </div>
        <p className="muted-note">{words.formats}</p>
        <ul className="export-selected-modules">
          {selectedModules.map((module) => <li key={module}><Icon name="checkCircle" size={15} />{moduleLabel(module)}</li>)}
          {!selectedModules.length && <li><Icon name="alert" size={15} />{english ? "No modules selected" : "Nessun modulo selezionato"}</li>}
        </ul>
        <p>{words.docIncluded}: <strong>{includeDocuments ? words.yes : words.no}</strong></p>
        <p className="muted-note">{isCompleteBackup ? words.fullBackupHint : words.partialHint}</p>
      </section>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="export-create-actions">
        <Button onClick={() => void startExport()} disabled={busy || selectedModules.length === 0}>
          <Icon name="download" />{busy ? t("loading") : words.createExport}
        </Button>
        <p className="muted-note">{words.queueHint}</p>
      </div>
    </Panel>

    {exportId && <Panel className="export-job-panel">
      <PanelHeader title={words.statusTitle} action={<Button variant="ghost" size="sm" onClick={resource.reload} disabled={resource.loading}>
        <Icon name="refresh" size={15} />{t("refresh")}
      </Button>} />
      {resource.loading && !resource.data ? <LoadingState />
        : resource.error && !resource.data ? <Alert tone="danger">{resource.error.message}</Alert>
        : <>
          <div className="export-job-status-row">
            <Badge tone={status === "completed" ? "success" : status === "failed" ? "danger" : status === "expired" ? "warning" : "info"}>
              {statusLabels[status] || status}
            </Badge>
            <span>{formatDateTime(getString(job, "createdAt"), locale)}</span><small>{words.createdAt}</small>
          </div>
          <div className={"export-job-progress " + (status === "pending" || status === "processing" ? "is-running" : "")}
            role="progressbar" aria-label={words.statusTitle} aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={status === "completed" ? 100 : status === "failed" || status === "expired" ? 0 : undefined}
            aria-valuetext={statusLabels[status] || status}>
            <span className={status === "completed" ? "is-complete" : status === "failed" || status === "expired" ? "is-failed" : ""} />
          </div>
          <p className="export-job-message">
            {status === "pending" ? words.waiting : status === "processing" ? words.running
              : status === "completed" ? words.finished : status === "failed" ? words.failedText : words.expiredText}
          </p>
          <div className="export-job-summary">
            <div><span>{words.modulesIncluded}</span><strong>{getArray<string>(job, "modules").map(moduleLabel).join(", ") || "—"}</strong></div>
            <div><span>{words.docIncluded}</span><strong>{job?.includeDocuments === true ? words.yes : words.no}</strong></div>
            <div><span>{words.attempts}</span><strong>{Number(job?.attempts ?? 0)}</strong></div>
            <div><span>{words.expiresAt}</span><strong>{formatDateTime(getString(job, "expiresAt"), locale)}</strong></div>
          </div>
          {getString(job, "lastErrorCode") && <Alert tone="danger">{getString(job, "lastErrorCode")}</Alert>}
          {downloadReady && <div className="export-download-action">
            <Button onClick={() => void api.download("/exports/" + exportId + "/download", "vivarqo-export-" + exportId + ".zip")}>
              <Icon name="download" />{words.download}
            </Button>
          </div>}
        </>}
    </Panel>}

    <details id="backup-restore" open={new URLSearchParams(window.location.search).get("restore") === "1"} className="export-restore-advanced">
      <summary><span><Icon name="shield" size={18} />{words.advanced}</span><Badge tone="warning">{words.irreversible}</Badge></summary>
      <div className="export-restore-content">
        <div className="export-section-heading">
          <span className="export-section-icon export-restore-icon"><Icon name="database" size={22} /></span>
          <div><h2>{words.restoreTitle}</h2><p>{words.restoreDescription}</p></div>
        </div>
        <Alert tone="warning">{words.restorePolicy}</Alert>
        <p className="muted-note">{words.accountPolicy}</p>
        <div className="export-restore-target">
          <div><small>{words.environment}</small><strong>{window.location.host}</strong></div>
          <div><small>{words.restoreTarget}</small><strong>{accountName}</strong><span>{accountEmail}</span></div>
        </div>
        <Field label={words.file} hint={words.fileHint}>
          <Input type="file" accept=".zip,application/zip,application/x-zip-compressed"
            disabled={restoreAnalyzing || restoreBusy}
            onChange={(event) => {
              setRestoreFile(event.target.files?.[0] ?? null); setRestorePreview(null);
              setRestoreError(""); setRestoreSuccess(null); setRestorePhrase("");
            }} />
        </Field>
        {restoreFile && <div className="export-selected-file">
          <Icon name="file" size={18} />
          <span><strong>{restoreFile.name}</strong><small>{formatFileSize(restoreFile.size, locale)}</small></span>
          <Button size="sm" variant="secondary" onClick={() => void analyzeRestoreFile()} disabled={restoreAnalyzing || restoreBusy}>
            <Icon name="scan-search" size={15} />{restoreAnalyzing ? words.analyzing : words.analyze}
          </Button>
        </div>}
        {restoreError && <Alert tone="danger">{restoreError}</Alert>}
        {restoreSuccess !== null && <Alert tone="success">{words.restoreSuccess} {english ? `Added: ${Math.max(0, restoreSuccess.restoredRecords - restoreSuccess.updatedRecords)} · Updated: ${restoreSuccess.updatedRecords}` : `Aggiunti: ${Math.max(0, restoreSuccess.restoredRecords - restoreSuccess.updatedRecords)} · Aggiornati: ${restoreSuccess.updatedRecords}`}</Alert>}
        {restorePreview && <section className="export-restore-preflight">
          <div className="export-summary-heading">
            <h3>{words.localCheck}</h3>
            <Badge tone={restorePreview.restorable ? "success" : "danger"}>
              {restorePreview.restorable ? (english ? "Metadata compatible" : "Metadati compatibili") : (english ? "Not restorable" : "Non ripristinabile")}
            </Badge>
          </div>
          <div className="export-preflight-grid">
            <div><small>{words.sourceIdentity}</small><strong>{restorePreview.sourceDisplayName || words.sourceUnknown}</strong><span>{restorePreview.sourceEmail}</span></div>
            <div><small>{words.backupDate}</small><strong>{restorePreview.createdAt ? formatDateTime(restorePreview.createdAt, locale) : "—"}</strong></div>
            <div><small>{words.totalFiles}</small><strong>{restorePreview.archiveEntryCount}</strong><span>{formatFileSize(restorePreview.archiveSize, locale)}</span></div>
            <div><small>{words.csvTables}</small><strong>{restorePreview.csvTableCount}</strong></div>
            <div><small>{words.documentsCount}</small><strong>{restorePreview.documentCount}</strong></div>
            <div><small>{words.animalPhotos}</small><strong>{restorePreview.animalPhotoCount}</strong></div>
            <div><small>{words.eggPhotos}</small><strong>{restorePreview.eggPhotoCount}</strong></div>
          </div>
          <div className="export-preflight-modules">
            <strong>{words.modulesIncluded}</strong><ul>{restorePreview.modules.map((module) => <li key={module}>{moduleLabel(module)}</li>)}</ul>
          </div>
          {restorePreview.issues.length > 0 && <Alert tone="danger"><ul>{restorePreview.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul></Alert>}
          {restorePreview.restorable && <Alert tone="success">{words.compatible}</Alert>}
          <Alert tone="warning">{words.serverCheck}</Alert>
          <p className="muted-note">{words.accountEmpty}</p>
          {restorePreview.restorable && <div className="export-restore-confirm">
            <Field label={words.confirmPhrase}
              hint={english ? "Matching records are replaced with the values from the backup. Create a current backup first; records not included in the archive are left untouched." : "I record corrispondenti vengono aggiornati con i valori del backup. Crea prima una copia attuale; i record non inclusi nell'archivio restano intatti."}>
              <Input value={restorePhrase} onChange={(event) => setRestorePhrase(event.target.value)}
                placeholder={words.restorePhrasePlaceholder} autoComplete="off" disabled={restoreBusy} />
            </Field>
            <Button variant="danger" onClick={() => void restoreBackup()}
              disabled={restoreBusy || restorePhrase.trim().toLocaleUpperCase() !== (english ? "RESTORE" : "RIPRISTINA")}>
              <Icon name="database" />{restoreBusy ? words.restoreBusy : words.restoreAction}
            </Button>
          </div>}
        </section>}
      </div>
    </details>
    {toast}
  </div>;
}

function MiniMetric({ label, value }: { label: string; value: number }) {
  return <div className="metric-card"><div><span className="metric-label">{label}</span><strong>{value}</strong></div></div>;
}
