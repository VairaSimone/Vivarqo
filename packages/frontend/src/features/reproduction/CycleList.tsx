import { useEffect, useState, type FormEvent } from "react";
import type { OffspringBatchDto, ReproductionCycleSummaryDto } from "@vivarqo/contracts/reproduction";
import { cycleStatuses } from "./types";
import { OffspringConversionModal, type OffspringAnimalDraft } from "./OffspringConversionModal";
import { api, ApiError } from "../../lib/api";
import { celsiusToTemperature, formatDate, formatDateTime, formatTemperature, getArray, getString, localDateTimeValue, queryString, temperatureToCelsius, temperatureUnitLabel, todayDate } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import { translate } from "../../lib/i18n";
import { useResource } from "../../hooks/useResource";
import { RemoteSelect } from "../../components/RemoteSelect";
import { Alert, Badge, Button, DataTable, EmptyState, ErrorState, Field, FormSection, FormStepper, Icon, IconButton, Input, LoadingState, Modal, PageHeader, WorkflowGuide, Pagination, Panel, PanelHeader, Select, Textarea, useToast } from "../../components/ui";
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
  const [offspringForm, setOffspringForm] = useState({ cycleId: "", clutchId: "", bornOn: todayDate(), count: "1", notes: "" });
  const cycles = useResource<{ cycles: ReproductionCycleSummaryDto[]; pagination: { page: number; totalPages: number; total: number } }>(
    tab === "cycles" ? `/reproduction-cycles${queryString({ page, pageSize: 25, status })}` : null
  );
  const batches = useResource<{ offspringBatches: OffspringBatchDto[]; pagination: { page: number; totalPages: number; total: number } }>(
    tab === "offspring" ? `/offspring-batches${queryString({ page: batchPage, pageSize: 25 })}` : null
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
    if (!window.confirm(t("confirmDelete"))) return;
    try { await api.delete(`/reproduction-cycles/${getString(cycle, "id")}`); cycles.reload(); show(t("delete")); }
    catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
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
    event.preventDefault(); setBusy(true); setError("");
    try {
      await api.post("/offspring-batches", { cycleId: offspringForm.cycleId, clutchId: offspringForm.clutchId || null, bornOn: offspringForm.bornOn, count: Number(offspringForm.count), notes: offspringForm.notes || null });
      setOffspringModal(false); setBatchPage(1); batches.reload(); show(t("saveSuccess"));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }

  return <div className="page-stack">
    <PageHeader eyebrow={t("navBreeding")} title={t("breedingTitle")} description={t("breedingSubtitle")} action={<Button onClick={() => tab === "cycles" ? openCycle() : (setOffspringForm({ cycleId: "", clutchId: "", bornOn: todayDate(), count: "1", notes: "" }), setOffspringModal(true))}><Icon name="plus" />{tab === "cycles" ? t("newCycle") : t("addOffspring")}</Button>} />
    <WorkflowGuide
      label={locale === "it" ? "COME FUNZIONA" : "HOW IT WORKS"}
      title={locale === "it" ? "Segui il ciclo fino ai nuovi nati" : "Follow a breeding cycle through to offspring"}
      description={locale === "it" ? "Il ciclo raccoglie gli eventi riproduttivi e mantiene collegati riproduttori, deposizioni e prole." : "Keep breeding events connected to the parents, clutches and offspring."}
      steps={locale === "it" ? [{ title: "Apri un ciclo", description: "Crea il ciclo e collega gli animali coinvolti." }, { title: "Registra gli eventi", description: "Aggiungi accoppiamenti, deposizioni e informazioni sulle uova." }, { title: "Gestisci la prole", description: "Segui incubazione e schiusa, poi crea le schede dei nuovi animali." }] : [{ title: "Start a cycle", description: "Create the cycle and link the animals involved." }, { title: "Record events", description: "Add pairings, clutches and egg information." }, { title: "Manage offspring", description: "Track incubation and hatching, then create new animal profiles." }]}
    />
    <div className="tabs-line"><button className={tab === "cycles" ? "selected" : ""} onClick={() => navigate("/reproduction")}>{t("cycles")}</button><button className={tab === "offspring" ? "selected" : ""} onClick={() => navigate("/reproduction?tab=offspring")}>{t("offspring")}</button></div>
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
        cycles.data?.cycles.length ? <div className="cycle-timeline">{[...(cycles.data?.cycles ?? [])].sort((a, b) => Date.parse(getString(a, "startedOn")) - Date.parse(getString(b, "startedOn"))).map((cycle) => {
          const parentA = cycle.parentA; const parentB = cycle.parentB; const count = cycle._count;
          const cycleStatus = getString(cycle, "status");
          return <div className="cycle-timeline-entry" key={getString(cycle, "id")}>
            <div className="cycle-timeline-date">
              <span className="cycle-timeline-marker" aria-hidden="true" />
              <strong>{formatDate(getString(cycle, "startedOn"), locale)}</strong>
              <small>{getString(cycle, "endedOn")
                ? (locale === "it" ? "Concluso il " : "Ended ") + formatDate(getString(cycle, "endedOn"), locale)
                : cycleStatus === "active" ? (locale === "it" ? "In corso" : "In progress")
                : cycleStatus === "planned" ? (locale === "it" ? "Pianificato" : "Planned")
                : (locale === "it" ? "Data di chiusura non indicata" : "No end date recorded")}</small>
            </div>
            <article className="cycle-card">
              <div className="cycle-card-top"><span className="cycle-symbol"><Icon name="leaf" size={21} /></span><Badge tone={cycleStatus === "active" ? "success" : "neutral"}>{t(`cycleStatus_${cycleStatus}`)}</Badge></div>
              <button className="cycle-title" onClick={() => navigate(`/reproduction-cycles/${getString(cycle, "id")}`)}><strong>{getString(cycle, "name") || t("cycles")}</strong><span>{formatDate(getString(cycle, "startedOn"), locale)}{getString(cycle, "endedOn") ? ` – ${formatDate(getString(cycle, "endedOn"), locale)}` : ""}</span></button>
              <div className="cycle-parents"><span>{locale === "it" ? "Madre" : "Mother"}: <b>{getString(parentA, "name") || "—"}</b></span><span>{locale === "it" ? "Padre" : "Father"}: <b>{getString(parentB, "name") || "—"}</b></span></div>
              <div className="cycle-timeline-milestones">
                <span><i className="cycle-milestone-dot" />{locale === "it" ? "Avvio" : "Started"}</span>
                <span><i className="cycle-milestone-dot" />{Number(count?.events ?? 0)} {t("events")}</span>
                <span><i className="cycle-milestone-dot" />{Number(count?.clutches ?? 0)} {t("clutches")}</span>
                <span><i className="cycle-milestone-dot" />{Number(count?.offspringBatches ?? 0)} {t("offspring")}</span>
              </div>
              <div className="cycle-card-bottom"><span>{Number(count?.events ?? 0)} {t("events")} · {Number(count?.clutches ?? 0)} {t("clutches")} · {Number(count?.offspringBatches ?? 0)} {t("offspring")}</span><div className="row-actions"><IconButton label={t("edit")} onClick={() => openCycle(cycle)}><Icon name="edit" /></IconButton><IconButton label={t("delete")} onClick={() => void deleteCycle(cycle)}><Icon name="trash" /></IconButton><IconButton label={t("details")} onClick={() => navigate(`/reproduction-cycles/${getString(cycle, "id")}`)}><Icon name="chevron" /></IconButton></div></div>
            </article>
          </div>;
        })}</div> : status === "all" ? <EmptyState title={locale === "it" ? "Non hai ancora registrato riproduzioni" : "You haven't recorded any breeding cycles yet"} description={locale === "it" ? "Crea il tuo primo ciclo per collegare i riproduttori, annotare gli eventi e tenere sotto controllo covate e piccoli." : "Create your first cycle to link the breeding animals, record events and keep track of clutches and offspring."} nextStep={locale === "it" ? "Per iniziare servono una data di avvio e, se già li conosci, i due riproduttori. Gli eventi si registrano nel ciclo." : "Start with a date and, when known, the two breeding animals. Record events inside the cycle."} action={<Button onClick={() => openCycle()}><Icon name="plus" size={15} />{locale === "it" ? "Crea il primo ciclo" : "Create your first cycle"}</Button>} /> : <EmptyState title={locale === "it" ? "Nessun ciclo corrisponde ai filtri" : "No cycles match these filters"} description={locale === "it" ? "Prova a cambiare lo stato selezionato oppure torna a visualizzare tutti i cicli." : "Try another status or return to all cycles."} action={<Button size="sm" variant="secondary" onClick={() => setStatus("all")}>{locale === "it" ? "Mostra tutti i cicli" : "Show all cycles"}</Button>} />}
      {cycles.data?.pagination && <Pagination page={page} totalPages={cycles.data.pagination.totalPages} onChange={setPage} label={t("page")} />}
    </> : <Panel><PanelHeader title={t("offspring")} action={<Button onClick={() => setOffspringModal(true)}><Icon name="plus" />{t("addOffspring")}</Button>} />
      {batches.loading && !batches.data ? <LoadingState /> : batches.error ? <ErrorState message={batches.error.message} retry={batches.reload} /> :
        batches.data?.offspringBatches.length ? <div className="record-list">{batches.data.offspringBatches.map((batch) => <div className="record-row" key={getString(batch, "id")}><div><strong>{getString(batch, "count")} {t("offspring")}</strong><small>{formatDate(getString(batch, "bornOn"), locale)} · {getString(batch, "cycle") ? getString(batch.cycle, "name") : ""}</small><p>{getString(batch, "notes")}</p></div><div className="row-actions"><IconButton label={t("convertToAnimals")} onClick={() => setConversionBatch(batch)}><Icon name="plus" /></IconButton><IconButton label={t("details")} onClick={() => navigate(`/reproduction-cycles/${getString(batch, "cycleId")}`)}><Icon name="chevron" /></IconButton><IconButton label={t("delete")} onClick={() => { if (window.confirm(t("confirmDelete"))) void api.delete(`/offspring-batches/${getString(batch, "id")}`).then(() => batches.reload()).catch((reason) => show(reason instanceof ApiError ? reason.message : t("operationFailed"))); }}><Icon name="trash" /></IconButton></div></div>)}</div> : <EmptyState title={locale === "it" ? "Nessun piccolo registrato" : "No offspring recorded"} description={locale === "it" ? "Quando nasceranno i piccoli, registra qui il gruppo collegandolo al ciclo e alla covata." : "When offspring are born, record the batch here and link it to its cycle and clutch."} nextStep={locale === "it" ? "Registra data di nascita e numero dei piccoli; potrai convertire il gruppo in schede individuali quando serve." : "Record the hatch date and number of offspring; convert the batch into individual animal profiles when needed."} action={<Button size="sm" onClick={() => setOffspringModal(true)}><Icon name="plus" size={14} />{t("addOffspring")}</Button>} />}</Panel>}
    {tab === "offspring" && batches.data?.pagination && <Pagination page={batchPage} totalPages={batches.data.pagination.totalPages} onChange={setBatchPage} label={t("page")} />}
    {conversionBatch && <OffspringConversionModal key={getString(conversionBatch, "id")} batch={conversionBatch} locale={locale} busy={conversionBusy} onClose={() => setConversionBatch(null)} onSubmit={convertBatchAnimals} />}

    {modal && <Modal title={editing ? (locale === "it" ? "Modifica ciclo" : "Edit cycle") : (locale === "it" ? "Nuovo ciclo riproduttivo" : "New breeding cycle")} onClose={() => { setModal(false); setCycleStep(0); setError(""); }} wide>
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
            ? <Button type="button" onClick={continueCycleStep}>{locale === "it" ? "Continua" : "Continue"} <Icon name="arrow" size={15} /></Button>
            : <Button type="submit" disabled={busy}>{busy ? t("loading") : (editing ? (locale === "it" ? "Salva modifiche" : "Save changes") : (locale === "it" ? "Crea ciclo" : "Create cycle"))}</Button>}
        </div>
      </form>
    </Modal>}
    {offspringModal && <Modal title={t("addOffspring")} onClose={() => setOffspringModal(false)}>
      <form className="form-stack" onSubmit={saveOffspring}>{error && <Alert tone="danger">{error}</Alert>}
        <RemoteSelect label={t("cycles")} value={offspringForm.cycleId} onChange={(cycleId) => setOffspringForm({ ...offspringForm, cycleId })} endpoint="/reproduction-cycles" responseKey="cycles" filters={{ status: "all" }} detailEndpoint={(id) => `/reproduction-cycles/${encodeURIComponent(id)}`} detailKey="cycle" locale={locale} />
        <div className="form-grid"><Field label={t("bornOn")}><Input required type="date" value={offspringForm.bornOn} onChange={(e) => setOffspringForm({ ...offspringForm, bornOn: e.target.value })} /></Field><Field label={t("count")}><Input required type="number" min="0" max="10000" value={offspringForm.count} onChange={(e) => setOffspringForm({ ...offspringForm, count: e.target.value })} /></Field></div>
        <Field label={t("notes")}><Textarea rows={2} value={offspringForm.notes} onChange={(e) => setOffspringForm({ ...offspringForm, notes: e.target.value })} /></Field>
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={() => setOffspringModal(false)}>{t("cancel")}</Button><Button type="submit" disabled={busy}>{t("save")}</Button></div>
      </form>
    </Modal>}
    {toast}
  </div>;
}