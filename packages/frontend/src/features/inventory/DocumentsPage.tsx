import { useEffect, useState, type FormEvent } from "react";
import type { DocumentDto, DocumentDeletionJobDto } from "@vivarqo/contracts/inventory";
import { api, ApiError } from "../../lib/api";
import { formatDate, formatNumber, getString, localDateTimeValue, queryString } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import { translate } from "../../lib/i18n";
import { useResource } from "../../hooks/useResource";
import { RemoteSelect } from "../../components/RemoteSelect";
import { Alert, Badge, Button, DataTable, EmptyState, ErrorState, Field, FormSection, Icon, IconButton, Input, ListToolbar, LoadingState, Modal, PageHeader, Pagination, Panel, PanelHeader, Select, Textarea, ViewSwitcher, useToast } from "../../components/ui";
export function DocumentsPage({ locale, path, navigate }: { locale: Locale; path: string; navigate: (path: string) => void }) {
  const t = (key: string) => translate(locale, key);
  const params = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?")) : "");
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [animalId, setAnimalId] = useState(params.get("animalId") ?? "");
  const [cycleId, setCycleId] = useState(params.get("cycleId") ?? "");
  const [search, setSearch] = useState(params.get("q") ?? "");
  useEffect(() => {
    const currentParams = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?")) : "");
    setSearch(currentParams.get("q") ?? "");
    setAnimalId(currentParams.get("animalId") ?? "");
    setCycleId(currentParams.get("cycleId") ?? "");
    setPage(1);
  }, [path]);
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState("other");
  const [note, setNote] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [reminderDays, setReminderDays] = useState("30");
  const [uploadModal, setUploadModal] = useState(Boolean(params.get("animalId") || params.get("cycleId")));
  const [editing, setEditing] = useState<DocumentDto | null>(null);
  const [editCategory, setEditCategory] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editExpiresAt, setEditExpiresAt] = useState("");
  const [editReminderDays, setEditReminderDays] = useState("30");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { toast, show } = useToast();
  const resource = useResource<{ documents: DocumentDto[]; pagination: { page: number; totalPages: number; total: number } }>(
    "/documents" + queryString({ page, pageSize: 25, animalId, cycleId, q: search })
  );
  const deletionResource = useResource<{ deletions: DocumentDeletionJobDto[] }>("/document-deletions");

  async function upload(event: FormEvent) {
    event.preventDefault(); if (!file) { setError(t("chooseFile")); return; }
    if (!animalId && !cycleId) { setError(locale === "it" ? "Collega il documento a un animale o a un ciclo." : "Link the document to an animal or a breeding cycle."); return; }
    setBusy(true); setError("");
    try {
      const headers: Record<string, string> = { "X-Document-Category": category, "X-Document-Name": file.name };
      if (animalId) headers["X-Animal-Id"] = animalId;
      if (cycleId) headers["X-Cycle-Id"] = cycleId;
      if (note) headers["X-Document-Note"] = note;
      if (expiresAt) {
        headers["X-Document-Expires-At"] = expiresAt;
        headers["X-Document-Reminder-Days"] = String(Math.max(0, Math.min(3650, Number.isFinite(Number(reminderDays)) ? Number(reminderDays) : 30)));
      }
      await api.upload("/documents", file, headers);
      setUploadModal(false); setFile(null); setExpiresAt(""); setReminderDays("30"); resource.reload(); show(t("uploaded"));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }
  function openEdit(document: DocumentDto) {
    setEditing(document);
    setEditCategory(getString(document, "category"));
    setEditNote(getString(document, "note"));
    setEditExpiresAt(getString(document, "expiresAt").slice(0, 10));
    setEditReminderDays(getString(document, "reminderDays", "30"));
    setError("");
  }
  async function saveMetadata(event: FormEvent) {
    event.preventDefault(); if (!editing) return; setBusy(true); setError("");
    try {
      await api.patch(`/documents/${getString(editing, "id")}`, {
        category: editCategory,
        note: editNote || null,
        expiresAt: editExpiresAt || null,
        reminderDays: Math.max(0, Math.min(3650, Number.isFinite(Number(editReminderDays)) ? Number(editReminderDays) : 30)),
      });
      setEditing(null); resource.reload(); show(t("saveSuccess"));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }
  async function remove(document: DocumentDto) {
    if (!window.confirm(t("confirmDelete"))) return;
    try {
      await api.delete(`/documents/${getString(document, "id")}`);
      resource.reload();
      deletionResource.reload();
      show(t("documentDeletionQueued"));
    } catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
  }
  async function retryDocumentDeletion(job: DocumentDeletionJobDto) {
    try {
      await api.post(`/document-deletions/${getString(job, "id")}/retry`, {});
      deletionResource.reload();
      show(t("documentDeletionQueued"));
    } catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
  }

  return <div className="page-stack">
    <PageHeader eyebrow={t("navResources")} title={t("documentsTitle")} description={t("documentsSubtitle")} action={<Button onClick={() => setUploadModal(true)}><Icon name="upload" />{t("uploadDocument")}</Button>} />
    <Panel>
      <PanelHeader
        title={locale === "it" ? "Archivio documenti" : "Document archive"}
        action={<ViewSwitcher value={viewMode} onChange={setViewMode} label={locale === "it" ? "Modalità di visualizzazione" : "Display mode"} cardsLabel={locale === "it" ? "Schede" : "Cards"} tableLabel={locale === "it" ? "Tabella" : "Table"} />}
      />
      <ListToolbar searchValue={search} onSearchChange={(value) => { setSearch(value); setPage(1); }} searchPlaceholder={t("search")}
        filters={<><RemoteSelect label={t("animalDetail")} value={animalId} onChange={(value) => { setAnimalId(value); setPage(1); setCycleId(""); }} endpoint="/animals" responseKey="animals" filters={{ status: "all", sort: "name" }} detailEndpoint={(id) => "/animals/" + encodeURIComponent(id)} detailKey="animal" locale={locale} emptyLabel={t("all")} />
        <RemoteSelect label={t("cycles")} value={cycleId} onChange={(value) => { setCycleId(value); setPage(1); setAnimalId(""); }} endpoint="/reproduction-cycles" responseKey="cycles" filters={{ status: "all" }} detailEndpoint={(id) => "/reproduction-cycles/" + encodeURIComponent(id)} detailKey="cycle" locale={locale} emptyLabel={t("all")} /></>}
        activeFilterCount={[search, animalId, cycleId].filter(Boolean).length}
        onClearFilters={() => { setSearch(""); setAnimalId(""); setCycleId(""); setPage(1); }}
        resultCount={resource.data?.pagination.total} onRefresh={resource.reload} loading={resource.loading} />
      <div className="list-meta"><span className="muted-note">{t("privateStorage")}</span></div>
      {resource.loading && !resource.data ? <LoadingState /> : resource.error ? <ErrorState message={resource.error.message} retry={resource.reload} /> : (resource.data?.documents.length ?? 0) === 0 && !search && !animalId && !cycleId ? <EmptyState title={locale === "it" ? "Non hai ancora caricato documenti" : "No documents uploaded yet"} description={locale === "it" ? "Carica schede, certificati, referti o altri file e collegali a un animale o a un ciclo riproduttivo." : "Upload records, certificates, reports or other files and link them to an animal or breeding cycle."} action={<Button onClick={() => setUploadModal(true)}><Icon name="upload" size={15} />{t("uploadDocument")}</Button>} /> : viewMode === "cards" ? <div className="document-card-grid">{(resource.data?.documents ?? []).map((document) => {
        const filename = getString(document, "originalFilename", "document");
        const extensionStart = filename.lastIndexOf(".");
        const fileType = extensionStart > 0 ? filename.slice(extensionStart + 1).toUpperCase() : "FILE";
        const expiresAt = getString(document, "expiresAt");
        const expiryTime = expiresAt ? Date.parse(expiresAt) : Number.NaN;
        const isExpired = Number.isFinite(expiryTime) && expiryTime < Date.now();
        const expiresSoon = Number.isFinite(expiryTime) && !isExpired && expiryTime <= Date.now() + 30 * 86_400_000;
        const linkedRecord = getString(document.animal, "name") || getString(document.cycle, "name") || (getString(document, "animalId") ? t("navAnimals") : t("cycles"));
        const categoryLabel = getString(document, "category", "other").replaceAll("_", " ");
        return <article className="document-card" key={getString(document, "id")}>
          <div className="document-card-preview">
            <span className="document-file-type">{fileType}</span>
            <Icon name="file" size={30} />
            <small>{formatNumber(getString(document, "sizeBytes"), locale, 0)} bytes</small>
          </div>
          <div className="document-card-content">
            <div className="document-card-topline">
              <Badge>{categoryLabel}</Badge>
              {isExpired ? <Badge tone="danger">{locale === "it" ? "Scaduto" : "Expired"}</Badge>
                : expiresSoon ? <Badge tone="warning">{locale === "it" ? "In scadenza" : "Expiring soon"}</Badge>
                : <Badge tone="neutral">{expiresAt ? (locale === "it" ? "Valido" : "Valid") : (locale === "it" ? "Senza scadenza" : "No expiry")}</Badge>}
            </div>
            <h3 title={filename}>{filename}</h3>
            <p className="document-card-meta">{locale === "it" ? "Caricato il " : "Uploaded "}{formatDate(getString(document, "createdAt"), locale)}</p>
            <div className="document-card-link"><Icon name="link" size={14} /><span>{linkedRecord}</span></div>
            {expiresAt && <p className="document-card-expiry">{locale === "it" ? "Scadenza: " : "Expires: "}{formatDate(expiresAt, locale)}</p>}
            {getString(document, "note") && <p className="document-card-note">{getString(document, "note")}</p>}
            <div className="document-card-actions">
              <Button size="sm" variant="secondary" onClick={() => void api.download(`/documents/${getString(document, "id")}/download`, filename)}><Icon name="download" size={14} />{t("download")}</Button>
              <div className="row-actions"><IconButton label={t("edit")} onClick={() => openEdit(document)}><Icon name="edit" /></IconButton><IconButton label={t("delete")} onClick={() => void remove(document)}><Icon name="trash" /></IconButton></div>
            </div>
          </div>
        </article>;
      })}</div> : <DataTable headers={[t("file"), t("documentCategory"), t("date"), locale === "it" ? "Scadenza" : "Expiry", t("animalDetail"), t("actions")]} rows={(resource.data?.documents ?? []).map((document) => [
        <div className="document-name"><span className="item-symbol"><Icon name="file" /></span><span><strong>{getString(document, "originalFilename")}</strong><small>{formatNumber(getString(document, "sizeBytes"), locale, 0)} bytes</small></span></div>,
        getString(document, "category"), formatDate(getString(document, "createdAt"), locale),
        getString(document, "expiresAt") ? formatDate(getString(document, "expiresAt"), locale) : "—",
        getString(document.animal, "name") || getString(document.cycle, "name") || (getString(document, "animalId") ? t("navAnimals") : t("cycles")),
        <div className="row-actions"><IconButton label={t("download")} onClick={() => void api.download(`/documents/${getString(document, "id")}/download`, getString(document, "originalFilename", "document"))}><Icon name="download" /></IconButton><IconButton label={t("edit")} onClick={() => openEdit(document)}><Icon name="edit" /></IconButton><IconButton label={t("delete")} onClick={() => void remove(document)}><Icon name="trash" /></IconButton></div>
      ])} empty={t("noDocuments")} />}      {resource.data?.pagination && <Pagination page={page} totalPages={resource.data.pagination.totalPages} onChange={setPage} label={t("page")} />}
    </Panel>
    {deletionResource.data?.deletions.length ? <Panel>
      <div className="list-meta">
        <strong>{t("documentDeletionStatus")}</strong>
        <Button size="sm" variant="ghost" onClick={deletionResource.reload}><Icon name="refresh" />{t("refresh")}</Button>
      </div>
      <div className="record-list">
        {deletionResource.data.deletions.map((job) => {
          const status = getString(job, "status");
          return <div className="record-row" key={getString(job, "id")}>
            <div>
              <strong>{getString(job.document, "originalFilename") || getString(job, "documentId")}</strong>
              <small>{t("documentDeletionStatus_" + status)} · {getString(job, "attempts")} {t("attempts")}</small>
            </div>
            {status === "failed" ? <Button size="sm" variant="secondary" onClick={() => void retryDocumentDeletion(job)}>{t("retry")}</Button> : null}
          </div>;
        })}
      </div>
    </Panel> : null}
    {uploadModal && <Modal title={t("uploadDocument")} onClose={() => setUploadModal(false)} wide>
      <form className="form-stack guided-form" onSubmit={upload}>{error && <Alert tone="danger">{error}</Alert>}
        <FormSection title={locale === "it" ? "File e classificazione" : "File and category"} description={locale === "it" ? "Carica un documento e scegli una categoria per ritrovarlo facilmente nell'archivio." : "Upload a file and choose a category so it is easy to find in the archive."}>
          <Field label={t("file")} hint={locale === "it" ? "PDF, JPG, PNG o WEBP. Dimensione massima 10 MB." : "PDF, JPG, PNG or WEBP. Maximum size 10 MB."}>
            <Input required type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          {file && <div className="selected-file-summary"><Icon name="file" size={18} /><span><strong>{file.name}</strong><small>{formatNumber(file.size, locale, 0)} bytes</small></span></div>}
          <Field label={t("documentCategory")}>
            <Select value={category} onChange={(e) => setCategory(e.target.value)}>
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
        </FormSection>
        <FormSection title={locale === "it" ? "Collegamento" : "Link to a record"} description={locale === "it" ? "Ogni documento deve essere collegato a un animale oppure a un ciclo riproduttivo." : "Every document must be linked to an animal or a breeding cycle."}>
          <RemoteSelect label={t("animalDetail")} value={animalId} onChange={(value) => { setAnimalId(value); if (value) setCycleId(""); }} endpoint="/animals" responseKey="animals" filters={{ status: "all", sort: "name" }} detailEndpoint={(id) => `/animals/${encodeURIComponent(id)}`} detailKey="animal" locale={locale} />
          <div className="form-choice-divider"><span>{locale === "it" ? "oppure" : "or"}</span></div>
          <RemoteSelect label={t("cycles")} value={cycleId} onChange={(value) => { setCycleId(value); if (value) setAnimalId(""); }} endpoint="/reproduction-cycles" responseKey="cycles" filters={{ status: "all" }} detailEndpoint={(id) => `/reproduction-cycles/${encodeURIComponent(id)}`} detailKey="cycle" locale={locale} />
          {!animalId && !cycleId && <p className="field-hint">{locale === "it" ? "Seleziona uno dei due collegamenti per abilitare il caricamento." : "Select one of these links to enable upload."}</p>}
        </FormSection>
        <details className="form-optional-details" open={Boolean(expiresAt || note.trim())}>
          <summary>{locale === "it" ? "Scadenza e note (facoltative)" : "Expiry and notes (optional)"}</summary>
          <Field label={locale === "it" ? "Scadenza" : "Expiry date"} hint={locale === "it" ? "Imposta una scadenza solo quando il documento ne prevede una." : "Set an expiry only when the document has one."}><Input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} /></Field>
          {expiresAt && <Field label={locale === "it" ? "Promemoria prima della scadenza (giorni)" : "Reminder before expiry (days)"}><Input type="number" min="0" max="3650" value={reminderDays} onChange={(e) => setReminderDays(e.target.value)} /></Field>}
          <Field label={t("notes")}><Textarea rows={3} maxLength={20000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </details>
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={() => setUploadModal(false)}>{t("cancel")}</Button><Button type="submit" disabled={busy || !file || (!animalId && !cycleId)}>{busy ? t("loading") : t("uploadDocument")}</Button></div>
      </form>
    </Modal>}
    {editing && <Modal title={t("edit")} onClose={() => setEditing(null)}><form className="form-stack" onSubmit={saveMetadata}>{error && <Alert tone="danger">{error}</Alert>}<Field label={t("documentCategory")}><Input value={editCategory} onChange={(e) => setEditCategory(e.target.value)} /></Field><Field label={t("notes")}><Textarea rows={3} value={editNote} onChange={(e) => setEditNote(e.target.value)} /></Field>
        <Field label={locale === "it" ? "Scadenza (facoltativa)" : "Expiry date (optional)"}><Input type="date" value={editExpiresAt} onChange={(e) => setEditExpiresAt(e.target.value)} /></Field>
        {editExpiresAt && <Field label={locale === "it" ? "Promemoria prima della scadenza (giorni)" : "Reminder before expiry (days)"}><Input type="number" min="0" max="3650" value={editReminderDays} onChange={(e) => setEditReminderDays(e.target.value)} /></Field>}
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={() => setEditing(null)}>{t("cancel")}</Button><Button type="submit" disabled={busy}>{t("save")}</Button></div></form></Modal>}
    {toast}
  </div>;
}