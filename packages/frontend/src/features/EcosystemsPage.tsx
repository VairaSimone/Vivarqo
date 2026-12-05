import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import type { Locale } from "../lib/domain";
import { Alert, Badge, Button, Field, Input, LoadingState, Modal, Panel, PanelHeader, Select } from "../components/ui";
import { requestConfirmation } from "../components/GlobalDialogHost";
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
  const [assignedBirdIds, setAssignedBirdIds] = useState<string[]>([]);
  const [assignmentsLoaded, setAssignmentsLoaded] = useState(false);
  const [aviarySection, setAviarySection] = useState<"birds" | "pairs" | "maintenance" | "history">("birds");
  const [showAviaryModal, setShowAviaryModal] = useState(false);
  const [showAquariumModal, setShowAquariumModal] = useState(false);
  const [assignmentOpen, setAssignmentOpen] = useState(false);
  const [showReadingModal, setShowReadingModal] = useState(false);
  const [aquariumSection, setAquariumSection] = useState<"water" | "population" | "feeding" | "maintenance" | "health" | "breeding" | "fry" | "history">("water");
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
    const query = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?")) : "");
    const requestedId = query.get("id");
    if (requestedId) {
      if (loading) return;
      const collection = aquariumMode ? aquariums : aviaries;
      if (collection.some((item) => item.id === requestedId)) setSelectedId(requestedId);
      navigate(aquariumMode ? "/aquariums" : "/aviaries");
      return;
    }
    if (query.get("create") === "1") {
      setEditingSelected(false);
      if (aquariumMode) {
        setName("");
        setWaterType("freshwater");
        setVolumeLiters("100");
        setShowAquariumModal(true);
        navigate("/aquariums");
      } else {
        setName("");
        setEnvironment("indoor");
        setCapacity("");
        setShowAviaryModal(true);
        navigate("/aviaries");
      }
      return;
    }

    if (aquariumMode && query.get("reading") === "1") {
      if (loading) return;
      if (!selectedId) {
        if (aquariums.length === 0) {
          setEditingSelected(false);
          setName("");
          setWaterType("freshwater");
          setVolumeLiters("100");
          setShowAquariumModal(true);
          navigate("/aquariums");
        }
        return;
      }
      setEditingReadingId(null);
      setMeasuredAt(inputDateTime());
      setTemperatureC(""); setPh(""); setGhDkh(""); setKhDkh("");
      setAmmoniaMgL(""); setNitriteMgL(""); setNitrateMgL("");
      setSalinityPpt(""); setTdsPpm("");
      setShowReadingModal(true);
      navigate("/aquariums");
      return;
    }

    if (aquariumMode && query.get("section") === "population") {
      if (loading || !selectedId) return;
      setAquariumSection("population");
      navigate("/aquariums");
      return;
    }

    if (!aquariumMode && query.get("assign") === "1") {
      if (loading) return;
      if (!selectedId) {
        if (aviaries.length === 0) {
          setEditingSelected(false);
          setName("");
          setEnvironment("indoor");
          setCapacity("");
          setShowAviaryModal(true);
          navigate("/aviaries");
        }
        return;
      }
      setAviarySection("birds");
      setAssignmentOpen(true);
      navigate("/aviaries");
      return;
    }

    if (!aquariumMode && query.get("section") === "pairs") {
      if (loading || !selectedId) return;
      setAviarySection("pairs");
      navigate("/aviaries");
    }
  }, [path, aquariumMode, selectedId, loading, aquariums.length, aviaries.length, navigate]);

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
    if (aquariumMode || !selectedId) { setSelectedBirdIds([]); setAssignedBirdIds([]); setAssignmentsLoaded(!aquariumMode); return; }
    let active = true;
    setAssignmentsLoaded(false);
    setSelectedBirdIds([]);
    api.get<{ birds: Bird[] }>(`/aviaries/${encodeURIComponent(selectedId)}/birds`)
      .then((result) => { if (active) { const ids = result.birds.map((bird) => bird.id); setSelectedBirdIds(ids); setAssignedBirdIds(ids); setAssignmentsLoaded(true); } })
      .catch((reason: unknown) => { if (active) { setError(reason instanceof ApiError ? reason.message : (italian ? "Impossibile caricare gli uccelli." : "Unable to load birds.")); } });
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
        setShowAviaryModal(false);
        setNotice(italian ? "Voliera aggiornata." : "Aviary updated.");
      } else {
        const result = await api.post<{ aviary: Aviary }>("/aviaries", payload);
        setAviaries((current) => [...current, result.aviary].sort((a, b) => a.name.localeCompare(b.name)));
        setSelectedId(result.aviary.id); setName(""); setCapacity(""); setEditingSelected(false); setShowAviaryModal(false); setAviarySection("birds"); setNotice(italian ? "Voliera creata." : "Aviary created.");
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
      setAssignedBirdIds(selectedBirdIds);
      setAssignmentsLoaded(true);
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
    const note = aviaryNotes.find((item) => item.id === noteId);
    const confirmed = await requestConfirmation({
      title: italian ? "Elimina nota della voliera" : "Delete aviary note",
      description: italian
        ? <>Vuoi eliminare la nota <strong>{note?.title || "senza titolo"}</strong>?</>
        : <>Delete the note <strong>{note?.title || "untitled"}</strong>?</>,
      confirmLabel: italian ? "Elimina nota" : "Delete note",
      cancelLabel: italian ? "Annulla" : "Cancel"
    });
    if (!confirmed) return;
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
      setShowAviaryModal(true);
      setName(selectedAviary.name);
      setEnvironment(selectedAviary.environment);
      setCapacity(selectedAviary.capacity === null ? "" : String(selectedAviary.capacity));
    }
  }

  async function archiveSelected() {
    const label = aquariumMode ? selectedAquarium?.name : selectedAviary?.name;
    if (!selectedId || !label) return;
    const confirmed = await requestConfirmation({
      title: italian ? (aquariumMode ? "Archivia acquario" : "Archivia voliera") : (aquariumMode ? "Archive aquarium" : "Archive aviary"),
      description: italian
        ? <>Vuoi archiviare <strong>{label}</strong>? I dati storici verranno conservati.</>
        : <>Archive <strong>{label}</strong>? Historical records will be retained.</>,
      confirmLabel: italian ? "Archivia" : "Archive",
      cancelLabel: italian ? "Annulla" : "Cancel"
    });
    if (!confirmed) return;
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
    if (!selectedId) return;
    const reading = readings.find((item) => item.id === readingId);
    const confirmed = await requestConfirmation({
      title: italian ? "Elimina misurazione acqua" : "Delete water reading",
      description: italian
        ? <>Vuoi eliminare la misurazione del <strong>{reading?.measuredAt ? new Date(reading.measuredAt).toLocaleString("it-IT") : "record selezionato"}</strong>? I valori storici dell'acquario verranno aggiornati.</>
        : <>Delete the reading from <strong>{reading?.measuredAt ? new Date(reading.measuredAt).toLocaleString("en-GB") : "the selected record"}</strong>? The aquarium's historical values will be updated.</>,
      confirmLabel: italian ? "Elimina misurazione" : "Delete reading",
      cancelLabel: italian ? "Annulla" : "Cancel"
    });
    if (!confirmed) return;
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
            ["feeding", italian ? "Alimentazione" : "Feeding"],
            ["maintenance", italian ? "Manutenzione" : "Maintenance"],
            ["health", italian ? "Quarantena e trattamenti" : "Quarantine and treatments"],
            ["breeding", italian ? "Riproduzione" : "Breeding"],
            ["fry", italian ? "Avannotti" : "Fry"],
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
          <Field label="Volume (L)" required>
            <Input type="number" min="0.01" step="0.01" required value={volumeLiters} onChange={(event) => setVolumeLiters(event.target.value)} />
          </Field>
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
      <div className="aviary-workspace">
        <Panel className="aviary-selector-panel">
          <PanelHeader title={showArchived ? (italian ? "Voliere archiviate" : "Archived aviaries") : (italian ? "Seleziona voliera" : "Select aviary")}
            description={showArchived ? (italian ? "Le assegnazioni e lo storico vengono conservati quando una voliera viene archiviata." : "Assignments and history are retained when an aviary is archived.") : (italian ? "Seleziona uno spazio per consultare capienza, uccelli e registri." : "Choose a space to review capacity, birds and records.")}
            action={<div className="inline-actions"><Button size="sm" variant="secondary" disabled={saving} onClick={() => setShowArchived((value) => !value)}>{showArchived ? (italian ? "Voliere attive" : "Active aviaries") : (italian ? "Archiviate" : "Archived")}</Button>{!showArchived && <Button size="sm" onClick={() => { setEditingSelected(false); setName(""); setEnvironment("indoor"); setCapacity(""); setShowAviaryModal(true); }}>{italian ? "Nuova voliera" : "New aviary"}</Button>}</div>} />
          {!showArchived ? <Field label={italian ? "Voliera selezionata" : "Selected aviary"}><Select value={selectedId} onChange={(event) => { setSelectedId(event.target.value); setAviarySection("birds"); }}><option value="">{italian ? "Seleziona una voliera" : "Select an aviary"}</option>{aviaries.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field>
            : aviaries.length ? <div className="aviary-archived-list">{aviaries.map((item) => <article className="aviary-archived-card" key={item.id}><div><strong>{item.name}</strong><span>{item.environment} · {item._count?.birds ?? 0} {italian ? "uccelli nello storico" : "birds in history"}</span></div><Button size="sm" variant="secondary" disabled={saving} onClick={async () => {
              setSaving(true); setError(""); setNotice("");
              try { await api.post(`/aviaries/${encodeURIComponent(item.id)}/restore`, {}); setAviaries((current) => current.filter((entry) => entry.id !== item.id)); setNotice(italian ? "Voliera ripristinata con le associazioni originali." : "Aviary restored with its original bird assignments."); }
              catch (reason) { setError(reason instanceof ApiError ? reason.message : (italian ? "Ripristino non riuscito." : "Unable to restore.")); }
              finally { setSaving(false); }
            }}>{italian ? "Ripristina" : "Restore"}</Button></article>)}</div>
            : <p className="ecosys-empty">{italian ? "Nessuna voliera archiviata." : "No archived aviaries."}</p>}
        </Panel>

        {!showArchived && selectedAviary && <>
          <Panel className="aviary-overview-panel">
            <PanelHeader title={selectedAviary.name}
              description={selectedAviary.environment === "indoor" ? (italian ? "Ambiente interno" : "Indoor environment") : selectedAviary.environment === "outdoor" ? (italian ? "Ambiente esterno" : "Outdoor environment") : (italian ? "Ambiente misto" : "Mixed environment")}
              action={<details className="aviary-overflow-menu"><summary aria-label={italian ? "Azioni voliera" : "Aviary actions"}>{italian ? "Azioni" : "Actions"} <span aria-hidden="true">▾</span></summary><div role="group" aria-label={italian ? "Azioni voliera" : "Aviary actions"}><Button size="sm" variant="secondary" onClick={editSelected} disabled={saving}>{italian ? "Modifica" : "Edit"}</Button><Button size="sm" variant="danger" onClick={() => void archiveSelected()} disabled={saving}>{italian ? "Archivia" : "Archive"}</Button></div></details>} />
            <div className="aviary-capacity">
              <div className="aviary-capacity-heading"><div><span>{italian ? "Capienza occupata" : "Occupied capacity"}</span><strong>{assignedBirdIds.length} / {selectedAviary.capacity ?? "∞"}</strong></div><div className="aviary-capacity-remaining"><span>{italian ? "Posti liberi" : "Available spaces"}</span><strong>{selectedAviary.capacity === null ? "∞" : Math.max(0, selectedAviary.capacity - assignedBirdIds.length)}</strong></div></div>
              {selectedAviary.capacity !== null && <div className={"aviary-capacity-track" + (assignedBirdIds.length > selectedAviary.capacity ? " is-over" : "")} role="progressbar" aria-label={italian ? "Capienza occupata" : "Occupied capacity"} aria-valuemin={0} aria-valuemax={selectedAviary.capacity} aria-valuenow={Math.min(assignedBirdIds.length, selectedAviary.capacity)}><span style={{ width: `${Math.min(100, assignedBirdIds.length / Math.max(1, selectedAviary.capacity) * 100)}%` }} /></div>}
              <p className={selectedAviary.capacity !== null && assignedBirdIds.length >= selectedAviary.capacity ? "aviary-capacity-status is-warning" : "aviary-capacity-status"}>{!assignmentsLoaded ? (italian ? "Caricamento assegnazioni…" : "Loading assignments…") : selectedAviary.capacity === null ? (italian ? "Capienza non limitata." : "No capacity limit configured.") : assignedBirdIds.length > selectedAviary.capacity ? (italian ? `Capienza superata di ${assignedBirdIds.length - selectedAviary.capacity} uccelli.` : `Capacity exceeded by ${assignedBirdIds.length - selectedAviary.capacity} birds.`) : assignedBirdIds.length === selectedAviary.capacity ? (italian ? "Capienza esaurita." : "Capacity reached.") : italian ? `Ancora ${selectedAviary.capacity - assignedBirdIds.length} posti disponibili.` : `${selectedAviary.capacity - assignedBirdIds.length} spaces available.`}</p>
            </div>
            <div className="aviary-overview-stats"><div><span>{italian ? "Uccelli assegnati" : "Assigned birds"}</span><strong>{assignedBirdIds.length}</strong></div><div><span>{italian ? "Uccelli registrati" : "Registered birds"}</span><strong>{birds.length}</strong></div></div>
          </Panel>

          <nav className="aviary-section-tabs" role="tablist" aria-label={italian ? "Sezioni voliera" : "Aviary sections"}>
            {([["birds", italian ? "Uccelli e assegnazioni" : "Birds and assignments"], ["pairs", italian ? "Coppie riproduttive" : "Breeding pairs"], ["maintenance", italian ? "Manutenzione" : "Maintenance"], ["history", italian ? "Note e storico" : "Notes and history"]] as const).map(([key, label]) => <Button key={key} size="sm" variant={aviarySection === key ? "primary" : "secondary"} role="tab" aria-selected={aviarySection === key} onClick={() => setAviarySection(key)}>{label}</Button>)}
          </nav>

          {aviarySection === "birds" && <>
            <Panel className="aviary-birds-panel">
              <PanelHeader title={italian ? "Uccelli assegnati" : "Assigned birds"} description={italian ? "Ogni soggetto mantiene la propria scheda individuale." : "Each bird keeps its own individual record."} />
              {selectedBirdIds.length === 0 ? <p className="ecosys-empty">{italian ? "Nessun uccello assegnato a questa voliera." : "No birds assigned to this aviary."}</p> : <div className="aviary-bird-grid">{birds.filter((bird) => assignedBirdIds.includes(bird.id)).map((bird) => <article className="aviary-bird-card" key={bird.id}><div className="aviary-bird-card-heading"><strong>{bird.name}</strong><span>{bird.sex === "male" ? (italian ? "Maschio" : "Male") : bird.sex === "female" ? (italian ? "Femmina" : "Female") : (italian ? "Sesso non indicato" : "Sex not recorded")}</span></div><p>{bird.species}</p><small>{bird.identifier ? (italian ? "Identificativo: " : "Identifier: ") + bird.identifier : (italian ? "Identificativo non indicato" : "No identifier recorded")}</small><Button size="sm" variant="secondary" onClick={() => navigate(`/animals/${bird.id}`)}>{italian ? "Apri scheda" : "Open record"}</Button></article>)}</div>}
              <details className="aviary-form-disclosure" open={assignmentOpen} onToggle={(event) => setAssignmentOpen(event.currentTarget.open)}><summary>{italian ? "Assegna uccelli" : "Assign birds"}</summary>
                <form className="form-grid aviary-assignment-form" onSubmit={(event) => void saveBirds(event)}>
                  <div className="aviary-assignment-capacity"><div><span>{italian ? "Disponibilità attuale" : "Current availability"}</span><strong>{!assignmentsLoaded ? "—" : selectedAviary.capacity === null ? "∞" : Math.max(0, selectedAviary.capacity - assignedBirdIds.length)}</strong></div><div><span>{italian ? "Nuova occupazione" : "New occupancy"}</span><strong>{selectedBirdIds.length} / {selectedAviary.capacity ?? "∞"}</strong></div><div><span>{italian ? "Posti dopo il salvataggio" : "Spaces after saving"}</span><strong>{selectedAviary.capacity === null ? "∞" : selectedAviary.capacity - selectedBirdIds.length}</strong></div></div>
                  {selectedAviary.capacity !== null && selectedBirdIds.length > selectedAviary.capacity && <Alert tone="warning">{italian ? "La selezione supera la capienza configurata. Verifica il numero di soggetti prima di salvare." : "The selection exceeds configured capacity. Review the number of birds before saving."}</Alert>}
                  {birds.length === 0 ? <p className="ecosys-empty">{italian ? "Prima registra gli uccelli nella sezione Animali." : "Add bird records in the Animals section first."}</p> : <div className="aviary-bird-picker">{birds.map((bird) => <label key={bird.id} className="checkbox-field"><input type="checkbox" checked={selectedBirdIds.includes(bird.id)} onChange={(event) => setSelectedBirdIds((current) => event.target.checked ? [...current, bird.id] : current.filter((id) => id !== bird.id))} /><span><strong>{bird.name}</strong><small>{bird.species}{bird.identifier ? ` · ${bird.identifier}` : ""}</small></span></label>)}</div>}
                  <Button type="submit" disabled={saving || !assignmentsLoaded || birds.length === 0}>{saving ? (italian ? "Salvataggio…" : "Saving…") : (italian ? "Salva assegnazioni" : "Save assignments")}</Button>
                </form>
              </details>
            </Panel>
            <BirdManagementPanel locale={locale} birds={birds.filter((bird) => assignedBirdIds.includes(bird.id))} assignedBirdIds={assignedBirdIds} aviaryId={selectedAviary.id} section="birds" navigate={navigate} />
          </>}
          {aviarySection === "pairs" && <BirdManagementPanel locale={locale} birds={birds.filter((bird) => assignedBirdIds.includes(bird.id))} assignedBirdIds={assignedBirdIds} aviaryId={selectedAviary.id} section="pairs" navigate={navigate} />}
          {aviarySection === "maintenance" && <BirdManagementPanel locale={locale} birds={birds.filter((bird) => assignedBirdIds.includes(bird.id))} assignedBirdIds={assignedBirdIds} aviaryId={selectedAviary.id} section="maintenance" navigate={navigate} />}
          {aviarySection === "history" && <Panel className="aviary-history-panel">
            <PanelHeader title={italian ? "Note e storico" : "Notes and history"} description={italian ? "Spostamenti e note sono ordinati per data, dal più recente." : "Movements and notes are ordered by date, newest first."} />
            <details className="aviary-form-disclosure"><summary>{italian ? "Aggiungi nota" : "Add note"}</summary><form className="form-grid aviary-form-grid" onSubmit={(event) => void addAviaryNote(event)}><Field label={italian ? "Titolo" : "Title"}><Input maxLength={160} value={noteTitle} onChange={(event) => setNoteTitle(event.target.value)} /></Field><Field label={italian ? "Descrizione" : "Description"} required><textarea className="control" required maxLength={10000} value={noteBody} onChange={(event) => setNoteBody(event.target.value)} /></Field><Button type="submit" disabled={saving}>{italian ? "Salva nota" : "Save note"}</Button></form></details>
            {movements.length === 0 && aviaryNotes.length === 0 ? <p className="ecosys-empty">{italian ? "Nessun movimento o nota registrati." : "No movements or notes recorded."}</p> : <ol className="aviary-timeline">{[...movements.map((movement) => ({ id: movement.id, occurredAt: movement.occurredAt, kind: "movement" as const, title: movement.animal.name, detail: `${movement.fromAviary?.name ?? (italian ? "Esterno" : "Outside")} → ${movement.toAviary?.name ?? (italian ? "Uscita" : "Departed")}`, notes: movement.notes, animalId: movement.animal.id })), ...aviaryNotes.map((note) => ({ id: note.id, occurredAt: note.occurredAt, kind: "note" as const, title: note.title || (italian ? "Nota" : "Note"), detail: note.body, notes: null, animalId: null }))].sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()).map((record) => <li key={record.kind + record.id}><time dateTime={record.occurredAt}>{new Date(record.occurredAt).toLocaleString(italian ? "it-IT" : "en-GB")}</time><div><strong>{record.kind === "movement" ? (italian ? "Spostamento · " : "Movement · ") : ""}{record.title}</strong><span>{record.detail}</span>{record.notes && <p>{record.notes}</p>}{record.animalId && <Button size="sm" variant="secondary" onClick={() => navigate(`/animals/${record.animalId}`)}>{italian ? "Apri scheda animale" : "Open animal record"}</Button>}{record.kind === "note" && <Button size="sm" variant="danger" disabled={saving} onClick={() => void deleteAviaryNote(record.id)}>{italian ? "Elimina nota" : "Delete note"}</Button>}</div></li>)}</ol>}
          </Panel>}
        </>}
        {!showArchived && !selectedAviary && aviaries.length === 0 && <Panel><p className="ecosys-empty">{italian ? "Non hai ancora creato voliere. Crea la prima per iniziare ad assegnare uccelli." : "No aviaries yet. Create your first one to start assigning birds."}</p></Panel>}
      </div>
      {showAviaryModal && <Modal title={editingSelected ? (italian ? "Modifica voliera" : "Edit aviary") : (italian ? "Nuova voliera" : "New aviary")} onClose={() => { setShowAviaryModal(false); setEditingSelected(false); }}>
        <form className="form-stack aviary-editor-form" onSubmit={(event) => void createAviary(event)}>
          <Field label={italian ? "Nome" : "Name"} required><Input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></Field>
          <Field label={italian ? "Ambiente" : "Environment"}><Select value={environment} onChange={(event) => setEnvironment(event.target.value)}><option value="indoor">{italian ? "Interno" : "Indoor"}</option><option value="outdoor">{italian ? "Esterno" : "Outdoor"}</option><option value="mixed">{italian ? "Misto" : "Mixed"}</option></Select></Field>
          <Field label={italian ? "Capienza (numero di uccelli)" : "Capacity (number of birds)"}><Input type="number" min="1" step="1" value={capacity} onChange={(event) => setCapacity(event.target.value)} /></Field>
          <div className="modal-actions"><Button type="button" variant="secondary" onClick={() => { setShowAviaryModal(false); setEditingSelected(false); }}>{italian ? "Annulla" : "Cancel"}</Button><Button type="submit" disabled={saving}>{saving ? (italian ? "Salvataggio…" : "Saving…") : (editingSelected ? (italian ? "Salva modifiche" : "Save changes") : (italian ? "Crea voliera" : "Create aviary"))}</Button></div>
        </form>
      </Modal>}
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
