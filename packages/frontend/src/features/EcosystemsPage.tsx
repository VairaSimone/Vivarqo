import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import type { Locale } from "../lib/domain";
import { Alert, Badge, Button, Field, Input, LoadingState, Modal, Panel, PanelHeader, Select } from "../components/ui";
import { AquariumManagementPanel } from "./AquariumManagementPanel";
import { BirdManagementPanel } from "./BirdManagementPanel";

type Aquarium = { id: string; name: string; waterType: string; volumeLiters: string | number; readings?: Reading[]; _count?: { readings: number } };
type Aviary = { id: string; name: string; environment: string; capacity: number | null; capacityRemaining?: number | null; _count?: { birds: number } };
type Bird = { id: string; name: string; species: string; sex: string; identifier: string | null };
type Reading = { id: string; measuredAt: string; temperatureC: string | number | null; ph: string | number | null; ghDkh: string | number | null; khDkh: string | number | null; ammoniaMgL: string | number | null; nitriteMgL: string | number | null; nitrateMgL: string | number | null; salinityPpt: string | number | null; tdsPpm: number | null };
type Parameter = "temperatureC" | "ph" | "ghDkh" | "khDkh" | "nitrateMgL";
type ParameterRange = { id: string; parameter: Parameter; minValue: string | number | null; maxValue: string | number | null };
type AviaryMovement = { id: string; occurredAt: string; animal: { id: string; name: string; species: string }; fromAviary: { id: string; name: string } | null; toAviary: { id: string; name: string } | null; notes: string | null };
type AviaryNote = { id: string; title: string | null; body: string; occurredAt: string };

const inputDateTime = () => {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};

export function EcosystemsPage({ locale, path, navigate }: { locale: Locale; path: string; navigate: (path: string) => void }) {
  const italian = locale === "it";
  const aquariumMode = path.startsWith("/aquariums");
  const [aquariums, setAquariums] = useState<Aquarium[]>([]);
  const [aviaries, setAviaries] = useState<Aviary[]>([]);
  const [birds, setBirds] = useState<Bird[]>([]);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [ranges, setRanges] = useState<ParameterRange[]>([]);
  const [rangeDraft, setRangeDraft] = useState<Record<Parameter, { min: string; max: string }>>({
    temperatureC: { min: "", max: "" }, ph: { min: "", max: "" }, ghDkh: { min: "", max: "" }, khDkh: { min: "", max: "" }, nitrateMgL: { min: "", max: "" },
  });
  const [movements, setMovements] = useState<AviaryMovement[]>([]);
  const [aviaryNotes, setAviaryNotes] = useState<AviaryNote[]>([]);
  const [noteTitle, setNoteTitle] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [chartParameter, setChartParameter] = useState<Parameter>("ph");
  const [selectedId, setSelectedId] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [selectedBirdIds, setSelectedBirdIds] = useState<string[]>([]);
  const [showAquariumModal, setShowAquariumModal] = useState(false);
  const [showReadingModal, setShowReadingModal] = useState(false);
  const [aquariumSection, setAquariumSection] = useState<"water" | "population" | "maintenance" | "health" | "breeding" | "history">("water");
  const [chartWindow, setChartWindow] = useState<"7d" | "30d" | "90d" | "all">("30d");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingSelected, setEditingSelected] = useState(false);
  const [editingReadingId, setEditingReadingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [waterType, setWaterType] = useState("freshwater");
  const [volumeLiters, setVolumeLiters] = useState("100");
  const [environment, setEnvironment] = useState("indoor");
  const [capacity, setCapacity] = useState("");
  const [measuredAt, setMeasuredAt] = useState(inputDateTime);
  const [temperatureC, setTemperatureC] = useState("");
  const [ph, setPh] = useState("");
  const [ghDkh, setGhDkh] = useState("");
  const [khDkh, setKhDkh] = useState("");
  const [ammoniaMgL, setAmmoniaMgL] = useState("");
  const [nitriteMgL, setNitriteMgL] = useState("");
  const [nitrateMgL, setNitrateMgL] = useState("");
  const [salinityPpt, setSalinityPpt] = useState("");
  const [tdsPpm, setTdsPpm] = useState("");

  const selectedAquarium = useMemo(() => aquariums.find((item) => item.id === selectedId), [aquariums, selectedId]);
  const selectedAviary = useMemo(() => aviaries.find((item) => item.id === selectedId), [aviaries, selectedId]);
  const latestReading = readings[0] ?? selectedAquarium?.readings?.[0] ?? null;
  const rangedMeasurements = latestReading ? (["temperatureC", "ph", "ghDkh", "khDkh", "nitrateMgL"] as Parameter[]).filter((parameter) => {
    const value = latestReading[parameter];
    const range = ranges.find((item) => item.parameter === parameter);
    return value !== null && value !== undefined && Boolean(range && (range.minValue !== null || range.maxValue !== null));
  }) : [];
  const outOfRangeCount = latestReading ? rangedMeasurements.filter((parameter) => {
    const value = Number(latestReading[parameter]);
    const range = ranges.find((item) => item.parameter === parameter)!;
    return (range.minValue !== null && value < Number(range.minValue)) || (range.maxValue !== null && value > Number(range.maxValue));
  }).length : 0;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const load = async () => {
      try {
        if (aquariumMode) {
          const result = await api.get<{ aquariums: Aquarium[] }>(`/aquariums${showArchived ? "?archived=true" : ""}`);
          if (!active) return;
          setAquariums(result.aquariums);
          setSelectedId(showArchived ? "" : (result.aquariums.some((item) => item.id === selectedId) ? selectedId : result.aquariums[0]?.id ?? ""));
        } else {
          const [aviaryResult, birdResult] = await Promise.all([
            api.get<{ aviaries: Aviary[] }>(`/aviaries${showArchived ? "?archived=true" : ""}`),
            api.get<{ animals: Bird[] }>("/animals?category=birds&status=all&page=1&pageSize=100"),
          ]);
          if (!active) return;
          setAviaries(aviaryResult.aviaries);
          setBirds(birdResult.animals);
          setSelectedId(showArchived ? "" : aviaryResult.aviaries[0]?.id ?? "");
        }
      } catch (reason) {
        if (active) setError(reason instanceof ApiError ? reason.message : (italian ? "Impossibile caricare i dati." : "Unable to load data."));
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [aquariumMode, italian, showArchived]);

  useEffect(() => {
    if (!aquariumMode || !selectedId) { setReadings([]); setRanges([]); return; }
    let active = true;
    setReadings([]); setRanges([]);
    Promise.all([
      api.get<{ readings: Reading[] }>(`/aquariums/${encodeURIComponent(selectedId)}/readings?take=1000`),
      api.get<{ ranges: ParameterRange[] }>(`/aquariums/${encodeURIComponent(selectedId)}/ranges`),
    ]).then(([readingResult, rangeResult]) => {
      if (!active) return;
      setReadings(readingResult.readings);
      setRanges(rangeResult.ranges);
      setRangeDraft(() => {
        const next: Record<Parameter, { min: string; max: string }> = {
          temperatureC: { min: "", max: "" }, ph: { min: "", max: "" }, ghDkh: { min: "", max: "" }, khDkh: { min: "", max: "" }, nitrateMgL: { min: "", max: "" },
        };
        for (const range of rangeResult.ranges) next[range.parameter] = { min: range.minValue === null ? "" : String(range.minValue), max: range.maxValue === null ? "" : String(range.maxValue) };
        return next;
      });
    }).catch((reason: unknown) => { if (active) setError(reason instanceof ApiError ? reason.message : (italian ? "Impossibile caricare le misurazioni." : "Unable to load readings.")); });
    return () => { active = false; };
  }, [aquariumMode, selectedId, italian]);

  useEffect(() => {
    if (aquariumMode || !selectedId) { setSelectedBirdIds([]); return; }
    let active = true;
    api.get<{ birds: Bird[] }>(`/aviaries/${encodeURIComponent(selectedId)}/birds`)
      .then((result) => { if (active) setSelectedBirdIds(result.birds.map((bird) => bird.id)); })
      .catch((reason: unknown) => { if (active) setError(reason instanceof ApiError ? reason.message : (italian ? "Impossibile caricare gli uccelli." : "Unable to load birds.")); });
    return () => { active = false; };
  }, [aquariumMode, selectedId, italian]);

  useEffect(() => {
    if (aquariumMode || !selectedId) { setMovements([]); setAviaryNotes([]); return; }
    let active = true;
    api.get<{ movements: AviaryMovement[]; notes: AviaryNote[] }>(`/aviaries/${encodeURIComponent(selectedId)}/history`)
      .then((result) => { if (active) { setMovements(result.movements); setAviaryNotes(result.notes); } })
      .catch((reason: unknown) => { if (active) setError(reason instanceof ApiError ? reason.message : (italian ? "Impossibile caricare lo storico della voliera." : "Unable to load aviary history.")); });
    return () => { active = false; };
  }, [aquariumMode, selectedId, italian]);

  async function submit(event: FormEvent<HTMLFormElement>, operation: () => Promise<void>) {
    event.preventDefault();
    setSaving(true); setError(""); setNotice("");
    try { await operation(); }
    catch (reason) { setError(reason instanceof ApiError ? reason.message : (italian ? "Operazione non riuscita." : "Operation failed.")); }
    finally { setSaving(false); }
  }

  async function createAquarium(event: FormEvent<HTMLFormElement>) {
    await submit(event, async () => {
      const payload = { name, waterType, volumeLiters: Number(volumeLiters) };
      if (editingSelected && selectedId) {
        const result = await api.patch<{ aquarium: Aquarium }>(`/aquariums/${encodeURIComponent(selectedId)}`, payload);
        setAquariums((current) => current.map((item) => item.id === selectedId ? result.aquarium : item).sort((a, b) => a.name.localeCompare(b.name)));
        setEditingSelected(false); setShowAquariumModal(false);
        setNotice(italian ? "Acquario aggiornato." : "Aquarium updated.");
      } else {
        const result = await api.post<{ aquarium: Aquarium }>("/aquariums", payload);
        setAquariums((current) => [...current, result.aquarium].sort((a, b) => a.name.localeCompare(b.name)));
        setSelectedId(result.aquarium.id); setName(""); setShowAquariumModal(false); setNotice(italian ? "Acquario creato." : "Aquarium created.");
      }
    });
  }
  async function createAviary(event: FormEvent<HTMLFormElement>) {
    await submit(event, async () => {
      const payload = { name, environment, capacity: capacity ? Number(capacity) : null };
      if (editingSelected && selectedId) {
        const result = await api.patch<{ aviary: Aviary }>(`/aviaries/${encodeURIComponent(selectedId)}`, payload);
        setAviaries((current) => current.map((item) => item.id === selectedId ? result.aviary : item).sort((a, b) => a.name.localeCompare(b.name)));
        setEditingSelected(false);
        setNotice(italian ? "Voliera aggiornata." : "Aviary updated.");
      } else {
        const result = await api.post<{ aviary: Aviary }>("/aviaries", payload);
        setAviaries((current) => [...current, result.aviary].sort((a, b) => a.name.localeCompare(b.name)));
        setSelectedId(result.aviary.id); setName(""); setCapacity(""); setNotice(italian ? "Voliera creata." : "Aviary created.");
      }
    });
  }
  async function createReading(event: FormEvent<HTMLFormElement>) {
    const hasMeasurement = [temperatureC, ph, ghDkh, khDkh, ammoniaMgL, nitriteMgL, nitrateMgL, salinityPpt, tdsPpm].some((value) => value.trim() !== "");
    if (!hasMeasurement) {
      event.preventDefault();
      setError(italian ? "Inserisci almeno un parametro prima di salvare la misurazione." : "Enter at least one parameter before saving the reading.");
      return;
    }
    await submit(event, async () => {
      const payload = {
        measuredAt: new Date(measuredAt).toISOString(),
        temperatureC: temperatureC === "" ? null : Number(temperatureC),
        ph: ph === "" ? null : Number(ph),
        ghDkh: ghDkh === "" ? null : Number(ghDkh),
        khDkh: khDkh === "" ? null : Number(khDkh),
        ammoniaMgL: ammoniaMgL === "" ? null : Number(ammoniaMgL),
        nitriteMgL: nitriteMgL === "" ? null : Number(nitriteMgL),
        nitrateMgL: nitrateMgL === "" ? null : Number(nitrateMgL),
        salinityPpt: salinityPpt === "" ? null : Number(salinityPpt),
        tdsPpm: tdsPpm === "" ? null : Number(tdsPpm),
      };
      if (editingReadingId) {
        await api.patch(`/aquariums/${encodeURIComponent(selectedId)}/readings/${encodeURIComponent(editingReadingId)}`, payload);
      } else {
        await api.post(`/aquariums/${encodeURIComponent(selectedId)}/readings`, payload);
      }
      const result = await api.get<{ readings: Reading[] }>(`/aquariums/${encodeURIComponent(selectedId)}/readings?take=1000`);
      setReadings(result.readings);
      setAquariums((current) => current.map((item) => item.id === selectedId ? {
        ...item,
        _count: { readings: Math.max(0, item._count?.readings ?? result.readings.length - (editingReadingId ? 0 : 1)) + (editingReadingId ? 0 : 1) },
        readings: result.readings.slice(0, 1),
      } : item));
      setEditingReadingId(null); setShowReadingModal(false);
      setTemperatureC(""); setPh(""); setGhDkh(""); setKhDkh(""); setAmmoniaMgL(""); setNitriteMgL(""); setNitrateMgL(""); setSalinityPpt(""); setTdsPpm("");
      setNotice(italian ? (editingReadingId ? "Misurazione aggiornata." : "Parametri dell'acqua registrati.") : (editingReadingId ? "Reading updated." : "Water parameters recorded."));
    });
  }
  async function saveBirds(event: FormEvent<HTMLFormElement>) {
    await submit(event, async () => {
      await api.put(`/aviaries/${encodeURIComponent(selectedId)}/birds`, { animalIds: selectedBirdIds });
      const result = await api.get<{ aviaries: Aviary[] }>("/aviaries");
      setAviaries(result.aviaries);
      setNotice(italian ? "Assegnazione degli uccelli aggiornata." : "Bird assignment updated.");
    });
  }

  async function saveRanges(event: FormEvent<HTMLFormElement>) {
    const parameters: Parameter[] = ["temperatureC", "ph", "ghDkh", "khDkh", "nitrateMgL"];
    const invalid = parameters.find((parameter) => {
      const { min, max } = rangeDraft[parameter];
      return (min !== "" && !Number.isFinite(Number(min))) || (max !== "" && !Number.isFinite(Number(max))) ||
        (min !== "" && max !== "" && Number(min) > Number(max));
    });
    if (invalid) {
      event.preventDefault();
      setError(italian ? "Controlla gli intervalli: il minimo non può superare il massimo." : "Check the ranges: minimum cannot be greater than maximum.");
      return;
    }
    await submit(event, async () => {
      const parameters: Parameter[] = ["temperatureC", "ph", "ghDkh", "khDkh", "nitrateMgL"];
      const payload = { ranges: parameters.filter((parameter) => rangeDraft[parameter].min !== "" || rangeDraft[parameter].max !== "").map((parameter) => ({
        parameter, minValue: rangeDraft[parameter].min === "" ? null : Number(rangeDraft[parameter].min),
        maxValue: rangeDraft[parameter].max === "" ? null : Number(rangeDraft[parameter].max),
      })) };
      const result = await api.put<{ ranges: ParameterRange[] }>(`/aquariums/${encodeURIComponent(selectedId)}/ranges`, payload);
      setRanges(result.ranges);
      setNotice(italian ? "Intervalli dei parametri aggiornati." : "Parameter ranges updated.");
    });
  }

  async function deleteAviaryNote(noteId: string) {
    if (!window.confirm(italian ? "Eliminare questa nota della voliera?" : "Delete this aviary note?")) return;
    setSaving(true); setError("");
    try {
      await api.delete(`/aviaries/${encodeURIComponent(selectedId)}/notes/${encodeURIComponent(noteId)}`);
      setAviaryNotes((current) => current.filter((note) => note.id !== noteId));
      setNotice(italian ? "Nota eliminata." : "Note deleted.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (italian ? "Impossibile eliminare la nota." : "Unable to delete note."));
    } finally { setSaving(false); }
  }

  async function addAviaryNote(event: FormEvent<HTMLFormElement>) {
    await submit(event, async () => {
      const result = await api.post<{ note: AviaryNote }>(`/aviaries/${encodeURIComponent(selectedId)}/notes`, { title: noteTitle || null, body: noteBody });
      setAviaryNotes((current) => [result.note, ...current]);
      setNoteTitle(""); setNoteBody("");
      setNotice(italian ? "Nota aggiunta alla voliera." : "Aviary note added.");
    });
  }

  function editSelected() {
    setEditingSelected(true);
    if (aquariumMode && selectedAquarium) {
      setShowAquariumModal(true);
      setName(selectedAquarium.name);
      setWaterType(selectedAquarium.waterType);
      setVolumeLiters(String(selectedAquarium.volumeLiters));
    } else if (!aquariumMode && selectedAviary) {
      setName(selectedAviary.name);
      setEnvironment(selectedAviary.environment);
      setCapacity(selectedAviary.capacity === null ? "" : String(selectedAviary.capacity));
    }
  }

  async function archiveSelected() {
    const label = aquariumMode ? selectedAquarium?.name : selectedAviary?.name;
    if (!selectedId || !label || !window.confirm(italian ? `Archiviare "${label}"? I dati storici saranno conservati.` : `Archive "${label}"? Historical records will be retained.`)) return;
    setSaving(true); setError(""); setNotice("");
    try {
      await api.delete(`${aquariumMode ? "/aquariums" : "/aviaries"}/${encodeURIComponent(selectedId)}`);
      if (aquariumMode) setAquariums((current) => current.filter((item) => item.id !== selectedId));
      else setAviaries((current) => current.filter((item) => item.id !== selectedId));
      setSelectedId("");
      setEditingSelected(false);
      setReadings([]);
      setNotice(italian ? "Elemento archiviato." : "Item archived.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (italian ? "Archiviazione non riuscita." : "Unable to archive item."));
    } finally { setSaving(false); }
  }

  async function deleteReading(readingId: string) {
    if (!selectedId || !window.confirm(italian ? "Eliminare questa misurazione?" : "Delete this water reading?")) return;
    setSaving(true); setError(""); setNotice("");
    try {
      await api.delete(`/aquariums/${encodeURIComponent(selectedId)}/readings/${encodeURIComponent(readingId)}`);
      setReadings((current) => current.filter((item) => item.id !== readingId));
      setAquariums((current) => current.map((item) => item.id === selectedId ? {
        ...item,
        _count: { readings: Math.max(0, (item._count?.readings ?? readings.length) - 1) },
        readings: readings.filter((reading) => reading.id !== readingId).slice(0, 1),
      } : item));
      if (editingReadingId === readingId) setEditingReadingId(null);
      setNotice(italian ? "Misurazione eliminata." : "Reading deleted.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (italian ? "Eliminazione non riuscita." : "Unable to delete reading."));
    } finally { setSaving(false); }
  }

  if (loading) return <LoadingState />;
  return <section className="page ecosys-page">
    <header className="page-header"><div>
      <span className="eyebrow">{italian ? "MODULI SPECIALISTICI" : "SPECIALIST MODULES"}</span>
      <h1>{aquariumMode ? (italian ? "Acquari" : "Aquariums") : (italian ? "Voliere" : "Aviaries")}</h1>
      <p>{aquariumMode
        ? (italian ? "Gestisci vasche, volume, tipologia d'acqua e storico dei parametri misurati." : "Manage tanks, volume, water type and measured parameter history.")
        : (italian ? "Organizza gli spazi e assegna gli uccelli registrati al tuo account." : "Organise habitats and assign birds registered in your account.")}</p>
    </div></header>
    {error && <Alert tone="danger">{error}</Alert>}
    {notice && <Alert tone="success">{notice}</Alert>}
    {aquariumMode && <div className="aquarium-workspace">
      <Panel className="aquarium-selector-panel">
        <PanelHeader
          title={showArchived ? (italian ? "Acquari archiviati" : "Archived aquariums") : (italian ? "Seleziona acquario" : "Select aquarium")}
          description={showArchived
            ? (italian ? "I dati e le misurazioni degli acquari archiviati vengono conservati." : "Archived aquariums retain their historical data and readings.")
            : (italian ? "Scegli una vasca per consultare i parametri e gestire le attività." : "Choose a tank to review its parameters and manage its records.")}
          action={<div className="inline-actions">
            <Button size="sm" variant="secondary" onClick={() => setShowArchived((value) => !value)} disabled={saving}>
              {showArchived ? (italian ? "Acquari attivi" : "Active aquariums") : (italian ? "Archiviati" : "Archived")}
            </Button>
            {!showArchived && <Button size="sm" onClick={() => { setEditingSelected(false); setName(""); setWaterType("freshwater"); setVolumeLiters("100"); setShowAquariumModal(true); }}>
              {italian ? "Nuovo acquario" : "New aquarium"}
            </Button>}
          </div>}
        />
        {!showArchived ? <Field label={italian ? "Acquario selezionato" : "Selected aquarium"}>
          <Select value={selectedId} onChange={(event) => { setSelectedId(event.target.value); setAquariumSection("water"); setEditingReadingId(null); setShowReadingModal(false); }}>
            <option value="">{italian ? "Seleziona un acquario" : "Select an aquarium"}</option>
            {aquariums.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.volumeLiters} L</option>)}
          </Select>
        </Field> : aquariums.length ? <div className="ecosys-list aquarium-archived-list">
          {aquariums.map((item) => <article className="ecosys-item" key={item.id}>
            <strong>{item.name}</strong><span>{item.waterType} · {item.volumeLiters} L</span>
            <small>{item._count?.readings ?? 0} {italian ? "misurazioni conservate" : "retained readings"}</small>
            <Button size="sm" variant="secondary" disabled={saving} onClick={async () => {
              setSaving(true); setError(""); setNotice("");
              try {
                await api.post("/aquariums/" + encodeURIComponent(item.id) + "/restore", {});
                setAquariums((current) => current.filter((entry) => entry.id !== item.id));
                setNotice(italian ? "Acquario ripristinato." : "Aquarium restored.");
              } catch (reason) { setError(reason instanceof ApiError ? reason.message : (italian ? "Ripristino non riuscito." : "Unable to restore.")); }
              finally { setSaving(false); }
            }}>{italian ? "Ripristina" : "Restore"}</Button>
          </article>)}
        </div> : <p className="ecosys-empty">{italian ? "Nessun acquario archiviato." : "No archived aquariums."}</p>}
      </Panel>

      {!showArchived && selectedAquarium && <>
        <Panel className="aquarium-overview-panel">
          <PanelHeader
            title={selectedAquarium.name}
            description={(selectedAquarium.waterType === "freshwater" ? (italian ? "Acqua dolce" : "Freshwater") : selectedAquarium.waterType === "saltwater" ? (italian ? "Acqua marina" : "Saltwater") : (italian ? "Acqua salmastra" : "Brackish water")) + " · " + selectedAquarium.volumeLiters + " L"}
            action={<div className="inline-actions">
              <Button size="sm" variant="secondary" onClick={editSelected} disabled={saving}>{italian ? "Modifica" : "Edit"}</Button>
              <Button size="sm" variant="secondary" onClick={() => void archiveSelected()} disabled={saving}>{italian ? "Archivia" : "Archive"}</Button>
              <Button size="sm" onClick={() => { setEditingReadingId(null); setMeasuredAt(inputDateTime()); setTemperatureC(""); setPh(""); setGhDkh(""); setKhDkh(""); setAmmoniaMgL(""); setNitriteMgL(""); setNitrateMgL(""); setSalinityPpt(""); setTdsPpm(""); setShowReadingModal(true); }}>
                {italian ? "Registra misurazione" : "Record reading"}
              </Button>
            </div>}
          />
          <div className="aquarium-overview-meta">
            <div><span>{italian ? "Ultima lettura" : "Latest reading"}</span><strong>{latestReading ? new Date(latestReading.measuredAt).toLocaleString(italian ? "it-IT" : "en-GB") : "—"}</strong></div>
            <div><span>{italian ? "Parametri fuori intervallo" : "Parameters out of range"}</span><strong>{rangedMeasurements.length ? outOfRangeCount : "—"}</strong></div>
            <div><span>{italian ? "Misurazioni registrate" : "Recorded readings"}</span><strong>{selectedAquarium._count?.readings ?? readings.length}</strong></div>
          </div>
          {rangedMeasurements.length > 0 && outOfRangeCount > 0 && <Alert tone="warning">{italian ? "Alcuni valori dell'ultima lettura non rientrano negli intervalli che hai configurato. Verifica i dati e il contesto della vasca." : "Some values in the latest reading are outside the ranges you configured. Review the data and tank context."}</Alert>}
          {!latestReading && <p className="muted-note">{italian ? "Non ci sono ancora misurazioni: registra i primi parametri per iniziare a monitorare l'acqua." : "No readings yet. Record the first parameters to start monitoring the water."}</p>}
        </Panel>

        <nav className="aquarium-section-tabs" role="tablist" aria-label={italian ? "Sezioni acquario" : "Aquarium sections"}>
          {([
            ["water", italian ? "Acqua" : "Water"],
            ["population", italian ? "Popolazione" : "Population"],
            ["maintenance", italian ? "Manutenzione" : "Maintenance"],
            ["health", italian ? "Quarantena e trattamenti" : "Quarantine and treatments"],
            ["breeding", italian ? "Riproduzione" : "Breeding"],
            ["history", italian ? "Storico" : "History"],
          ] as const).map(([key, label]) => <Button key={key} size="sm" variant={aquariumSection === key ? "primary" : "secondary"} aria-selected={aquariumSection === key} role="tab" onClick={() => setAquariumSection(key)}>{label}</Button>)}
        </nav>

        {aquariumSection === "water" && <>
          <Panel className="aquarium-water-panel">
            <PanelHeader title={italian ? "Parametri dell'acqua" : "Water parameters"} description={latestReading
              ? (italian ? "Valori dell'ultima misurazione del " : "Latest reading on ") + new Date(latestReading.measuredAt).toLocaleString(italian ? "it-IT" : "en-GB")
              : (italian ? "I parametri diventano disponibili dopo la prima misurazione." : "Parameters will appear after the first reading.")} />
            <div className="aquarium-parameter-grid">
              {([
                { key: "temperatureC", label: italian ? "Temperatura" : "Temperature", unit: "°C" },
                { key: "ph", label: "pH", unit: "" },
                { key: "ghDkh", label: "GH", unit: "°dGH" },
                { key: "khDkh", label: "KH", unit: "°dKH" },
                { key: "nitrateMgL", label: italian ? "Nitrati" : "Nitrates", unit: "mg/L" },
              ] as const).map(({ key, label, unit }) => {
                const value = latestReading?.[key];
                const range = ranges.find((item) => item.parameter === key);
                const hasRange = Boolean(range && (range.minValue !== null || range.maxValue !== null));
                const numeric = value === null || value === undefined ? null : Number(value);
                const outside = numeric !== null && Number.isFinite(numeric) && Boolean(range) &&
                  ((range!.minValue !== null && numeric < Number(range!.minValue)) || (range!.maxValue !== null && numeric > Number(range!.maxValue)));
                const rangeLabel = hasRange
                  ? (range!.minValue === null ? "—" : String(range!.minValue)) + " – " + (range!.maxValue === null ? "—" : String(range!.maxValue)) + (unit ? " " + unit : "")
                  : (italian ? "Intervallo non configurato" : "No range configured");
                return <article className={"aquarium-parameter-card" + (outside ? " is-outside" : "")} key={key}>
                  <div className="aquarium-parameter-card-heading"><span>{label}</span>
                    {numeric === null ? <Badge tone="neutral">{italian ? "Non misurato" : "Not measured"}</Badge>
                      : outside ? <Badge tone="warning">{italian ? "Fuori intervallo" : "Out of range"}</Badge>
                      : hasRange ? <Badge tone="success">{italian ? "Nel riferimento" : "Within range"}</Badge>
                      : <Badge tone="neutral">{italian ? "Senza soglia" : "No threshold"}</Badge>}
                  </div>
                  <strong className="aquarium-parameter-value">{numeric === null ? "—" : numeric.toLocaleString(italian ? "it-IT" : "en-GB", { maximumFractionDigits: 3 }) + (unit ? " " + unit : "")}</strong>
                  <small>{italian ? "Intervallo" : "Reference range"}: {rangeLabel}</small>
                </article>;
              })}
            </div>
            {!latestReading && <p className="muted-note">{italian ? "I campi non ancora misurati sono indicati con un trattino; non vengono interpretati come valori nella norma." : "Unmeasured fields are shown as dashes and are not treated as normal values."}</p>}
          </Panel>

          <Panel className="ecosys-monitoring aquarium-trend-panel">
            <PanelHeader title={italian ? "Andamento nel tempo" : "Trends over time"} description={italian ? "Seleziona un parametro e un periodo. Il grafico usa solo misurazioni registrate." : "Choose a parameter and time window. The chart uses recorded measurements only."}
              action={<div className="aquarium-chart-controls">
                <Field label={italian ? "Parametro" : "Parameter"}><Select value={chartParameter} onChange={(event) => setChartParameter(event.target.value as Parameter)}>
                  <option value="temperatureC">{italian ? "Temperatura (°C)" : "Temperature (°C)"}</option><option value="ph">pH</option><option value="ghDkh">GH (°dGH)</option><option value="khDkh">KH (°dKH)</option><option value="nitrateMgL">{italian ? "Nitrati (mg/L)" : "Nitrates (mg/L)"}</option>
                </Select></Field>
                <Field label={italian ? "Periodo" : "Period"}><Select value={chartWindow} onChange={(event) => setChartWindow(event.target.value as typeof chartWindow)}>
                  <option value="7d">{italian ? "Ultimi 7 giorni" : "Last 7 days"}</option><option value="30d">{italian ? "Ultimi 30 giorni" : "Last 30 days"}</option><option value="90d">{italian ? "Ultimi 90 giorni" : "Last 90 days"}</option><option value="all">{italian ? "Tutto lo storico" : "All history"}</option>
                </Select></Field>
                <Button size="sm" variant="secondary" onClick={() => void api.download(`/aquariums/${encodeURIComponent(selectedId)}/export.csv`, `acquario-${selectedAquarium.name}-misurazioni.csv`)}>{italian ? "Esporta CSV" : "Export CSV"}</Button>
              </div>}
            />
            <TrendChart readings={readings} parameter={chartParameter} locale={locale} window={chartWindow} ranges={ranges} />
          </Panel>

          <Panel className="ecosys-ranges aquarium-range-panel">
            <PanelHeader title={italian ? "Intervalli di riferimento" : "Reference ranges"} description={italian ? "Imposta soglie personalizzate per questa vasca. Un intervallo non configurato non genera avvisi." : "Set custom thresholds for this tank. Unconfigured ranges do not generate alerts."} />
            <details className="aquarium-form-disclosure">
              <summary>{italian ? "Configura gli intervalli" : "Configure ranges"}</summary>
              <form className="form-grid" onSubmit={saveRanges}>
                {([{key:"temperatureC",label:italian ? "Temperatura (°C)" : "Temperature (°C)"},{key:"ph",label:"pH"},{key:"ghDkh",label:"GH (°dGH)"},{key:"khDkh",label:"KH (°dKH)"},{key:"nitrateMgL",label:italian ? "Nitrati (mg/L)" : "Nitrates (mg/L)"}] as const).map(({key,label}) => <Field label={label} key={key}>
                  <div className="aquarium-range-fields">
                    <Input aria-label={label + (italian ? " minimo" : " minimum")} type="number" step="any" placeholder={italian ? "Min" : "Min"} value={rangeDraft[key].min} onChange={(event) => setRangeDraft((current) => ({...current,[key]:{...current[key],min:event.target.value}}))}/>
                    <Input aria-label={label + (italian ? " massimo" : " maximum")} type="number" step="any" placeholder={italian ? "Max" : "Max"} value={rangeDraft[key].max} onChange={(event) => setRangeDraft((current) => ({...current,[key]:{...current[key],max:event.target.value}}))}/>
                  </div>
                </Field>)}
                <div className="field-span-full"><Button type="submit" disabled={saving}>{italian ? "Salva intervalli" : "Save ranges"}</Button></div>
              </form>
            </details>
          </Panel>

          
          <AquariumManagementPanel key={selectedAquarium.id} aquarium={selectedAquarium} aquariums={aquariums} locale={locale} section="water" />
        </>}

        {aquariumSection !== "water" && <AquariumManagementPanel key={selectedAquarium.id} aquarium={selectedAquarium} aquariums={aquariums} locale={locale} section={aquariumSection} />}
        {aquariumSection === "history" && <Panel className="aquarium-reading-history-panel">
            <PanelHeader title={italian ? "Misurazioni recenti" : "Recent readings"} description={italian ? "Ogni registrazione mantiene data, ora e unità dei parametri." : "Each record keeps its date, time and parameter units."} />
            {readings.length === 0 ? <p className="ecosys-empty">{italian ? "Nessuna misurazione registrata." : "No readings recorded."}</p> :
              <div className="aquarium-reading-cards">{readings.map((reading) => <article className="aquarium-reading-card" key={reading.id}>
                <header><strong>{new Date(reading.measuredAt).toLocaleString(italian ? "it-IT" : "en-GB")}</strong>
                  <span>{ranges.filter((range) => {
                    const value = reading[range.parameter];
                    return value !== null && value !== undefined && ((range.minValue !== null && Number(value) < Number(range.minValue)) || (range.maxValue !== null && Number(value) > Number(range.maxValue)));
                  }).length ? <Badge tone="warning">{italian ? "Fuori intervallo" : "Out of range"}</Badge> : <Badge tone="neutral">{italian ? "Storico" : "History"}</Badge>}</span>
                </header>
                <div className="aquarium-reading-values">
                  <span>{reading.temperatureC ?? "—"} °C</span><span>pH {reading.ph ?? "—"}</span><span>GH {reading.ghDkh ?? "—"} °dGH</span><span>KH {reading.khDkh ?? "—"} °dKH</span>
                  <span>NH₃ {reading.ammoniaMgL ?? "—"} mg/L</span><span>NO₂ {reading.nitriteMgL ?? "—"} mg/L</span><span>NO₃ {reading.nitrateMgL ?? "—"} mg/L</span><span>{italian ? "Salinità" : "Salinity"} {reading.salinityPpt ?? "—"} ppt</span><span>TDS {reading.tdsPpm ?? "—"} ppm</span>
                </div>
                <div className="aquarium-reading-actions">
                  <Button size="sm" variant="secondary" disabled={saving} onClick={() => {
                    setEditingReadingId(reading.id);
                    const date = new Date(reading.measuredAt); date.setMinutes(date.getMinutes() - date.getTimezoneOffset()); setMeasuredAt(date.toISOString().slice(0,16));
                    setTemperatureC(reading.temperatureC === null ? "" : String(reading.temperatureC)); setPh(reading.ph === null ? "" : String(reading.ph));
                    setGhDkh(reading.ghDkh === null ? "" : String(reading.ghDkh)); setKhDkh(reading.khDkh === null ? "" : String(reading.khDkh));
                    setAmmoniaMgL(reading.ammoniaMgL === null ? "" : String(reading.ammoniaMgL)); setNitriteMgL(reading.nitriteMgL === null ? "" : String(reading.nitriteMgL));
                    setNitrateMgL(reading.nitrateMgL === null ? "" : String(reading.nitrateMgL)); setSalinityPpt(reading.salinityPpt === null ? "" : String(reading.salinityPpt));
                    setTdsPpm(reading.tdsPpm === null ? "" : String(reading.tdsPpm)); setShowReadingModal(true);
                  }}>{italian ? "Modifica" : "Edit"}</Button>
                  <Button size="sm" variant="danger" disabled={saving} onClick={() => void deleteReading(reading.id)}>{italian ? "Elimina" : "Delete"}</Button>
                </div>
              </article>)}</div>}
          </Panel>}
      </>}

      {!showArchived && !selectedAquarium && aquariums.length === 0 && <Panel><p className="ecosys-empty">{italian ? "Non hai ancora creato acquari. Crea la prima vasca per iniziare." : "No aquariums yet. Create your first tank to get started."}</p></Panel>}
    </div>}
    {aquariumMode && showAquariumModal && <Modal title={editingSelected ? (italian ? "Modifica acquario" : "Edit aquarium") : (italian ? "Nuovo acquario" : "New aquarium")} onClose={() => { setShowAquariumModal(false); setEditingSelected(false); }}>
        <form className="form-stack aquarium-tank-form" onSubmit={(event) => void createAquarium(event)}>
          <Field label={italian ? "Nome" : "Name"} required><Input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></Field>
          <Field label={italian ? "Tipologia acqua" : "Water type"}>
            <Select value={waterType} onChange={(event) => setWaterType(event.target.value)}><option value="freshwater">{italian ? "Dolce" : "Freshwater"}</option><option value="saltwater">{italian ? "Marina" : "Saltwater"}</option><option value="brackish">{italian ? "Salmastra" : "Brackish"}</option></Select>
          </Field>
          <Field label={italian ? "Volume (litri)" : "Volume (litres")} required><Input type="number" min="0.01" step="0.01" required value={volumeLiters} onChange={(event) => setVolumeLiters(event.target.value)} /></Field>
          <div className="modal-actions"><Button type="button" variant="secondary" onClick={() => { setShowAquariumModal(false); setEditingSelected(false); }}>{italian ? "Annulla" : "Cancel"}</Button><Button type="submit" disabled={saving}>{saving ? (italian ? "Salvataggio…" : "Saving…") : (italian ? "Salva acquario" : "Save aquarium")}</Button></div>
        </form>
      </Modal>}
    {aquariumMode && showReadingModal && <Modal title={editingReadingId ? (italian ? "Modifica misurazione" : "Edit reading") : (italian ? "Nuova misurazione" : "New reading")} onClose={() => { setShowReadingModal(false); setEditingReadingId(null); }}>
        <form className="form-grid aquarium-reading-form" onSubmit={(event) => void createReading(event)}>
          <Field label={italian ? "Data e ora" : "Date and time"} required><Input type="datetime-local" required value={measuredAt} onChange={(event) => setMeasuredAt(event.target.value)} /></Field>
          <Field label="Temperatura (°C)"><Input type="number" min="-5" max="60" step="0.1" value={temperatureC} onChange={(event) => setTemperatureC(event.target.value)} /></Field>
          <Field label="pH"><Input type="number" min="0" max="14" step="0.01" value={ph} onChange={(event) => setPh(event.target.value)} /></Field>
          <Field label="GH (°dGH)"><Input type="number" min="0" max="100" step="0.1" value={ghDkh} onChange={(event) => setGhDkh(event.target.value)} /></Field>
          <Field label="KH (°dKH)"><Input type="number" min="0" max="100" step="0.1" value={khDkh} onChange={(event) => setKhDkh(event.target.value)} /></Field>
          <Field label={italian ? "Ammoniaca (mg/L)" : "Ammonia (mg/L)"}><Input type="number" min="0" step="0.0001" value={ammoniaMgL} onChange={(event) => setAmmoniaMgL(event.target.value)} /></Field>
          <Field label="Nitriti (mg/L)"><Input type="number" min="0" step="0.0001" value={nitriteMgL} onChange={(event) => setNitriteMgL(event.target.value)} /></Field>
          <Field label="Nitrati (mg/L)"><Input type="number" min="0" step="0.001" value={nitrateMgL} onChange={(event) => setNitrateMgL(event.target.value)} /></Field>
          <Field label={italian ? "Salinità (ppt)" : "Salinity (ppt)"}><Input type="number" min="0" max="100" step="0.001" value={salinityPpt} onChange={(event) => setSalinityPpt(event.target.value)} /></Field>
          <Field label="TDS (ppm)"><Input type="number" min="0" step="1" value={tdsPpm} onChange={(event) => setTdsPpm(event.target.value)} /></Field>
          <div className="field-span-full modal-actions">
            <Button type="button" variant="secondary" onClick={() => { setShowReadingModal(false); setEditingReadingId(null); }}>{italian ? "Annulla" : "Cancel"}</Button>
            <Button type="submit" disabled={saving}>{saving ? (italian ? "Salvataggio…" : "Saving…") : editingReadingId ? (italian ? "Aggiorna misurazione" : "Update reading") : (italian ? "Registra misurazione" : "Record reading")}</Button>
          </div>
        </form>
      </Modal>}
    {!aquariumMode && <>
    <div className="ecosys-layout">
      <section className="panel ecosys-form-panel">
        <div className="panel-header"><div><h2>{editingSelected ? (italian ? "Modifica elemento" : "Edit item") : (aquariumMode ? (italian ? "Nuovo acquario" : "New aquarium") : (italian ? "Nuova voliera" : "New aviary"))}</h2></div></div>
        <form className="form-grid" onSubmit={aquariumMode ? createAquarium : createAviary}>
          <label className="field"><span className="field-label">{italian ? "Nome" : "Name"}</span><input className="control" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
          {aquariumMode ? <>
            <label className="field"><span className="field-label">{italian ? "Tipologia acqua" : "Water type"}</span><select className="control" value={waterType} onChange={(e) => setWaterType(e.target.value)}><option value="freshwater">{italian ? "Dolce" : "Freshwater"}</option><option value="saltwater">{italian ? "Marina" : "Saltwater"}</option><option value="brackish">{italian ? "Salmastra" : "Brackish"}</option></select></label>
            <label className="field"><span className="field-label">{italian ? "Volume (litri)" : "Volume (litres)"}</span><input className="control" type="number" min="0.01" step="0.01" required value={volumeLiters} onChange={(e) => setVolumeLiters(e.target.value)} /></label>
          </> : <>
            <label className="field"><span className="field-label">{italian ? "Ambiente" : "Environment"}</span><select className="control" value={environment} onChange={(e) => setEnvironment(e.target.value)}><option value="indoor">{italian ? "Interno" : "Indoor"}</option><option value="outdoor">{italian ? "Esterno" : "Outdoor"}</option><option value="mixed">{italian ? "Misto" : "Mixed"}</option></select></label>
            <label className="field"><span className="field-label">{italian ? "Capienza" : "Capacity"}</span><input className="control" type="number" min="1" step="1" value={capacity} onChange={(e) => setCapacity(e.target.value)} /></label>
          </>}
          <div className="ecosys-form-actions"><Button type="submit" disabled={saving}>{saving ? (italian ? "Salvataggio…" : "Saving…") : (editingSelected ? (italian ? "Salva modifiche" : "Save changes") : (italian ? "Crea" : "Create"))}</Button>
            {editingSelected && <Button type="button" variant="secondary" disabled={saving} onClick={() => { setEditingSelected(false); setName(""); setCapacity(""); }}>{italian ? "Annulla" : "Cancel"}</Button>}</div>
        </form>
      </section>
      <section className="panel">
        <div className="panel-header"><div><h2>{showArchived ? (italian ? "Elementi archiviati" : "Archived items") : (aquariumMode ? (italian ? "Acquari registrati" : "Registered aquariums") : (italian ? "Voliere registrate" : "Registered aviaries"))}</h2></div><Button size="sm" variant="secondary" disabled={saving} onClick={() => setShowArchived((value) => !value)}>{showArchived ? (italian ? "Torna agli attivi" : "Show active") : (italian ? "Mostra archiviati" : "Show archived")}</Button></div>
        {aquariumMode ? aquariums.length === 0 ? <p className="ecosys-empty">{showArchived ? (italian ? "Nessun acquario archiviato." : "No archived aquariums.") : (italian ? "Non hai ancora creato acquari." : "No aquariums yet.")}</p> :
          <div className="ecosys-list">{aquariums.map((item) => <div className="ecosys-item" key={item.id}><strong>{item.name}</strong><span>{item.waterType} · {item.volumeLiters} L</span><small>{item._count?.readings ?? 0} {italian ? "misurazioni conservate" : "retained readings"}</small>{showArchived && <Button size="sm" disabled={saving} onClick={async () => { setSaving(true); setError(""); try { await api.post("/aquariums/" + encodeURIComponent(item.id) + "/restore", {}); setAquariums((current) => current.filter((entry) => entry.id !== item.id)); setNotice(italian ? "Acquario ripristinato." : "Aquarium restored."); } catch (reason) { setError(reason instanceof ApiError ? reason.message : (italian ? "Ripristino non riuscito." : "Unable to restore.")); } finally { setSaving(false); } }}>{italian ? "Ripristina" : "Restore"}</Button>}</div>)}</div>
          : aviaries.length === 0 ? <p className="ecosys-empty">{showArchived ? (italian ? "Nessuna voliera archiviata." : "No archived aviaries.") : (italian ? "Non hai ancora creato voliere." : "No aviaries yet.")}</p> :
          <div className="ecosys-list">{aviaries.map((item) => <div className="ecosys-item" key={item.id}><strong>{item.name}</strong><span>{item.environment}</span><small>{item._count?.birds ?? 0}/{item.capacity ?? "∞"} {italian ? "uccelli" : "birds"} · {item.capacityRemaining == null || item.capacity === null ? (italian ? "senza limite" : "unlimited") : (italian ? "liberi: " : "free: ") + item.capacityRemaining}</small>{showArchived && <Button size="sm" disabled={saving} onClick={async () => { setSaving(true); setError(""); try { await api.post("/aviaries/" + encodeURIComponent(item.id) + "/restore", {}); setAviaries((current) => current.filter((entry) => entry.id !== item.id)); setNotice(italian ? "Voliera ripristinata con le associazioni originali." : "Aviary restored with its original bird assignments."); } catch (reason) { setError(reason instanceof ApiError ? reason.message : (italian ? "Ripristino non riuscito." : "Unable to restore.")); } finally { setSaving(false); } }}>{italian ? "Ripristina" : "Restore"}</Button>}</div>)}</div>}
      </section>
    </div>
    {!showArchived && !aquariumMode && selectedAviary && <section className="panel ecosys-details">
      <div className="panel-header"><div><h2>{italian ? "Uccelli nella voliera" : "Birds in this aviary"}</h2><p>{selectedAviary.name} · {selectedAviary._count?.birds ?? 0}/{selectedAviary.capacity ?? "∞"} {italian ? "posti occupati" : "occupied"} · {selectedAviary.capacity === null ? (italian ? "capienza illimitata" : "unlimited capacity") : (italian ? "posti liberi: " : "available: ") + Math.max(0, selectedAviary.capacity - (selectedAviary._count?.birds ?? 0))}</p></div><div className="inline-actions"><Button size="sm" variant="secondary" disabled={saving} onClick={editSelected}>{italian ? "Modifica voliera" : "Edit aviary"}</Button><Button size="sm" variant="secondary" disabled={saving} onClick={() => void archiveSelected()}>{italian ? "Archivia" : "Archive"}</Button></div></div>
      {birds.length === 0 ? <p className="ecosys-empty">{italian ? "Prima registra gli uccelli nella sezione Animali." : "Add bird records in the Animals section first."}</p> :
        <form onSubmit={saveBirds} className="ecosys-bird-form">
          <div className="ecosys-bird-picker">{birds.map((bird) => <label key={bird.id} className="checkbox-field"><input type="checkbox" checked={selectedBirdIds.includes(bird.id)} onChange={(event) => setSelectedBirdIds((current) => event.target.checked ? [...current, bird.id] : current.filter((id) => id !== bird.id))} /><span><strong>{bird.name}</strong><small>{bird.species}</small></span></label>)}</div>
          <Button type="submit" disabled={saving}>{italian ? "Salva assegnazioni" : "Save assignments"}</Button>
        </form>}
      <div className="ecosys-history"><h3>{italian ? "Registro spostamenti e assegnazioni" : "Movement and assignment history"}</h3>
        {movements.length === 0 ? <p className="ecosys-empty">{italian ? "Nessuno spostamento registrato." : "No movements recorded."}</p> : movements.map((movement) => <div className="ecosys-reading" key={movement.id}><strong>{movement.animal.name} · {movement.fromAviary?.name ?? (italian ? "Esterno" : "Outside")} → {movement.toAviary?.name ?? (italian ? "Uscita" : "Departed")}</strong><span>{new Date(movement.occurredAt).toLocaleString(italian ? "it-IT" : "en-GB")}</span></div>)}
      </div>
      <form className="form-grid" onSubmit={addAviaryNote}><h3>{italian ? "Nota o intervento sulla voliera" : "Aviary note or intervention"}</h3><label className="field"><span className="field-label">{italian ? "Titolo" : "Title"}</span><input className="control" maxLength={160} value={noteTitle} onChange={(event) => setNoteTitle(event.target.value)} /></label><label className="field"><span className="field-label">{italian ? "Descrizione" : "Description"}</span><textarea className="control" required maxLength={10000} value={noteBody} onChange={(event) => setNoteBody(event.target.value)} /></label><Button type="submit" disabled={saving}>{italian ? "Aggiungi nota" : "Add note"}</Button></form>
      <div className="ecosys-history"><h3>{italian ? "Note e interventi" : "Notes and interventions"}</h3>{aviaryNotes.map((note) => <div className="ecosys-reading" key={note.id}><strong>{note.title || (italian ? "Nota" : "Note")}</strong><span>{new Date(note.occurredAt).toLocaleString(italian ? "it-IT" : "en-GB")}</span><p>{note.body}</p><div className="inline-actions"><Button size="sm" variant="danger" disabled={saving} onClick={() => void deleteAviaryNote(note.id)}>{italian ? "Elimina" : "Delete"}</Button></div></div>)}</div>
    </section>}
    {!showArchived && !aquariumMode && <BirdManagementPanel locale={locale} birds={birds} aviaryId={selectedAviary?.id ?? null} navigate={navigate} />}
    </>}
  </section>;
}


function TrendChart({ readings, parameter, locale, window: chartWindow, ranges }: { readings: Reading[]; parameter: Parameter; locale: Locale; window: "7d" | "30d" | "90d" | "all"; ranges: ParameterRange[] }) {
  const cutoff = chartWindow === "all" ? null : Date.now() - Number(chartWindow.replace("d", "")) * 24 * 60 * 60 * 1000;
  const values = [...readings].reverse().map((reading) => ({ date: reading.measuredAt, value: reading[parameter] === null ? null : Number(reading[parameter]) })).filter((item): item is { date: string; value: number } => item.value !== null && Number.isFinite(item.value) && (cutoff === null || new Date(item.date).getTime() >= cutoff));
  if (values.length < 2) return <div className="ecosys-chart-empty"><p className="ecosys-empty">{locale === "it" ? "Nel periodo selezionato servono almeno due misurazioni del parametro." : "At least two readings of this parameter are needed in the selected period."}</p><small>{locale === "it" ? "Puoi cambiare intervallo o consultare lo storico completo." : "Change the time window or review the full history."}</small></div>;
  const min = Math.min(...values.map((item) => item.value));
  const max = Math.max(...values.map((item) => item.value));
  const unit = parameter === "temperatureC" ? " °C" : parameter === "ghDkh" ? " °dGH" : parameter === "khDkh" ? " °dKH" : parameter === "nitrateMgL" ? " mg/L" : "";
  const reference = ranges.find((item) => item.parameter === parameter);
  const span = max - min || 1;
  const points = values.map((item, index) => ({ x: 8 + index * 584 / (values.length - 1), y: 112 - (item.value - min) / span * 96 }));
  const path = points.map((point, index) => (index ? "L" : "M") + point.x.toFixed(1) + " " + point.y.toFixed(1)).join(" ");
  return <div className="ecosys-trend">
    <svg viewBox="0 0 600 132" role="img" aria-label={(locale === "it" ? "Grafico andamento " : "Trend chart ") + parameter + unit}>
      <title>{(locale === "it" ? "Andamento " : "Trend for ") + parameter}</title>
      <path d="M8 16H592 M8 64H592 M8 112H592" stroke="currentColor" opacity=".15" fill="none"/>
      <path d={path} stroke="currentColor" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
      {points.map((point,index)=><circle key={index} cx={point.x} cy={point.y} r="3" fill="currentColor"/>)}
    </svg>
    <div className="ecosys-trend-summary"><span><small>Min</small><strong>{min}{unit}</strong></span><span><small>Max</small><strong>{max}{unit}</strong></span><span><small>{locale === "it" ? "Misure" : "Readings"}</small><strong>{values.length}</strong></span></div>
    {reference && (reference.minValue !== null || reference.maxValue !== null) && <small>{locale === "it" ? "Intervallo configurato" : "Configured range"}: {reference.minValue ?? "—"} – {reference.maxValue ?? "—"}{unit}</small>}
    <small>{new Date(values[0]!.date).toLocaleDateString(locale === "it" ? "it-IT" : "en-GB")} → {new Date(values[values.length-1]!.date).toLocaleDateString(locale === "it" ? "it-IT" : "en-GB")}</small>
  </div>;
}
