import { useEffect, useState, type FormEvent } from "react";
import type { DocumentDto, DocumentDeletionJobDto } from "@vivarqo/contracts/inventory";
import { api, ApiError } from "../../lib/api";
import { formatDate, formatNumber, getString, queryString, todayDate } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import { translate } from "../../lib/i18n";
import { useResource } from "../../hooks/useResource";
import { RemoteSelect } from "../../components/RemoteSelect";
import { requestConfirmation } from "../../components/GlobalDialogHost";
import {
  Alert, Badge, Button, DataTable, EmptyState, ErrorState, Field, FormSection,
  Icon, IconButton, Input, ListToolbar, LoadingState, Modal, PageHeader, Pagination,
  Panel, PanelHeader, Select, Textarea, ViewSwitcher, useToast
} from "../../components/ui";

type DocumentRecordDto = DocumentDto & {
  mimeType?: string;
  cycleId?: string | null;
};

type DocumentsResponseDto = {
  documents: DocumentRecordDto[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
};

type LinkType = "animal" | "cycle";
type ExpiryFilter = "" | "expired" | "expiring" | "valid" | "no_expiry";

function parseExpiryFilter(value: string | null): ExpiryFilter {
  return value === "expired" || value === "expiring" || value === "valid" || value === "no_expiry" ? value : "";
}

const maximumDocumentBytes = 10 * 1024 * 1024;
const documentCategories = [
  "other", "cites_certificate", "birth_certificate", "purchase_document",
  "veterinary_report", "health_certificate", "pedigree", "additional_photograph"
] as const;
const acceptedExtensions = new Set(["pdf", "jpg", "jpeg", "png", "webp"]);
const acceptedMimeTypes = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function formatFileSize(value: string | number, locale: Locale): string {
  const bytes = Math.max(0, Number(value) || 0);
  if (bytes < 1024) return formatNumber(bytes, locale, 0) + " B";
  if (bytes < 1024 * 1024) return formatNumber(bytes / 1024, locale, 1) + " KB";
  return formatNumber(bytes / (1024 * 1024), locale, 2) + " MB";
}

function filePresentation(document: DocumentRecordDto, filename: string): {
  icon: string;
  label: string;
  kind: "pdf" | "image" | "file";
} {
  const mimeType = getString(document, "mimeType").toLocaleLowerCase();
  const extension = filename.includes(".") ? filename.split(".").pop()!.toLocaleLowerCase() : "";
  if (mimeType === "application/pdf" || extension === "pdf") {
    return { icon: "file-text", label: "PDF", kind: "pdf" };
  }
  if (mimeType.startsWith("image/") || ["jpg", "jpeg", "png", "webp"].includes(extension)) {
    return { icon: "image", label: extension ? extension.toUpperCase() : "IMG", kind: "image" };
  }
  return { icon: "file", label: extension ? extension.toUpperCase() : "FILE", kind: "file" };
}

function categoryLabel(value: string, locale: Locale): string {
  const labels: Record<string, { it: string; en: string }> = {
    other: { it: "Altro", en: "Other" },
    cites_certificate: { it: "Certificato CITES", en: "CITES certificate" },
    birth_certificate: { it: "Certificato di nascita", en: "Birth certificate" },
    purchase_document: { it: "Documento di acquisto", en: "Purchase document" },
    veterinary_report: { it: "Referto veterinario", en: "Veterinary report" },
    health_certificate: { it: "Certificato sanitario", en: "Health certificate" },
    pedigree: { it: "Pedigree", en: "Pedigree" },
    additional_photograph: { it: "Fotografia aggiuntiva", en: "Additional photograph" }
  };
  return labels[value]?.[locale] ?? value.replaceAll("_", " ");
}

export function DocumentsPage({ locale, path, navigate }: {
  locale: Locale;
  path: string;
  navigate: (path: string) => void;
}) {
  const t = (key: string) => translate(locale, key);
  const it = locale === "it";
  const initialParams = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?")) : "");
  const initialAnimalId = initialParams.get("animalId") ?? "";
  const initialCycleId = initialParams.get("cycleId") ?? "";

  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [animalId, setAnimalId] = useState(initialAnimalId);
  const [cycleId, setCycleId] = useState(initialCycleId);
  const [search, setSearch] = useState(initialParams.get("q") ?? "");
  const [filterCategory, setFilterCategory] = useState(initialParams.get("category") ?? "");
  const [expiryFilter, setExpiryFilter] = useState<ExpiryFilter>(parseExpiryFilter(initialParams.get("expiry")));
  const [uploadModal, setUploadModal] = useState(Boolean(initialAnimalId || initialCycleId));

  const [file, setFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [category, setCategory] = useState("other");
  const [note, setNote] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [reminderDays, setReminderDays] = useState("30");
  const [uploadLinkType, setUploadLinkType] = useState<LinkType>(initialCycleId ? "cycle" : "animal");
  const [uploadAnimalId, setUploadAnimalId] = useState(initialAnimalId);
  const [uploadCycleId, setUploadCycleId] = useState(initialCycleId);

  const [editing, setEditing] = useState<DocumentRecordDto | null>(null);
  const [editCategory, setEditCategory] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editExpiresAt, setEditExpiresAt] = useState("");
  const [editReminderDays, setEditReminderDays] = useState("30");

  const [busy, setBusy] = useState(false);
  const [retryingJobId, setRetryingJobId] = useState("");
  const [error, setError] = useState("");
  const { toast, show } = useToast();

  useEffect(() => {
    const current = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?")) : "");
    setSearch(current.get("q") ?? "");
    setAnimalId(current.get("animalId") ?? "");
    setCycleId(current.get("cycleId") ?? "");
    setFilterCategory(current.get("category") ?? "");
    setExpiryFilter(parseExpiryFilter(current.get("expiry")));
    setPage(1);
  }, [path]);

  const resource = useResource<DocumentsResponseDto>(
    "/documents" + queryString({
      page, pageSize: 25, animalId, cycleId, q: search,
      category: filterCategory, expiry: expiryFilter
    })
  );
  const deletionResource = useResource<{ deletions: DocumentDeletionJobDto[] }>("/document-deletions");

  const documents = resource.data?.documents ?? [];
  const totalDocuments = resource.data?.pagination.total;
  const activeDeletionJobs = (deletionResource.data?.deletions ?? [])
    .filter((job) => getString(job, "status") !== "completed");
  const failedDeletionCount = activeDeletionJobs.filter((job) => getString(job, "status") === "failed").length;
  const filterCount = [search, animalId, cycleId, filterCategory, expiryFilter].filter(Boolean).length;
  const uploadLinked = uploadLinkType === "animal" ? uploadAnimalId : uploadCycleId;
  const fileTooLarge = Boolean(file && file.size > maximumDocumentBytes);
  const fileExtension = file?.name.includes(".") ? file.name.split(".").pop()!.toLocaleLowerCase() : "";
  const fileTypeValid = Boolean(file && acceptedExtensions.has(fileExtension)
    && (!file.type || acceptedMimeTypes.has(file.type.toLocaleLowerCase())));
  const reminderValue = reminderDays.trim() === "" ? Number.NaN : Number(reminderDays);
  const validReminder = Number.isInteger(reminderValue) && reminderValue >= 0 && reminderValue <= 3650;
  const uploadCanSave = Boolean(file)
    && fileTypeValid
    && !fileTooLarge
    && Boolean(uploadLinked)
    && (!expiresAt || isValidDateOnly(expiresAt))
    && (!expiresAt || validReminder);

  function openUpload() {
    setFile(null);
    setFileInputKey((value) => value + 1);
    setCategory("other");
    setNote("");
    setExpiresAt("");
    setReminderDays("30");
    setUploadAnimalId(animalId);
    setUploadCycleId(cycleId);
    setUploadLinkType(cycleId ? "cycle" : "animal");
    setError("");
    setUploadModal(true);
  }

  function clearFile() {
    setFile(null);
    setFileInputKey((value) => value + 1);
    setError("");
  }

  function changeLinkType(next: LinkType) {
    setUploadLinkType(next);
    setUploadAnimalId("");
    setUploadCycleId("");
  }

  function changeAnimalFilter(value: string) {
    setAnimalId(value);
    if (value) setCycleId("");
    setPage(1);
  }

  function changeCycleFilter(value: string) {
    setCycleId(value);
    if (value) setAnimalId("");
    setPage(1);
  }

  function clearAllFilters() {
    setSearch("");
    setAnimalId("");
    setCycleId("");
    setFilterCategory("");
    setExpiryFilter("");
    setPage(1);
  }

  function openEdit(document: DocumentRecordDto) {
    setEditing(document);
    setEditCategory(getString(document, "category", "other"));
    setEditNote(getString(document, "note"));
    setEditExpiresAt(getString(document, "expiresAt").slice(0, 10));
    setEditReminderDays(getString(document, "reminderDays", "30"));
    setError("");
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || fileTooLarge || !fileTypeValid || !uploadLinked) {
      setError(it
        ? "Seleziona un file PDF, JPG, PNG o WEBP (massimo 10 MB) e un solo record a cui collegarlo."
        : "Choose a PDF, JPG, PNG or WEBP file (maximum 10 MB) and one record to link it to.");
      return;
    }
    if (expiresAt && !isValidDateOnly(expiresAt)) {
      setError(it ? "Inserisci una data di scadenza valida." : "Enter a valid expiry date.");
      return;
    }
    if (expiresAt && !validReminder) {
      setError(it ? "Il promemoria deve essere un numero intero tra 0 e 3650 giorni." : "The reminder must be a whole number between 0 and 3650 days.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const headers: Record<string, string> = {
        "X-Document-Category": category,
        "X-Document-Name": file.name
      };
      if (uploadLinkType === "animal") headers["X-Animal-Id"] = uploadAnimalId;
      else headers["X-Cycle-Id"] = uploadCycleId;
      if (note.trim()) headers["X-Document-Note"] = note.trim();
      if (expiresAt) {
        headers["X-Document-Expires-At"] = expiresAt;
        headers["X-Document-Reminder-Days"] = String(reminderValue);
      }
      await api.upload("/documents", file, headers);
      setUploadModal(false);
      setFile(null);
      setFileInputKey((value) => value + 1);
      setExpiresAt("");
      setReminderDays("30");
      await resource.reload();
      show(t("uploaded"));
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function saveMetadata(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    if (!editCategory.trim() || editCategory.trim().length > 40
      || (editExpiresAt !== "" && !isValidDateOnly(editExpiresAt))
      || !Number.isInteger(Number(editReminderDays)) || Number(editReminderDays) < 0 || Number(editReminderDays) > 3650) {
      setError(it
        ? "Controlla categoria, scadenza e promemoria."
        : "Check the category, expiry date and reminder.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.patch("/documents/" + getString(editing, "id"), {
        category: editCategory.trim(),
        note: editNote.trim() || null,
        expiresAt: editExpiresAt || null,
        reminderDays: Number(editReminderDays)
      });
      setEditing(null);
      await resource.reload();
      show(t("saveSuccess"));
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function remove(document: DocumentRecordDto) {
    const confirmed = await requestConfirmation({
      title: it ? "Elimina documento" : "Delete document",
      description: it
        ? <>Vuoi eliminare il documento <strong>{getString(document, "originalFilename")}</strong>? La richiesta verrà accodata e il file sarà rimosso dallo storage in background.</>
        : <>Delete the document <strong>{getString(document, "originalFilename")}</strong>? The request will be queued and the file removed from storage in the background.</>,
      confirmLabel: it ? "Elimina documento" : "Delete document",
      cancelLabel: t("cancel")
    });
    if (!confirmed) return;
    try {
      await api.delete("/documents/" + getString(document, "id"));
      await Promise.all([resource.reload(), deletionResource.reload()]);
      show(it
        ? "Richiesta di eliminazione accodata. Il file verrà rimosso dallo storage in background."
        : "Deletion queued. The file will be removed from storage in the background.", "info");
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    }
  }

  async function retryDocumentDeletion(job: DocumentDeletionJobDto) {
    setRetryingJobId(getString(job, "id"));
    try {
      await api.post("/document-deletions/" + getString(job, "id") + "/retry", {});
      await deletionResource.reload();
      show(it
        ? "Nuovo tentativo accodato. L'eliminazione non è ancora completata."
        : "Retry queued. Deletion is not complete yet.", "info");
    } catch (reason) {
      await deletionResource.reload();
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    } finally {
      setRetryingJobId("");
    }
  }

  const expiryLabel = (document: DocumentRecordDto) => {
    const expiry = getString(document, "expiresAt");
    if (!expiry) return it ? "Senza scadenza" : "No expiry";
    const expiryDate = expiry.slice(0, 10);
    if (expiryDate < todayDate()) return (it ? "Scaduto il " : "Expired on ") + formatDate(expiry, locale);
    return (it ? "Scade il " : "Expires on ") + formatDate(expiry, locale);
  };

  function expiryPresentation(document: DocumentRecordDto): {
    expired: boolean;
    expiringSoon: boolean;
    tone: "danger" | "warning" | "success" | "neutral";
    label: string;
  } {
    const expiry = getString(document, "expiresAt");
    if (!expiry) return { expired: false, expiringSoon: false, tone: "neutral", label: it ? "Senza scadenza" : "No expiry" };
    const expiryDate = expiry.slice(0, 10);
    const expired = expiryDate < todayDate();
    const expiringSoon = !expired && expiryDate <= addDays(todayDate(), 30);
    return {
      expired,
      expiringSoon,
      tone: expired ? "danger" : expiringSoon ? "warning" : "success",
      label: expiryLabel(document)
    };
  }

  function recordPresentation(document: DocumentRecordDto): { label: string; path: string } {
    const animalName = getString(document.animal, "name");
    const cycleName = getString(document.cycle, "name");
    if (getString(document, "animalId")) {
      return {
        label: animalName || (it ? "Apri scheda animale" : "Open animal record"),
        path: "/animals/" + encodeURIComponent(getString(document, "animalId"))
      };
    }
    const cycleId = getString(document, "cycleId");
    return {
      label: cycleName || (it ? "Apri ciclo riproduttivo" : "Open breeding cycle"),
      path: cycleId ? "/reproduction-cycles/" + encodeURIComponent(cycleId) : "/reproduction"
    };
  }

  const filterControls = <>
    <RemoteSelect
      label={t("animalDetail")}
      value={animalId}
      onChange={changeAnimalFilter}
      endpoint="/animals"
      responseKey="animals"
      filters={{ status: "all", sort: "name" }}
      detailEndpoint={(id) => "/animals/" + encodeURIComponent(id)}
      detailKey="animal"
      locale={locale}
      emptyLabel={t("all")}
    />
    <RemoteSelect
      label={t("cycles")}
      value={cycleId}
      onChange={changeCycleFilter}
      endpoint="/reproduction-cycles"
      responseKey="cycles"
      filters={{ status: "all" }}
      detailEndpoint={(id) => "/reproduction-cycles/" + encodeURIComponent(id)}
      detailKey="cycle"
      locale={locale}
      emptyLabel={t("all")}
    />
    <Field label={it ? "Categoria documento" : "Document category"}>
      <Select aria-label={it ? "Filtra per categoria" : "Filter by category"} value={filterCategory} onChange={(event) => {
        setFilterCategory(event.target.value);
        setPage(1);
      }}>
        <option value="">{t("all")}</option>
        {documentCategories.map((value) => <option value={value} key={value}>{categoryLabel(value, locale)}</option>)}
      </Select>
    </Field>
    <Field label={it ? "Scadenza" : "Expiry"}>
      <Select aria-label={it ? "Filtra per scadenza" : "Filter by expiry"} value={expiryFilter} onChange={(event) => {
        setExpiryFilter(event.target.value as ExpiryFilter);
        setPage(1);
      }}>
        <option value="">{it ? "Tutte" : "All"}</option>
        <option value="expired">{it ? "Scaduti" : "Expired"}</option>
        <option value="expiring">{it ? "Entro 30 giorni" : "Within 30 days"}</option>
        <option value="valid">{it ? "Oltre 30 giorni" : "More than 30 days"}</option>
        <option value="no_expiry">{it ? "Senza scadenza" : "No expiry"}</option>
      </Select>
    </Field>
  </>;

  const filterChips: Array<{ key: string; label: string; clear: () => void }> = [];
  if (search.trim()) filterChips.push({ key: "q", label: (it ? "Ricerca: " : "Search: ") + search.trim(), clear: () => setSearch("") });
  if (animalId) filterChips.push({ key: "animal", label: it ? "Animale" : "Animal", clear: () => setAnimalId("") });
  if (cycleId) filterChips.push({ key: "cycle", label: it ? "Ciclo riproduttivo" : "Breeding cycle", clear: () => setCycleId("") });
  if (filterCategory) filterChips.push({ key: "category", label: categoryLabel(filterCategory, locale), clear: () => setFilterCategory("") });
  if (expiryFilter) {
    const labels: Record<Exclude<ExpiryFilter, "">, string> = {
      expired: it ? "Scaduti" : "Expired",
      expiring: it ? "Entro 30 giorni" : "Within 30 days",
      valid: it ? "Oltre 30 giorni" : "More than 30 days",
      no_expiry: it ? "Senza scadenza" : "No expiry"
    };
    filterChips.push({ key: "expiry", label: labels[expiryFilter], clear: () => setExpiryFilter("") });
  }

  const rows = documents.map((document) => {
    const filename = getString(document, "originalFilename", "document");
    const presentation = filePresentation(document, filename);
    const expiry = expiryPresentation(document);
    const record = recordPresentation(document);
    return [
      <div className="document-name document-table-name">
        <span className={"document-file-icon is-" + presentation.kind}><Icon name={presentation.icon} size={19} /><small>{presentation.label}</small></span>
        <span><strong title={filename}>{filename}</strong><small>{formatFileSize(getString(document, "sizeBytes"), locale)}</small></span>
      </div>,
      categoryLabel(getString(document, "category", "other"), locale),
      formatDate(getString(document, "createdAt"), locale),
      <Badge tone={expiry.tone}>{expiry.label}</Badge>,
      <button type="button" className="document-record-link" onClick={() => navigate(record.path)}>{record.label}</button>,
      <div className="row-actions">
        <IconButton label={t("download")} onClick={() => void api.download("/documents/" + getString(document, "id") + "/download", filename)}><Icon name="download" /></IconButton>
        <IconButton label={t("edit")} onClick={() => openEdit(document)}><Icon name="edit" /></IconButton>
        <IconButton label={t("delete")} onClick={() => void remove(document)}><Icon name="trash" /></IconButton>
      </div>
    ];
  });

  return <div className="page-stack documents-page">
    <PageHeader
      eyebrow={t("navResources")}
      title={t("documentsTitle")}
      description={resource.data
        ? (it ? totalDocuments + " documenti archiviati nello spazio privato." : totalDocuments + " documents in your private archive.")
        : t("documentsSubtitle")}
      action={<Button onClick={openUpload}><Icon name="upload" />{t("uploadDocument")}</Button>}
    />

    <Panel>
      <PanelHeader
        title={it ? "Archivio documenti" : "Document archive"}
        description={it ? "File privati collegati alle schede animali o ai cicli riproduttivi." : "Private files linked to animal records or breeding cycles."}
        action={<ViewSwitcher value={viewMode} onChange={setViewMode} label={it ? "Modalità di visualizzazione" : "Display mode"} cardsLabel={it ? "Schede" : "Cards"} tableLabel={it ? "Tabella" : "Table"} />}
      />
      <ListToolbar
        searchValue={search}
        onSearchChange={(value) => { setSearch(value); setPage(1); }}
        searchPlaceholder={t("search")}
        filters={filterControls}
        activeFilterCount={filterCount}
        onClearFilters={clearAllFilters}
        resultCount={totalDocuments}
        onRefresh={resource.reload}
        loading={resource.loading}
      />
      {filterChips.length > 0 && <div className="document-filter-chips" aria-label={it ? "Filtri applicati" : "Applied filters"}>
        {filterChips.map((chip) => <button type="button" className="document-filter-chip" key={chip.key} onClick={() => { chip.clear(); setPage(1); }}>
          <span>{chip.label}</span><Icon name="x" size={13} />
        </button>)}
        <button type="button" className="document-clear-filters" onClick={clearAllFilters}>{it ? "Rimuovi tutti" : "Clear all"}</button>
      </div>}
      <div className="document-privacy-note"><Icon name="lock" size={14} />{t("privateStorage")}</div>

      {resource.loading && !resource.data ? <LoadingState /> : resource.error ? <ErrorState message={resource.error.message} retry={resource.reload} /> :
        documents.length === 0 && filterCount === 0
          ? <EmptyState
            title={it ? "Non hai ancora caricato documenti" : "No documents uploaded yet"}
            description={it
              ? "Carica schede, certificati, referti o fotografie e collegali a un animale o a un ciclo riproduttivo."
              : "Upload records, certificates, reports or photographs and link them to an animal or a breeding cycle."}
            action={<Button onClick={openUpload}><Icon name="upload" size={15} />{t("uploadDocument")}</Button>}
          />
          : documents.length === 0
            ? <EmptyState
              title={it ? "Nessun documento trovato" : "No matching documents"}
              description={it ? "Modifica la ricerca o rimuovi uno o più filtri." : "Change the search or remove one or more filters."}
              action={<Button variant="secondary" onClick={clearAllFilters}>{it ? "Azzera filtri" : "Clear filters"}</Button>}
            />
            : viewMode === "cards"
              ? <div className="document-card-grid">
                {documents.map((document) => {
                  const filename = getString(document, "originalFilename", "document");
                  const presentation = filePresentation(document, filename);
                  const expiry = expiryPresentation(document);
                  const record = recordPresentation(document);
                  return <article className="document-card" key={getString(document, "id")}>
                    <div className={"document-card-preview is-" + presentation.kind}>
                      <span className="document-file-type">{presentation.label}</span>
                      <Icon name={presentation.icon} size={32} />
                      <small>{formatFileSize(getString(document, "sizeBytes"), locale)}</small>
                    </div>
                    <div className="document-card-content">
                      <div className="document-card-topline">
                        <Badge>{categoryLabel(getString(document, "category", "other"), locale)}</Badge>
                        <Badge tone={expiry.tone}>{expiry.expired ? (it ? "Scaduto" : "Expired") : expiry.expiringSoon ? (it ? "In scadenza" : "Expiring soon") : expiry.label}</Badge>
                      </div>
                      <h3 title={filename}>{filename}</h3>
                      <p className="document-card-meta">{it ? "Caricato il " : "Uploaded "}{formatDate(getString(document, "createdAt"), locale)}</p>
                      <button type="button" className="document-record-link document-card-record" onClick={() => navigate(record.path)}>
                        <Icon name="link" size={14} /><span>{record.label}</span><Icon name="arrow-up-right" size={13} />
                      </button>
                      <p className={"document-card-expiry" + (expiry.expired ? " is-expired" : expiry.expiringSoon ? " is-soon" : "")}>{expiry.label}</p>
                      {getString(document, "note") && <p className="document-card-note">{getString(document, "note")}</p>}
                      <div className="document-card-actions">
                        <Button size="sm" variant="secondary" onClick={() => void api.download("/documents/" + getString(document, "id") + "/download", filename)}>
                          <Icon name="download" size={14} />{t("download")}
                        </Button>
                        <div className="row-actions">
                          <IconButton label={t("edit")} onClick={() => openEdit(document)}><Icon name="edit" /></IconButton>
                          <IconButton label={t("delete")} onClick={() => void remove(document)}><Icon name="trash" /></IconButton>
                        </div>
                      </div>
                    </div>
                  </article>;
                })}
              </div>
              : <DataTable
                headers={[t("file"), t("documentCategory"), t("date"), it ? "Scadenza" : "Expiry", it ? "Collegato a" : "Linked to", t("actions")]}
                rows={rows}
                empty={t("noDocuments")}
                mobileLayout="cards"
              />}
      {resource.data?.pagination && <Pagination page={page} totalPages={resource.data.pagination.totalPages} onChange={setPage} label={t("page")} />}
    </Panel>

    {activeDeletionJobs.length > 0 && <Panel>
      <PanelHeader
        title={it ? "Operazioni in corso" : "Operations in progress"}
        description={it
          ? "Stato delle eliminazioni dei file privati. Una richiesta accodata non significa che il file fisico sia già stato cancellato."
          : "Private file deletion status. A queued request does not mean the physical file has already been deleted."}
        action={<Button size="sm" variant="ghost" onClick={deletionResource.reload}><Icon name="refresh" />{t("refresh")}</Button>}
      />
      <details className="document-deletion-disclosure" open={failedDeletionCount > 0}>
        <summary>
          <span>{it ? "Coda eliminazioni" : "Deletion queue"}</span>
          <span className="document-deletion-counts">
            {failedDeletionCount > 0 && <Badge tone="danger">{failedDeletionCount} {it ? "fallite" : "failed"}</Badge>}
            <Badge tone="neutral">{activeDeletionJobs.length} {it ? "attive" : "active"}</Badge>
          </span>
        </summary>
        <div className="document-deletion-list">
          {activeDeletionJobs.map((job) => {
            const status = getString(job, "status");
            const filename = getString(job.document, "originalFilename") || getString(job, "documentId");
            const failed = status === "failed";
            return <article className={"document-deletion-row" + (failed ? " is-failed" : "")} key={getString(job, "id")}>
              <span className="document-deletion-icon"><Icon name={failed ? "alert" : "clock"} size={18} /></span>
              <div className="document-deletion-copy">
                <strong title={filename}>{filename}</strong>
                <span>{t("documentDeletionStatus_" + status)} · {getString(job, "attempts", "0")} {t("attempts")}</span>
                {failed
                  ? <p>{it
                    ? "Il file è ancora presente nell'archivio privato e non è stato eliminato fisicamente. Puoi avviare un nuovo tentativo."
                    : "The file is still present in private storage and has not been physically deleted. You can start another retry."}</p>
                  : <p>{it
                    ? "Eliminazione richiesta: il worker sta gestendo la rimozione definitiva."
                    : "Deletion requested: the worker is handling permanent file removal."}</p>}
              </div>
              {failed && <Button size="sm" variant="secondary" disabled={retryingJobId === getString(job, "id")} onClick={() => void retryDocumentDeletion(job)}>
                <Icon name="refresh" size={14} />{retryingJobId === getString(job, "id") ? t("loading") : t("retry")}
              </Button>}
            </article>;
          })}
        </div>
      </details>
    </Panel>}

    {uploadModal && <Modal title={t("uploadDocument")} onClose={() => setUploadModal(false)} wide className="document-upload-modal">
      <form className="form-stack guided-form document-upload-form" onSubmit={(event) => void upload(event)}>
        {error && <Alert tone="danger">{error}</Alert>}
        <FormSection
          title={it ? "File e classificazione" : "File and category"}
          description={it
            ? "Formati ammessi: PDF, JPG, PNG e WEBP. Dimensione massima 10 MB."
            : "Accepted formats: PDF, JPG, PNG and WEBP. Maximum file size 10 MB."}
        >
          <Field label={t("file")} hint={it ? "Il file viene conservato in uno spazio privato." : "The file is stored in private storage."}>
            <Input
              key={fileInputKey}
              required
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
              onChange={(event) => {
                const selected = event.target.files?.[0] ?? null;
                setFile(selected);
                setError("");
                if (selected && selected.size > maximumDocumentBytes) {
                  setError(it ? "Il file supera il limite massimo di 10 MB." : "The file exceeds the 10 MB limit.");
                } else if (selected) {
                  const extension = selected.name.includes(".") ? selected.name.split(".").pop()!.toLocaleLowerCase() : "";
                  if (!acceptedExtensions.has(extension) || (selected.type && !acceptedMimeTypes.has(selected.type.toLocaleLowerCase()))) {
                    setError(it ? "Formato non supportato. Scegli un PDF, JPG, PNG o WEBP." : "Unsupported format. Choose a PDF, JPG, PNG or WEBP file.");
                  }
                }
              }}
            />
          </Field>
          {file && <div className={"document-selected-file" + (fileTooLarge || !fileTypeValid ? " is-invalid" : "")} aria-live="polite">
            <span className="document-selected-file-icon"><Icon name={filePresentation({ mimeType: file.type } as DocumentRecordDto, file.name).icon} size={22} /></span>
            <span className="document-selected-file-copy"><strong title={file.name}>{file.name}</strong><small>{formatFileSize(file.size, locale)}</small></span>
            <IconButton label={it ? "Rimuovi file selezionato" : "Remove selected file"} onClick={clearFile}><Icon name="x" /></IconButton>
          </div>}
          {fileTooLarge && <p className="field-error">{it ? "Dimensione massima consentita: 10 MB." : "Maximum allowed size: 10 MB."}</p>}
          {file && !fileTooLarge && !fileTypeValid && <p className="field-error">{it ? "Tipo di file non supportato." : "Unsupported file type."}</p>}

          <Field label={t("documentCategory")}>
            <Select value={category} onChange={(event) => setCategory(event.target.value)}>
              {documentCategories.map((value) => <option key={value} value={value}>{categoryLabel(value, locale)}</option>)}
            </Select>
          </Field>
        </FormSection>

        <FormSection
          title={it ? "Collega a un record" : "Link to a record"}
          description={it
            ? "Scegli una sola destinazione: un animale oppure un ciclo riproduttivo."
            : "Choose exactly one destination: an animal or a breeding cycle."}
        >
          <fieldset className="document-link-fieldset">
            <legend>{it ? "Tipo di collegamento" : "Link type"}</legend>
            <label className={uploadLinkType === "animal" ? "is-selected" : ""}>
              <input type="radio" name="document-link-type" value="animal" checked={uploadLinkType === "animal"} onChange={() => changeLinkType("animal")} />
              <span>{it ? "Animale" : "Animal"}</span>
            </label>
            <label className={uploadLinkType === "cycle" ? "is-selected" : ""}>
              <input type="radio" name="document-link-type" value="cycle" checked={uploadLinkType === "cycle"} onChange={() => changeLinkType("cycle")} />
              <span>{it ? "Ciclo riproduttivo" : "Breeding cycle"}</span>
            </label>
          </fieldset>
          {uploadLinkType === "animal"
            ? <RemoteSelect
              label={t("animalDetail")}
              value={uploadAnimalId}
              onChange={setUploadAnimalId}
              endpoint="/animals"
              responseKey="animals"
              filters={{ status: "all", sort: "name" }}
              detailEndpoint={(id) => "/animals/" + encodeURIComponent(id)}
              detailKey="animal"
              locale={locale}
              emptyLabel={it ? "Seleziona un animale" : "Select an animal"}
            />
            : <RemoteSelect
              label={t("cycles")}
              value={uploadCycleId}
              onChange={setUploadCycleId}
              endpoint="/reproduction-cycles"
              responseKey="cycles"
              filters={{ status: "all" }}
              detailEndpoint={(id) => "/reproduction-cycles/" + encodeURIComponent(id)}
              detailKey="cycle"
              locale={locale}
              emptyLabel={it ? "Seleziona un ciclo" : "Select a cycle"}
            />}
          {!uploadLinked && <p className="field-hint">{it
            ? "Il caricamento si abilita dopo aver selezionato una sola destinazione."
            : "Upload is enabled after choosing exactly one destination."}</p>}
        </FormSection>

        <details className="form-optional-details document-upload-optional" open={Boolean(expiresAt || note.trim())}>
          <summary>{it ? "Scadenza e note (facoltative)" : "Expiry and notes (optional)"}</summary>
          <Field label={it ? "Scadenza" : "Expiry date"} hint={it
            ? "Imposta una data solo se il documento ha una scadenza."
            : "Set a date only when the document has an expiry."}>
            <Input type="date" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} />
          </Field>
          {expiresAt && <Field label={it ? "Promemoria prima della scadenza (giorni)" : "Reminder before expiry (days)"}>
            <Input type="number" min="0" max="3650" step="1" value={reminderDays} onChange={(event) => setReminderDays(event.target.value)} />
          </Field>}
          <Field label={t("notes")}><Textarea rows={3} maxLength={20000} value={note} onChange={(event) => setNote(event.target.value)} /></Field>
        </details>

        <section className="document-upload-summary" aria-label={it ? "Riepilogo caricamento" : "Upload summary"}>
          <div className="document-upload-summary-heading"><Icon name="clipboard-check" size={17} /><strong>{it ? "Riepilogo" : "Summary"}</strong></div>
          <dl>
            <div><dt>{t("file")}</dt><dd>{file ? file.name : (it ? "Nessun file selezionato" : "No file selected")}</dd></div>
            <div><dt>{t("documentCategory")}</dt><dd>{categoryLabel(category, locale)}</dd></div>
            <div><dt>{it ? "Collegamento" : "Linked record"}</dt><dd>{uploadLinked ? (uploadLinkType === "animal" ? (it ? "Scheda animale selezionata" : "Animal record selected") : (it ? "Ciclo riproduttivo selezionato" : "Breeding cycle selected")) : (it ? "Da selezionare" : "Not selected")}</dd></div>
            <div><dt>{it ? "Scadenza" : "Expiry"}</dt><dd>{expiresAt && isValidDateOnly(expiresAt) ? formatDate(expiresAt, locale) : (it ? "Nessuna" : "None")}</dd></div>
          </dl>
        </section>

        <div className="modal-actions document-upload-actions">
          <Button variant="secondary" type="button" onClick={() => setUploadModal(false)}>{t("cancel")}</Button>
          <Button type="submit" disabled={busy || !uploadCanSave}>{busy ? t("loading") : t("uploadDocument")}</Button>
        </div>
      </form>
    </Modal>}

    {editing && <Modal title={t("edit")} onClose={() => setEditing(null)} className="document-edit-modal">
      <form className="form-stack document-edit-form" onSubmit={(event) => void saveMetadata(event)}>
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label={t("documentCategory")}>
          <Input required maxLength={40} value={editCategory} onChange={(event) => setEditCategory(event.target.value)} />
        </Field>
        <Field label={t("notes")}><Textarea rows={3} maxLength={20000} value={editNote} onChange={(event) => setEditNote(event.target.value)} /></Field>
        <Field label={it ? "Scadenza (facoltativa)" : "Expiry date (optional)"}>
          <Input type="date" value={editExpiresAt} onChange={(event) => setEditExpiresAt(event.target.value)} />
        </Field>
        {editExpiresAt && <Field label={it ? "Promemoria prima della scadenza (giorni)" : "Reminder before expiry (days)"}>
          <Input type="number" min="0" max="3650" step="1" value={editReminderDays} onChange={(event) => setEditReminderDays(event.target.value)} />
        </Field>}
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={() => setEditing(null)}>{t("cancel")}</Button>
          <Button type="submit" disabled={busy}>{t("save")}</Button>
        </div>
      </form>
    </Modal>}
    {toast}
  </div>;
}
