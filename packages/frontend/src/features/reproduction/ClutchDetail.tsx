import { useState, type FormEvent, type KeyboardEvent } from "react";
import type { ClutchDetailDto, EggDto, IncubationLogDto } from "@vivarqo/contracts/reproduction";
import { EggManagement } from "./EggManagement";
import { IncubationLogs } from "./IncubationLogs";
import { api, ApiError } from "../../lib/api";
import { celsiusToTemperature, formatDate, formatDateTime, formatTemperature, getString, localDateTimeValue, temperatureToCelsius, temperatureUnitLabel, todayDate } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import { translate } from "../../lib/i18n";
import { useResource } from "../../hooks/useResource";
import { RemoteSelect } from "../../components/RemoteSelect";
import { Alert, Badge, Button, EmptyState, ErrorState, Field, Icon, IconButton, Input, LoadingState, Modal, PageHeader, Pagination, Panel, PanelHeader, Select, Textarea, useToast } from "../../components/ui";
export function ClutchDetail({ id, locale, navigate }: { id: string; locale: Locale; navigate: (path: string) => void }) {
  const t = (key: string) => translate(locale, key);
  const resource = useResource<{ clutch: ClutchDetailDto }>(`/clutches/${encodeURIComponent(id)}`);
  const [mode, setMode] = useState<"eggs" | "log" | "maintenance" | null>(null);
  const [section, setSection] = useState<"eggs" | "monitoring" | "history" | "offspring">("eggs");
  const [maintenanceForm, setMaintenanceForm] = useState({ occurredAt: localDateTimeValue(), eventType: "inspection", notes: "" });
  const [confirmTarget, setConfirmTarget] = useState<{ title: string; description: string; onConfirm: () => Promise<void> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [eggLines, setEggLines] = useState("");
  const [logForm, setLogForm] = useState({ recordedAt: localDateTimeValue(), temperatureC: "", humidityPct: "", eventType: "measurement", notes: "" });
  const [editingEgg, setEditingEgg] = useState<EggDto | null>(null);
  const [eggPhotoBusy, setEggPhotoBusy] = useState(false);
  const [editingLog, setEditingLog] = useState<IncubationLogDto | null>(null);
  const [measuringEgg, setMeasuringEgg] = useState<EggDto | null>(null);
  const [editingMeasurement, setEditingMeasurement] = useState<{ id: string; measuredAt: string; weightG: number; notes: string | null } | null>(null);
  const [eggMeasurements, setEggMeasurements] = useState<Array<{ id: string; measuredAt: string; weightG: number; notes: string | null }>>([]);
  const [confirmMeasurementId, setConfirmMeasurementId] = useState<string | null>(null);
  const [measurementForm, setMeasurementForm] = useState({ measuredAt: localDateTimeValue(), weightG: "", notes: "" });
  const [eggsPage, setEggsPage] = useState(1);
  const [logsPage, setLogsPage] = useState(1);
  const clutch = resource.data?.clutch;
  const eggsResource = useResource<{ eggs: EggDto[]; pagination: { page: number; totalPages: number; total: number } }>(clutch ? `/clutches/${encodeURIComponent(id)}/eggs?page=${eggsPage}&pageSize=25` : null);
  const incubatorsResource = useResource<{ incubators: Array<{ id: string; name: string; identifier: string | null }> }>("/incubators");
  const transfersResource = useResource<{ transfers: Array<{ id: string; transferredAt: string; fromPosition: string | null; toPosition: string | null; fromIncubator: { name: string } | null; toIncubator: { name: string } | null; notes: string | null }> }>(editingEgg ? `/eggs/${encodeURIComponent(editingEgg.id)}/incubator-transfers` : null);
  const maintenanceResource = useResource<{ maintenance: Array<{ id: string; occurredAt: string; eventType: string; notes: string | null }> }>(clutch?.incubatorId ? `/incubators/${encodeURIComponent(clutch.incubatorId)}/maintenance` : null);
  const logsResource = useResource<{ logs: IncubationLogDto[]; pagination: { page: number; totalPages: number; total: number } }>(clutch ? `/clutches/${encodeURIComponent(id)}/incubation-logs?page=${logsPage}&pageSize=100` : null);
  const eggs = eggsResource.data?.eggs ?? clutch?.eggs ?? [];
  const logs = logsResource.data?.logs ?? clutch?.incubationLogs ?? [];
  const registeredEggCount = eggsResource.data?.pagination.total ?? clutch?._count?.eggs ?? clutch?.eggSummary?.registered ?? eggs.length;
  const expectedEggCount = clutch?.eggCount ?? 0;
  const remainingEggCount = Math.max(0, expectedEggCount - registeredEggCount);
  const eggCodes = eggLines.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const normalizedEggCodes = eggCodes.map((code) => code.toLocaleLowerCase("it-IT"));
  const duplicateEggCodes = new Set(normalizedEggCodes).size !== normalizedEggCodes.length;
  const eggLinesError = !eggCodes.length
    ? (locale === "it" ? "Inserisci almeno un codice, uno per riga." : "Enter at least one code, one per line.")
    : eggCodes.some((code) => code.length > 80)
      ? (locale === "it" ? "Ogni codice può contenere al massimo 80 caratteri." : "Each code can contain at most 80 characters.")
      : duplicateEggCodes
        ? (locale === "it" ? "Ci sono codici duplicati nell'elenco." : "The list contains duplicate codes.")
        : eggCodes.length > Math.min(1000, remainingEggCount)
          ? (locale === "it" ? "Puoi registrare ancora " + remainingEggCount + " uova in questa covata." : "You can register " + remainingEggCount + " more eggs in this clutch.")
          : "";
  const canAddEggs = !eggLinesError;
  const clutchStatusLabels: Record<string, { it: string; en: string }> = {
    active: { it: "Attiva", en: "Active" },
    completed: { it: "Completata", en: "Completed" },
    cancelled: { it: "Annullata", en: "Cancelled" },
    planned: { it: "Pianificata", en: "Planned" },
  };
  const clutchStatus = clutchStatusLabels[clutch?.status ?? ""] ?? { it: clutch?.status ?? "—", en: clutch?.status ?? "—" };
  const tabOrder = ["eggs", "monitoring", "history", "offspring"] as const;
  const linkedOffspringBatches = clutch?.offspringBatches ?? [];
  const cycle = clutch?.cycle;
  const { toast, show } = useToast();
  function handleSectionKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const currentIndex = tabOrder.indexOf(section);
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabOrder.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + tabOrder.length) % tabOrder.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabOrder.length - 1;
    else return;
    event.preventDefault();
    const next = tabOrder[nextIndex];
    setSection(next);
    document.getElementById("clutch-tab-" + next)?.focus();
  }

  async function addEggs(event: FormEvent) {
    event.preventDefault();
    if (!canAddEggs) { setError(eggLinesError); return; }
    setBusy(true);
    setError("");
    try {
      await api.post("/clutches/" + id + "/eggs", { eggs: eggCodes.map((code) => ({ code, status: "unknown" })) });
      setMode(null);
      setEggLines("");
      resource.reload();
      eggsResource.reload();
      show(t("saveSuccess"));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }
  function openLog(log?: IncubationLogDto) {
    setEditingLog(log ?? null);
    setLogForm({
      recordedAt: log ? localDateTimeValue(new Date(getString(log, "recordedAt"))) : localDateTimeValue(),
      temperatureC: getString(log, "temperatureC") === "" ? "" : String(celsiusToTemperature(getString(log, "temperatureC"))),
      humidityPct: getString(log, "humidityPct"),
      eventType: getString(log, "eventType", "measurement"),
      notes: getString(log, "notes")
    });
    setError(""); setMode("log");
  }
  async function openEggMeasurements(egg: EggDto) {
    setConfirmMeasurementId(null);
    setMeasuringEgg(egg);
    setEditingMeasurement(null);
    setMeasurementForm({ measuredAt: localDateTimeValue(), weightG: "", notes: "" });
    try {
      const response = await api.get<{ measurements: Array<{ id: string; measuredAt: string; weightG: number; notes: string | null }> }>(`/eggs/${encodeURIComponent(egg.id)}/measurements`);
      setEggMeasurements(response.measurements);
    } catch (reason) {
      setEggMeasurements([]);
      show(reason instanceof ApiError ? reason.message : t("operationFailed"));
    }
  }
  async function saveEggMeasurement(event: FormEvent) {
    event.preventDefault();
    if (!measuringEgg) return;
    setBusy(true);
    try {
      const measuredAt = new Date(measurementForm.measuredAt);
      const weightG = Number(measurementForm.weightG);
      if (Number.isNaN(measuredAt.getTime()) || !Number.isFinite(weightG) || weightG <= 0) {
        show(locale === "it" ? "Controlla data e peso: il peso deve essere maggiore di 0 g." : "Check the date and weight: weight must be greater than 0 g.");
        return;
      }
      if (measuringEgg.laidAt && measuredAt.getTime() < new Date(measuringEgg.laidAt).getTime()) {
        show(locale === "it" ? "La misurazione non può precedere la deposizione." : "A measurement cannot precede the laying date.");
        return;
      }
      const body = {
        measuredAt: measuredAt.toISOString(),
        weightG,
        notes: measurementForm.notes || null,
      };
      if (editingMeasurement) {
        await api.patch(`/eggs/${encodeURIComponent(measuringEgg.id)}/measurements/${encodeURIComponent(editingMeasurement.id)}`, body);
      } else {
        await api.post(`/eggs/${encodeURIComponent(measuringEgg.id)}/measurements`, body);
      }
      const response = await api.get<{ measurements: Array<{ id: string; measuredAt: string; weightG: number; notes: string | null }> }>(`/eggs/${encodeURIComponent(measuringEgg.id)}/measurements`);
      setEggMeasurements(response.measurements);
      eggsResource.reload();
      show(t("saveSuccess"));
      setEditingMeasurement(null);
      setMeasurementForm({ measuredAt: localDateTimeValue(), weightG: "", notes: "" });
    } catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }

  function editEggMeasurement(measurement: { id: string; measuredAt: string; weightG: number; notes: string | null }) {
    setEditingMeasurement(measurement);
    setMeasurementForm({
      measuredAt: localDateTimeValue(new Date(measurement.measuredAt)),
      weightG: String(measurement.weightG),
      notes: measurement.notes ?? "",
    });
  }

  function deleteEggMeasurement(measurement: { id: string }) {
    setConfirmMeasurementId(measurement.id);
  }

  async function confirmDeleteEggMeasurement(measurementId: string) {
    if (!measuringEgg) return;
    setBusy(true);
    try {
      await api.delete("/eggs/" + encodeURIComponent(measuringEgg.id) + "/measurements/" + encodeURIComponent(measurementId));
      const response = await api.get<{ measurements: Array<{ id: string; measuredAt: string; weightG: number; notes: string | null }> }>("/eggs/" + encodeURIComponent(measuringEgg.id) + "/measurements");
      setEggMeasurements(response.measurements);
      eggsResource.reload();
      if (editingMeasurement?.id === measurementId) {
        setEditingMeasurement(null);
        setMeasurementForm({ measuredAt: localDateTimeValue(), weightG: "", notes: "" });
      }
      setConfirmMeasurementId(null);
      show(t("delete"));
    } catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }

  function openMaintenance() {
    setMaintenanceForm({ occurredAt: localDateTimeValue(), eventType: "inspection", notes: "" });
    setError("");
    setMode("maintenance");
  }

  async function saveMaintenance(event: FormEvent) {
    event.preventDefault();
    if (!clutch?.incubatorId) return;
    const occurredAt = new Date(maintenanceForm.occurredAt);
    if (!maintenanceForm.occurredAt || Number.isNaN(occurredAt.getTime())) {
      setError(locale === "it" ? "Inserisci una data e un'ora valide." : "Enter a valid date and time.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.post("/incubators/" + encodeURIComponent(clutch.incubatorId) + "/maintenance", {
        occurredAt: occurredAt.toISOString(),
        eventType: maintenanceForm.eventType,
        notes: maintenanceForm.notes.trim() || null,
      });
      setMode(null);
      maintenanceResource.reload();
      resource.reload();
      show(t("saveSuccess"));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }

  async function addLog(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const recordedAt = new Date(logForm.recordedAt);
      const temperatureC = logForm.temperatureC === "" ? null : temperatureToCelsius(logForm.temperatureC);
      const humidityPct = logForm.humidityPct === "" ? null : Number(logForm.humidityPct);
      if (Number.isNaN(recordedAt.getTime()) || !logForm.eventType.trim()) {
        setError(locale === "it" ? "Inserisci data, ora e tipo di registrazione validi." : "Enter a valid date, time and record type.");
        return;
      }
      if (temperatureC !== null && (!Number.isFinite(temperatureC) || temperatureC < -100 || temperatureC > 100)) {
        setError(locale === "it" ? "La temperatura deve rientrare tra -100 e 100 °C." : "Temperature must be between -100 and 100 °C.");
        return;
      }
      if (humidityPct !== null && (!Number.isFinite(humidityPct) || humidityPct < 0 || humidityPct > 100)) {
        setError(locale === "it" ? "L'umidità deve essere compresa tra 0 e 100%." : "Humidity must be between 0 and 100%.");
        return;
      }
      const body = {
        recordedAt: recordedAt.toISOString(),
        temperatureC,
        humidityPct,
        eventType: logForm.eventType.trim(), notes: logForm.notes || null
      };
      if (editingLog) await api.patch("/incubation-logs/" + getString(editingLog, "id"), body);
      else await api.post("/clutches/" + id + "/incubation-logs", body);
      setMode(null); setEditingLog(null); resource.reload(); logsResource.reload(); show(t("saveSuccess"));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }
  function deleteEgg(egg: EggDto) {
    setConfirmTarget({
      title: locale === "it" ? "Eliminare l'uovo?" : "Delete egg?",
      description: egg.offspringAnimal
        ? "La scheda di " + egg.offspringAnimal.name + (locale === "it" ? " resterà nel gestionale ma perderà il collegamento a questo uovo. Verranno rimossi anche foto, misurazioni e cronologia dell'uovo." : " will remain in the system but lose its link to this egg. The egg photo, measurements and history will also be removed.")
        : (locale === "it" ? "Verranno rimossi questo uovo, la sua foto, le misurazioni e la cronologia. Le altre uova della covata non verranno modificate." : "This egg, its photo, measurements and history will be removed. Other eggs in the clutch will not be affected."),
      onConfirm: async () => {
        try {
          await api.delete("/eggs/" + getString(egg, "id"));
          resource.reload();
          eggsResource.reload();
          show(t("delete"));
        } catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
      },
    });
  }
  async function uploadEggPhoto(file: File) {
    if (!editingEgg) return;
    setEggPhotoBusy(true);
    try {
      const result = await api.upload<{ photoUrl: string }>(`/eggs/${encodeURIComponent(editingEgg.id)}/photo`, file);
      setEditingEgg({ ...editingEgg, photoUrl: result.photoUrl });
      eggsResource.reload(); resource.reload();
      show(t("saveSuccess"));
    } catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setEggPhotoBusy(false); }
  }
  async function deleteEggPhoto() {
    if (!editingEgg?.photoUrl) return;
    setEggPhotoBusy(true);
    try {
      await api.delete(`/eggs/${encodeURIComponent(editingEgg.id)}/photo`);
      setEditingEgg({ ...editingEgg, photoUrl: null });
      eggsResource.reload(); resource.reload();
    } catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setEggPhotoBusy(false); }
  }

  function deleteLog(log: IncubationLogDto) {
    setConfirmTarget({
      title: locale === "it" ? "Eliminare la registrazione?" : "Delete record?",
      description: locale === "it"
        ? "La rilevazione di temperatura/umidità verrà rimossa dal monitoraggio. Le altre registrazioni resteranno."
        : "This temperature/humidity record will be removed from monitoring. Other records will remain unchanged.",
      onConfirm: async () => {
        try {
          await api.delete("/incubation-logs/" + getString(log, "id"));
          resource.reload();
          logsResource.reload();
          show(t("delete"));
        } catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
      },
    });
  }

  const editingEggValidation = editingEgg ? (() => {
    const status = getString(editingEgg, "status", "unknown");
    const laidDate = getString(editingEgg, "laidAt").slice(0, 10);
    const expectedDate = getString(editingEgg, "expectedHatchAt").slice(0, 10);
    const hatchDate = getString(editingEgg, "hatchedAt").slice(0, 10);
    if (status === "hatched" && !hatchDate) return locale === "it" ? "Per lo stato 'Schiuso' è obbligatoria la data di schiusa." : "A hatch date is required for the 'Hatched' status.";
    if (status !== "hatched" && hatchDate) return locale === "it" ? "La data di schiusa è valida soltanto quando lo stato è 'Schiuso'." : "A hatch date is only valid when the status is 'Hatched'.";
    if (status !== "hatched" && getString(editingEgg, "offspringAnimalId")) return locale === "it" ? "Rimuovi prima il collegamento al piccolo oppure ripristina lo stato 'Schiuso'." : "Remove the hatchling link first or restore the 'Hatched' status.";
    if (laidDate && expectedDate && expectedDate < laidDate) return locale === "it" ? "La schiusa prevista non può precedere la deposizione." : "Expected hatch cannot precede laying.";
    if (laidDate && hatchDate && hatchDate < laidDate) return locale === "it" ? "La schiusa non può precedere la deposizione." : "Hatch cannot precede laying.";
    return "";
  })() : "";
  if (resource.loading && !clutch) return <LoadingState />;
  if (resource.error || !clutch) return <ErrorState message={resource.error?.message ?? t("noRecords")} retry={resource.reload} />;
  const registered = registeredEggCount;
  const expected = expectedEggCount;
  const monitoring = clutch.monitoring;
  const temperatureLogs = logs.slice().reverse().filter((log) => log.temperatureC !== null);
  const humidityLogs = logs.slice().reverse().filter((log) => log.humidityPct !== null);
  const maintenanceLabels: Record<string, { it: string; en: string }> = {
    cleaning: { it: "Pulizia", en: "Cleaning" },
    calibration: { it: "Calibrazione", en: "Calibration" },
    repair: { it: "Riparazione", en: "Repair" },
    inspection: { it: "Ispezione", en: "Inspection" },
    other: { it: "Altro", en: "Other" },
  };
  const statusLabels: Record<string, string> = {
    unknown: locale === "it" ? "Da valutare" : "Unassessed",
    fertile: locale === "it" ? "Fertili" : "Fertile",
    infertile: locale === "it" ? "Non fertili" : "Infertile",
    damaged: locale === "it" ? "Danneggiati" : "Damaged",
    collapsed: locale === "it" ? "Collassati" : "Collapsed",
    lost: locale === "it" ? "Persi" : "Lost",
    incubating: locale === "it" ? "In incubazione" : "Incubating",
    hatched: locale === "it" ? "Schiusi" : "Hatched",
  };
  const clutchIncubatorName = clutch.incubator?.name || clutch.incubatorLabel || (locale === "it" ? "Non assegnata" : "Not assigned");
  return <div className="page-stack clutch-detail-page">
    <div className="back-row"><button className="text-link" onClick={() => navigate("/reproduction-cycles/" + encodeURIComponent(getString(cycle, "id")))}>← {getString(cycle, "name") || t("cycles")}</button></div>
    <PageHeader
      eyebrow={locale === "it" ? "Dettaglio covata" : "Clutch detail"}
      title={(locale === "it" ? "Covata · " : "Clutch · ") + formatDate(clutch.laidOn, locale)}
      description={getString(cycle, "name") || t("cycles")}
      action={<div className="clutch-header-actions">
        <Button onClick={() => { setError(""); setMode("eggs"); }} disabled={remainingEggCount <= 0}><Icon name="plus" />{t("addEggs")}</Button>
        
      </div>}
    />
    <Panel className="clutch-overview-strip">
      <div className="clutch-overview-counts">
        <div><small>{locale === "it" ? "Uova registrate" : "Eggs registered"}</small><strong>{registered}</strong></div>
        <div><small>{locale === "it" ? "Quantità attesa" : "Expected count"}</small><strong>{expected}</strong></div>
        <div><small>{locale === "it" ? "Da identificare" : "Not yet identified"}</small><strong>{Math.max(0, expected - registered)}</strong></div>
      </div>
      {registered > expected && <Alert tone="warning">{locale === "it" ? "Le uova registrate superano la quantità dichiarata per la covata. Controlla il conteggio atteso prima di aggiungerne altre." : "The registered egg count exceeds the clutch declaration. Review the expected count before adding more."}</Alert>}
      <div className="clutch-overview-meta">
        <div><small>{locale === "it" ? "Incubatrice" : "Incubator"}</small><strong>{clutchIncubatorName}</strong>{clutch.incubator?.identifier && <span>{clutch.incubator.identifier}</span>}{clutch.incubator && <Badge tone={clutch.incubator.isActive ? "success" : "warning"}>{clutch.incubator.isActive ? (locale === "it" ? "Disponibile" : "Available") : (locale === "it" ? "Archiviata" : "Archived")}</Badge>}</div>
        <div><small>{locale === "it" ? "Stato covata" : "Clutch status"}</small><Badge tone={clutch.status === "active" ? "success" : "neutral"}>{clutchStatus[locale]}</Badge></div>
        {clutch.sourceEvent && <div><small>{locale === "it" ? "Evento collegato" : "Linked event"}</small><strong>{t("event_" + clutch.sourceEvent.eventType)} · {formatDateTime(clutch.sourceEvent.occurredAt, locale)}</strong></div>}
      </div>
    </Panel>
    <div className="tabs-line clutch-detail-tabs" role="tablist" aria-label={locale === "it" ? "Sezioni della covata" : "Clutch sections"} aria-orientation="horizontal">
      <button id="clutch-tab-eggs" type="button" role="tab" aria-selected={section === "eggs"} aria-controls="clutch-panel-eggs" tabIndex={section === "eggs" ? 0 : -1} className={section === "eggs" ? "selected" : ""} onClick={() => setSection("eggs")} onKeyDown={handleSectionKeyDown}>{t("eggs")}</button>
      <button id="clutch-tab-monitoring" type="button" role="tab" aria-selected={section === "monitoring"} aria-controls="clutch-panel-monitoring" tabIndex={section === "monitoring" ? 0 : -1} className={section === "monitoring" ? "selected" : ""} onClick={() => setSection("monitoring")} onKeyDown={handleSectionKeyDown}>{locale === "it" ? "Monitoraggio" : "Monitoring"} <span>{logsResource.data?.pagination.total ?? logs.length}</span></button>
      <button id="clutch-tab-history" type="button" role="tab" aria-selected={section === "history"} aria-controls="clutch-panel-history" tabIndex={section === "history" ? 0 : -1} className={section === "history" ? "selected" : ""} onClick={() => setSection("history")} onKeyDown={handleSectionKeyDown}>{locale === "it" ? "Storico e manutenzione" : "History & maintenance"}</button>
      <button id="clutch-tab-offspring" type="button" role="tab" aria-selected={section === "offspring"} aria-controls="clutch-panel-offspring" tabIndex={section === "offspring" ? 0 : -1} className={section === "offspring" ? "selected" : ""} onClick={() => setSection("offspring")} onKeyDown={handleSectionKeyDown}>{t("offspring")} <span>{linkedOffspringBatches.length}</span></button>
    </div>

    <div id="clutch-panel-eggs" role="tabpanel" aria-labelledby="clutch-tab-eggs" tabIndex={0} hidden={section !== "eggs"}>
      <EggManagement
        locale={locale}
        eggs={eggs}
        onAdd={() => { setError(""); setMode("eggs"); }}
        onEdit={(egg) => { setEditingEgg(egg); setError(""); }}
        onDelete={deleteEgg}
        onMeasure={(egg) => void openEggMeasurements(egg)}
        onOpenAnimal={(animalId) => navigate("/animals/" + encodeURIComponent(animalId))}
        remainingCount={remainingEggCount}
      />
      {eggsResource.data?.pagination && <Pagination page={eggsPage} totalPages={eggsResource.data.pagination.totalPages} onChange={setEggsPage} label={t("page")} />}
    </div>

    <div id="clutch-panel-monitoring" role="tabpanel" aria-labelledby="clutch-tab-monitoring" tabIndex={0} hidden={section !== "monitoring"}>
      <Panel className="clutch-monitoring-panel">
        <PanelHeader title={locale === "it" ? "Monitoraggio incubazione" : "Incubation monitoring"} />
        {monitoring ? <>
          <div className="clutch-monitor-metrics">
            <div><small>{locale === "it" ? "Temperatura media" : "Average temperature"}</small><strong>{monitoring.averageTemperatureC == null ? "—" : formatTemperature(monitoring.averageTemperatureC, locale)}</strong><Badge tone={monitoring.temperatureOutOfRange > 0 ? "danger" : "success"}>{monitoring.temperatureOutOfRange} {locale === "it" ? "fuori target" : "out of range"}</Badge></div>
            <div><small>{locale === "it" ? "Umidità media" : "Average humidity"}</small><strong>{monitoring.averageHumidityPct == null ? "—" : monitoring.averageHumidityPct.toFixed(1) + " %"}</strong><Badge tone={monitoring.humidityOutOfRange > 0 ? "danger" : "success"}>{monitoring.humidityOutOfRange} {locale === "it" ? "fuori target" : "out of range"}</Badge></div>
          </div>
          <div className="clutch-monitor-dates">
            <div><small>{locale === "it" ? "Ultimo controllo" : "Last check"}</small><strong>{monitoring.lastCheckAt ? formatDateTime(monitoring.lastCheckAt, locale) : "—"}</strong></div>
            <div><small>{locale === "it" ? "Prossimo controllo previsto" : "Next check due"}</small><strong>{monitoring.nextCheckDueAt ? formatDateTime(monitoring.nextCheckDueAt, locale) : (locale === "it" ? "Configura l'intervallo nei parametri della covata" : "Configure the interval in clutch settings")}</strong></div>
          </div>
          {monitoring.nextCheckDueAt && new Date(monitoring.nextCheckDueAt).getTime() < Date.now() && <Alert tone="warning">{locale === "it" ? "Controllo incubazione in ritardo." : "Incubation check is overdue."}</Alert>}
          <div className="egg-outcome-strip">
            {Object.entries(clutch.eggSummary?.byStatus ?? {}).map(([status, count]) => <span key={status}>{statusLabels[status] ?? status}: <strong>{count}</strong></span>)}
            {clutch.eggSummary?.hatchRatePct != null && <span>{locale === "it" ? "Schiusa sulle uova registrate" : "Hatch rate of registered eggs"}: <strong>{clutch.eggSummary.hatchRatePct.toFixed(1)}%</strong></span>}
            {clutch.eggSummary?.averageIncubationDays != null && <span>{locale === "it" ? "Incubazione media effettiva" : "Average actual incubation"}: <strong>{clutch.eggSummary.averageIncubationDays} {locale === "it" ? "giorni" : "days"}</strong></span>}
          </div>
        </> : <EmptyState title={locale === "it" ? "Monitoraggio non disponibile" : "Monitoring unavailable"} description={locale === "it" ? "Registra almeno un controllo per ottenere medie e stato dei parametri." : "Record at least one check to calculate averages and parameter status."} />}
        <div className="clutch-chart-grid">
          <div className="clutch-chart-card">
            <strong>{locale === "it" ? "Andamento temperatura" : "Temperature trend"}</strong>
            <p>{locale === "it" ? "Rilevazioni in ordine cronologico; i valori sono espressi nell'unità preferita." : "Measurements in chronological order; values use your preferred unit."}</p>
            <div className="incubation-chart" role="img" aria-label={temperatureLogs.length ? (locale === "it" ? "Grafico delle temperature registrate nel tempo" : "Chart of recorded temperatures over time") : (locale === "it" ? "Nessuna temperatura registrata" : "No temperature records")}>
              {temperatureLogs.map((log) => <span key={log.id} aria-hidden="true" title={formatDateTime(log.recordedAt, locale) + " · " + formatTemperature(Number(log.temperatureC), locale)} style={{ height: Math.max(4, Math.min(100, (Number(log.temperatureC) + 10) / 50 * 100)) + "%" }} />)}
            </div>
            <details className="clutch-chart-data"><summary>{locale === "it" ? "Leggi i dati del grafico" : "Read chart data"}</summary>
              {temperatureLogs.length ? <ol>{temperatureLogs.map((log) => <li key={log.id}>{formatDateTime(log.recordedAt, locale)} · {formatTemperature(Number(log.temperatureC), locale)}</li>)}</ol> : <p>{locale === "it" ? "Nessuna rilevazione di temperatura." : "No temperature measurements."}</p>}
            </details>
          </div>
          <div className="clutch-chart-card">
            <strong>{locale === "it" ? "Andamento umidità" : "Humidity trend"}</strong>
            <p>{locale === "it" ? "Rilevazioni in ordine cronologico, espresse in percentuale." : "Measurements in chronological order, shown as percentages."}</p>
            <div className="incubation-chart" role="img" aria-label={humidityLogs.length ? (locale === "it" ? "Grafico dell'umidità registrata nel tempo" : "Chart of recorded humidity over time") : (locale === "it" ? "Nessuna umidità registrata" : "No humidity records")}>
              {humidityLogs.map((log) => <span key={log.id} aria-hidden="true" title={formatDateTime(log.recordedAt, locale) + " · " + log.humidityPct + " %"} style={{ height: Math.max(4, Math.min(100, Number(log.humidityPct))) + "%" }} />)}
            </div>
            <details className="clutch-chart-data"><summary>{locale === "it" ? "Leggi i dati del grafico" : "Read chart data"}</summary>
              {humidityLogs.length ? <ol>{humidityLogs.map((log) => <li key={log.id}>{formatDateTime(log.recordedAt, locale)} · {log.humidityPct} %</li>)}</ol> : <p>{locale === "it" ? "Nessuna rilevazione di umidità." : "No humidity measurements."}</p>}
            </details>
          </div>
        </div>
      </Panel>
      <IncubationLogs locale={locale} logs={logs} onAdd={() => openLog()} onEdit={openLog} onDelete={deleteLog} />
      {logsResource.data?.pagination && <Pagination page={logsPage} totalPages={logsResource.data.pagination.totalPages} onChange={setLogsPage} label={t("page")} />}
    </div>

    <div id="clutch-panel-history" role="tabpanel" aria-labelledby="clutch-tab-history" tabIndex={0} hidden={section !== "history"}>
      {clutch.incubatorId && <Panel>
        <PanelHeader title={locale === "it" ? "Manutenzione incubatrice" : "Incubator maintenance"} action={<Button size="sm" onClick={openMaintenance}><Icon name="plus" />{locale === "it" ? "Registra intervento" : "Log maintenance"}</Button>} />
        <p className="muted-note">{clutch.incubator?.maintenanceIntervalDays ? (locale === "it" ? "Intervallo programmato: ogni " + clutch.incubator.maintenanceIntervalDays + " giorni." : "Scheduled interval: every " + clutch.incubator.maintenanceIntervalDays + " days.") : (locale === "it" ? "Nessun intervallo di manutenzione configurato." : "No maintenance interval configured.")}</p>
        {maintenanceResource.loading && !maintenanceResource.data ? <LoadingState /> : maintenanceResource.data?.maintenance.length ? <div className="record-list">{maintenanceResource.data.maintenance.map((item) => <div className="record-row" key={item.id}>
          <div><strong>{maintenanceLabels[item.eventType]?.[locale] ?? item.eventType}</strong><small>{formatDateTime(item.occurredAt, locale)}</small>{item.notes && <p>{item.notes}</p>}</div>
        </div>)}</div> : <EmptyState title={locale === "it" ? "Nessuna manutenzione registrata" : "No maintenance recorded"} description={locale === "it" ? "Registra pulizia, calibrazione, riparazione o ispezione dell'incubatrice." : "Record incubator cleaning, calibration, repair or inspection."} action={<Button size="sm" onClick={openMaintenance}><Icon name="plus" />{locale === "it" ? "Registra intervento" : "Log maintenance"}</Button>} />}
      </Panel>}
      {clutch.history?.length ? <Panel>
        <PanelHeader title={locale === "it" ? "Storico operazioni covata" : "Clutch activity history"} />
        <ol className="timeline clutch-history-timeline">{clutch.history.slice(0, 30).map((item) => <li className="timeline-item" key={item.id}>
          <span className="timeline-dot" /><div className="timeline-copy"><time dateTime={item.occurredAt}>{formatDateTime(item.occurredAt, locale)}</time><strong>{item.action}</strong>{item.notes && <p>{item.notes}</p>}</div>
        </li>)}</ol>
      </Panel> : <EmptyState title={locale === "it" ? "Nessuna operazione nello storico" : "No activity history"} />}
    </div>

    <div id="clutch-panel-offspring" role="tabpanel" aria-labelledby="clutch-tab-offspring" tabIndex={0} hidden={section !== "offspring"}>
      <Panel>
        <PanelHeader title={locale === "it" ? "Gruppi di nati collegati" : "Linked offspring groups"} />
        {linkedOffspringBatches.length ? <div className="offspring-batch-list clutch-linked-batches">
          {linkedOffspringBatches.map((batch) => <article className="offspring-batch-card" key={batch.id}>
            <div className="offspring-batch-heading"><div><span className="offspring-batch-eyebrow">{locale === "it" ? "Nascita registrata" : "Recorded birth"}</span><strong className="offspring-batch-count">{batch.count} {locale === "it" ? (batch.count === 1 ? "esemplare" : "esemplari") : "offspring"}</strong><span className="offspring-batch-date">{formatDate(batch.bornOn, locale)}</span></div><Badge tone="neutral">{batch._count?.originAnimals ?? batch.originAnimals?.length ?? 0} {locale === "it" ? "schede create" : "profiles created"}</Badge></div>
            {batch.notes && <p>{batch.notes}</p>}
            {batch.originAnimals?.length ? <div className="clutch-linked-animal-list">{batch.originAnimals.map((animal) => <button type="button" key={animal.id} onClick={() => navigate("/animals/" + encodeURIComponent(animal.id))}><span>{animal.name}</span><small>{[animal.identifier, animal.species].filter(Boolean).join(" · ")}</small></button>)}{(batch._count?.originAnimals ?? batch.originAnimals.length) > batch.originAnimals.length && <small className="muted-note">{locale === "it" ? "Altre " + ((batch._count?.originAnimals ?? batch.originAnimals.length) - batch.originAnimals.length) + " schede collegate non mostrate in questo riepilogo." : ((batch._count?.originAnimals ?? batch.originAnimals.length) - batch.originAnimals.length) + " more linked profiles are not shown in this summary."}</small>}</div> : <p className="muted-note">{locale === "it" ? "Nessuna scheda animale collegata al gruppo." : "No animal profiles linked to this group."}</p>}
          </article>)}
        </div> : <EmptyState title={locale === "it" ? "Nessun gruppo di nati collegato" : "No linked offspring groups"} description={locale === "it" ? "I gruppi creati dal ciclo riproduttivo e collegati a questa covata appariranno qui." : "Offspring groups created from the reproduction cycle and linked to this clutch will appear here."} action={<Button size="sm" variant="secondary" onClick={() => navigate("/reproduction-cycles/" + encodeURIComponent(getString(cycle, "id")))}>{locale === "it" ? "Apri ciclo riproduttivo" : "Open reproduction cycle"}</Button>} />}
      </Panel>
      {eggs.some((egg) => egg.offspringAnimal) && <Panel>
        <PanelHeader title={locale === "it" ? "Collegamenti diretti uovo → piccolo" : "Direct egg → hatchling links"} />
        <div className="clutch-linked-animal-list">{eggs.filter((egg) => egg.offspringAnimal).map((egg) => <button type="button" key={egg.id} onClick={() => navigate("/animals/" + encodeURIComponent(egg.offspringAnimal!.id))}><span>{egg.code || (locale === "it" ? "Uovo senza codice" : "Uncoded egg")} → {egg.offspringAnimal!.name}</span><small>{formatDate(egg.hatchedAt ?? egg.laidAt ?? clutch.laidOn, locale)}</small></button>)}</div>
      </Panel>}
    </div>

    {measuringEgg && <Modal className="clutch-editor-sheet" title={(locale === "it" ? "Misurazioni uovo · " : "Egg measurements · ") + (measuringEgg.code || "—")} onClose={() => { setMeasuringEgg(null); setConfirmMeasurementId(null); }}>
      <div className="form-stack">
        {eggMeasurements.length > 0 && <div className="record-list">{eggMeasurements.slice().reverse().map((measurement) => <div className="record-row" key={measurement.id}>
          <div><strong>{measurement.weightG} g</strong><small>{formatDateTime(measurement.measuredAt, locale)}</small>{measurement.notes && <p>{measurement.notes}</p>}</div>
          <div className="row-actions">{confirmMeasurementId === measurement.id
            ? <><span className="measurement-inline-confirm-label">{locale === "it" ? "Rimuovere solo questa misurazione?" : "Remove only this measurement?"}</span><Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setConfirmMeasurementId(null)}>{t("cancel")}</Button><Button type="button" size="sm" variant="danger" disabled={busy} onClick={() => void confirmDeleteEggMeasurement(measurement.id)}>{t("delete")}</Button></>
            : <><IconButton label={t("edit")} onClick={() => editEggMeasurement(measurement)}><Icon name="edit" size={15} /></IconButton><IconButton label={t("delete")} onClick={() => deleteEggMeasurement(measurement)}><Icon name="trash" size={15} /></IconButton></>}</div>
        </div>)}</div>}
        <form className="form-stack" onSubmit={saveEggMeasurement}>
          <Field label={locale === "it" ? "Data e ora" : "Date and time"}><Input required type="datetime-local" value={measurementForm.measuredAt} onChange={(e) => setMeasurementForm({ ...measurementForm, measuredAt: e.target.value })} /></Field>
          <Field label={locale === "it" ? "Peso (g)" : "Weight (g)"}><Input required type="number" min="0.01" step="0.01" value={measurementForm.weightG} onChange={(e) => setMeasurementForm({ ...measurementForm, weightG: e.target.value })} /></Field>
          <Field label={t("notes")}><Textarea rows={2} value={measurementForm.notes} onChange={(e) => setMeasurementForm({ ...measurementForm, notes: e.target.value })} /></Field>
          <div className="modal-actions"><Button variant="secondary" type="button" onClick={() => { setEditingMeasurement(null); setMeasurementForm({ measuredAt: localDateTimeValue(), weightG: "", notes: "" }); }}>{locale === "it" ? "Nuova misurazione" : "New measurement"}</Button><Button type="submit" disabled={busy || !measurementForm.weightG}>{editingMeasurement ? t("edit") : t("save")}</Button><Button variant="secondary" type="button" onClick={() => setMeasuringEgg(null)}>{t("close")}</Button></div>
        </form>
      </div>
    </Modal>}
    {mode === "eggs" && <Modal className="clutch-editor-sheet" title={t("addEggs")} onClose={() => setMode(null)}>
      <form className="form-stack" onSubmit={addEggs}>
        {error && <Alert tone="danger">{error}</Alert>}
        <p className="muted-note">{locale === "it" ? "Un codice per riga = un uovo. Le righe vuote vengono ignorate; i codici devono essere univoci e non superare le uova attese ancora da registrare." : "One code per line = one egg. Blank lines are ignored; codes must be unique and cannot exceed the remaining expected egg count."}</p>
        <Field label={locale === "it" ? "Codici uova" : "Egg codes"} hint={locale === "it" ? "Massimo 80 caratteri per codice." : "Maximum 80 characters per code."}>
          <Textarea required rows={7} value={eggLines} onChange={(e) => { setEggLines(e.target.value); setError(""); }} placeholder={"E-01\nE-02\nE-03"} />
        </Field>
        <div className="egg-line-preview"><strong>{eggCodes.length} {locale === "it" ? "uova da creare" : "eggs to create"}</strong><span>{locale === "it" ? "Ancora registrabili: " + remainingEggCount : "Remaining capacity: " + remainingEggCount}</span></div>
        {eggLinesError && <Alert tone="warning">{eggLinesError}</Alert>}
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={() => setMode(null)}>{t("cancel")}</Button><Button type="submit" disabled={busy || !canAddEggs}>{busy ? t("loading") : t("save")}</Button></div>
      </form>
    </Modal>}
    {mode === "log" && <Modal className="clutch-editor-sheet" title={editingLog ? t("edit") : t("addIncubationLog")} onClose={() => { setEditingLog(null); setMode(null); }}>
      <form className="form-stack" onSubmit={addLog}>
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label={t("recordedAt")}><Input type="datetime-local" required value={logForm.recordedAt} onChange={(e) => setLogForm({ ...logForm, recordedAt: e.target.value })} /></Field>
        <div className="form-grid">
          <Field label={t("temperature").replace(/°C|°F/, temperatureUnitLabel())} hint={locale === "it" ? "Facoltativa; il valore viene salvato in °C." : "Optional; the value is stored in °C."}><Input type="number" step="0.1" value={logForm.temperatureC} onChange={(e) => setLogForm({ ...logForm, temperatureC: e.target.value })} /></Field>
          <Field label={t("humidity")} hint={locale === "it" ? "Facoltativa, da 0 a 100%." : "Optional, from 0 to 100%."}><Input type="number" min="0" max="100" step="0.1" value={logForm.humidityPct} onChange={(e) => setLogForm({ ...logForm, humidityPct: e.target.value })} /></Field>
        </div>
        <Field label={t("eventType")}><Select value={logForm.eventType} onChange={(e) => setLogForm({ ...logForm, eventType: e.target.value })}>
          {!["measurement","turning","candling","opening","alarm","cleaning","adjustment","other"].includes(logForm.eventType) && <option value={logForm.eventType}>{logForm.eventType}</option>}
          <option value="measurement">{locale === "it" ? "Rilevazione" : "Measurement"}</option><option value="turning">{locale === "it" ? "Rotazione" : "Turning"}</option><option value="candling">{locale === "it" ? "Speratura" : "Candling"}</option><option value="opening">{locale === "it" ? "Apertura" : "Opening"}</option><option value="alarm">{locale === "it" ? "Allarme" : "Alarm"}</option><option value="cleaning">{locale === "it" ? "Pulizia" : "Cleaning"}</option><option value="adjustment">{locale === "it" ? "Regolazione" : "Adjustment"}</option><option value="other">{locale === "it" ? "Altro" : "Other"}</option>
        </Select></Field>
        <Field label={t("notes")}><Textarea rows={3} value={logForm.notes} onChange={(e) => setLogForm({ ...logForm, notes: e.target.value })} /></Field>
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={() => { setEditingLog(null); setMode(null); }}>{t("cancel")}</Button><Button type="submit" disabled={busy}>{t("save")}</Button></div>
      </form>
    </Modal>}
    {mode === "maintenance" && <Modal className="clutch-editor-sheet" title={locale === "it" ? "Registra manutenzione" : "Log maintenance"} onClose={() => setMode(null)}>
      <form className="form-stack" onSubmit={saveMaintenance}>
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label={t("recordedAt")}><Input required type="datetime-local" value={maintenanceForm.occurredAt} onChange={(e) => setMaintenanceForm({ ...maintenanceForm, occurredAt: e.target.value })} /></Field>
        <Field label={t("eventType")}><Select value={maintenanceForm.eventType} onChange={(e) => setMaintenanceForm({ ...maintenanceForm, eventType: e.target.value })}>
          <option value="cleaning">{locale === "it" ? "Pulizia" : "Cleaning"}</option><option value="calibration">{locale === "it" ? "Calibrazione" : "Calibration"}</option><option value="repair">{locale === "it" ? "Riparazione" : "Repair"}</option><option value="inspection">{locale === "it" ? "Ispezione" : "Inspection"}</option><option value="other">{locale === "it" ? "Altro" : "Other"}</option>
        </Select></Field>
        <Field label={t("notes")}><Textarea rows={3} maxLength={10000} value={maintenanceForm.notes} onChange={(e) => setMaintenanceForm({ ...maintenanceForm, notes: e.target.value })} /></Field>
        <div className="modal-actions"><Button type="button" variant="secondary" onClick={() => setMode(null)}>{t("cancel")}</Button><Button type="submit" disabled={busy}>{t("save")}</Button></div>
      </form>
    </Modal>}
    {editingEgg && <Modal className="clutch-editor-sheet" title={(locale === "it" ? "Modifica uovo · " : "Edit egg · ") + (editingEgg.code || "—")} onClose={() => setEditingEgg(null)}>
      <form className="form-stack" onSubmit={async (event) => {
        event.preventDefault();
        if (editingEggValidation) { setError(editingEggValidation); return; }
        setBusy(true); setError("");
        try {
          await api.patch("/eggs/" + getString(editingEgg, "id"), {
            code: getString(editingEgg, "code") || null,
            status: getString(editingEgg, "status"),
            laidAt: getString(editingEgg, "laidAt") || null,
            expectedHatchAt: getString(editingEgg, "expectedHatchAt").slice(0, 10) || null,
            hatchedAt: getString(editingEgg, "hatchedAt").slice(0, 10) || null,
            offspringAnimalId: getString(editingEgg, "offspringAnimalId") || null,
            notes: getString(editingEgg, "notes") || null,
            incubatorId: getString(editingEgg, "incubatorId") || null,
            incubatorPosition: getString(editingEgg, "incubatorPosition") || null
          });
          setEditingEgg(null); resource.reload(); eggsResource.reload(); show(t("saveSuccess"));
        } catch (reason) { setError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
        finally { setBusy(false); }
      }}>
        {editingEggValidation && <Alert tone="warning">{editingEggValidation}</Alert>}
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label={locale === "it" ? "Fotografia dell'uovo" : "Egg photo"}>
          {editingEgg.photoUrl && <img src={editingEgg.photoUrl} alt={locale === "it" ? "Fotografia dell'uovo" : "Egg photo"} style={{ width: "100%", maxHeight: 220, objectFit: "contain", borderRadius: 10 }} />}
          <Input type="file" accept="image/jpeg,image/png,image/webp" disabled={eggPhotoBusy} onChange={(e) => { const file = e.target.files?.[0]; if (file) void uploadEggPhoto(file); e.currentTarget.value = ""; }} />
          {editingEgg.photoUrl && <Button type="button" variant="secondary" size="sm" disabled={eggPhotoBusy} onClick={() => void deleteEggPhoto()}>{locale === "it" ? "Rimuovi foto" : "Remove photo"}</Button>}
          <small>{locale === "it" ? "JPEG, PNG o WebP; massimo 5 MB." : "JPEG, PNG or WebP; maximum 5 MB."}</small>
        </Field>
        <Field label={locale === "it" ? "Incubatrice" : "Incubator"}>
          <Select value={getString(editingEgg, "incubatorId")} onChange={(e) => setEditingEgg({ ...editingEgg, incubatorId: e.target.value || null, incubatorPosition: e.target.value && e.target.value === getString(editingEgg, "incubatorId") ? getString(editingEgg, "incubatorPosition") : null })}>
            <option value="">{locale === "it" ? "Non assegnata" : "Not assigned"}</option>
            {editingEgg.currentIncubator && !(incubatorsResource.data?.incubators ?? []).some((item) => item.id === editingEgg.currentIncubator?.id) && <option value={editingEgg.currentIncubator.id}>{editingEgg.currentIncubator.name}{locale === "it" ? " · archiviata (storica)" : " · archived (historical)"}</option>}
            {(incubatorsResource.data?.incubators ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}{item.identifier ? " · " + item.identifier : ""}</option>)}
          </Select>
        </Field>
        <Field label={locale === "it" ? "Posizione interna (ripiano / contenitore)" : "Internal position (shelf / container)"}>
          <Input value={getString(editingEgg, "incubatorPosition")} disabled={!getString(editingEgg, "incubatorId")} onChange={(e) => setEditingEgg({ ...editingEgg, incubatorPosition: e.target.value })} placeholder={locale === "it" ? "Es. Ripiano 2 · box B" : "e.g. Shelf 2 · box B"} />
        </Field>
        {transfersResource.data?.transfers?.length ? <details className="egg-transfer-history"><summary>{locale === "it" ? "Storico trasferimenti" : "Transfer history"}</summary><div className="record-list">{transfersResource.data.transfers.map((transfer) => <div className="record-row" key={transfer.id}><div><strong>{transfer.fromIncubator?.name || (locale === "it" ? "Non assegnata" : "Unassigned")} → {transfer.toIncubator?.name || (locale === "it" ? "Non assegnata" : "Unassigned")}</strong><small>{formatDateTime(transfer.transferredAt, locale)} · {transfer.fromPosition || "—"} → {transfer.toPosition || "—"}</small></div></div>)}</div></details> : null}
        <Field label={t("eggCode")}><Input maxLength={80} value={getString(editingEgg, "code")} onChange={(e) => setEditingEgg({ ...editingEgg, code: e.target.value })} /></Field>
        <Field label={t("eggStatus")}><Select value={getString(editingEgg, "status", "unknown")} onChange={(e) => {
          const status = e.target.value as EggDto["status"];
          setEditingEgg({ ...editingEgg, status, hatchedAt: status === "hatched" ? (getString(editingEgg, "hatchedAt").slice(0, 10) || null) : null });
          setError("");
        }}>
          <option value="unknown">{locale === "it" ? "Da valutare" : "Unassessed"}</option><option value="fertile">Fertile</option><option value="infertile">{locale === "it" ? "Non fertile" : "Infertile"}</option><option value="damaged">{locale === "it" ? "Danneggiato" : "Damaged"}</option><option value="collapsed">{locale === "it" ? "Collassato" : "Collapsed"}</option><option value="lost">{locale === "it" ? "Perso" : "Lost"}</option><option value="incubating">{locale === "it" ? "In incubazione" : "Incubating"}</option><option value="hatched">{locale === "it" ? "Schiuso" : "Hatched"}</option>
        </Select></Field>
        <Field label={locale === "it" ? "Data deposizione" : "Laying date"} hint={locale === "it" ? "La data di deposizione deve essere precedente o uguale alle date di schiusa." : "The laying date must be on or before any hatch dates."}><Input type="datetime-local" value={getString(editingEgg, "laidAt") ? localDateTimeValue(new Date(getString(editingEgg, "laidAt"))) : ""} onChange={(e) => setEditingEgg({ ...editingEgg, laidAt: e.target.value ? new Date(e.target.value).toISOString() : null })} /></Field>
        <Field label={locale === "it" ? "Schiusa prevista" : "Expected hatch"}><Input type="date" value={getString(editingEgg, "expectedHatchAt").slice(0, 10)} onChange={(e) => setEditingEgg({ ...editingEgg, expectedHatchAt: e.target.value || null })} /></Field>
        <Field label={locale === "it" ? "Data di schiusa" : "Hatch date"}><Input type="date" value={getString(editingEgg, "hatchedAt").slice(0, 10)} disabled={getString(editingEgg, "status") !== "hatched"} onChange={(e) => setEditingEgg({ ...editingEgg, hatchedAt: e.target.value || null })} /></Field>
        <RemoteSelect label={locale === "it" ? "Piccolo collegato" : "Linked hatchling"} value={getString(editingEgg, "offspringAnimalId")} onChange={(value) => setEditingEgg({
          ...editingEgg,
          offspringAnimalId: value || null,
          status: value ? "hatched" : editingEgg.status,
          hatchedAt: editingEgg.hatchedAt,
        })} endpoint="/animals" responseKey="animals" secondaryKey="species" filters={{ status: "all", sort: "name" }} detailEndpoint={(animalId) => "/animals/" + encodeURIComponent(animalId)} detailKey="animal" locale={locale} />
        <Field label={t("notes")}><Textarea value={getString(editingEgg, "notes")} onChange={(e) => setEditingEgg({ ...editingEgg, notes: e.target.value })} /></Field>
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={() => setEditingEgg(null)}>{t("cancel")}</Button><Button type="submit" disabled={busy || Boolean(editingEggValidation)}>{t("save")}</Button></div>
      </form>
    </Modal>}
    {confirmTarget && <Modal className="clutch-confirm-modal" title={confirmTarget.title} onClose={() => setConfirmTarget(null)}>
      <Alert tone="warning">{confirmTarget.description}</Alert>
      <div className="modal-actions"><Button type="button" variant="secondary" onClick={() => setConfirmTarget(null)}>{t("cancel")}</Button><Button type="button" variant="danger" onClick={() => { const target = confirmTarget; setConfirmTarget(null); void target.onConfirm(); }}>{t("delete")}</Button></div>
    </Modal>}
    {toast}
  </div>;
}