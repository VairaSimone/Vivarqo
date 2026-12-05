import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { api, ApiError } from "../lib/api";
import type { Locale } from "../lib/domain";
import { Alert, Badge, Button, Field, Input, PanelHeader, Select, Textarea } from "../components/ui";

type Tank = { id: string; name: string; volumeLiters: string | number };
type RecordRow = Record<string, unknown> & { id: string };
type Data = {
  feedingRecords: RecordRow[];
  fryBatches: RecordRow[];
  waterChanges: RecordRow[];
  filterMaintenances: RecordRow[];
  productDosages: RecordRow[];
  populations: RecordRow[];
  movements: RecordRow[];
  quarantines: RecordRow[];
  treatments: RecordRow[];
  reproductions: RecordRow[];
  compatibilityRules: RecordRow[];
};

const nowLocal = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
const iso = (value: string) => new Date(value).toISOString();
const dateLabel = (value: unknown, it: boolean) => {
  if (typeof value !== "string" || !value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString(it ? "it-IT" : "en-GB");
};
const rowText = (row: RecordRow, key: string, fallback = "—") => {
  const value = row[key];
  return value === null || value === undefined || value === "" ? fallback : String(value);
};

export function AquariumManagementPanel({
  aquarium,
  aquariums,
  locale,
  section,
}: {
  aquarium: Tank;
  aquariums: Tank[];
  locale: Locale;
  section: "water" | "population" | "feeding" | "maintenance" | "health" | "breeding" | "fry" | "history";
}) {
  const it = locale === "it";
  const [data, setData] = useState<Data>({
    feedingRecords: [], fryBatches: [],
    waterChanges: [], filterMaintenances: [], productDosages: [], populations: [],
    movements: [], quarantines: [], treatments: [], reproductions: [], compatibilityRules: [],
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [releaseDestinationId, setReleaseDestinationId] = useState("");
  const [populationConversion, setPopulationConversion] = useState<{ populationId: string; count: string; namePrefix: string } | null>(null);
  const [water, setWater] = useState({ occurredAt: nowLocal(), volumeLiters: "", percentage: "25", waterSource: "", conditioner: "" });
  const [filter, setFilter] = useState({ occurredAt: nowLocal(), filterName: "", action: "cleaning", material: "", materialChanged: false, nextDueAt: "" });
  const [dose, setDose] = useState({ occurredAt: nowLocal(), productName: "", productType: "fertilizer", doseAmount: "", doseUnit: "ml", targetVolumeL: String(aquarium.volumeLiters) });
  const [population, setPopulation] = useState({ movementType: "introduction", speciesKey: "", commonName: "", scientificName: "", quantity: "1", occurredAt: nowLocal(), toAquariumId: "", reason: "", notes: "" });
  const [quarantine, setQuarantine] = useState({ speciesKey: "", commonName: "", quantity: "1", startedAt: nowLocal(), source: "", observations: "" });
  const [treatment, setTreatment] = useState({ startedAt: nowLocal(), treatmentType: "medication", productName: "", activeIngredient: "", doseAmount: "", doseUnit: "ml", targetSpecies: "", instructions: "" });
  const [reproduction, setReproduction] = useState({ speciesKey: "", commonName: "", startedAt: nowLocal(), spawnedAt: "", hatchedAt: "", eggsCount: "", hatchedCount: "", survivingCount: "", notes: "" });
  const [compatibility, setCompatibility] = useState({ speciesAKey: "", speciesBKey: "", compatibility: "caution", notes: "" });
  const [feeding, setFeeding] = useState({ populationId: "", performedAt: nowLocal(), feedType: "Artemia", quantity: "", unit: "g", notes: "" });
  const [fryBatchDraft, setFryBatchDraft] = useState({ reproductionId: "", initialCount: "", name: "" });
  const [fryObservationDraft, setFryObservationDraft] = useState({ batchId: "", recordedAt: nowLocal(), averageLengthMm: "", averageWeightG: "", notes: "" });
  const [fryLossDraft, setFryLossDraft] = useState({ batchId: "", lostAt: nowLocal(), count: "1", reason: "", notes: "" });
  const [fryConversionDraft, setFryConversionDraft] = useState({ batchId: "", count: "1", namePrefix: "" });
  const [calculatedLiters, setCalculatedLiters] = useState<number | null>(null);

  const destinations = useMemo(() => aquariums.filter((item) => item.id !== aquarium.id), [aquariums, aquarium.id]);
  const path = "/aquariums/" + encodeURIComponent(aquarium.id);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [management, feedingResult, fryResult] = await Promise.all([
        api.get<Omit<Data, "feedingRecords" | "fryBatches">>(path + "/management"),
        api.get<{ records: RecordRow[] }>(path + "/feeding-records"),
        api.get<{ batches: RecordRow[] }>(path + "/fry-batches"),
      ]);
      setData({ ...management, feedingRecords: feedingResult.records, fryBatches: fryResult.batches });
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Impossibile caricare la gestione acquario." : "Could not load aquarium management."));
    } finally {
      setLoading(false);
    }
  }, [path, it]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!destinations.some((item) => item.id === releaseDestinationId)) setReleaseDestinationId(destinations[0]?.id ?? "");
  }, [destinations, releaseDestinationId]);

  useEffect(() => {
    const percentage = Number(water.percentage);
    if (!Number.isFinite(percentage) || percentage <= 0 || percentage > 100) {
      setCalculatedLiters(null);
      return;
    }
    let active = true;
    api.get<{ waterToChangeLiters: number }>(path + "/water-change-calculator?percentage=" + percentage)
      .then((result) => { if (active) setCalculatedLiters(result.waterToChangeLiters); })
      .catch(() => { if (active) setCalculatedLiters(null); });
    return () => { active = false; };
  }, [path, water.percentage]);

  async function submit(event: FormEvent<HTMLFormElement>, action: () => Promise<void>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await action();
      await load();
      setNotice(it ? "Registrazione salvata." : "Record saved.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Salvataggio non riuscito." : "Could not save record."));
    } finally {
      setSaving(false);
    }
  }

  const field = (label: string, value: string, onChange: (value: string) => void, type = "text", required = false, extra: Record<string, string> = {}) =>
    <Field label={label} required={required}>
      <Input type={type} required={required} value={value} onChange={(event) => onChange(event.target.value)} {...extra} />
    </Field>;

  const select = (label: string, value: string, onChange: (value: string) => void, options: Array<[string, string]>) =>
    <Field label={label}>
      <Select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([optionValue, labelText]) => <option key={optionValue} value={optionValue}>{labelText}</option>)}
      </Select>
    </Field>;

  const textarea = (label: string, value: string, onChange: (value: string) => void) =>
    <Field label={label}><Textarea rows={2} value={value} onChange={(event) => onChange(event.target.value)} /></Field>;

  const quarantineStatusLabel = (value: unknown) => {
    const labels: Record<string, string> = {
      quarantine: it ? "In quarantena" : "In quarantine",
      released: it ? "Rilasciata" : "Released",
      isolated: it ? "Isolata" : "Isolated",
      lost: it ? "Persa" : "Lost",
    };
    return labels[String(value)] ?? String(value);
  };

  const treatmentTypeLabel = (value: unknown) => {
    const labels: Record<string, string> = {
      medication: it ? "Medicinale" : "Medication",
      antiparasitic: it ? "Antiparassitario" : "Antiparasitic",
      other: it ? "Altro" : "Other",
    };
    return labels[String(value)] ?? String(value);
  };

  const productTypeLabel = (value: unknown) => {
    const labels: Record<string, string> = {
      fertilizer: it ? "Fertilizzante" : "Fertilizer",
      conditioner: it ? "Biocondizionatore" : "Conditioner",
      mineral: it ? "Minerali" : "Minerals",
      bacteria: it ? "Batteri" : "Bacteria",
      other: it ? "Altro" : "Other",
    };
    return labels[String(value)] ?? String(value);
  };

  const filterActionLabel = (value: unknown) => {
    const labels: Record<string, string> = {
      cleaning: it ? "Pulizia" : "Cleaning",
      replacement: it ? "Sostituzione" : "Replacement",
      inspection: it ? "Ispezione" : "Inspection",
      other: it ? "Altro" : "Other",
    };
    return labels[String(value)] ?? String(value);
  };

  const compatibilityLabel = (value: unknown) => {
    const labels: Record<string, string> = {
      compatible: it ? "Compatibili" : "Compatible",
      caution: it ? "Valutare con cautela" : "Use caution",
      incompatible: it ? "Incompatibili" : "Incompatible",
    };
    return labels[String(value)] ?? String(value);
  };

  const movementLabel = (value: unknown) => {
    const labels: Record<string, string> = {
      introduction: it ? "Ingresso" : "Introduction",
      removal: it ? "Uscita" : "Removal",
      mortality: it ? "Mortalità" : "Mortality",
      transfer: it ? "Trasferimento" : "Transfer",
    };
    return labels[String(value)] ?? String(value);
  };

  const pageTitle = section === "water" ? (it ? "Cambi d'acqua" : "Water changes")
    : section === "feeding" ? (it ? "Alimentazione" : "Feeding")
    : section === "fry" ? (it ? "Avannotti" : "Fry management")
    : section === "population" ? (it ? "Popolazione" : "Population")
    : section === "maintenance" ? (it ? "Manutenzione" : "Maintenance")
    : section === "health" ? (it ? "Quarantena e trattamenti" : "Quarantine and treatments")
    : section === "breeding" ? (it ? "Riproduzione" : "Breeding")
    : (it ? "Storico acquario" : "Aquarium history");

  async function convertPopulation(populationId: string) {
    if (!populationConversion) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const result = await api.post<{ convertedCount: number }>(path + "/populations/" + encodeURIComponent(populationId) + "/convert", {
        count: Number(populationConversion.count), namePrefix: populationConversion.namePrefix.trim() || null,
      });
      setPopulationConversion(null);
      await load();
      setNotice(it ? result.convertedCount + " schede individuali create e collegate alla popolazione." : result.convertedCount + " individual profiles created and linked to this population.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Conversione non riuscita." : "Could not convert the population."));
    } finally { setSaving(false); }
  }

  async function deleteFeedingRecord(recordId: string) {
    setSaving(true); setError(""); setNotice("");
    try {
      await api.delete(path + "/feeding-records/" + encodeURIComponent(recordId));
      await load();
      setNotice(it ? "Alimentazione eliminata." : "Feeding record deleted.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Eliminazione non riuscita." : "Could not delete record."));
    } finally { setSaving(false); }
  }

  async function updateFryStage(batchId: string, stage: string) {
    setSaving(true); setError(""); setNotice("");
    try {
      await api.patch(path + "/fry-batches/" + encodeURIComponent(batchId), { stage });
      await load();
      setNotice(it ? "Fase di crescita aggiornata." : "Growth stage updated.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Aggiornamento non riuscito." : "Could not update batch."));
    } finally { setSaving(false); }
  }

  async function finishQuarantine(row: RecordRow) {
    setSaving(true); setError(""); setNotice("");
    try {
      await api.patch("/quarantines/" + encodeURIComponent(row.id), {
        status: "released", endedAt: new Date().toISOString(), destinationAquariumId: releaseDestinationId,
      });
      await load();
      setNotice(it ? "Quarantena conclusa e popolazione trasferita nell'acquario di destinazione." : "Quarantine ended and population transferred to the destination aquarium.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Aggiornamento non riuscito." : "Could not update quarantine."));
    } finally {
      setSaving(false);
    }
  }

  async function finishTreatment(row: RecordRow) {
    setSaving(true); setError(""); setNotice("");
    try {
      await api.patch("/aquarium-treatments/" + encodeURIComponent(row.id), { endedAt: new Date().toISOString() });
      await load();
      setNotice(it ? "Trattamento concluso." : "Treatment completed.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Aggiornamento non riuscito." : "Could not update treatment."));
    } finally {
      setSaving(false);
    }
  }

  const availableFryReproductions = data.reproductions.filter((reproduction) => {
    const alreadyTracked = data.fryBatches.some((batch) => batch.reproductionId === reproduction.id);
    return !alreadyTracked && Number(reproduction.hatchedCount) > 0 &&
      Number(reproduction.survivingCount ?? reproduction.hatchedCount) > 0;
  });

  function records(rows: RecordRow[], render: (row: RecordRow) => ReactNode, empty: string) {
    return rows.length
      ? <div className="ecosys-history aquarium-operation-history">{rows.map((row) => <article className="ecosys-reading aquarium-operation-record" key={row.id}>{render(row)}</article>)}</div>
      : <p className="ecosys-empty">{empty}</p>;
  }

  return <section className="panel ecosys-details aquarium-management-section">
    <PanelHeader title={pageTitle} description={aquarium.name + " · " + aquarium.volumeLiters + " L"} />
    {error && <Alert tone="danger">{error}</Alert>}
    {notice && <Alert tone="success">{notice}</Alert>}
    {loading ? <p>{it ? "Caricamento…" : "Loading…"}</p> : <>
      {section === "feeding" && <>
        <p className="muted-note">{it
          ? "Registra ogni pasto per l'intero acquario oppure per una singola popolazione, senza dover creare una scheda per ogni pesce."
          : "Log each feeding for the whole aquarium or a selected population without creating an individual record for every fish."}</p>
        <details className="aquarium-form-disclosure" open={data.feedingRecords.length === 0}>
          <summary>{it ? "Registra alimentazione" : "Record feeding"}</summary>
          <form className="form-grid" onSubmit={(event) => void submit(event, async () => {
            await api.post(path + "/feeding-records", {
              populationId: feeding.populationId || null,
              performedAt: iso(feeding.performedAt),
              feedType: feeding.feedType,
              quantity: Number(feeding.quantity),
              unit: feeding.unit,
              notes: feeding.notes || null,
            });
            setFeeding({ populationId: "", performedAt: nowLocal(), feedType: "Artemia", quantity: "", unit: "g", notes: "" });
          })}>
            {field(it ? "Data e ora" : "Date and time", feeding.performedAt, (value) => setFeeding((current) => ({ ...current, performedAt: value })), "datetime-local", true)}
            {select(it ? "Destinatari" : "Target", feeding.populationId, (value) => setFeeding((current) => ({ ...current, populationId: value })), [
              ["", it ? "Intero acquario" : "Whole aquarium"],
              ...data.populations.map((row) => [String(row.id), String(row.commonName || row.speciesKey)] as [string, string]),
            ])}
            {field(it ? "Alimento" : "Feed type", feeding.feedType, (value) => setFeeding((current) => ({ ...current, feedType: value })), "text", true)}
            {field(it ? "Quantità" : "Quantity", feeding.quantity, (value) => setFeeding((current) => ({ ...current, quantity: value })), "number", true, { min: "0.001", step: "any" })}
            {select(it ? "Unità" : "Unit", feeding.unit, (value) => setFeeding((current) => ({ ...current, unit: value })), [
              ["g", "g"], ["kg", "kg"], ["ml", "ml"], ["l", "l"], ["portion", it ? "Porzioni" : "Portions"], ["pieces", it ? "Pezzi" : "Pieces"],
            ])}
            {textarea(it ? "Note" : "Notes", feeding.notes, (value) => setFeeding((current) => ({ ...current, notes: value })))}
            <div className="field-span-full"><Button type="submit" disabled={saving || !feeding.feedType.trim() || !feeding.quantity || Number(feeding.quantity) <= 0}>{it ? "Registra pasto" : "Save feeding"}</Button></div>
          </form>
        </details>
        {records(data.feedingRecords, (row) => <>
          <div className="aquarium-record-heading">
            <strong>{rowText(row, "feedType")} · {rowText(row, "quantity")} {rowText(row, "unit")}</strong>
            <Badge tone="neutral">{row.population && typeof row.population === "object" ? rowText(row.population as RecordRow, "commonName", rowText(row.population as RecordRow, "speciesKey")) : (it ? "Intero acquario" : "Whole aquarium")}</Badge>
          </div>
          <span>{dateLabel(row.performedAt, it)}</span>
          {row.notes != null && <small>{String(row.notes)}</small>}
          <div className="inline-actions"><Button size="sm" variant="secondary" disabled={saving} onClick={() => void deleteFeedingRecord(row.id)}>{it ? "Elimina" : "Delete"}</Button></div>
        </>, it ? "Nessuna alimentazione registrata." : "No feeding records yet.")}
      </>}

      {section === "fry" && <>
        <p className="muted-note">{it
          ? "Ogni lotto resta collegato alla riproduzione da cui proviene. Registra la crescita media, le perdite e promuovi gli esemplari che vuoi gestire singolarmente."
          : "Each batch stays linked to its source reproduction. Record average growth, losses and promote selected fish to individual records."}</p>
        {availableFryReproductions.length > 0 && <details className="aquarium-form-disclosure">
          <summary>{it ? "Avvia un lotto da una riproduzione già registrata" : "Start a batch from an existing reproduction"}</summary>
          <form className="form-grid" onSubmit={(event) => void submit(event, async () => {
            await api.post(path + "/fry-batches", {
              reproductionId: fryBatchDraft.reproductionId,
              initialCount: fryBatchDraft.initialCount ? Number(fryBatchDraft.initialCount) : undefined,
              name: fryBatchDraft.name || null,
            });
            setFryBatchDraft({ reproductionId: "", initialCount: "", name: "" });
          })}>
            {select(it ? "Riproduzione" : "Reproduction", fryBatchDraft.reproductionId, (value) => setFryBatchDraft((current) => ({ ...current, reproductionId: value })), [
              ["", it ? "Seleziona una riproduzione" : "Select a reproduction"],
              ...availableFryReproductions.map((row) => [String(row.id), String(row.commonName || row.speciesKey) + " · " + dateLabel(row.hatchedAt, it)] as [string, string]),
            ])}
            {field(it ? "Nome lotto (facoltativo)" : "Batch name (optional)", fryBatchDraft.name, (value) => setFryBatchDraft((current) => ({ ...current, name: value })))}
            {field(it ? "Numero iniziale (vuoto = sopravvissuti registrati)" : "Initial count (blank = recorded survivors)", fryBatchDraft.initialCount, (value) => setFryBatchDraft((current) => ({ ...current, initialCount: value })), "number", false, { min: "1", step: "1" })}
            <div className="field-span-full"><Button type="submit" disabled={saving || !fryBatchDraft.reproductionId}>{it ? "Crea lotto" : "Create batch"}</Button></div>
          </form>
        </details>}

        {data.fryBatches.length > 0 ? <div className="aquarium-population-grid">
          {data.fryBatches.map((row) => {
            const observations = Array.isArray(row.observations) ? row.observations as RecordRow[] : [];
            const losses = Array.isArray(row.losses) ? row.losses as RecordRow[] : [];
            const individuals = Array.isArray(row.individuals) ? row.individuals as RecordRow[] : [];
            const remaining = Number(row.currentCount);
            const stage = rowText(row, "stage");
            const stageLabels: Record<string, string> = {
              larvae: it ? "Larve" : "Larvae",
              free_swimming: it ? "Nuoto libero" : "Free swimming",
              juvenile: it ? "Giovanili" : "Juveniles",
              grow_out: it ? "Accrescimento" : "Grow-out",
              completed: it ? "Completato" : "Completed",
            };
            const reproduction = row.reproduction && typeof row.reproduction === "object" ? row.reproduction as RecordRow : null;
            return <article className="aquarium-population-card" key={row.id}>
              <div className="aquarium-record-heading">
                <strong>{rowText(row, "name", rowText(row, "commonName", rowText(row, "speciesKey")))}</strong>
                <Badge tone={stage === "completed" ? "success" : "info"}>{stageLabels[stage] ?? stage}</Badge>
              </div>
              <span>{it ? "Schiusa" : "Hatched"}: {dateLabel(row.hatchedAt, it)} · {it ? "Deposizione" : "Spawning"}: {dateLabel(reproduction?.spawnedAt, it)}</span>
              <strong>{remaining} / {rowText(row, "initialCount")} {it ? "avannotti presenti" : "fry remaining"}</strong>
              <small>{it ? "Perdite" : "Losses"}: {rowText(row, "lostCount", "0")} · {it ? "Convertiti in schede" : "Converted to profiles"}: {rowText(row, "convertedCount", "0")}</small>
              <Field label={it ? "Fase di crescita" : "Growth stage"}>
                <Select value={stage} onChange={(event) => void updateFryStage(row.id, event.target.value)}>
                  <option value="larvae">{it ? "Larve" : "Larvae"}</option>
                  <option value="free_swimming">{it ? "Nuoto libero" : "Free swimming"}</option>
                  <option value="juvenile">{it ? "Giovanili" : "Juveniles"}</option>
                  <option value="grow_out">{it ? "Accrescimento" : "Grow-out"}</option>
                  <option value="completed" disabled={remaining > 0}>{it ? "Completato" : "Completed"}</option>
                </Select>
              </Field>
              {observations.length > 0 && <div className="aquarium-operation-block">
                <h3>{it ? "Crescita registrata" : "Growth history"}</h3>
                {observations.map((observation) => <div className="aquarium-record-heading" key={observation.id}>
                  <span>{dateLabel(observation.recordedAt, it)} · {observation.averageLengthMm == null ? "—" : String(observation.averageLengthMm) + " mm"} · {observation.averageWeightG == null ? "—" : String(observation.averageWeightG) + " g"}</span>
                </div>)}
              </div>}
              {losses.length > 0 && <small>{it ? "Ultime perdite registrate" : "Recent recorded losses"}: {losses.map((loss) => String(loss.count) + " × " + dateLabel(loss.lostAt, it)).join(" · ")}</small>}
              {individuals.length > 0 && <div className="aquarium-operation-block">
                <h3>{it ? "Esemplari individualizzati" : "Individual fish"}</h3>
                {individuals.map((link) => {
                  const animal = link.animal && typeof link.animal === "object" ? link.animal as RecordRow : null;
                  return <div key={link.id}><span>{animal ? rowText(animal, "name") + " · " + rowText(animal, "species") : link.id}</span></div>;
                })}
              </div>}
            </article>;
          })}
        </div> : <p className="ecosys-empty">{it ? "Non ci sono ancora lotti di avannotti. Registra una riproduzione con data di schiusa e numero di sopravvissuti: il lotto verrà creato automaticamente." : "No fry batches yet. Record a reproduction with a hatch date and survivor count to create a batch automatically."}</p>}

        {data.fryBatches.length > 0 && <>
          <div className="aquarium-operation-block">
            <h3>{it ? "Registra crescita" : "Record growth"}</h3>
            <form className="form-grid" onSubmit={(event) => void submit(event, async () => {
              await api.post(path + "/fry-batches/" + encodeURIComponent(fryObservationDraft.batchId) + "/observations", {
                recordedAt: iso(fryObservationDraft.recordedAt),
                averageLengthMm: fryObservationDraft.averageLengthMm ? Number(fryObservationDraft.averageLengthMm) : null,
                averageWeightG: fryObservationDraft.averageWeightG ? Number(fryObservationDraft.averageWeightG) : null,
                notes: fryObservationDraft.notes || null,
              });
              setFryObservationDraft({ batchId: "", recordedAt: nowLocal(), averageLengthMm: "", averageWeightG: "", notes: "" });
            })}>
              {select(it ? "Lotto" : "Batch", fryObservationDraft.batchId, (value) => setFryObservationDraft((current) => ({ ...current, batchId: value })), [
                ["", it ? "Seleziona lotto" : "Select batch"],
                ...data.fryBatches.filter((row) => Number(row.currentCount) > 0).map((row) => [String(row.id), rowText(row, "name", rowText(row, "commonName", rowText(row, "speciesKey")))] as [string, string]),
              ])}
              {field(it ? "Data e ora" : "Date and time", fryObservationDraft.recordedAt, (value) => setFryObservationDraft((current) => ({ ...current, recordedAt: value })), "datetime-local", true)}
              {field(it ? "Lunghezza media (mm)" : "Average length (mm)", fryObservationDraft.averageLengthMm, (value) => setFryObservationDraft((current) => ({ ...current, averageLengthMm: value })), "number", false, { min: "0.01", step: "any" })}
              {field(it ? "Peso medio (g)" : "Average weight (g)", fryObservationDraft.averageWeightG, (value) => setFryObservationDraft((current) => ({ ...current, averageWeightG: value })), "number", false, { min: "0.001", step: "any" })}
              {textarea(it ? "Note" : "Notes", fryObservationDraft.notes, (value) => setFryObservationDraft((current) => ({ ...current, notes: value })))}
              <div className="field-span-full"><Button type="submit" disabled={saving || !fryObservationDraft.batchId || (!fryObservationDraft.averageLengthMm && !fryObservationDraft.averageWeightG)}>{it ? "Salva misurazione" : "Save measurement"}</Button></div>
            </form>
          </div>
          <div className="aquarium-operation-block">
            <h3>{it ? "Registra perdite" : "Record losses"}</h3>
            <form className="form-grid" onSubmit={(event) => void submit(event, async () => {
              await api.post(path + "/fry-batches/" + encodeURIComponent(fryLossDraft.batchId) + "/losses", {
                lostAt: iso(fryLossDraft.lostAt), count: Number(fryLossDraft.count),
                reason: fryLossDraft.reason || null, notes: fryLossDraft.notes || null,
              });
              setFryLossDraft({ batchId: "", lostAt: nowLocal(), count: "1", reason: "", notes: "" });
            })}>
              {select(it ? "Lotto" : "Batch", fryLossDraft.batchId, (value) => setFryLossDraft((current) => ({ ...current, batchId: value })), [
                ["", it ? "Seleziona lotto" : "Select batch"],
                ...data.fryBatches.filter((row) => Number(row.currentCount) > 0).map((row) => [String(row.id), rowText(row, "name", rowText(row, "commonName", rowText(row, "speciesKey")))] as [string, string]),
              ])}
              {field(it ? "Data e ora" : "Date and time", fryLossDraft.lostAt, (value) => setFryLossDraft((current) => ({ ...current, lostAt: value })), "datetime-local", true)}
              {field(it ? "Numero perdite" : "Number lost", fryLossDraft.count, (value) => setFryLossDraft((current) => ({ ...current, count: value })), "number", true, { min: "1", step: "1" })}
              {field(it ? "Motivo" : "Reason", fryLossDraft.reason, (value) => setFryLossDraft((current) => ({ ...current, reason: value })))}
              {textarea(it ? "Note" : "Notes", fryLossDraft.notes, (value) => setFryLossDraft((current) => ({ ...current, notes: value })))}
              <div className="field-span-full"><Button type="submit" disabled={saving || !fryLossDraft.batchId || Number(fryLossDraft.count) < 1}>{it ? "Registra perdite" : "Save losses"}</Button></div>
            </form>
          </div>
          <div className="aquarium-operation-block">
            <h3>{it ? "Crea schede individuali" : "Create individual profiles"}</h3>
            <form className="form-grid" onSubmit={(event) => void submit(event, async () => {
              const result = await api.post<{ convertedCount: number }>(path + "/fry-batches/" + encodeURIComponent(fryConversionDraft.batchId) + "/convert", {
                count: Number(fryConversionDraft.count), namePrefix: fryConversionDraft.namePrefix || null,
              });
              setNotice(it ? result.convertedCount + " schede individuali create." : result.convertedCount + " individual profiles created.");
              setFryConversionDraft({ batchId: "", count: "1", namePrefix: "" });
            })}>
              {select(it ? "Lotto" : "Batch", fryConversionDraft.batchId, (value) => setFryConversionDraft((current) => ({ ...current, batchId: value })), [
                ["", it ? "Seleziona lotto" : "Select batch"],
                ...data.fryBatches.filter((row) => Number(row.currentCount) > 0).map((row) => [String(row.id), rowText(row, "name", rowText(row, "commonName", rowText(row, "speciesKey")))] as [string, string]),
              ])}
              {field(it ? "Numero da individualizzare" : "Number to convert", fryConversionDraft.count, (value) => setFryConversionDraft((current) => ({ ...current, count: value })), "number", true, { min: "1", step: "1" })}
              {field(it ? "Prefisso nome" : "Name prefix", fryConversionDraft.namePrefix, (value) => setFryConversionDraft((current) => ({ ...current, namePrefix: value })))}
              <div className="field-span-full"><Button type="submit" disabled={saving || !fryConversionDraft.batchId || Number(fryConversionDraft.count) < 1}>{it ? "Crea schede e aggiorna lotto" : "Create profiles and update batch"}</Button></div>
            </form>
          </div>
        </>}
      </>}

      {section === "water" && <>
        <p className="muted-note">{it ? "Registro degli interventi sull'acqua, distinto dalle misurazioni dei parametri." : "Log of water interventions, separate from parameter readings."}</p>
        <details className="aquarium-form-disclosure">
          <summary>{it ? "Registra un cambio d'acqua" : "Record a water change"}</summary>
          <form className="form-grid" onSubmit={(event) => void submit(event, async () => {
            await api.post(path + "/water-changes", {
              occurredAt: iso(water.occurredAt),
              volumeLiters: Number(water.volumeLiters || calculatedLiters),
              percentage: water.percentage ? Number(water.percentage) : null,
              waterSource: water.waterSource || null,
              conditioner: water.conditioner || null,
            });
            setWater({ occurredAt: nowLocal(), volumeLiters: "", percentage: "25", waterSource: "", conditioner: "" });
          })}>
            {field(it ? "Data e ora" : "Date and time", water.occurredAt, (value) => setWater((current) => ({ ...current, occurredAt: value })), "datetime-local", true)}
            {field(it ? "Percentuale cambio (%)" : "Change percentage (%)", water.percentage, (value) => setWater((current) => ({ ...current, percentage: value })), "number", true, { min: "0.1", max: "100", step: "0.1" })}
            <div className="field aquarium-calculated-volume"><span className="field-label">{it ? "Volume calcolato" : "Calculated volume"}</span><strong>{calculatedLiters === null ? "—" : calculatedLiters.toLocaleString(it ? "it-IT" : "en-GB", { maximumFractionDigits: 2 }) + " L"}</strong></div>
            {field(it ? "Litri effettivi" : "Actual litres", water.volumeLiters, (value) => setWater((current) => ({ ...current, volumeLiters: value })), "number", false, { min: "0.01", step: "0.01" })}
            {field(it ? "Fonte acqua" : "Water source", water.waterSource, (value) => setWater((current) => ({ ...current, waterSource: value })))}
            {field(it ? "Biocondizionatore" : "Water conditioner", water.conditioner, (value) => setWater((current) => ({ ...current, conditioner: value })))}
            <div className="field-span-full"><Button type="submit" disabled={saving || (!water.volumeLiters && calculatedLiters === null)}>{it ? "Registra cambio" : "Save water change"}</Button></div>
          </form>
        </details>
        {records(data.waterChanges, (row) => <>
          <strong>{rowText(row, "volumeLiters")} L · {rowText(row, "percentage", "—")}%</strong>
          <span>{dateLabel(row.occurredAt, it)} · {rowText(row, "waterSource", it ? "Fonte non indicata" : "Source not specified")}</span>
          {row.conditioner != null && <small>{it ? "Biocondizionatore" : "Conditioner"}: {String(row.conditioner)}</small>}
        </>, it ? "Nessun cambio d'acqua registrato." : "No water changes recorded.")}
      </>}

      {section === "population" && <>
        <p className="muted-note">{it ? "Quantità aggregate per specie e schede individuali collegate." : "Aggregated counts by species and linked individual animal profiles."}</p>
        {data.populations.length === 0 ? <p className="ecosys-empty">{it ? "Nessuna specie registrata. Registra un ingresso per iniziare." : "No species recorded. Log an introduction to start."}</p> :
          <div className="aquarium-population-grid">{data.populations.map((row) => {
            const rowId = String(row.id);
            const remaining = Number(row.quantity);
            const converted = Number((row._count as { individuals?: number } | undefined)?.individuals ?? 0);
            const open = populationConversion?.populationId === rowId;
            return <article className="aquarium-population-card" key={rowId}>
              <div><strong>{String(row.commonName || row.speciesKey)}</strong><Badge tone="neutral">{remaining} {it ? "esemplari" : "individuals"}</Badge></div>
              <span>{String(row.scientificName || row.speciesKey)}</span>
              <small>{converted} {it ? "schede individuali collegate" : "linked individual profiles"}</small>
              {remaining > 0 && <Button size="sm" variant="secondary" disabled={saving} onClick={() => setPopulationConversion(open ? null : {
                populationId: rowId, count: "1", namePrefix: String(row.commonName || row.speciesKey),
              })}>{open ? (it ? "Annulla conversione" : "Cancel conversion") : (it ? "Converti in schede individuali" : "Convert to individual profiles")}</Button>}
              {open && <form className="form-grid aquarium-inline-conversion" onSubmit={(event) => {
                event.preventDefault();
                void convertPopulation(rowId);
              }}>
                {field(it ? "Numero di esemplari da convertire" : "Number of individuals to convert", populationConversion.count, (value) => setPopulationConversion((current) => current ? { ...current, count: value } : current), "number", true, { min: "1", max: String(remaining), step: "1" })}
                {field(it ? "Prefisso nome schede" : "Profile name prefix", populationConversion.namePrefix, (value) => setPopulationConversion((current) => current ? { ...current, namePrefix: value } : current))}
                <Button type="submit" disabled={saving || !Number.isInteger(Number(populationConversion.count)) || Number(populationConversion.count) < 1 || Number(populationConversion.count) > remaining}>
                  {it ? "Crea schede e aggiorna popolazione" : "Create profiles and update population"}
                </Button>
              </form>}
            </article>;
          })}</div>}

        <details className="aquarium-form-disclosure">
          <summary>{it ? "Registra ingresso, uscita, mortalità o trasferimento" : "Record introduction, removal, mortality or transfer"}</summary>
          <form className="form-grid" onSubmit={(event) => void submit(event, async () => {
            await api.post(path + "/population-movements", {
              ...population,
              quantity: Number(population.quantity),
              occurredAt: iso(population.occurredAt),
              fromAquariumId: ["removal", "mortality", "transfer"].includes(population.movementType) ? aquarium.id : null,
              toAquariumId: ["introduction", "transfer"].includes(population.movementType) ? (population.movementType === "introduction" ? aquarium.id : population.toAquariumId) : null,
              reason: population.reason || null,
              notes: population.notes || null,
            });
            setPopulation((current) => ({ ...current, speciesKey: "", commonName: "", scientificName: "", quantity: "1", reason: "", notes: "", occurredAt: nowLocal() }));
          })}>
            {select(it ? "Operazione" : "Movement type", population.movementType, (value) => setPopulation((current) => ({ ...current, movementType: value })), [
              ["introduction", it ? "Ingresso" : "Introduction"],
              ["removal", it ? "Uscita" : "Removal"],
              ["mortality", it ? "Mortalità" : "Mortality"],
              ["transfer", it ? "Trasferimento" : "Transfer"],
            ])}
            {field(it ? "Chiave specie (nome scientifico consigliato)" : "Species key (scientific name recommended)", population.speciesKey, (value) => setPopulation((current) => ({ ...current, speciesKey: value })), "text", true)}
            {field(it ? "Nome comune" : "Common name", population.commonName, (value) => setPopulation((current) => ({ ...current, commonName: value })))}
            {field(it ? "Nome scientifico" : "Scientific name", population.scientificName, (value) => setPopulation((current) => ({ ...current, scientificName: value })))}
            {field(it ? "Quantità" : "Quantity", population.quantity, (value) => setPopulation((current) => ({ ...current, quantity: value })), "number", true, { min: "1", step: "1" })}
            {field(it ? "Data e ora" : "Date and time", population.occurredAt, (value) => setPopulation((current) => ({ ...current, occurredAt: value })), "datetime-local", true)}
            {population.movementType === "transfer" && select(it ? "Acquario di destinazione" : "Destination aquarium", population.toAquariumId, (value) => setPopulation((current) => ({ ...current, toAquariumId: value })), destinations.map((item) => [item.id, item.name] as [string, string]))}
            {field(it ? "Motivo" : "Reason", population.reason, (value) => setPopulation((current) => ({ ...current, reason: value })))}
            {textarea(it ? "Note" : "Notes", population.notes, (value) => setPopulation((current) => ({ ...current, notes: value })))}
            <Button type="submit" disabled={saving || (population.movementType === "transfer" && !population.toAquariumId)}>{it ? "Registra movimento" : "Save movement"}</Button>
          </form>
        </details>

        <section className="aquarium-operation-history-section">
          <h3>{it ? "Movimenti registrati" : "Recorded movements"}</h3>
          {records(data.movements, (row) => {
            const movement = String(row.movementType);
            const from = (row.fromAquarium as { name?: string } | null)?.name || (it ? "Esterno" : "Outside");
            const to = (row.toAquarium as { name?: string } | null)?.name || (it ? "Uscita" : "Exit");
            const destination = movement === "mortality" ? (it ? "Mortalità" : "Mortality") : to;
            return <>
              <div className="aquarium-record-heading"><strong>{movementLabel(row.movementType)} · {rowText(row, "commonName", rowText(row, "speciesKey"))} × {rowText(row, "quantity")}</strong>
                <Badge tone={movement === "mortality" ? "warning" : movement === "introduction" ? "success" : "neutral"}>{movementLabel(row.movementType)}</Badge></div>
              <span>{dateLabel(row.occurredAt, it)} · {from} → {destination}</span>
              {row.reason != null && <small>{String(row.reason)}</small>}
              {row.notes != null && <small>{String(row.notes)}</small>}
            </>;
          }, it ? "Nessun movimento registrato." : "No movements recorded.")}
        </section>

        <details className="aquarium-form-disclosure">
          <summary>{it ? "Gestisci matrice di compatibilità" : "Manage compatibility matrix"}</summary>
          <p className="muted-note">{it ? "Le valutazioni sono riferimenti manuali per il tuo allevamento. Non sono un controllo automatico: considera comportamento, dimensioni, valori dell'acqua e allestimento." : "Assessments are manual references for your setup, not an automatic safety check. Consider behaviour, size, water parameters and habitat design."}</p>
          <form className="form-grid" onSubmit={(event) => void submit(event, async () => {
            await api.put(path + "/compatibility-rules", { ...compatibility, notes: compatibility.notes || null });
            setCompatibility({ speciesAKey: "", speciesBKey: "", compatibility: "caution", notes: "" });
          })}>
            {field(it ? "Specie A" : "Species A", compatibility.speciesAKey, (value) => setCompatibility((current) => ({ ...current, speciesAKey: value })), "text", true)}
            {field(it ? "Specie B" : "Species B", compatibility.speciesBKey, (value) => setCompatibility((current) => ({ ...current, speciesBKey: value })), "text", true)}
            {select(it ? "Valutazione" : "Assessment", compatibility.compatibility, (value) => setCompatibility((current) => ({ ...current, compatibility: value })), [
              ["compatible", it ? "Compatibili" : "Compatible"],
              ["caution", it ? "Attenzione" : "Caution"],
              ["incompatible", it ? "Incompatibili" : "Incompatible"],
            ])}
            {textarea(it ? "Motivazione e condizioni" : "Reason and conditions", compatibility.notes, (value) => setCompatibility((current) => ({ ...current, notes: value })))}
            <Button type="submit" disabled={saving}>{it ? "Salva valutazione" : "Save assessment"}</Button>
          </form>
        </details>
        {records(data.compatibilityRules, (row) => <>
          <div className="aquarium-record-heading"><strong>{rowText(row, "speciesAKey")} + {rowText(row, "speciesBKey")}</strong>
            <Badge tone={row.compatibility === "incompatible" ? "warning" : row.compatibility === "compatible" ? "success" : "neutral"}>{compatibilityLabel(row.compatibility)}</Badge></div>
          {row.notes != null && <small>{String(row.notes)}</small>}
        </>, it ? "Nessuna valutazione di compatibilità registrata." : "No compatibility assessments recorded.")}
      </>}

      {section === "maintenance" && <>
        <section className="aquarium-operation-block">
          <h3>{it ? "Manutenzione filtri e materiali" : "Filter and media maintenance"}</h3>
          <details className="aquarium-form-disclosure">
            <summary>{it ? "Registra manutenzione filtro" : "Record filter maintenance"}</summary>
            <form className="form-grid" onSubmit={(event) => void submit(event, async () => {
              await api.post(path + "/filter-maintenance", {
                occurredAt: iso(filter.occurredAt), filterName: filter.filterName, action: filter.action,
                material: filter.material || null, materialChanged: filter.materialChanged,
                nextDueAt: filter.nextDueAt ? iso(filter.nextDueAt) : null,
              });
              setFilter({ occurredAt: nowLocal(), filterName: "", action: "cleaning", material: "", materialChanged: false, nextDueAt: "" });
            })}>
              {field(it ? "Data e ora" : "Date and time", filter.occurredAt, (value) => setFilter((current) => ({ ...current, occurredAt: value })), "datetime-local", true)}
              {field(it ? "Filtro" : "Filter", filter.filterName, (value) => setFilter((current) => ({ ...current, filterName: value })), "text", true)}
              {select(it ? "Intervento" : "Action", filter.action, (value) => setFilter((current) => ({ ...current, action: value })), [
                ["cleaning", it ? "Pulizia" : "Cleaning"], ["replacement", it ? "Sostituzione" : "Replacement"],
                ["inspection", it ? "Ispezione" : "Inspection"], ["other", it ? "Altro" : "Other"],
              ])}
              {field(it ? "Materiale filtrante" : "Filter media", filter.material, (value) => setFilter((current) => ({ ...current, material: value })))}
              {field(it ? "Prossima manutenzione" : "Next maintenance", filter.nextDueAt, (value) => setFilter((current) => ({ ...current, nextDueAt: value })), "datetime-local")}
              <label className="checkbox-field"><input type="checkbox" checked={filter.materialChanged} onChange={(event) => setFilter((current) => ({ ...current, materialChanged: event.target.checked }))} /><span>{it ? "Materiale filtrante sostituito" : "Filter media replaced"}</span></label>
              <Button type="submit" disabled={saving}>{it ? "Registra manutenzione" : "Save maintenance"}</Button>
            </form>
          </details>
          {records(data.filterMaintenances, (row) => <>
            <strong>{rowText(row, "filterName")} · {filterActionLabel(row.action)}</strong>
            <span>{dateLabel(row.occurredAt, it)} · {rowText(row, "material")}</span>
            <small>{row.materialChanged ? (it ? "Materiale sostituito" : "Media replaced") : (it ? "Materiale non sostituito" : "Media not replaced")}</small>
            {row.nextDueAt != null && <small>{it ? "Prossima manutenzione" : "Next maintenance"}: {dateLabel(row.nextDueAt, it)}</small>}
          </>, it ? "Nessuna manutenzione registrata." : "No maintenance records.")}
        </section>

        <section className="aquarium-operation-block">
          <h3>{it ? "Dosaggi fertilizzanti e prodotti" : "Fertilizer and product dosing"}</h3>
          <details className="aquarium-form-disclosure">
            <summary>{it ? "Registra dosaggio" : "Record product dosage"}</summary>
            <form className="form-grid" onSubmit={(event) => void submit(event, async () => {
              await api.post(path + "/product-dosages", {
                occurredAt: iso(dose.occurredAt), productName: dose.productName, productType: dose.productType,
                doseAmount: Number(dose.doseAmount), doseUnit: dose.doseUnit,
                targetVolumeL: dose.targetVolumeL ? Number(dose.targetVolumeL) : null,
              });
              setDose({ occurredAt: nowLocal(), productName: "", productType: "fertilizer", doseAmount: "", doseUnit: "ml", targetVolumeL: String(aquarium.volumeLiters) });
            })}>
              {field(it ? "Data e ora" : "Date and time", dose.occurredAt, (value) => setDose((current) => ({ ...current, occurredAt: value })), "datetime-local", true)}
              {field(it ? "Prodotto" : "Product", dose.productName, (value) => setDose((current) => ({ ...current, productName: value })), "text", true)}
              {select(it ? "Categoria" : "Type", dose.productType, (value) => setDose((current) => ({ ...current, productType: value })), [
                ["fertilizer", it ? "Fertilizzante" : "Fertilizer"], ["conditioner", it ? "Biocondizionatore" : "Conditioner"],
                ["mineral", it ? "Minerali" : "Minerals"], ["bacteria", it ? "Batteri" : "Bacteria"], ["other", it ? "Altro" : "Other"],
              ])}
              {field(it ? "Quantità" : "Amount", dose.doseAmount, (value) => setDose((current) => ({ ...current, doseAmount: value })), "number", true, { min: "0.001", step: "any" })}
              {field(it ? "Unità (ml, g, gocce…)" : "Unit (ml, g, drops…)", dose.doseUnit, (value) => setDose((current) => ({ ...current, doseUnit: value })), "text", true)}
              {field(it ? "Volume trattato (L)" : "Treated volume (L)", dose.targetVolumeL, (value) => setDose((current) => ({ ...current, targetVolumeL: value })), "number", false, { min: "0.01", step: "0.01" })}
              <Button type="submit" disabled={saving}>{it ? "Registra dosaggio" : "Save dosage"}</Button>
            </form>
          </details>
          {records(data.productDosages, (row) => <>
            <strong>{rowText(row, "productName")} · {rowText(row, "doseAmount")} {rowText(row, "doseUnit")}</strong>
            <span>{dateLabel(row.occurredAt, it)} · {productTypeLabel(row.productType)}</span>
            <small>{it ? "Volume trattato" : "Target volume"}: {rowText(row, "targetVolumeL")} L</small>
          </>, it ? "Nessun dosaggio registrato." : "No dosages recorded.")}
        </section>
      </>}

      {section === "health" && <>
        <section className="aquarium-operation-block">
          <h3>{it ? "Quarantena nuovi pesci" : "New fish quarantine"}</h3>
          <details className="aquarium-form-disclosure">
            <summary>{it ? "Registra ingresso in quarantena" : "Record quarantine entry"}</summary>
            <form className="form-grid" onSubmit={(event) => void submit(event, async () => {
              await api.post(path + "/quarantines", {
                ...quarantine, quantity: Number(quarantine.quantity), startedAt: iso(quarantine.startedAt),
                source: quarantine.source || null, commonName: quarantine.commonName || null,
                observations: quarantine.observations || null,
              });
              setQuarantine({ speciesKey: "", commonName: "", quantity: "1", startedAt: nowLocal(), source: "", observations: "" });
            })}>
              {field(it ? "Specie" : "Species", quarantine.speciesKey, (value) => setQuarantine((current) => ({ ...current, speciesKey: value })), "text", true)}
              {field(it ? "Nome comune" : "Common name", quarantine.commonName, (value) => setQuarantine((current) => ({ ...current, commonName: value })))}
              {field(it ? "Numero esemplari" : "Number of individuals", quarantine.quantity, (value) => setQuarantine((current) => ({ ...current, quantity: value })), "number", true, { min: "1", step: "1" })}
              {field(it ? "Data ingresso" : "Start date", quarantine.startedAt, (value) => setQuarantine((current) => ({ ...current, startedAt: value })), "datetime-local", true)}
              {field(it ? "Provenienza" : "Source", quarantine.source, (value) => setQuarantine((current) => ({ ...current, source: value })))}
              {textarea(it ? "Osservazioni" : "Observations", quarantine.observations, (value) => setQuarantine((current) => ({ ...current, observations: value })))}
              <Button type="submit" disabled={saving}>{it ? "Registra quarantena" : "Save quarantine"}</Button>
            </form>
          </details>
          {data.quarantines.some((row) => row.status === "quarantine") && <div className="aquarium-release-action">
            <Field label={it ? "Acquario di destinazione per il rilascio" : "Release destination aquarium"}>
              <Select value={releaseDestinationId} onChange={(event) => setReleaseDestinationId(event.target.value)}>
                <option value="">{it ? "Seleziona destinazione" : "Select destination"}</option>
                {destinations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </Select>
            </Field>
            {!destinations.length && <p className="muted-note">{it ? "Serve un altro acquario attivo per registrare il trasferimento dopo la quarantena." : "Another active aquarium is required to record the transfer after quarantine."}</p>}
          </div>}
          {records(data.quarantines, (row) => <>
            <div className="aquarium-record-heading"><strong>{rowText(row, "commonName", rowText(row, "speciesKey"))} × {rowText(row, "quantity")}</strong>
              <Badge tone={row.status === "released" ? "success" : row.status === "lost" ? "warning" : row.status === "isolated" ? "warning" : "info"}>{quarantineStatusLabel(row.status)}</Badge></div>
            <span>{dateLabel(row.startedAt, it)} · {row.source != null ? String(row.source) : (it ? "Provenienza non indicata" : "Source not specified")}</span>
            {row.observations != null && <small>{String(row.observations)}</small>}
            {row.status === "quarantine" && <Button size="sm" variant="secondary" disabled={saving || !releaseDestinationId} onClick={() => void finishQuarantine(row)}>{it ? "Concludi e trasferisci" : "Release and transfer"}</Button>}
          </>, it ? "Nessun ingresso in quarantena registrato." : "No quarantine entries recorded.")}
        </section>

        <section className="aquarium-operation-block">
          <h3>{it ? "Trattamenti e medicinali" : "Treatments and medication"}</h3>
          <details className="aquarium-form-disclosure">
            <summary>{it ? "Registra trattamento" : "Record treatment"}</summary>
            <form className="form-grid" onSubmit={(event) => void submit(event, async () => {
              await api.post(path + "/treatments", {
                ...treatment, startedAt: iso(treatment.startedAt), endedAt: null,
                doseAmount: treatment.doseAmount ? Number(treatment.doseAmount) : null,
                activeIngredient: treatment.activeIngredient || null, doseUnit: treatment.doseUnit || null,
                targetSpecies: treatment.targetSpecies || null, instructions: treatment.instructions || null,
              });
              setTreatment({ startedAt: nowLocal(), treatmentType: "medication", productName: "", activeIngredient: "", doseAmount: "", doseUnit: "ml", targetSpecies: "", instructions: "" });
            })}>
              {field(it ? "Inizio trattamento" : "Treatment start", treatment.startedAt, (value) => setTreatment((current) => ({ ...current, startedAt: value })), "datetime-local", true)}
              {select(it ? "Tipo" : "Type", treatment.treatmentType, (value) => setTreatment((current) => ({ ...current, treatmentType: value })), [
                ["medication", it ? "Medicinale" : "Medication"], ["antiparasitic", it ? "Antiparassitario" : "Antiparasitic"], ["other", it ? "Altro" : "Other"],
              ])}
              {field(it ? "Prodotto" : "Product", treatment.productName, (value) => setTreatment((current) => ({ ...current, productName: value })), "text", true)}
              {field(it ? "Principio attivo" : "Active ingredient", treatment.activeIngredient, (value) => setTreatment((current) => ({ ...current, activeIngredient: value })))}
              {field(it ? "Dose" : "Dose", treatment.doseAmount, (value) => setTreatment((current) => ({ ...current, doseAmount: value })), "number", false, { min: "0.001", step: "any" })}
              {field(it ? "Unità" : "Unit", treatment.doseUnit, (value) => setTreatment((current) => ({ ...current, doseUnit: value })))}
              {field(it ? "Specie interessata" : "Target species", treatment.targetSpecies, (value) => setTreatment((current) => ({ ...current, targetSpecies: value })))}
              {textarea(it ? "Istruzioni" : "Instructions", treatment.instructions, (value) => setTreatment((current) => ({ ...current, instructions: value })))}
              <Button type="submit" disabled={saving}>{it ? "Registra trattamento" : "Save treatment"}</Button>
            </form>
          </details>
          {records(data.treatments, (row) => <>
            <div className="aquarium-record-heading"><strong>{rowText(row, "productName")} · {treatmentTypeLabel(row.treatmentType)}</strong>
              <Badge tone={row.endedAt ? "neutral" : "info"}>{row.endedAt ? (it ? "Concluso" : "Completed") : (it ? "In corso" : "Ongoing")}</Badge></div>
            <span>{dateLabel(row.startedAt, it)} · {rowText(row, "activeIngredient")}</span>
            <small>{row.doseAmount == null ? "—" : String(row.doseAmount)} {rowText(row, "doseUnit", "")}{row.targetSpecies ? " · " + String(row.targetSpecies) : ""}</small>
            {row.instructions != null && <small>{String(row.instructions)}</small>}
            {!row.endedAt && <Button size="sm" variant="secondary" disabled={saving} onClick={() => void finishTreatment(row)}>{it ? "Concludi trattamento" : "Complete treatment"}</Button>}
          </>, it ? "Nessun trattamento registrato." : "No treatments recorded.")}
        </section>
      </>}

      {section === "breeding" && <>
        <p className="muted-note">{it ? "Registra i dati riproduttivi osservati; conteggi e date restano distinti e non vengono dedotti automaticamente." : "Record observed breeding data; counts and dates are kept distinct and are never inferred automatically."}</p>
        <details className="aquarium-form-disclosure">
          <summary>{it ? "Registra evento riproduttivo" : "Record a breeding event"}</summary>
          <form className="form-grid" onSubmit={(event) => {
            const eggs = reproduction.eggsCount === "" ? null : Number(reproduction.eggsCount);
            const hatched = reproduction.hatchedCount === "" ? null : Number(reproduction.hatchedCount);
            const surviving = reproduction.survivingCount === "" ? null : Number(reproduction.survivingCount);
            const startedAt = new Date(reproduction.startedAt).getTime();
            const spawnedAt = reproduction.spawnedAt ? new Date(reproduction.spawnedAt).getTime() : null;
            const hatchedAt = reproduction.hatchedAt ? new Date(reproduction.hatchedAt).getTime() : null;
            const validationError =
              (eggs !== null && hatched !== null && hatched > eggs)
                ? (it ? "Il numero di nati non può superare quello delle uova." : "Hatched count cannot exceed egg count.")
                : (hatched !== null && surviving !== null && surviving > hatched)
                  ? (it ? "I sopravvissuti non possono superare il numero di nati." : "Survivors cannot exceed the number hatched.")
                  : (spawnedAt !== null && spawnedAt < startedAt)
                    ? (it ? "La deposizione non può precedere l'inizio del ciclo." : "Spawning cannot precede the cycle start.")
                    : (hatchedAt !== null && hatchedAt < (spawnedAt ?? startedAt))
                      ? (it ? "La schiusa non può precedere la deposizione o l'inizio del ciclo." : "Hatching cannot precede spawning or the cycle start.")
                      : null;
            if (validationError) {
              event.preventDefault();
              setError(validationError);
              return;
            }
            void submit(event, async () => {
            await api.post(path + "/reproductions", {
              ...reproduction, startedAt: iso(reproduction.startedAt),
              spawnedAt: reproduction.spawnedAt ? iso(reproduction.spawnedAt) : null,
              hatchedAt: reproduction.hatchedAt ? iso(reproduction.hatchedAt) : null,
              eggsCount: reproduction.eggsCount === "" ? null : Number(reproduction.eggsCount),
              hatchedCount: reproduction.hatchedCount === "" ? null : Number(reproduction.hatchedCount),
              survivingCount: reproduction.survivingCount === "" ? null : Number(reproduction.survivingCount),
              commonName: reproduction.commonName || null, notes: reproduction.notes || null,
            });
            setReproduction({ speciesKey: "", commonName: "", startedAt: nowLocal(), spawnedAt: "", hatchedAt: "", eggsCount: "", hatchedCount: "", survivingCount: "", notes: "" });
          });
          }}>
            {field(it ? "Specie" : "Species", reproduction.speciesKey, (value) => setReproduction((current) => ({ ...current, speciesKey: value })), "text", true)}
            {field(it ? "Nome comune" : "Common name", reproduction.commonName, (value) => setReproduction((current) => ({ ...current, commonName: value })))}
            {field(it ? "Inizio ciclo" : "Cycle start", reproduction.startedAt, (value) => setReproduction((current) => ({ ...current, startedAt: value })), "datetime-local", true)}
            {field(it ? "Deposizione" : "Spawning", reproduction.spawnedAt, (value) => setReproduction((current) => ({ ...current, spawnedAt: value })), "datetime-local")}
            {field(it ? "Schiusa" : "Hatching", reproduction.hatchedAt, (value) => setReproduction((current) => ({ ...current, hatchedAt: value })), "datetime-local")}
            {field(it ? "Uova" : "Eggs", reproduction.eggsCount, (value) => setReproduction((current) => ({ ...current, eggsCount: value })), "number", false, { min: "0", step: "1" })}
            {field(it ? "Nati" : "Hatched", reproduction.hatchedCount, (value) => setReproduction((current) => ({ ...current, hatchedCount: value })), "number", false, { min: "0", step: "1" })}
            {field(it ? "Sopravvissuti" : "Surviving", reproduction.survivingCount, (value) => setReproduction((current) => ({ ...current, survivingCount: value })), "number", false, { min: "0", step: "1" })}
            {textarea(it ? "Note" : "Notes", reproduction.notes, (value) => setReproduction((current) => ({ ...current, notes: value })))}
            <Button type="submit" disabled={saving}>{it ? "Registra riproduzione" : "Save breeding record"}</Button>
          </form>
        </details>
        {records(data.reproductions, (row) => <>
          <strong>{rowText(row, "commonName", rowText(row, "speciesKey"))}</strong>
          <span>{dateLabel(row.startedAt, it)} · {it ? "Deposizione" : "Spawning"}: {dateLabel(row.spawnedAt, it)} · {it ? "Schiusa" : "Hatching"}: {dateLabel(row.hatchedAt, it)}</span>
          <small>{it ? "Uova" : "Eggs"}: {rowText(row, "eggsCount")} · {it ? "Nati" : "Hatched"}: {rowText(row, "hatchedCount")} · {it ? "Sopravvissuti" : "Surviving"}: {rowText(row, "survivingCount")}</small>
          {row.notes != null && <small>{String(row.notes)}</small>}
        </>, it ? "Nessun evento riproduttivo registrato." : "No breeding records.")}
      </>}

      {section === "history" && <>
        <p className="muted-note">{it ? "Registro cronologico delle attività. Quarantena, trattamenti, manutenzioni e movimenti sono categorie distinte." : "Chronological activity record. Quarantine, treatments, maintenance and movements remain separate categories."}</p>
        <div className="aquarium-history-groups">
          <section><h3>{it ? "Movimenti popolazione" : "Population movements"}</h3>
            {records(data.movements, (row) => {
              const type = String(row.movementType);
              const from = (row.fromAquarium as { name?: string } | null)?.name || (it ? "Esterno" : "Outside");
              const to = type === "mortality" ? (it ? "Mortalità" : "Mortality") : (row.toAquarium as { name?: string } | null)?.name || (it ? "Uscita" : "Exit");
              return <><div className="aquarium-record-heading"><strong>{movementLabel(type)} · {rowText(row, "commonName", rowText(row, "speciesKey"))} × {rowText(row, "quantity")}</strong><Badge tone={type === "mortality" ? "warning" : "neutral"}>{movementLabel(type)}</Badge></div><span>{dateLabel(row.occurredAt,it)} · {from} → {to}</span></>;
            }, it ? "Nessun movimento registrato." : "No movements recorded.")}
          </section>
          <section><h3>{it ? "Cambi d'acqua" : "Water changes"}</h3>
            {records(data.waterChanges, (row) => <><strong>{rowText(row, "volumeLiters")} L · {rowText(row, "percentage")}%</strong><span>{dateLabel(row.occurredAt,it)} · {rowText(row, "waterSource")}</span></>, it ? "Nessun cambio registrato." : "No water changes recorded.")}
          </section>
          <section><h3>{it ? "Manutenzione filtri" : "Filter maintenance"}</h3>
            {records(data.filterMaintenances, (row) => <><strong>{rowText(row, "filterName")} · {rowText(row, "action")}</strong><span>{dateLabel(row.occurredAt,it)} · {rowText(row, "material")}</span></>, it ? "Nessuna manutenzione registrata." : "No maintenance records.")}
          </section>
          <section><h3>{it ? "Dosaggi" : "Product dosages"}</h3>
            {records(data.productDosages, (row) => <><strong>{rowText(row, "productName")} · {rowText(row, "doseAmount")} {rowText(row, "doseUnit")}</strong><span>{dateLabel(row.occurredAt,it)} · {rowText(row, "targetVolumeL")} L</span></>, it ? "Nessun dosaggio registrato." : "No dosages recorded.")}
          </section>
          <section><h3>{it ? "Quarantena" : "Quarantine"}</h3>
            {records(data.quarantines, (row) => <><strong>{rowText(row, "commonName", rowText(row, "speciesKey"))} × {rowText(row, "quantity")}</strong><span>{dateLabel(row.startedAt,it)} · {rowText(row, "status")}</span></>, it ? "Nessun ingresso in quarantena." : "No quarantine entries.")}
          </section>
          <section><h3>{it ? "Trattamenti" : "Treatments"}</h3>
            {records(data.treatments, (row) => <><strong>{rowText(row, "productName")} · {rowText(row, "treatmentType")}</strong><span>{dateLabel(row.startedAt,it)} · {row.endedAt ? (it ? "Concluso" : "Completed") : (it ? "In corso" : "Ongoing")}</span></>, it ? "Nessun trattamento." : "No treatments.")}
          </section>
          <section><h3>{it ? "Riproduzione" : "Breeding"}</h3>
            {records(data.reproductions, (row) => <><strong>{rowText(row, "commonName", rowText(row, "speciesKey"))}</strong><span>{dateLabel(row.startedAt,it)} · {it ? "Uova" : "Eggs"}: {rowText(row, "eggsCount")} · {it ? "Nati" : "Hatched"}: {rowText(row, "hatchedCount")}</span></>, it ? "Nessun evento riproduttivo." : "No breeding records.")}
          </section>
        </div>
      </>}
    </>}
  </section>;
}
