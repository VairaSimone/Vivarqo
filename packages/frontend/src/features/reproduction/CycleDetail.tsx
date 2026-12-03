import { useState, type FormEvent, type KeyboardEvent } from "react";
import type { ClutchDto, IncubatorDto, OffspringBatchDto, ReproductiveEventDto, ReproductionCycleDto } from "@vivarqo/contracts/reproduction";
import { eventTypes } from "./types";
import { OffspringConversionModal, type OffspringAnimalDraft } from "./OffspringConversionModal";
import { ReproductiveEventEditor } from "./ReproductiveEventEditor";
import { ClutchEditor } from "./ClutchEditor";
import { OffspringManagement } from "./OffspringManagement";
import { IncubatorEditor, type IncubatorFormValues } from "./IncubatorEditor";
import { SpeciesThresholdEditor, type SpeciesThresholdValues } from "./SpeciesThresholdEditor";
type CycleDetailEditTarget = ReproductiveEventDto | ClutchDto | OffspringBatchDto;
import { api, ApiError } from "../../lib/api";
import { celsiusToTemperature, formatDate, formatDateTime, formatTemperature, getArray, getString, localDateTimeValue, queryString, temperatureToCelsius, temperatureUnitLabel, todayDate } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import { translate } from "../../lib/i18n";
import { useResource } from "../../hooks/useResource";
import { RemoteSelect } from "../../components/RemoteSelect";
import { Alert, Badge, Button, DataTable, EmptyState, ErrorState, Field, Icon, IconButton, Input, LoadingState, Modal, PageHeader, Pagination, Panel, PanelHeader, Select, Textarea, useToast } from "../../components/ui";
export function CycleDetail({ id, locale, navigate }: { id: string; locale: Locale; navigate: (path: string) => void }) {
  const t = (key: string) => translate(locale, key);
  const resource = useResource<{ cycle: ReproductionCycleDto }>(`/reproduction-cycles/${encodeURIComponent(id)}`);
  const [tab, setTab] = useState("events");
  const [eventsPage, setEventsPage] = useState(1);
  const [clutchesPage, setClutchesPage] = useState(1);
  const [offspringPage, setOffspringPage] = useState(1);
  const [modal, setModal] = useState<"event" | "clutch" | "offspring" | null>(null);
  const [thresholdEditorOpen, setThresholdEditorOpen] = useState(false);
  const [thresholdBusy, setThresholdBusy] = useState(false);
  const [thresholdError, setThresholdError] = useState("");
  const [incubatorEditor, setIncubatorEditor] = useState<IncubatorDto | null | undefined>(undefined);
  const [incubatorReturnToClutch, setIncubatorReturnToClutch] = useState(false);
  const [incubatorBusy, setIncubatorBusy] = useState(false);
  const [incubatorError, setIncubatorError] = useState("");
  const [confirmTarget, setConfirmTarget] = useState<{ title: string; description: string; blocked: boolean; onConfirm: () => Promise<void> } | null>(null);
  const [conversionBatch, setConversionBatch] = useState<OffspringBatchDto | null>(null);
  const [conversionBusy, setConversionBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<CycleDetailEditTarget | null>(null);
  const [eventForm, setEventForm] = useState({ eventType: "pairing", occurredAt: localDateTimeValue(), animalId: "", details: "", temperatureC: "", humidityPct: "" });
  const [clutchForm, setClutchForm] = useState({ laidOn: todayDate(), sourceEventId: "", eggCount: "1", status: "active", incubatorLabel: "", incubatorId: "", incubationStartedAt: "", targetTemperatureMinC: "", targetTemperatureMaxC: "", targetHumidityMinPct: "", targetHumidityMaxPct: "", checkIntervalHours: "", notes: "" });
  const [batchForm, setBatchForm] = useState({ clutchId: "", bornOn: todayDate(), count: "1", notes: "" });
  const { toast, show } = useToast();
  const cycle = resource.data?.cycle;
  const incubatorsResource = useResource<{ incubators: IncubatorDto[] }>("/incubators");
  const pairInsights = useResource<{ pair: {
    mother: { name: string; species: string; morph: string | null; geneticsNotes: string | null; ageYears: number | null; lastWeight: { measuredAt: string; weightG: string | number } | null; geneticTraits: Array<{ id: string; traitName: string; traitValue: string; confidenceNote: string | null; genotype: string | null; inheritanceMode: string | null; certainty: string }> };
    father: { name: string; species: string; morph: string | null; geneticsNotes: string | null; ageYears: number | null; lastWeight: { measuredAt: string; weightG: string | number } | null; geneticTraits: Array<{ id: string; traitName: string; traitValue: string; confidenceNote: string | null; genotype: string | null; inheritanceMode: string | null; certainty: string }> };
    compatibleSpecies: boolean; breedingProfile: { femaleMinAgeMonths: number | null; maleMinAgeMonths: number | null; femaleMinWeightG: string | number | null; maleMinWeightG: string | number | null; notes: string | null } | null; warnings: string[]; commonAncestors: Array<{ id: string; name: string }>; geneticDataIsIncomplete: boolean; inbreedingCoefficientEstimate: number | null; inbreedingCoefficientAssumption: string; geneticPredictions: Array<{ traitName: string; inheritanceMode: string; probabilities: Array<{ genotype: string; probabilityPct: number; phenotype: string | null }>; phenotypePredictions: Array<{ phenotype: string; probabilityPct: number }>; phenotypePredictionStatus: "mapped" | "partial" | "not_configured" | "rules_conflict"; certainty: string }>;
    combinedGeneticOutcomes: Array<{ loci: Array<{ traitName: string; genotype: string; phenotype: string | null }>; phenotype: string | null; probabilityPct: number }>;
    geneticOutcomeCombinationsTruncated: boolean;
    geneticModelAssumptions: string[];
    history: { cycleCount: number; pairingCount: number; firstPairingAt: string | null; lastPairingAt: string | null; clutchCount: number; offspringBatchCount: number; outcomes: Array<{ type: string; occurredAt: string; details: string | null }> };
  } }>(cycle?.parentA?.category === "reptiles" && cycle?.parentB?.category === "reptiles" && cycle?.parentAAnimalId && cycle?.parentBAnimalId
    ? `/reproduction-pairs/insights?motherId=${encodeURIComponent(cycle.parentAAnimalId)}&fatherId=${encodeURIComponent(cycle.parentBAnimalId)}`
    : null);
  const eventsPageResource = useResource<{ events: ReproductiveEventDto[]; pagination: { page: number; totalPages: number; total: number } }>(cycle ? `/reproduction-cycles/${encodeURIComponent(id)}/events?page=${eventsPage}&pageSize=25` : null);
  const clutchesPageResource = useResource<{ clutches: ClutchDto[]; pagination: { page: number; totalPages: number; total: number } }>(cycle ? `/reproduction-cycles/${encodeURIComponent(id)}/clutches?page=${clutchesPage}&pageSize=25` : null);
  const offspringPageResource = useResource<{ offspringBatches: OffspringBatchDto[]; pagination: { page: number; totalPages: number; total: number } }>(cycle ? `/offspring-batches?cycleId=${encodeURIComponent(id)}&page=${offspringPage}&pageSize=25` : null);
  const events = eventsPageResource.data?.events ?? cycle?.events ?? [];
  const clutches = clutchesPageResource.data?.clutches ?? cycle?.clutches ?? [];
  const offspring = offspringPageResource.data?.offspringBatches ?? cycle?.offspringBatches ?? [];
  const relationEvents = cycle?.events?.length ? cycle.events : events;

  function openEvent(event?: ReproductiveEventDto) {
    setEditing(event ?? null);
    setEventForm({
      eventType: getString(event, "eventType", "pairing"),
      occurredAt: event ? localDateTimeValue(new Date(getString(event, "occurredAt"))) : localDateTimeValue(),
      animalId: getString(event, "animalId"), details: getString(event, "details"),
      temperatureC: getString(event, "temperatureC") === "" ? "" : String(celsiusToTemperature(getString(event, "temperatureC"))), humidityPct: getString(event, "humidityPct")
    });
    setError(""); setModal("event");
  }
  function openSpeciesThresholdEditor() {
    setThresholdError("");
    setThresholdEditorOpen(true);
  }

  async function saveSpeciesThresholds(values: SpeciesThresholdValues) {
    const pair = pairInsights.data?.pair;
    if (!pair) return;
    const parseOptional = (value: string) => value.trim() === "" ? null : Number(value);
    setThresholdBusy(true);
    setThresholdError("");
    try {
      await api.patch("/species-breeding-profiles", {
        species: pair.mother.species,
        femaleMinAgeMonths: parseOptional(values.femaleMinAgeMonths),
        maleMinAgeMonths: parseOptional(values.maleMinAgeMonths),
        femaleMinWeightG: parseOptional(values.femaleMinWeightG),
        maleMinWeightG: parseOptional(values.maleMinWeightG),
        notes: pair.breedingProfile?.notes ?? null,
      });
      setThresholdEditorOpen(false);
      pairInsights.reload();
      show(t("saveSuccess"));
    } catch (reason) {
      setThresholdError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally { setThresholdBusy(false); }
  }

  async function saveEvent(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    const body = { eventType: eventForm.eventType, occurredAt: new Date(eventForm.occurredAt).toISOString(), animalId: eventForm.animalId || null, details: eventForm.details || null, temperatureC: eventForm.temperatureC === "" ? null : temperatureToCelsius(eventForm.temperatureC), humidityPct: eventForm.humidityPct === "" ? null : Number(eventForm.humidityPct) };
    try {
      if (editing) await api.patch(`/reproductive-events/${getString(editing, "id")}`, body);
      else await api.post(`/reproduction-cycles/${id}/events`, body);
      setModal(null); resource.reload(); eventsPageResource.reload(); show(t("saveSuccess"));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }
  function deleteEvent(event: ReproductiveEventDto) {
    const linkedClutches = clutches.filter((clutch) => clutch.sourceEventId === event.id);
    setConfirmTarget({
      title: locale === "it" ? "Eliminare l'evento?" : "Delete event?",
      description: linkedClutches.length
        ? (locale === "it" ? "L'evento è collegato a " + linkedClutches.length + " covata/e. Le covate e le uova resteranno, ma perderanno il collegamento a questo evento." : "This event is linked to " + linkedClutches.length + " clutch(es). Clutches and eggs will remain, but the event link will be cleared.")
        : (locale === "it" ? "Verrà eliminato soltanto questo evento dallo storico del ciclo." : "Only this event will be removed from the cycle history."),
      blocked: false,
      onConfirm: async () => {
        try { await api.delete("/reproductive-events/" + getString(event, "id")); resource.reload(); eventsPageResource.reload(); clutchesPageResource.reload(); }
        catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
      },
    });
  }
  function openClutch(clutch?: ClutchDto) {
    setEditing(clutch ?? null);
    setClutchForm({
      laidOn: getString(clutch, "laidOn") || todayDate(),
      sourceEventId: getString(clutch, "sourceEventId"),
      eggCount: getString(clutch, "eggCount", "1"),
      status: getString(clutch, "status", "active"),
      incubatorLabel: getString(clutch, "incubatorLabel"),
      incubatorId: getString(clutch, "incubatorId"),
      incubationStartedAt: getString(clutch, "incubationStartedAt") ? localDateTimeValue(new Date(getString(clutch, "incubationStartedAt"))) : "",
      targetTemperatureMinC: getString(clutch, "targetTemperatureMinC"),
      targetTemperatureMaxC: getString(clutch, "targetTemperatureMaxC"),
      targetHumidityMinPct: getString(clutch, "targetHumidityMinPct"),
      targetHumidityMaxPct: getString(clutch, "targetHumidityMaxPct"),
      checkIntervalHours: getString(clutch, "checkIntervalHours"),
      notes: getString(clutch, "notes")
    });
    setError(""); setModal("clutch");
  }
  function openIncubatorEditor(incubator?: IncubatorDto, returnToClutch = false) {
    if (returnToClutch) setModal(null);
    setIncubatorEditor(incubator ?? null);
    setIncubatorReturnToClutch(returnToClutch);
    setIncubatorError("");
  }

  async function saveIncubator(values: IncubatorFormValues) {
    setIncubatorBusy(true);
    setIncubatorError("");
    try {
      let saved: IncubatorDto | null = null;
      const body = {
        name: values.name.trim(),
        identifier: values.identifier.trim() || null,
        capacity: values.capacity.trim() ? Number(values.capacity) : null,
        maintenanceIntervalDays: values.maintenanceIntervalDays.trim() ? Number(values.maintenanceIntervalDays) : null,
        notes: values.notes.trim() || null,
      };
      if (incubatorEditor) {
        await api.patch("/incubators/" + encodeURIComponent(incubatorEditor.id), body);
      } else {
        const result = await api.post<{ incubator: IncubatorDto }>("/incubators", body);
        saved = result.incubator;
      }
      await incubatorsResource.reload();
      const shouldReturnToClutch = incubatorReturnToClutch;
      if (shouldReturnToClutch && saved) {
        setClutchForm((current) => ({ ...current, incubatorId: saved!.id, incubatorLabel: current.incubatorLabel || saved!.name }));
      }
      setIncubatorEditor(undefined);
      setIncubatorReturnToClutch(false);
      if (shouldReturnToClutch) setModal("clutch");
      show(t("saveSuccess"));
    } catch (reason) {
      setIncubatorError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally { setIncubatorBusy(false); }
  }

  function deleteIncubator(incubator: IncubatorDto) {
    setConfirmTarget({
      title: locale === "it" ? "Archiviare l'incubatrice?" : "Archive incubator?",
      description: locale === "it"
        ? 'L’incubatrice "' + incubator.name + '" verrà archiviata e non sarà più selezionabile per nuove covate. I collegamenti storici delle covate esistenti verranno conservati.'
        : '"' + incubator.name + '" will be archived and unavailable for new clutches. Existing clutch history will keep its incubator reference.',
      blocked: false,
      onConfirm: async () => {
        try {
          await api.delete("/incubators/" + encodeURIComponent(incubator.id));
          await incubatorsResource.reload();
          show(t("delete"));
        } catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
      },
    });
  }

  async function saveClutch(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const body = {
        laidOn: clutchForm.laidOn, sourceEventId: clutchForm.sourceEventId || null, eggCount: Number(clutchForm.eggCount), status: clutchForm.status,
        incubatorLabel: clutchForm.incubatorLabel || null,
        incubatorId: clutchForm.incubatorId || null,
        incubationStartedAt: clutchForm.incubationStartedAt ? new Date(clutchForm.incubationStartedAt).toISOString() : null,
        targetTemperatureMinC: clutchForm.targetTemperatureMinC === "" ? null : Number(clutchForm.targetTemperatureMinC),
        targetTemperatureMaxC: clutchForm.targetTemperatureMaxC === "" ? null : Number(clutchForm.targetTemperatureMaxC),
        targetHumidityMinPct: clutchForm.targetHumidityMinPct === "" ? null : Number(clutchForm.targetHumidityMinPct),
        targetHumidityMaxPct: clutchForm.targetHumidityMaxPct === "" ? null : Number(clutchForm.targetHumidityMaxPct),
        checkIntervalHours: clutchForm.checkIntervalHours === "" ? null : Number(clutchForm.checkIntervalHours),
        notes: clutchForm.notes || null
      };
      if (editing) await api.patch("/clutches/" + getString(editing, "id"), body);
      else await api.post("/clutches", { cycleId: id, ...body });
      setEditing(null); setModal(null); resource.reload(); clutchesPageResource.reload(); show(t("saveSuccess"));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }
  function deleteClutch(clutch: ClutchDto) {
    const linkedBatches = offspring.filter((batch) => batch.clutchId === clutch.id);
    const blocked = linkedBatches.length > 0;
    setConfirmTarget({
      title: locale === "it" ? "Eliminare la covata?" : "Delete clutch?",
      description: blocked
        ? (locale === "it" ? "La covata è collegata a " + linkedBatches.length + " gruppo/i di nati. Riassegna o elimina prima questi gruppi: il server impedisce la cancellazione per preservare la genealogia." : "This clutch is linked to " + linkedBatches.length + " offspring group(s). Reassign or remove those groups first; the server blocks deletion to preserve genealogy.")
        : (locale === "it" ? "La covata verrà eliminata insieme alle uova e ai log di incubazione. Le schede animali non vengono eliminate automaticamente; eventuali collegamenti residui fanno comunque bloccare l'operazione dal server." : "The clutch will be deleted together with its eggs and incubation logs. Animal profiles are not automatically deleted; any remaining links will still cause the server to reject the operation."),
      blocked,
      onConfirm: async () => {
        try { await api.delete("/clutches/" + getString(clutch, "id")); resource.reload(); clutchesPageResource.reload(); offspringPageResource.reload(); show(t("delete")); }
        catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
      },
    });
  }
  function openBatch(batch?: OffspringBatchDto) {
    setEditing(batch ?? null);
    setBatchForm({ clutchId: getString(batch, "clutchId"), bornOn: getString(batch, "bornOn") || todayDate(), count: getString(batch, "count", "1"), notes: getString(batch, "notes") });
    setError(""); setModal("offspring");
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
          initialWeightG: animal.initialWeightG.trim() ? Number(animal.initialWeightG) : null,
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
      setConversionBatch(null); resource.reload();
      show(failedPhotos.length
        ? (locale === "it" ? `Animali creati, ma non è stato possibile caricare le foto di: ${failedPhotos.join(", ")}` : `Animals created, but photos failed to upload for: ${failedPhotos.join(", ")}`)
        : t("saveSuccess"));
    } catch (reason) {
      if (recordsCreated) { setConversionBatch(null); resource.reload(); }
      show(reason instanceof ApiError ? reason.message : t("operationFailed"));
    }
    finally { setConversionBusy(false); }
  }

  async function saveBatch(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const body = { clutchId: batchForm.clutchId || null, bornOn: batchForm.bornOn, count: Number(batchForm.count), notes: batchForm.notes || null };
      if (editing) await api.patch("/offspring-batches/" + getString(editing, "id"), body);
      else await api.post("/offspring-batches", { cycleId: id, ...body });
      setEditing(null); setModal(null); resource.reload(); offspringPageResource.reload(); show(t("saveSuccess"));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }
  function deleteBatch(batch: OffspringBatchDto) {
    const registeredAnimals = Number(batch._count?.originAnimals ?? 0);
    setConfirmTarget({
      title: locale === "it" ? "Eliminare il gruppo di nati?" : "Delete offspring group?",
      description: registeredAnimals > 0
        ? (locale === "it" ? "Il gruppo ha già " + registeredAnimals + " schede animali collegate. Gestisci prima questi collegamenti: la genealogia non verrà cancellata automaticamente." : "This group already has " + registeredAnimals + " linked animal profile(s). Manage these links first; genealogy is not deleted automatically.")
        : (locale === "it" ? "Verrà eliminato soltanto il gruppo e il suo conteggio. Le schede animali non vengono create né eliminate da questa operazione." : "Only the group record and count will be removed. This action does not create or delete animal profiles."),
      blocked: registeredAnimals > 0,
      onConfirm: async () => {
        try { await api.delete("/offspring-batches/" + getString(batch, "id")); resource.reload(); offspringPageResource.reload(); show(t("delete")); }
        catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
      },
    });
  }

  const tabOrder = ["events", "clutches", "offspring"] as const;
  function handleCycleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const currentIndex = tabOrder.indexOf(tab as typeof tabOrder[number]);
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabOrder.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + tabOrder.length) % tabOrder.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabOrder.length - 1;
    else return;
    event.preventDefault();
    const nextTab = tabOrder[nextIndex];
    setTab(nextTab);
    document.getElementById("cycle-tab-" + nextTab)?.focus();
  }

  if (resource.loading && !cycle) return <LoadingState />;
  if (resource.error && !cycle) return <ErrorState message={resource.error.message} retry={resource.reload} />;
  if (!cycle) return <ErrorState message={t("noRecords")} retry={resource.reload} />;

  const parentA = cycle.parentA;
  const parentB = cycle.parentB;
  const parentAId = getString(parentA, "id");
  const parentBId = getString(parentB, "id");
  const cycleStatusLabel = t("cycleStatus_" + getString(cycle, "status"));
  const cyclePeriod = formatDate(getString(cycle, "startedOn"), locale) + (getString(cycle, "endedOn") ? " – " + formatDate(getString(cycle, "endedOn"), locale) : "");
  const eventCount = cycle._count?.events ?? events.length;
  const clutchCount = cycle._count?.clutches ?? clutches.length;
  const offspringCount = cycle._count?.offspringBatches ?? offspring.length;
  return <div className="page-stack cycle-detail-page">
    <div className="back-row"><button className="text-link" onClick={() => navigate("/reproduction")}>← {t("breedingTitle")}</button></div>
    <PageHeader eyebrow={t("cycles")} title={getString(cycle, "name") || t("cycles")} description={cyclePeriod} action={<div className="cycle-header-actions"><Badge>{cycleStatusLabel}</Badge><Button onClick={() => openEvent()}><Icon name="plus" />{t("addEvent")}</Button></div>} />
    <Panel className="cycle-summary">
      <div className="cycle-parent-pair">
        <div className="cycle-parent"><span>{locale === "it" ? "Madre" : "Mother"}</span>
          {parentAId ? <button type="button" className="cycle-parent-profile" onClick={() => navigate("/animals/" + encodeURIComponent(parentAId))}>
            <span className="cycle-parent-avatar" aria-hidden="true">{(getString(parentA, "name") || "?").slice(0, 1).toUpperCase()}</span>
            <span className="cycle-parent-copy"><strong>{getString(parentA, "name") || "—"}</strong><small>{getString(parentA, "species") || (locale === "it" ? "Specie non indicata" : "Species not specified")}</small></span>
            <span className="cycle-parent-open">{locale === "it" ? "Apri scheda" : "Open profile"}</span>
          </button> : <div className="cycle-parent-profile is-unlinked"><span className="cycle-parent-avatar">?</span><span className="cycle-parent-copy"><strong>{getString(parentA, "name") || "—"}</strong><small>{locale === "it" ? "Nessuna scheda collegata" : "No linked profile"}</small></span></div>}
        </div>
        <span className="cycle-vs" aria-hidden="true">×</span>
        <div className="cycle-parent"><span>{locale === "it" ? "Padre" : "Father"}</span>
          {parentBId ? <button type="button" className="cycle-parent-profile" onClick={() => navigate("/animals/" + encodeURIComponent(parentBId))}>
            <span className="cycle-parent-avatar" aria-hidden="true">{(getString(parentB, "name") || "?").slice(0, 1).toUpperCase()}</span>
            <span className="cycle-parent-copy"><strong>{getString(parentB, "name") || "—"}</strong><small>{getString(parentB, "species") || (locale === "it" ? "Specie non indicata" : "Species not specified")}</small></span>
            <span className="cycle-parent-open">{locale === "it" ? "Apri scheda" : "Open profile"}</span>
          </button> : <div className="cycle-parent-profile is-unlinked"><span className="cycle-parent-avatar">?</span><span className="cycle-parent-copy"><strong>{getString(parentB, "name") || "—"}</strong><small>{locale === "it" ? "Nessuna scheda collegata" : "No linked profile"}</small></span></div>}
        </div>
      </div>
      <div className="cycle-stats" role="list" aria-label={locale === "it" ? "Conteggi del ciclo" : "Cycle counts"}>
        <span role="listitem"><strong>{eventCount}</strong> {t("events")}</span>
        <span role="listitem"><strong>{clutchCount}</strong> {t("clutches")}</span>
        <span role="listitem"><strong>{offspringCount}</strong> {t("offspring")}</span>
      </div>
    </Panel>
    <div className="tabs-line cycle-detail-tabs" role="tablist" aria-label={locale === "it" ? "Sezioni del ciclo" : "Cycle sections"} aria-orientation="horizontal">
      <button id="cycle-tab-events" type="button" role="tab" aria-selected={tab === "events"} aria-controls="cycle-panel-events" tabIndex={tab === "events" ? 0 : -1} className={tab === "events" ? "selected" : ""} onClick={() => setTab("events")} onKeyDown={handleCycleTabKeyDown}>{t("events")} <span>{eventCount}</span></button>
      <button id="cycle-tab-clutches" type="button" role="tab" aria-selected={tab === "clutches"} aria-controls="cycle-panel-clutches" tabIndex={tab === "clutches" ? 0 : -1} className={tab === "clutches" ? "selected" : ""} onClick={() => setTab("clutches")} onKeyDown={handleCycleTabKeyDown}>{t("clutches")} <span>{clutchCount}</span></button>
      <button id="cycle-tab-offspring" type="button" role="tab" aria-selected={tab === "offspring"} aria-controls="cycle-panel-offspring" tabIndex={tab === "offspring" ? 0 : -1} className={tab === "offspring" ? "selected" : ""} onClick={() => setTab("offspring")} onKeyDown={handleCycleTabKeyDown}>{t("offspring")} <span>{offspringCount}</span></button>
    </div>
    <div id="cycle-panel-events" role="tabpanel" aria-labelledby="cycle-tab-events" tabIndex={0} hidden={tab !== "events"}>{tab === "events" && <Panel>
      <PanelHeader title={t("events")} action={<Button size="sm" onClick={() => openEvent()}><Icon name="plus" />{t("addEvent")}</Button>} />
      {eventsPageResource.loading && !eventsPageResource.data ? <LoadingState /> : events.length ? <div className="timeline">
        {[...events].sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt)).map((event) => <div className="timeline-item" key={event.id}>
          <span className="timeline-dot" /><div className="timeline-copy">
            <div className="timeline-event-meta"><span>{formatDateTime(event.occurredAt, locale)}</span><Badge>{locale === "it" ? "Riproduzione" : "Reproduction"}</Badge></div><strong>{t("event_" + event.eventType)}</strong>
            {event.details && <p>{event.details}</p>}
            {event.animal ? <small><button type="button" className="cycle-inline-link" onClick={() => navigate("/animals/" + encodeURIComponent(event.animal!.id))}>{event.animal.name}</button></small> : <small>{locale === "it" ? "Nessun animale collegato" : "No animal linked"}</small>}
            {clutches.filter((clutch) => clutch.sourceEventId === event.id).map((clutch) => <button type="button" key={clutch.id} className="cycle-event-clutch-link" onClick={() => navigate("/clutches/" + encodeURIComponent(clutch.id))}>{locale === "it" ? "Covata collegata" : "Linked clutch"} · {formatDate(clutch.laidOn, locale)}</button>)}
          </div>
          <details className="cycle-actions-menu"><summary aria-label={locale === "it" ? "Azioni evento" : "Event actions"}><Icon name="more" /></summary>
            <div><button type="button" onClick={() => openEvent(event)}>{t("edit")}</button><button type="button" className="danger" onClick={() => deleteEvent(event)}>{t("delete")}</button></div>
          </details>
        </div>)}
      </div> : <EmptyState title={t("noRecords")} description={locale === "it" ? "Registra il primo evento per costruire la cronologia del ciclo." : "Record the first event to build this cycle's timeline."} nextStep={locale === "it" ? "Registra l’evento con una data; potrai collegare l’animale e aggiungere i dettagli in seguito." : "Record the event with a date; you can link an animal and add details later."} action={<Button size="sm" onClick={() => openEvent()}><Icon name="plus" />{t("addEvent")}</Button>} />}
      {eventsPageResource.data?.pagination && <Pagination page={eventsPageResource.data.pagination.page} totalPages={eventsPageResource.data.pagination.totalPages} onChange={setEventsPage} label={t("page")} />}
    </Panel>}</div>
    <div id="cycle-panel-clutches" role="tabpanel" aria-labelledby="cycle-tab-clutches" tabIndex={0} hidden={tab !== "clutches"}>{tab === "clutches" && <Panel>
      <PanelHeader title={t("clutches")} action={<Button size="sm" onClick={() => openClutch()}><Icon name="plus" />{t("addClutch")}</Button>} />
      {clutchesPageResource.loading && !clutchesPageResource.data ? <LoadingState /> : clutches.length ? <div className="clutch-grid">
        {clutches.map((clutch) => {
          const sourceEvent = relationEvents.find((event) => event.id === clutch.sourceEventId);
          const linkedBatches = offspring.filter((batch) => batch.clutchId === clutch.id);
          return <article className="clutch-card" key={clutch.id}>
            <button type="button" className="clutch-card-open" onClick={() => navigate("/clutches/" + clutch.id)}>
              <span className="clutch-symbol"><Icon name="egg" size={20} /></span><strong>{t("clutches")} · {formatDate(clutch.laidOn, locale)}</strong>
              <small>{clutch.eggCount} {t("eggs")} · {locale === "it" ? "registrate" : "registered"} {clutch._count?.eggs ?? 0} · {clutch.incubatorLabel || (locale === "it" ? "Incubatrice non indicata" : "No incubator label")}</small>
              {sourceEvent && <small>{locale === "it" ? "Evento di origine: " : "Source event: "}{t("event_" + sourceEvent.eventType)} · {formatDateTime(sourceEvent.occurredAt, locale)}</small>}
              <small>{linkedBatches.length} {locale === "it" ? "gruppi di nati collegati" : "linked offspring groups"}</small><Badge>{clutch.status}</Badge>
            </button>
            <details className="cycle-actions-menu"><summary aria-label={locale === "it" ? "Azioni covata" : "Clutch actions"}><Icon name="more" /></summary>
              <div><button type="button" onClick={() => openClutch(clutch)}>{t("edit")}</button><button type="button" className="danger" onClick={() => deleteClutch(clutch)}>{t("delete")}</button></div>
            </details>
          </article>;
        })}
      </div> : <EmptyState title={t("noRecords")} description={locale === "it" ? "Registra una deposizione per iniziare a seguire uova e incubazione." : "Record a clutch to start tracking eggs and incubation."} action={<Button size="sm" onClick={() => openClutch()}><Icon name="plus" />{t("addClutch")}</Button>} />}
      {clutchesPageResource.data?.pagination && <Pagination page={clutchesPageResource.data.pagination.page} totalPages={clutchesPageResource.data.pagination.totalPages} onChange={setClutchesPage} label={t("page")} />}
    </Panel>}</div>
    <div id="cycle-panel-offspring" role="tabpanel" aria-labelledby="cycle-tab-offspring" tabIndex={0} hidden={tab !== "offspring"}>{tab === "offspring" && <>
      <OffspringManagement locale={locale} batches={offspring} clutches={clutches} events={relationEvents} editorOpen={modal === "offspring"} isEditing={Boolean(editing)} form={batchForm} error={error} busy={busy} onAdd={() => openBatch()} onConvert={setConversionBatch} onEdit={openBatch} onDelete={deleteBatch} onChange={setBatchForm} onClose={() => { setEditing(null); setModal(null); }} onSubmit={saveBatch} navigate={navigate} />
      {offspringPageResource.data?.pagination && <Pagination page={offspringPageResource.data.pagination.page} totalPages={offspringPageResource.data.pagination.totalPages} onChange={setOffspringPage} label={t("page")} />}
    </>}
    </div>
    {pairInsights.data?.pair && <Panel>
      <PanelHeader title={locale === "it" ? "Compatibilità e storico della coppia" : "Pair compatibility and history"} action={<Button size="sm" variant="secondary" disabled={!pairInsights.data.pair.compatibleSpecies} onClick={openSpeciesThresholdEditor}>{locale === "it" ? "Soglie specie" : "Species thresholds"}</Button>} />
      <div className="cycle-compatibility-status">
        <Badge tone={pairInsights.data.pair.compatibleSpecies ? "success" : "danger"}>{pairInsights.data.pair.compatibleSpecies ? (locale === "it" ? "Specie compatibili" : "Compatible species") : (locale === "it" ? "Specie non compatibili" : "Species mismatch")}</Badge>
        <Badge tone={pairInsights.data.pair.breedingProfile && [pairInsights.data.pair.breedingProfile.femaleMinAgeMonths, pairInsights.data.pair.breedingProfile.maleMinAgeMonths, pairInsights.data.pair.breedingProfile.femaleMinWeightG, pairInsights.data.pair.breedingProfile.maleMinWeightG].some((value) => value != null) ? "success" : "warning"}>{pairInsights.data.pair.breedingProfile && [pairInsights.data.pair.breedingProfile.femaleMinAgeMonths, pairInsights.data.pair.breedingProfile.maleMinAgeMonths, pairInsights.data.pair.breedingProfile.femaleMinWeightG, pairInsights.data.pair.breedingProfile.maleMinWeightG].some((value) => value != null) ? (locale === "it" ? "Soglie configurate" : "Thresholds configured") : (locale === "it" ? "Soglie non configurate" : "Thresholds not configured")}</Badge>
        {pairInsights.data.pair.warnings.some((warning) => warning.endsWith("_UNKNOWN")) && <Badge tone="warning">{locale === "it" ? "Dati di età/peso incompleti" : "Incomplete age/weight data"}</Badge>}
        {pairInsights.data.pair.warnings.some((warning) => warning.endsWith("_BELOW_MIN_AGE") || warning.endsWith("_BELOW_MIN_WEIGHT")) && <Badge tone="danger">{locale === "it" ? "Soglia non rispettata" : "Threshold not met"}</Badge>}
        {pairInsights.data.pair.geneticDataIsIncomplete && <Badge tone="warning">{locale === "it" ? "Dati genetici incompleti" : "Incomplete genetic data"}</Badge>}
      </div>
      {pairInsights.data.pair.warnings.length > 0 && <Alert tone="warning">{pairInsights.data.pair.warnings.map((warning) => ({
        MOTHER_SEX_NOT_CONFIRMED_FEMALE: locale === "it" ? "Sesso della madre non confermato come femmina." : "Mother is not confirmed female.",
        FATHER_SEX_NOT_CONFIRMED_MALE: locale === "it" ? "Sesso del padre non confermato come maschio." : "Father is not confirmed male.",
        SPECIES_MISMATCH: locale === "it" ? "Specie differenti: verifica che l'accoppiamento sia intenzionale." : "Different species: verify this pairing is intentional.",
        COMMON_ANCESTORS_FOUND: locale === "it" ? "Sono stati trovati antenati comuni: valuta il rischio di consanguineità." : "Common ancestors found: assess inbreeding risk.",
        MOTHER_AGE_UNKNOWN: locale === "it" ? "Età della madre non disponibile." : "Mother's age is unavailable.",
        FATHER_AGE_UNKNOWN: locale === "it" ? "Età del padre non disponibile." : "Father's age is unavailable.",
        MOTHER_WEIGHT_UNKNOWN: locale === "it" ? "Peso della madre non disponibile." : "Mother's weight is unavailable.",
        MOTHER_BELOW_MIN_AGE: locale === "it" ? "La madre è sotto l'età minima configurata per la specie." : "The mother is below the configured minimum age for this species.",
        FATHER_BELOW_MIN_AGE: locale === "it" ? "Il padre è sotto l'età minima configurata per la specie." : "The father is below the configured minimum age for this species.",
        MOTHER_BELOW_MIN_WEIGHT: locale === "it" ? "La madre è sotto il peso minimo configurato per la specie." : "The mother is below the configured minimum weight for this species.",
        FATHER_BELOW_MIN_WEIGHT: locale === "it" ? "Il padre è sotto il peso minimo configurato per la specie." : "The father is below the configured minimum weight for this species.",
        FATHER_WEIGHT_UNKNOWN: locale === "it" ? "Peso del padre non disponibile." : "Father's weight is unavailable."
      } as Record<string, string>)[warning] ?? warning).join(" ")}</Alert>}
      <div className="detail-grid">
        <div><strong>{locale === "it" ? "Madre" : "Mother"}: {pairInsights.data.pair.mother.name}</strong><p>{pairInsights.data.pair.mother.morph || "Morph non indicato"} · {pairInsights.data.pair.mother.ageYears == null ? "Età n/d" : `${pairInsights.data.pair.mother.ageYears} anni`} · {pairInsights.data.pair.mother.lastWeight ? `${pairInsights.data.pair.mother.lastWeight.weightG} g` : "Peso n/d"}</p><small>{pairInsights.data.pair.mother.geneticsNotes || (locale === "it" ? "Note genetiche non presenti" : "No genetics notes")}</small>{pairInsights.data.pair.mother.geneticTraits.map((trait) => <small key={trait.id}>{trait.traitName}: {trait.traitValue}{trait.genotype ? ` · ${trait.genotype}` : ""}{trait.inheritanceMode ? ` · ${trait.inheritanceMode}` : ""}{trait.certainty ? ` · ${trait.certainty}` : ""}{trait.confidenceNote ? ` · ${trait.confidenceNote}` : ""}</small>)}</div>
        <div><strong>{locale === "it" ? "Padre" : "Father"}: {pairInsights.data.pair.father.name}</strong><p>{pairInsights.data.pair.father.morph || "Morph non indicato"} · {pairInsights.data.pair.father.ageYears == null ? "Età n/d" : `${pairInsights.data.pair.father.ageYears} anni`} · {pairInsights.data.pair.father.lastWeight ? `${pairInsights.data.pair.father.lastWeight.weightG} g` : "Peso n/d"}</p><small>{pairInsights.data.pair.father.geneticsNotes || (locale === "it" ? "Note genetiche non presenti" : "No genetics notes")}</small>{pairInsights.data.pair.father.geneticTraits.map((trait) => <small key={trait.id}>{trait.traitName}: {trait.traitValue}{trait.genotype ? ` · ${trait.genotype}` : ""}{trait.inheritanceMode ? ` · ${trait.inheritanceMode}` : ""}{trait.certainty ? ` · ${trait.certainty}` : ""}{trait.confidenceNote ? ` · ${trait.confidenceNote}` : ""}</small>)}</div>
      </div>
      <div className="cycle-stats"><span>{pairInsights.data.pair.history.cycleCount} {locale === "it" ? "cicli insieme" : "shared cycles"}</span><span>{pairInsights.data.pair.history.pairingCount} {locale === "it" ? "accoppiamenti registrati" : "pairings recorded"}</span><span>{pairInsights.data.pair.history.clutchCount} {t("clutches")}</span><span>{pairInsights.data.pair.history.offspringBatchCount} {t("offspring")}</span></div>
      <p className="muted-note">{locale === "it" ? "Primo accoppiamento: " : "First pairing: "}{pairInsights.data.pair.history.firstPairingAt ? formatDateTime(pairInsights.data.pair.history.firstPairingAt, locale) : "—"} · {locale === "it" ? "Ultimo: " : "Latest: "}{pairInsights.data.pair.history.lastPairingAt ? formatDateTime(pairInsights.data.pair.history.lastPairingAt, locale) : "—"}</p>
      {pairInsights.data.pair.history.outcomes.length > 0 && <div><strong>{locale === "it" ? "Esiti registrati nelle riproduzioni precedenti" : "Recorded outcomes in previous breedings"}</strong><ul>{pairInsights.data.pair.history.outcomes.map((outcome, index) => <li key={`${outcome.type}-${outcome.occurredAt}-${index}`}>{formatDateTime(outcome.occurredAt, locale)} · {({
        pairing: locale === "it" ? "Accoppiamento" : "Pairing",
        pairing_failed: locale === "it" ? "Accoppiamento non riuscito" : "Unsuccessful pairing",
        no_deposition: locale === "it" ? "Nessuna deposizione" : "No egg laying",
        infertile_clutch: locale === "it" ? "Covata non fertile" : "Infertile clutch",
        embryonic_loss: locale === "it" ? "Perdita embrionale" : "Embryonic loss",
        stillbirth: locale === "it" ? "Nascita senza piccoli vivi" : "Stillbirth",
        post_hatch_loss: locale === "it" ? "Perdita dopo la schiusa" : "Post-hatch loss",
        loss: locale === "it" ? "Perdita" : "Loss",
        hatch: locale === "it" ? "Schiusa" : "Hatch",
        live_birth: locale === "it" ? "Nascita viva" : "Live birth"
      } as Record<string, string>)[outcome.type] ?? outcome.type}{outcome.details ? ` — ${outcome.details}` : ""}</li>)}</ul></div>}
      {pairInsights.data.pair.commonAncestors.length > 0 && <div><strong>{locale === "it" ? "Antenati comuni" : "Common ancestors"}</strong><p>{pairInsights.data.pair.commonAncestors.map((ancestor) => ancestor.name).join(", ")}</p></div>}
      {pairInsights.data.pair.inbreedingCoefficientEstimate != null && pairInsights.data.pair.inbreedingCoefficientEstimate > 0 && !pairInsights.data.pair.geneticDataIsIncomplete && <Alert tone="warning">{locale === "it" ? "Stima preliminare di consanguineità" : "Preliminary inbreeding estimate"}: {(pairInsights.data.pair.inbreedingCoefficientEstimate * 100).toFixed(2)}%. <small>{pairInsights.data.pair.inbreedingCoefficientAssumption}</small></Alert>}
      {pairInsights.data.pair.geneticPredictions.length > 0 && <div><strong>{locale === "it" ? "Combinazioni genetiche teoriche" : "Theoretical genetic outcomes"}</strong>{pairInsights.data.pair.geneticDataIsIncomplete
        ? <Alert tone="warning">{locale === "it" ? "I dati genetici dei genitori sono incompleti: le percentuali di probabilità vengono nascoste perché non sarebbero attendibili." : "Parental genetic data is incomplete: probability percentages are hidden because they would not be reliable."}</Alert>
        : pairInsights.data.pair.geneticPredictions.map((prediction) => <div className="record-row" key={prediction.traitName}><strong>{prediction.traitName}</strong><span>{prediction.probabilities.map((item) => item.genotype + ": " + item.probabilityPct + "%" + (item.phenotype ? " · " + item.phenotype : "")).join(" · ")}</span>{prediction.phenotypePredictionStatus !== "not_configured" && <small>{locale === "it" ? "Fenotipi previsti: " + (prediction.phenotypePredictions.map((item) => item.phenotype + " " + item.probabilityPct + "%").join(" · ") || (prediction.phenotypePredictionStatus === "rules_conflict" ? "regole in conflitto" : "regole incomplete")) : "Predicted phenotypes: " + (prediction.phenotypePredictions.map((item) => item.phenotype + " " + item.probabilityPct + "%").join(" · ") || (prediction.phenotypePredictionStatus === "rules_conflict" ? "conflicting rules" : "incomplete rules"))}</small>}</div>)}</div>}
      {pairInsights.data.pair.combinedGeneticOutcomes?.length > 0 && !pairInsights.data.pair.geneticDataIsIncomplete && <div><strong>{locale === "it" ? "Combinazioni multi-locus teoriche" : "Theoretical multi-locus combinations"}</strong><div className="record-list">{pairInsights.data.pair.combinedGeneticOutcomes.map((outcome, index) => <div className="record-row" key={index}><strong>{outcome.probabilityPct.toFixed(3)}%</strong><span>{outcome.loci.map((locus) => `${locus.traitName}: ${locus.genotype}${locus.phenotype ? ` (${locus.phenotype})` : ""}`).join(" · ")}</span></div>)}</div>{pairInsights.data.pair.geneticOutcomeCombinationsTruncated && <Alert tone="warning">{locale === "it" ? "Risultati limitati alle prime 256 combinazioni per contenere il calcolo." : "Results limited to the first 256 combinations to bound computation."}</Alert>}</div>}
      <p className="muted-note">{locale === "it" ? "Le combinazioni multi-locus assumono loci indipendenti: non modellano linkage, ricombinazione o epistasi. I fenotipi sono mostrati solo quando hai configurato regole genotipo→fenotipo esplicite; regole assenti o discordanti non producono previsioni." : "Multi-locus combinations assume independent loci; linkage, recombination and epistasis are not modeled. Phenotypes are shown only when explicit genotype-to-phenotype rules are configured; missing or conflicting rules do not produce predictions."}</p>
      {pairInsights.data.pair.geneticDataIsIncomplete && <p className="muted-note">{locale === "it" ? "Dati genetici incompleti: non è possibile calcolare percentuali affidabili delle combinazioni." : "Genetic data is incomplete: reliable offspring probabilities cannot be calculated."}</p>}
      <p className="muted-note">{locale === "it" ? "Nessuna soglia automatica di età/peso o coefficiente di consanguineità viene inventata: servono parametri validati per specie e pedigree completo." : "No age/weight threshold or inbreeding coefficient is fabricated; validated species parameters and a complete pedigree are required."}</p>
    </Panel>}
    {pairInsights.error && <Alert tone="warning">{locale === "it" ? "Impossibile caricare l'analisi della coppia." : "Could not load pair insights."}</Alert>}
    <Panel>
      <PanelHeader title={locale === "it" ? "Incubatrici" : "Incubators"} action={<Button size="sm" variant="secondary" onClick={() => openIncubatorEditor()}><Icon name="plus" />{locale === "it" ? "Aggiungi" : "Add"}</Button>} />
      {incubatorsResource.loading && !incubatorsResource.data ? <LoadingState /> : (incubatorsResource.data?.incubators ?? []).length
        ? <div className="record-list">{(incubatorsResource.data?.incubators ?? []).map((incubator) => <div className="record-row" key={incubator.id}>
            <div><strong>{incubator.name}</strong><small>{[incubator.identifier, incubator.capacity != null ? `${incubator.capacity} ${locale === "it" ? "uova" : "eggs"}` : null].filter(Boolean).join(" · ") || (locale === "it" ? "Nessun dettaglio aggiuntivo" : "No additional details")}</small>{incubator.maintenanceIntervalDays != null && <small>{locale === "it" ? `Manutenzione ogni ${incubator.maintenanceIntervalDays} giorni` : `Maintenance every ${incubator.maintenanceIntervalDays} days`}{incubator.nextMaintenanceAt ? ` · ${locale === "it" ? "prossima" : "next"}: ${formatDate(incubator.nextMaintenanceAt, locale)}` : ""}</small>}{incubator.notes && <p>{incubator.notes}</p>}</div>
            <div className="row-actions"><IconButton label={t("edit")} onClick={() => openIncubatorEditor(incubator)}><Icon name="edit" size={15} /></IconButton><IconButton label={t("delete")} onClick={() => deleteIncubator(incubator)}><Icon name="trash" size={15} /></IconButton></div>
          </div>)}</div>
        : <EmptyState title={locale === "it" ? "Nessuna incubatrice registrata" : "No incubators registered"} description={locale === "it" ? "Puoi registrare una covata anche senza incubatrice. Aggiungila solo se vuoi monitorare posizione e manutenzione." : "You can record a clutch without an incubator. Add one when you need to track its location and maintenance."} nextStep={locale === "it" ? "Aggiungi un'incubatrice dal pulsante in alto quando ti serve." : "Add an incubator from the button above when you need one."} />}
    </Panel>
    {conversionBatch && <OffspringConversionModal key={getString(conversionBatch, "id")} batch={conversionBatch} locale={locale} busy={conversionBusy} onClose={() => setConversionBatch(null)} onSubmit={convertBatchAnimals} />}
    {modal === "event" && <ReproductiveEventEditor locale={locale} isEditing={Boolean(editing)} form={eventForm} onChange={setEventForm} error={error} busy={busy} onClose={() => setModal(null)} onSubmit={saveEvent} />}
    {modal === "clutch" && <ClutchEditor locale={locale} isEditing={Boolean(editing)} form={clutchForm} onChange={setClutchForm} error={error} busy={busy} onClose={() => { setEditing(null); setModal(null); }} onSubmit={saveClutch} incubators={incubatorsResource.data?.incubators ?? []} events={relationEvents} onAddIncubator={() => openIncubatorEditor(undefined, true)} />}
    {thresholdEditorOpen && pairInsights.data?.pair && <SpeciesThresholdEditor key={pairInsights.data.pair.mother.species} locale={locale}
      initialValues={{
        femaleMinAgeMonths: pairInsights.data.pair.breedingProfile?.femaleMinAgeMonths == null ? "" : String(pairInsights.data.pair.breedingProfile.femaleMinAgeMonths),
        maleMinAgeMonths: pairInsights.data.pair.breedingProfile?.maleMinAgeMonths == null ? "" : String(pairInsights.data.pair.breedingProfile.maleMinAgeMonths),
        femaleMinWeightG: pairInsights.data.pair.breedingProfile?.femaleMinWeightG == null ? "" : String(pairInsights.data.pair.breedingProfile.femaleMinWeightG),
        maleMinWeightG: pairInsights.data.pair.breedingProfile?.maleMinWeightG == null ? "" : String(pairInsights.data.pair.breedingProfile.maleMinWeightG),
      }} busy={thresholdBusy} error={thresholdError} onClose={() => setThresholdEditorOpen(false)} onSubmit={(values) => void saveSpeciesThresholds(values)} />}
    {incubatorEditor !== undefined && <IncubatorEditor key={incubatorEditor?.id ?? "new-incubator"} locale={locale} incubator={incubatorEditor} busy={incubatorBusy} error={incubatorError} onClose={() => { const shouldReturnToClutch = incubatorReturnToClutch; setIncubatorEditor(undefined); setIncubatorReturnToClutch(false); if (shouldReturnToClutch) setModal("clutch"); }} onSubmit={(values) => void saveIncubator(values)} />}
    {confirmTarget && <Modal className="cycle-confirm-modal" title={confirmTarget.title} onClose={() => setConfirmTarget(null)}>
      <Alert tone={confirmTarget.blocked ? "warning" : "info"}>{confirmTarget.description}</Alert>
      <div className="modal-actions"><Button type="button" variant="secondary" onClick={() => setConfirmTarget(null)}>{t("cancel")}</Button>
        <Button type="button" variant="danger" disabled={confirmTarget.blocked} onClick={() => { const target = confirmTarget; setConfirmTarget(null); void target.onConfirm(); }}>{confirmTarget.blocked ? (locale === "it" ? "Gestisci prima i collegamenti" : "Resolve links first") : t("delete")}</Button>
      </div>
    </Modal>}
    {toast}
  </div>;
}