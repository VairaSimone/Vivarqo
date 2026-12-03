import { useEffect, useState, type FormEvent } from "react";
import type { ClutchDto, OffspringBatchDto, ReproductionCycleSummaryDto } from "@vivarqo/contracts/reproduction";
import { cycleStatuses } from "./types";
import { OffspringConversionModal, type OffspringAnimalDraft } from "./OffspringConversionModal";
import { api, ApiError } from "../../lib/api";
import { celsiusToTemperature, formatDate, formatDateTime, formatTemperature, getArray, getString, localDateTimeValue, queryString, temperatureToCelsius, temperatureUnitLabel, todayDate } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import { translate } from "../../lib/i18n";
import { useResource } from "../../hooks/useResource";
import { RemoteSelect } from "../../components/RemoteSelect";
import { Alert, Badge, Button, ConfirmDialog, DataTable, EmptyState, ErrorState, Field, FormSection, FormStepper, Icon, IconButton, Input, LoadingState, Modal, PageHeader, Tabs, WorkflowGuide, Pagination, Panel, PanelHeader, Select, Textarea, useToast } from "../../components/ui";
export function CycleList({ locale, path, navigate }: { locale: Locale; path: string; navigate: (path: string) => void }) {
  const t = (key: string) => translate(locale, key);
  const params = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?")) : "");
  const tab = params.get("tab") === "offspring" ? "offspring" : "cycles";
  const createRequested = params.get("create") === "1";
  const [page, setPage] = useState(1);
  const [batchPage, setBatchPage] = useState(1);
  const [status, setStatus] = useState("all");
  const [modal, setModal] = useState(false);
  const [cycleStep, setCycleStep] = useState(0);
  const [editing, setEditing] = useState<ReproductionCycleSummaryDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cycleForm, setCycleForm] = useState({ name: "", startedOn: todayDate(), endedOn: "", status: "planned", parentAAnimalId: "", parentBAnimalId: "", notes: "" });
  const [offspringModal, setOffspringModal] = useState(false);
  const [conversionBatch, setConversionBatch] = useState<OffspringBatchDto | null>(null);
  const [conversionBusy, setConversionBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: "cycle"; id: string; name: string }
    | { kind: "offspring"; id: string; bornOn: string; count: number }
    | null
  >(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [offspringForm, setOffspringForm] = useState({ cycleId: "", clutchId: "", bornOn: todayDate(), count: "1", notes: "" });
  const cycles = useResource<{ cycles: ReproductionCycleSummaryDto[]; pagination: { page: number; totalPages: number; total: number } }>(
    tab === "cycles" ? `/reproduction-cycles${queryString({ page, pageSize: 25, status, sort: "priority" })}` : null
  );
  const batches = useResource<{ offspringBatches: OffspringBatchDto[]; pagination: { page: number; totalPages: number; total: number } }>(
    tab === "offspring" ? `/offspring-batches${queryString({ page: batchPage, pageSize: 25 })}` : null
  );
  const offspringClutchesResource = useResource<{ clutches: ClutchDto[] }>(
    offspringForm.cycleId ? `/reproduction-cycles/${encodeURIComponent(offspringForm.cycleId)}/clutches?page=1&pageSize=100` : null
  );
  const cycleMotherResource = useResource<{ animal: { id: string; name: string } }>(
    cycleForm.parentAAnimalId ? `/animals/${encodeURIComponent(cycleForm.parentAAnimalId)}` : null
  );
  const cycleFatherResource = useResource<{ animal: { id: string; name: string } }>(
    cycleForm.parentBAnimalId ? `/animals/${encodeURIComponent(cycleForm.parentBAnimalId)}` : null
  );
  const statistics = useResource<{
    summary: { cycleCount: number; pairingCount: number; clutchCount: number; declaredEggCount: number; registeredEggCount: number; fertilityRatePct: number | null; hatchRatePct: number | null; lossRatePct: number | null; avgPairingToDepositionDays: number | null; avgDepositionToHatchDays: number | null };
    seasons: Array<{ season: string; cycleCount: number; clutchCount: number; fertilityRatePct: number | null; hatchRatePct: number | null; lossRatePct: number | null }>;
    pairs: Array<{ key: string; motherName: string; fatherName: string; cycleCount: number; pairingCount: number; clutchCount: number; fertilityRatePct: number | null; hatchRatePct: number | null }>;
    parents: Array<{ animalId: string; name: string; role: "mother" | "father"; cycleCount: number; fertilityRatePct: number | null; hatchRatePct: number | null }>;
  }>("/reproduction-statistics");
  const { toast, show } = useToast();

  function openCycle(cycle?: ReproductionCycleSummaryDto) {
    setEditing(cycle ?? null);
    setCycleForm({
      name: getString(cycle, "name"), startedOn: getString(cycle, "startedOn") || todayDate(),
      endedOn: getString(cycle, "endedOn"), status: getString(cycle, "status", "planned"),
      parentAAnimalId: getString(cycle, "parentAAnimalId"), parentBAnimalId: getString(cycle, "parentBAnimalId"),
      notes: getString(cycle, "notes")
    });
    setCycleStep(0);
    setError(""); setModal(true);
  }
  useEffect(() => {
    if (!createRequested || tab !== "cycles") return;
    setEditing(null);
    setCycleForm({ name: "", startedOn: todayDate(), endedOn: "", status: "planned", parentAAnimalId: "", parentBAnimalId: "", notes: "" });
    setCycleStep(0);
    setError("");
    setModal(true);
  }, [createRequested, tab]);

  function openOffspringModal() {
    setOffspringForm({ cycleId: "", clutchId: "", bornOn: todayDate(), count: "1", notes: "" });
    setError("");
    setOffspringModal(true);
  }

  function continueCycleStep() {
    if (cycleStep === 0) {
      if (!cycleForm.startedOn) {
        setError(locale === "it" ? "Inserisci la data di inizio del ciclo." : "Choose the cycle start date.");
        return;
      }
      if (cycleForm.endedOn && cycleForm.endedOn < cycleForm.startedOn) {
        setError(locale === "it" ? "La data di conclusione non può precedere quella di inizio." : "The end date cannot be before the start date.");
        return;
      }
    }
    if (cycleStep === 1 && cycleForm.parentAAnimalId && cycleForm.parentAAnimalId === cycleForm.parentBAnimalId) {
      setError(locale === "it" ? "Seleziona due animali diversi come genitori." : "Choose two different animals as parents.");
      return;
    }
    setError("");
    setCycleStep((current) => Math.min(2, current + 1));
  }

  async function saveCycle(event: FormEvent) {
    if (cycleStep < 2) {
      event.preventDefault();
      continueCycleStep();
      return;
    }
    event.preventDefault();
    if (!cycleForm.startedOn || (cycleForm.endedOn && cycleForm.endedOn < cycleForm.startedOn)
      || (cycleForm.parentAAnimalId && cycleForm.parentAAnimalId === cycleForm.parentBAnimalId)) {
      setError(locale === "it" ? "Controlla date e riproduttori prima di salvare." : "Review the dates and breeding animals before saving.");
      setCycleStep(cycleForm.endedOn && cycleForm.endedOn < cycleForm.startedOn ? 0 : 1);
      return;
    }
    setBusy(true); setError("");
    const body = { name: cycleForm.name.trim() || null, startedOn: cycleForm.startedOn, endedOn: cycleForm.endedOn || null, status: cycleForm.status, parentAAnimalId: cycleForm.parentAAnimalId || null, parentBAnimalId: cycleForm.parentBAnimalId || null, notes: cycleForm.notes.trim() || null };
    try {
      if (editing) await api.patch(`/reproduction-cycles/${getString(editing, "id")}`, body);
      else await api.post("/reproduction-cycles", body);
      setModal(false); cycles.reload(); show(t("saveSuccess"));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }
  async function deleteCycle(cycle: ReproductionCycleSummaryDto) {
    setDeleteTarget({
      kind: "cycle",
      id: getString(cycle, "id"),
      name: getString(cycle, "name") || (locale === "it" ? "Ciclo senza nome" : "Unnamed cycle")
    });
  }
  async function convertBatchAnimals(drafts: OffspringAnimalDraft[]) {
    if (!conversionBatch) return;
    setConversionBusy(true);
    let recordsCreated = false;
    try {
      const created = await api.post<{ animals: Array<{ id: string }> }>(`/offspring-batches/${getString(conversionBatch, "id")}/animals`, {
        animals: drafts.map(({ photo: _photo, ...animal }) => ({
          ...animal, identifier: animal.identifier || null, morph: animal.morph || null,
          geneticsNotes: animal.geneticsNotes || null, notes: animal.notes || null,
          locationLabel: animal.locationLabel || null, birthDate: animal.birthDate || conversionBatch.bornOn.slice(0, 10),
          acquiredDate: animal.acquiredDate || null, originDescription: animal.originDescription || null,
          eggId: animal.eggId || null,
        }))
      });
      recordsCreated = true;
      const failedPhotos: string[] = [];
      for (let index = 0; index < drafts.length; index += 1) {
        const photo = drafts[index]?.photo;
        const animalId = created.animals[index]?.id;
        if (photo && animalId) {
          try { await api.upload(`/animals/${animalId}/photo`, photo); }
          catch { failedPhotos.push(drafts[index]?.name || String(index + 1)); }
        }
      }
      setConversionBatch(null); batches.reload();
      show(failedPhotos.length
        ? (locale === "it" ? `Animali creati, ma non è stato possibile caricare le foto di: ${failedPhotos.join(", ")}` : `Animals created, but photos failed to upload for: ${failedPhotos.join(", ")}`)
        : t("saveSuccess"));
    } catch (reason) {
      if (recordsCreated) { setConversionBatch(null); batches.reload(); }
      show(reason instanceof ApiError ? reason.message : t("operationFailed"));
    }
    finally { setConversionBusy(false); }
  }

  async function saveOffspring(event: FormEvent) {
    event.preventDefault();
    const count = Number(offspringForm.count);
    if (!offspringForm.cycleId || !offspringForm.bornOn || !Number.isInteger(count) || count < 1 || count > 10000) {
      setError(locale === "it" ? "Indica un ciclo, una data valida e almeno un esemplare (massimo 10.000)." : "Choose a cycle, a valid date and at least one offspring (maximum 10,000).");
      return;
    }
    setBusy(true); setError("");
    try {
      await api.post("/offspring-batches", { cycleId: offspringForm.cycleId, clutchId: offspringForm.clutchId || null, bornOn: offspringForm.bornOn, count, notes: offspringForm.notes || null });
      setOffspringModal(false); setBatchPage(1); batches.reload(); show(t("saveSuccess"));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }

  async function deleteOffspringBatch(batch: OffspringBatchDto) {
    if (Number(batch._count?.originAnimals ?? 0) > 0) {
      show(locale === "it" ? "Il gruppo ha già schede animali collegate e non può essere eliminato." : "This group already has linked animal profiles and cannot be deleted.");
      return;
    }
    setDeleteTarget({
      kind: "offspring",
      id: getString(batch, "id"),
      bornOn: batch.bornOn,
      count: Number(batch.count ?? 0)
    });
  }

  async function confirmDeleteTarget() {
    if (!deleteTarget || deleteBusy) return;
    setDeleteBusy(true);
    try {
      if (deleteTarget.kind === "cycle") {
        await api.delete(`/reproduction-cycles/${deleteTarget.id}`);
        cycles.reload();
      } else {
        await api.delete(`/offspring-batches/${deleteTarget.id}`);
        batches.reload();
      }
      setDeleteTarget(null);
      show(t("delete"));
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    } finally {
      setDeleteBusy(false);
    }
  }

  return <div className="page-stack reproduction-page">
    <PageHeader eyebrow={t("navBreeding")} title={t("breedingTitle")} description={t("breedingSubtitle")} action={<Button onClick={() => tab === "cycles" ? openCycle() : openOffspringModal()}><Icon name="plus" />{tab === "cycles" ? t("newCycle") : (locale === "it" ? "Aggiungi gruppo di nati" : "Add offspring group")}</Button>} />
    <WorkflowGuide
      label={locale === "it" ? "COME FUNZIONA" : "HOW IT WORKS"}
      title={locale === "it" ? "Segui il ciclo fino ai nuovi nati" : "Follow a breeding cycle through to offspring"}
      description={locale === "it" ? "Il ciclo raccoglie gli eventi riproduttivi e mantiene collegati riproduttori, deposizioni e prole." : "Keep breeding events connected to the parents, clutches and offspring."}
      steps={locale === "it" ? [{ title: "Apri un ciclo", description: "Crea il ciclo e collega gli animali coinvolti." }, { title: "Registra gli eventi", description: "Aggiungi accoppiamenti, deposizioni e informazioni sulle uova." }, { title: "Gestisci la prole", description: "Segui incubazione e schiusa, poi crea le schede dei nuovi animali." }] : [{ title: "Start a cycle", description: "Create the cycle and link the animals involved." }, { title: "Record events", description: "Add pairings, clutches and egg information." }, { title: "Manage offspring", description: "Track incubation and hatching, then create new animal profiles." }]}
    />
    <Tabs
      className="reproduction-tabs"
      label={locale === "it" ? "Sezioni riproduzione" : "Reproduction sections"}
      value={tab}
      onChange={(value) => navigate(value === "cycles" ? "/reproduction" : "/reproduction?tab=offspring")}
      tabs={[
        { value: "cycles", id: "reproduction-tab-cycles", panelId: "reproduction-tabpanel", label: locale === "it" ? "Cicli" : "Cycles" },
        { value: "offspring", id: "reproduction-tab-offspring", panelId: "reproduction-tabpanel", label: locale === "it" ? "Gruppi di nati" : "Offspring groups" }
      ]}
    />
    <div id="reproduction-tabpanel" role="tabpanel" aria-labelledby={tab === "cycles" ? "reproduction-tab-cycles" : "reproduction-tab-offspring"} className="reproduction-tabpanel">
    {tab === "cycles" ? <>
      <Panel>
        <PanelHeader title={locale === "it" ? "Statistiche riproduttive" : "Breeding statistics"} action={<Button size="sm" variant="secondary" onClick={statistics.reload}>{locale === "it" ? "Aggiorna" : "Refresh"}</Button>} />
        {statistics.loading && !statistics.data ? <LoadingState /> : statistics.error ? <ErrorState message={statistics.error.message} retry={statistics.reload} /> : statistics.data ? <>
          <div className="form-grid">
            <div className="stat-card"><span>{locale === "it" ? "Cicli" : "Cycles"}</span><strong>{statistics.data.summary.cycleCount}</strong></div>
            <div className="stat-card"><span>{locale === "it" ? "Accoppiamenti" : "Pairings"}</span><strong>{statistics.data.summary.pairingCount}</strong></div>
            <div className="stat-card"><span>{locale === "it" ? "Covate" : "Clutches"}</span><strong>{statistics.data.summary.clutchCount}</strong></div>
            <div className="stat-card"><span>{locale === "it" ? "Uova registrate" : "Registered eggs"}</span><strong>{statistics.data.summary.registeredEggCount} / {statistics.data.summary.declaredEggCount}</strong></div>
            <div className="stat-card"><span>{locale === "it" ? "Fertilità" : "Fertility"}</span><strong>{statistics.data.summary.fertilityRatePct === null ? "—" : statistics.data.summary.fertilityRatePct + "%"}</strong></div>
            <div className="stat-card"><span>{locale === "it" ? "Schiusa su uova fertili" : "Hatch rate of fertile eggs"}</span><strong>{statistics.data.summary.hatchRatePct === null ? "—" : statistics.data.summary.hatchRatePct + "%"}</strong></div>
            <div className="stat-card"><span>{locale === "it" ? "Perdite su uova registrate" : "Losses of registered eggs"}</span><strong>{statistics.data.summary.lossRatePct === null ? "—" : statistics.data.summary.lossRatePct + "%"}</strong></div>
            <div className="stat-card"><span>{locale === "it" ? "Accoppiamento → deposizione" : "Pairing → deposition"}</span><strong>{statistics.data.summary.avgPairingToDepositionDays === null ? "—" : statistics.data.summary.avgPairingToDepositionDays + " " + (locale === "it" ? "giorni" : "days")}</strong></div>
            <div className="stat-card"><span>{locale === "it" ? "Deposizione → schiusa" : "Deposition → hatch"}</span><strong>{statistics.data.summary.avgDepositionToHatchDays === null ? "—" : statistics.data.summary.avgDepositionToHatchDays + " " + (locale === "it" ? "giorni" : "days")}</strong></div>
          </div>
          <p className="muted-note">{locale === "it" ? "Fertilità = fertili / (fertili + non fertili); schiusa = schiuse / fertili; perdite = perse, collassate o danneggiate / registrate. Le durate considerano solo intervalli completi." : "Fertility = fertile / (fertile + infertile); hatch = hatched / fertile; losses = lost, collapsed or damaged / registered. Durations include complete intervals only."}</p>
          <h3>{locale === "it" ? "Confronto per stagione" : "Season comparison"}</h3>
          {statistics.data.seasons.length ? <DataTable
            headers={[locale === "it" ? "Stagione" : "Season", locale === "it" ? "Cicli" : "Cycles", locale === "it" ? "Covate" : "Clutches", locale === "it" ? "Fertilità" : "Fertility", locale === "it" ? "Schiusa" : "Hatch", locale === "it" ? "Perdite" : "Losses"]}
            rows={statistics.data.seasons.map((season) => [season.season, season.cycleCount, season.clutchCount, season.fertilityRatePct === null ? "—" : season.fertilityRatePct + "%", season.hatchRatePct === null ? "—" : season.hatchRatePct + "%", season.lossRatePct === null ? "—" : season.lossRatePct + "%"])}
          /> : <p className="muted-note">—</p>}
          <h3>{locale === "it" ? "Risultati per coppia" : "Results by pair"}</h3>
          {statistics.data.pairs.length ? <div className="record-list">{statistics.data.pairs.map((pair) => <div className="record-row" key={pair.key}><div><strong>{pair.motherName} × {pair.fatherName}</strong><small>{pair.cycleCount} {locale === "it" ? "cicli" : "cycles"} · {pair.pairingCount} {locale === "it" ? "accoppiamenti" : "pairings"} · {pair.clutchCount} {locale === "it" ? "covate" : "clutches"}</small></div><div className="row-actions"><Badge>{locale === "it" ? "Fertilità" : "Fertility"}: {pair.fertilityRatePct === null ? "—" : pair.fertilityRatePct + "%"}</Badge><Badge>{locale === "it" ? "Schiusa" : "Hatch"}: {pair.hatchRatePct === null ? "—" : pair.hatchRatePct + "%"}</Badge></div></div>)}</div> : <p className="muted-note">—</p>}
          <h3>{locale === "it" ? "Storico per genitore" : "History by parent"}</h3>
          {statistics.data.parents.length ? <div className="record-list">{statistics.data.parents.map((parent) => <div className="record-row" key={parent.role + parent.animalId}><div><strong>{parent.name}</strong><small>{parent.role === "mother" ? (locale === "it" ? "Madre" : "Mother") : (locale === "it" ? "Padre" : "Father")} · {parent.cycleCount} {locale === "it" ? "cicli" : "cycles"}</small></div><div className="row-actions"><Badge>{locale === "it" ? "Fertilità" : "Fertility"}: {parent.fertilityRatePct === null ? "—" : parent.fertilityRatePct + "%"}</Badge><Badge>{locale === "it" ? "Schiusa" : "Hatch"}: {parent.hatchRatePct === null ? "—" : parent.hatchRatePct + "%"}</Badge></div></div>)}</div> : <p className="muted-note">—</p>}
        </> : null}
      </Panel>

      <Panel className="filters-panel"><div className="filter-row"><Select aria-label={t("status")} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="all">{t("allStatuses")}</option>{cycleStatuses.map((value) => <option value={value} key={value}>{t(`cycleStatus_${value}`)}</option>)}</Select><span className="muted-note">{cycles.data?.pagination.total ?? 0} {t("cycles")}</span></div></Panel>
      {cycles.loading && !cycles.data ? <LoadingState /> : cycles.error ? <ErrorState message={cycles.error.message} retry={cycles.reload} /> :
        cycles.data?.cycles.length ? <div className="reproduction-cycle-grid">{[...(cycles.data?.cycles ?? [])].sort((a, b) => {
          const order: Record<string, number> = { active: 0, planned: 1, completed: 2, cancelled: 3 };
          return (order[a.status] ?? 4) - (order[b.status] ?? 4) || Date.parse(b.startedOn) - Date.parse(a.startedOn);
        }).map((cycle) => {
          const count = cycle._count;
          const cycleStatus = getString(cycle, "status");
          const name = getString(cycle, "name") || (locale === "it" ? "Ciclo senza nome" : "Unnamed cycle");
          const startedOn = getString(cycle, "startedOn");
          const endedOn = getString(cycle, "endedOn");
          return <article className={`reproduction-cycle-card status-${cycleStatus}`} key={getString(cycle, "id")}>
            <header className="reproduction-cycle-heading">
              <div className="reproduction-cycle-title-group">
                <Badge tone={cycleStatus === "active" ? "success" : cycleStatus === "cancelled" ? "warning" : "neutral"}>{t(`cycleStatus_${cycleStatus}`)}</Badge>
                <button type="button" className="reproduction-cycle-title" onClick={() => navigate(`/reproduction-cycles/${getString(cycle, "id")}`)}>{name}</button>
              </div>
              <IconButton label={t("details")} onClick={() => navigate(`/reproduction-cycles/${getString(cycle, "id")}`)}><Icon name="chevron" /></IconButton>
            </header>
            <div className="reproduction-cycle-period" aria-label={locale === "it" ? "Periodo del ciclo" : "Cycle period"}>
              <span className="reproduction-period-point" />
              <strong>{formatDate(startedOn, locale)}</strong>
              <span className="reproduction-period-line" />
              <strong>{endedOn ? formatDate(endedOn, locale) : (cycleStatus === "active" ? (locale === "it" ? "In corso" : "In progress") : (locale === "it" ? "Non concluso" : "Not ended"))}</strong>
            </div>
            <div className="reproduction-cycle-parents">
              <div><span>{locale === "it" ? "Madre" : "Mother"}</span><strong>{getString(cycle.parentA, "name") || "—"}</strong></div>
              <div><span>{locale === "it" ? "Padre" : "Father"}</span><strong>{getString(cycle.parentB, "name") || "—"}</strong></div>
            </div>
            <div className="reproduction-cycle-counts" aria-label={locale === "it" ? "Conteggi del ciclo" : "Cycle counts"}>
              <div><strong>{Number(count?.events ?? 0)}</strong><span>{t("events")}</span></div>
              <div><strong>{Number(count?.clutches ?? 0)}</strong><span>{t("clutches")}</span></div>
              <div><strong>{Number(count?.offspringBatches ?? 0)}</strong><span>{locale === "it" ? "Gruppi di nati" : "Offspring groups"}</span></div>
            </div>
            <footer className="reproduction-cycle-actions">
              <Button size="sm" variant="secondary" onClick={() => navigate(`/reproduction-cycles/${getString(cycle, "id")}`)}>{locale === "it" ? "Apri ciclo" : "Open cycle"}</Button>
              <div className="row-actions">
                <IconButton label={t("edit")} onClick={() => openCycle(cycle)}><Icon name="edit" /></IconButton>
                <IconButton label={t("delete")} onClick={() => void deleteCycle(cycle)}><Icon name="trash" /></IconButton>
              </div>
            </footer>
          </article>;
        })}</div> : status === "all" ? <EmptyState title={locale === "it" ? "Non hai ancora registrato riproduzioni" : "You haven't recorded any breeding cycles yet"} description={locale === "it" ? "Crea il tuo primo ciclo per collegare i riproduttori, annotare gli eventi e tenere sotto controllo covate e piccoli." : "Create your first cycle to link the breeding animals, record events and keep track of clutches and offspring."} nextStep={locale === "it" ? "Per iniziare servono una data di avvio e, se già li conosci, i due riproduttori. Gli eventi si registrano nel ciclo." : "Start with a date and, when known, the two breeding animals. Record events inside the cycle."} action={<Button onClick={() => openCycle()}><Icon name="plus" size={15} />{locale === "it" ? "Crea il primo ciclo" : "Create your first cycle"}</Button>} /> : <EmptyState title={locale === "it" ? "Nessun ciclo corrisponde ai filtri" : "No cycles match these filters"} description={locale === "it" ? "Prova a cambiare lo stato selezionato oppure torna a visualizzare tutti i cicli." : "Try another status or return to all cycles."} action={<Button size="sm" variant="secondary" onClick={() => setStatus("all")}>{locale === "it" ? "Mostra tutti i cicli" : "Show all cycles"}</Button>} />}
      {cycles.data?.pagination && <Pagination page={page} totalPages={cycles.data.pagination.totalPages} onChange={setPage} label={t("page")} />}
    </> : <Panel className="offspring-groups-panel"><PanelHeader title={locale === "it" ? "Gruppi di nati" : "Offspring groups"} />
      {batches.loading && !batches.data ? <LoadingState /> : batches.error ? <ErrorState message={batches.error.message} retry={batches.reload} /> :
        batches.data?.offspringBatches.length ? <div className="offspring-batch-list">{batches.data.offspringBatches.map((batch) => {
          const declared = Number(batch.count ?? 0);
          const profilesCountKnown = batch._count?.originAnimals != null;
          const registered = Number(batch._count?.originAnimals ?? 0);
          const hasProfiles = registered > 0;
          const canConvert = profilesCountKnown && !hasProfiles && declared > 0 && declared <= 500;
          return <article className="offspring-batch-card" key={getString(batch, "id")}>
            <header className="offspring-batch-heading">
              <div>
                <span className="offspring-batch-eyebrow">{locale === "it" ? "Gruppo di nati" : "Offspring group"}</span>
                <strong className="offspring-batch-count">{declared} {locale === "it" ? (declared === 1 ? "esemplare" : "esemplari") : "offspring"}</strong>
                <span className="offspring-batch-date">{formatDate(getString(batch, "bornOn"), locale)}</span>
              </div>
              <Badge tone={hasProfiles ? "success" : "neutral"}>{hasProfiles
                ? (locale === "it" ? `Schede create: ${registered}/${declared}` : `Profiles created: ${registered}/${declared}`)
                : (locale === "it" ? "Da convertire" : "Ready to convert")}</Badge>
            </header>
            <div className="offspring-batch-links">
              <div><span>{locale === "it" ? "Ciclo" : "Cycle"}</span><button type="button" onClick={() => navigate(`/reproduction-cycles/${getString(batch, "cycleId")}`)}>{getString(batch.cycle, "name") || (locale === "it" ? "Ciclo senza nome" : "Unnamed cycle")}</button></div>
              <div><span>{locale === "it" ? "Covata" : "Clutch"}</span>{batch.clutchId
                ? <button type="button" onClick={() => navigate(`/clutches/${getString(batch, "clutchId")}`)}>{batch.clutch?.laidOn ? formatDate(getString(batch.clutch, "laidOn"), locale) : (locale === "it" ? "Apri covata" : "Open clutch")}</button>
                : <strong>{locale === "it" ? "Non collegata" : "Not linked"}</strong>}</div>
            </div>
            {getString(batch, "notes") && <p className="offspring-batch-notes">{getString(batch, "notes")}</p>}
            {declared > 500 && !hasProfiles && <p className="offspring-batch-limit">{locale === "it" ? "Questo gruppo supera il limite di 500 schede per singola conversione. Riduci il gruppo prima di convertirlo." : "This group exceeds the 500-profile limit for a single conversion. Reduce the group before converting it."}</p>}
            <footer className="offspring-batch-actions">
              <Button size="sm" onClick={() => setConversionBatch(batch)} disabled={!canConvert}>
                <Icon name="plus" />{locale === "it" ? "Crea schede animali" : "Create animal profiles"}
              </Button>
              <details className="offspring-overflow">
                <summary aria-label={locale === "it" ? "Altre azioni" : "More actions"}><Icon name="more-horizontal" /></summary>
                <div className="offspring-overflow-menu">
                  <button type="button" onClick={() => navigate(`/reproduction-cycles/${getString(batch, "cycleId")}`)}>{locale === "it" ? "Apri ciclo" : "Open cycle"}</button>
                  {batch.clutchId && <button type="button" onClick={() => navigate(`/clutches/${getString(batch, "clutchId")}`)}>{locale === "it" ? "Apri covata" : "Open clutch"}</button>}
                  {!hasProfiles && <button type="button" className="danger" onClick={() => void deleteOffspringBatch(batch)}>{locale === "it" ? "Elimina gruppo" : "Delete group"}</button>}
                </div>
              </details>
            </footer>
          </article>;
        })}</div> : <EmptyState title={locale === "it" ? "Nessun gruppo di nati" : "No offspring groups"} description={locale === "it" ? "Registra qui una nascita per tenere insieme numero di piccoli, data, ciclo e covata." : "Record a birth here to keep the offspring count, date, cycle and clutch together."} action={<Button size="sm" onClick={openOffspringModal}><Icon name="plus" size={14} />{locale === "it" ? "Aggiungi gruppo di nati" : "Add offspring group"}</Button>} />}
    </Panel>}
    {tab === "offspring" && batches.data?.pagination && <Pagination page={batchPage} totalPages={batches.data.pagination.totalPages} onChange={setBatchPage} label={t("page")} />}
    </div>
    {conversionBatch && <OffspringConversionModal key={getString(conversionBatch, "id")} batch={conversionBatch} locale={locale} busy={conversionBusy} onClose={() => setConversionBatch(null)} onSubmit={convertBatchAnimals} />}
    {deleteTarget && <ConfirmDialog
      title={locale === "it" ? (deleteTarget.kind === "cycle" ? "Elimina ciclo riproduttivo" : "Elimina gruppo di nati") : (deleteTarget.kind === "cycle" ? "Delete breeding cycle" : "Delete offspring group")}
      description={deleteTarget.kind === "cycle"
        ? (locale === "it"
          ? <>Vuoi eliminare il ciclo <strong>{deleteTarget.name}</strong>? L'operazione non può essere annullata.</>
          : <>Delete the cycle <strong>{deleteTarget.name}</strong>? This action cannot be undone.</>)
        : (locale === "it"
          ? <>Vuoi eliminare il gruppo di <strong>{deleteTarget.count} esemplari</strong> nato il <strong>{formatDate(deleteTarget.bornOn, locale)}</strong>? L'operazione non può essere annullata.</>
          : <>Delete the group of <strong>{deleteTarget.count} offspring</strong> born on <strong>{formatDate(deleteTarget.bornOn, locale)}</strong>? This action cannot be undone.</>)}
      confirmLabel={locale === "it" ? "Elimina record" : "Delete record"}
      cancelLabel={t("cancel")}
      busy={deleteBusy}
      onClose={() => { if (!deleteBusy) setDeleteTarget(null); }}
      onConfirm={() => void confirmDeleteTarget()}
    />}

    {modal && <Modal className="reproduction-cycle-editor" title={editing ? (locale === "it" ? "Modifica ciclo" : "Edit cycle") : (locale === "it" ? "Nuovo ciclo riproduttivo" : "New breeding cycle")} onClose={() => { setModal(false); setCycleStep(0); setError(""); }} wide>
      <form className="form-stack guided-form" onSubmit={saveCycle}>
        <FormStepper steps={locale === "it" ? ["Dati del ciclo", "Riproduttori", "Riepilogo"] : ["Cycle details", "Breeding animals", "Review"]} activeStep={cycleStep} />
        {error && <Alert tone="danger">{error}</Alert>}
        {cycleStep === 0 && <FormSection title={locale === "it" ? "Imposta il ciclo" : "Set up the cycle"} description={locale === "it" ? "Definisci il periodo e lo stato. I dati possono essere completati anche in seguito." : "Set the period and status. You can complete additional details later."}>
          <Field label={t("cycleName")} hint={locale === "it" ? "Facoltativo: usa un nome riconoscibile, ad esempio “Stagione 2026 – coppia A”." : "Optional: use a recognizable name, such as “2026 season – pair A”."}>
            <Input maxLength={160} value={cycleForm.name} onChange={(e) => setCycleForm({ ...cycleForm, name: e.target.value })} placeholder={locale === "it" ? "Es. Stagione 2026" : "E.g. 2026 season"} />
          </Field>
          <div className="form-grid">
            <Field label={t("startedOn")} hint={locale === "it" ? "Data in cui inizia il monitoraggio del ciclo." : "When monitoring of this cycle begins."}>
              <Input required type="date" value={cycleForm.startedOn} aria-invalid={!cycleForm.startedOn || Boolean(cycleForm.endedOn && cycleForm.endedOn < cycleForm.startedOn)} onChange={(e) => setCycleForm({ ...cycleForm, startedOn: e.target.value })} />
            </Field>
            <Field label={t("status")}>
              <Select value={cycleForm.status} onChange={(e) => setCycleForm({ ...cycleForm, status: e.target.value, endedOn: e.target.value === "completed" || e.target.value === "cancelled" ? cycleForm.endedOn : "" })}>
                {cycleStatuses.map((value) => <option value={value} key={value}>{t(`cycleStatus_${value}`)}</option>)}
              </Select>
            </Field>
          </div>
          {(cycleForm.status === "completed" || cycleForm.status === "cancelled" || cycleForm.endedOn) && <Field label={t("endedOn")} error={cycleForm.endedOn && cycleForm.endedOn < cycleForm.startedOn ? (locale === "it" ? "La conclusione deve essere successiva o uguale all'inizio." : "The end date must be on or after the start date.") : undefined} hint={locale === "it" ? "Facoltativa: inseriscila quando il ciclo viene concluso." : "Optional: enter it when the cycle is closed."}>
            <Input type="date" min={cycleForm.startedOn || undefined} value={cycleForm.endedOn} aria-invalid={Boolean(cycleForm.endedOn && cycleForm.endedOn < cycleForm.startedOn)} onChange={(e) => setCycleForm({ ...cycleForm, endedOn: e.target.value })} />
          </Field>}
        </FormSection>}
        {cycleStep === 1 && <FormSection title={locale === "it" ? "Collega i riproduttori" : "Link the breeding animals"} description={locale === "it" ? "La madre e il padre sono facoltativi: puoi registrarli ora o aggiungerli più avanti." : "Mother and father are optional: link them now or add them later."}>
          <RemoteSelect label={locale === "it" ? "Madre (femmina)" : "Mother (female)"} value={cycleForm.parentAAnimalId} onChange={(parentAAnimalId) => { setCycleForm({ ...cycleForm, parentAAnimalId }); setError(""); }} endpoint="/animals" responseKey="animals" filters={{ status: "active", sex: "female", sort: "name" }} detailEndpoint={(id) => `/animals/${encodeURIComponent(id)}`} detailKey="animal" locale={locale} />
          <RemoteSelect label={locale === "it" ? "Padre (maschio)" : "Father (male)"} value={cycleForm.parentBAnimalId} onChange={(parentBAnimalId) => { setCycleForm({ ...cycleForm, parentBAnimalId }); setError(""); }} endpoint="/animals" responseKey="animals" filters={{ status: "active", sex: "male", sort: "name" }} detailEndpoint={(id) => `/animals/${encodeURIComponent(id)}`} detailKey="animal" locale={locale} />
          {cycleForm.parentAAnimalId && cycleForm.parentAAnimalId === cycleForm.parentBAnimalId && <p className="field-error" role="alert">{locale === "it" ? "Madre e padre devono essere due animali diversi." : "Mother and father must be different animals."}</p>}
          <details className="form-optional-details">
            <summary>{locale === "it" ? "Aggiungi note al ciclo" : "Add cycle notes"}</summary>
            <Field label={t("notes")} hint={locale === "it" ? "Annota obiettivi, osservazioni o informazioni utili per questo ciclo." : "Record goals, observations or useful context for this cycle."}>
              <Textarea rows={3} maxLength={20000} value={cycleForm.notes} onChange={(e) => setCycleForm({ ...cycleForm, notes: e.target.value })} />
            </Field>
          </details>
        </FormSection>}
        {cycleStep === 2 && <FormSection title={locale === "it" ? "Controlla prima di salvare" : "Review before saving"} description={locale === "it" ? "Verifica le informazioni principali. Potrai sempre modificare il ciclo in seguito." : "Check the main details. You can edit the cycle later."}>
          <div className="form-review-list">
            <div><span>{t("cycleName")}</span><strong>{cycleForm.name.trim() || (locale === "it" ? "Senza nome" : "Unnamed cycle")}</strong></div>
            <div><span>{t("startedOn")}</span><strong>{cycleForm.startedOn ? formatDate(cycleForm.startedOn, locale) : "—"}</strong></div>
            <div><span>{t("endedOn")}</span><strong>{cycleForm.endedOn ? formatDate(cycleForm.endedOn, locale) : (locale === "it" ? "Non impostata" : "Not set")}</strong></div>
            <div><span>{t("status")}</span><strong>{t(`cycleStatus_${cycleForm.status}`)}</strong></div>
            <div><span>{locale === "it" ? "Madre" : "Mother"}</span><strong>{cycleForm.parentAAnimalId ? (getString(cycleMotherResource.data?.animal, "name") || (locale === "it" ? "Animale selezionato" : "Animal selected")) : (locale === "it" ? "Non collegata" : "Not linked")}</strong></div>
            <div><span>{locale === "it" ? "Padre" : "Father"}</span><strong>{cycleForm.parentBAnimalId ? (getString(cycleFatherResource.data?.animal, "name") || (locale === "it" ? "Animale selezionato" : "Animal selected")) : (locale === "it" ? "Non collegato" : "Not linked")}</strong></div>
            {cycleForm.notes.trim() && <div><span>{t("notes")}</span><strong>{cycleForm.notes.trim()}</strong></div>}
          </div>
        </FormSection>}
        <div className="modal-actions wizard-actions">
          <Button variant="secondary" type="button" onClick={() => cycleStep === 0 ? (setModal(false), setCycleStep(0)) : setCycleStep((current) => Math.max(0, current - 1))}>{cycleStep === 0 ? t("cancel") : (locale === "it" ? "Indietro" : "Back")}</Button>
          {cycleStep < 2
            ? <Button key="cycle-continue" type="button" onClick={continueCycleStep}>{locale === "it" ? "Continua" : "Continue"} <Icon name="arrow" size={15} /></Button>
            : <Button key="cycle-submit" type="submit" disabled={busy}>{busy ? t("loading") : (editing ? (locale === "it" ? "Salva modifiche" : "Save changes") : (locale === "it" ? "Crea ciclo" : "Create cycle"))}</Button>}
        </div>
      </form>
    </Modal>}
    {offspringModal && <Modal className="offspring-group-editor" title={locale === "it" ? "Aggiungi gruppo di nati" : "Add offspring group"} onClose={() => setOffspringModal(false)} wide>
      <form className="form-stack" onSubmit={saveOffspring}>{error && <Alert tone="danger">{error}</Alert>}
        <RemoteSelect label={locale === "it" ? "Ciclo riproduttivo" : "Breeding cycle"} value={offspringForm.cycleId} onChange={(cycleId) => setOffspringForm({ ...offspringForm, cycleId, clutchId: "" })} endpoint="/reproduction-cycles" responseKey="cycles" filters={{ status: "all" }} detailEndpoint={(id) => `/reproduction-cycles/${encodeURIComponent(id)}`} detailKey="cycle" locale={locale} />
        <Field label={locale === "it" ? "Covata collegata (facoltativa)" : "Linked clutch (optional)"}>
          <Select value={offspringForm.clutchId} disabled={!offspringForm.cycleId || offspringClutchesResource.loading} onChange={(e) => setOffspringForm({ ...offspringForm, clutchId: e.target.value })}>
            <option value="">{locale === "it" ? "Nessuna covata collegata" : "No clutch linked"}</option>
            {(offspringClutchesResource.data?.clutches ?? []).map((clutch) => <option key={clutch.id} value={clutch.id}>{formatDate(clutch.laidOn, locale)} · {clutch.eggCount} {t("eggs")}</option>)}
          </Select>
          {offspringForm.cycleId && !offspringClutchesResource.loading && !offspringClutchesResource.data?.clutches.length && <span className="field-hint">{locale === "it" ? "Questo ciclo non ha ancora covate registrate." : "This cycle has no recorded clutches yet."}</span>}
        </Field>
        <div className="form-grid"><Field label={t("bornOn")}><Input required type="date" value={offspringForm.bornOn} onChange={(e) => setOffspringForm({ ...offspringForm, bornOn: e.target.value })} /></Field><Field label={locale === "it" ? "Numero esemplari" : "Number of offspring"}><Input required type="number" min="1" max="10000" step="1" value={offspringForm.count} onChange={(e) => setOffspringForm({ ...offspringForm, count: e.target.value })} /></Field></div>
        <Field label={t("notes")}><Textarea rows={2} value={offspringForm.notes} onChange={(e) => setOffspringForm({ ...offspringForm, notes: e.target.value })} /></Field>
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={() => setOffspringModal(false)}>{t("cancel")}</Button><Button type="submit" disabled={busy}>{t("save")}</Button></div>
      </form>
    </Modal>}
    {toast}
  </div>;
}