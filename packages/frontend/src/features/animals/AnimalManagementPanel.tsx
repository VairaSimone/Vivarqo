import { useEffect, useMemo, useState } from "react";
import { api, ApiError } from "../../lib/api";
import { Alert, Button, Field, Input, Panel, PanelHeader, Select, Textarea, useToast } from "../../components/ui";
import { requestConfirmation } from "../../components/GlobalDialogHost";
import type { Locale } from "../../lib/domain";
import { getLocationDescendantIds, getLocationPath } from "./location-tree";

type EnvironmentProfile = { temperatureMinC?: number | null; temperatureMaxC?: number | null; humidityMinPct?: number | null; humidityMaxPct?: number | null; lighting?: string | null; photoperiodHours?: number | null; notes?: string | null };
type Location = { id: string; name: string; kind: string; parentId: string | null; sortOrder: number; isActive: boolean; environmentProfile?: EnvironmentProfile | null; _count?: { animals: number; children: number } };
type Animal = { id: string; name: string; species: string; identifier?: string | null; locationId?: string | null; status: string };

export function AnimalManagementPanel({ locale, scope = "all", onDataChange }: {
  locale: Locale;
  scope?: "all" | "reptiles";
  onDataChange?: (locations: Location[], animals: Animal[]) => void;
}) {
  const it = locale === "it";
  const labels: Record<string, string> = it
    ? { room: "Stanza", rack: "Rack", shelf: "Ripiano", container: scope === "reptiles" ? "Terrario / box" : "Contenitore", structure: "Struttura", aviary: "Voliera", cage: "Gabbia", aquarium: "Acquario", tank: "Vasca", home: "Abitazione", area: "Area" }
    : { room: "Room", rack: "Rack", shelf: "Shelf", container: scope === "reptiles" ? "Enclosure / box" : "Container", structure: "Structure", aviary: "Aviary", cage: "Cage", aquarium: "Aquarium", tank: "Tank", home: "Home", area: "Area" };
  const parentKinds: Record<string, string[]> = scope === "reptiles"
    ? { room: [], rack: ["room"], shelf: ["rack"], container: ["shelf"] }
    : { room: ["home"], rack: ["room"], shelf: ["rack"], container: ["shelf"], structure: [], aviary: ["structure"], cage: ["aviary"], aquarium: ["room"], tank: ["aquarium"], home: [], area: ["home"] };
  const [locations, setLocations] = useState<Location[]>([]);
  const [animals, setAnimals] = useState<Animal[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [kind, setKind] = useState<string>("room");
  const [parentId, setParentId] = useState("");
  const [name, setName] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [environment, setEnvironment] = useState({ temperatureMinC: "", temperatureMaxC: "", humidityMinPct: "", humidityMaxPct: "", lighting: "", photoperiodHours: "", notes: "" });
  const [editing, setEditing] = useState<string | null>(null);
  const [destination, setDestination] = useState("");
  const [filter, setFilter] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { toast, show } = useToast();

  async function reload() {
    const [l, a] = await Promise.all([
      api.get<{ locations: Location[] }>("/animals/locations"),
      api.get<{ animals: Animal[]; pagination?: { totalPages: number } }>("/animals?page=1&pageSize=100&status=active" + (scope === "reptiles" ? "&category=reptiles" : ""))
    ]);
    const allAnimals = [...a.animals];
    for (let page = 2; page <= (a.pagination?.totalPages ?? 1); page++) {
      const next = await api.get<{ animals: Animal[] }>("/animals?page=" + page + "&pageSize=100&status=active" + (scope === "reptiles" ? "&category=reptiles" : ""));
      allAnimals.push(...next.animals);
    }
    const nextLocations = scope === "reptiles"
      ? l.locations.filter((location) => ["room", "rack", "shelf", "container"].includes(location.kind))
      : l.locations;
    setLocations(nextLocations);
    setAnimals(allAnimals);
    onDataChange?.(nextLocations, allAnimals);
  }
  useEffect(() => { void reload().catch((e) => setError(e instanceof ApiError ? e.message : "Unable to load animal locations")); }, []);
  const pathOf = (id: string | null | undefined): string => getLocationPath(locations, id, it ? "Non assegnato" : "Unassigned");
  const descendants = (id: string): string[] => getLocationDescendantIds(locations, id);
  const visibleLocationIds = useMemo(() => new Set(filter ? descendants(filter) : []), [filter, locations]);
  const visibleAnimals = animals.filter((a) => !filter || visibleLocationIds.has(a.locationId ?? ""));
  const eligibleParents = locations.filter((location) => location.isActive && (parentKinds[kind] ?? []).includes(location.kind));

  function buildEnvironmentProfile() {
    const value = {
      temperatureMinC: environment.temperatureMinC === "" ? null : Number(environment.temperatureMinC),
      temperatureMaxC: environment.temperatureMaxC === "" ? null : Number(environment.temperatureMaxC),
      humidityMinPct: environment.humidityMinPct === "" ? null : Number(environment.humidityMinPct),
      humidityMaxPct: environment.humidityMaxPct === "" ? null : Number(environment.humidityMaxPct),
      lighting: environment.lighting.trim() || null,
      photoperiodHours: environment.photoperiodHours === "" ? null : Number(environment.photoperiodHours),
      notes: environment.notes.trim() || null,
    };
    return Object.values(value).some((item) => item !== null) ? value : null;
  }
  function loadEnvironmentProfile(profile?: EnvironmentProfile | null) {
    setEnvironment({
      temperatureMinC: profile?.temperatureMinC == null ? "" : String(profile.temperatureMinC),
      temperatureMaxC: profile?.temperatureMaxC == null ? "" : String(profile.temperatureMaxC),
      humidityMinPct: profile?.humidityMinPct == null ? "" : String(profile.humidityMinPct),
      humidityMaxPct: profile?.humidityMaxPct == null ? "" : String(profile.humidityMaxPct),
      lighting: profile?.lighting ?? "",
      photoperiodHours: profile?.photoperiodHours == null ? "" : String(profile.photoperiodHours),
      notes: profile?.notes ?? "",
    });
  }
  async function saveLocation() {
    setBusy(true); setError("");
    try {
      const payload = { name: name.trim(), sortOrder: Number(sortOrder), environmentProfile: buildEnvironmentProfile() };
      if (editing) await api.patch("/animals/locations/" + editing, payload);
      else await api.post("/animals/locations", { kind, name: name.trim(), parentId: parentId || null, sortOrder: payload.sortOrder, environmentProfile: payload.environmentProfile });
      setName(""); setParentId(""); setSortOrder("0"); setEditing(null); loadEnvironmentProfile(null); await reload();
      show(it ? "Posizione e parametri ambientali salvati." : "Location and environmental settings saved.");
    } catch (e) { setError(e instanceof ApiError ? e.message : "Operation failed"); }
    finally { setBusy(false); }
  }
  async function deleteLocation(location: Location) {
    const confirmed = await requestConfirmation({
      title: it ? "Elimina posizione" : "Delete location",
      description: it
        ? <>Vuoi eliminare la posizione <strong>{getLocationPath(locations, location.id, location.name)}</strong>? Deve essere vuota e senza sottoposizioni.</>
        : <>Delete location <strong>{getLocationPath(locations, location.id, location.name)}</strong>? It must be empty and have no child locations.</>,
      confirmLabel: it ? "Elimina posizione" : "Delete location",
      cancelLabel: it ? "Annulla" : "Cancel"
    });
    if (!confirmed) return;
    try { await api.delete("/animals/locations/" + location.id); await reload(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Delete failed"); }
  }
  async function moveAnimals() {
    if (!selected.length) return;
    setBusy(true); setError("");
    try {
      await api.post("/animals/move", { animalIds: selected, toLocationId: destination || null, reason: reason.trim() || null });
      setSelected([]); setReason(""); await reload();
      show(it ? selected.length + " animali spostati." : selected.length + " animals moved.");
    } catch (e) { setError(e instanceof ApiError ? e.message : "Move failed"); }
    finally { setBusy(false); }
  }
  const locationOptions = locations.map((l) => ({ id: l.id, label: pathOf(l.id), isActive: l.isActive }));
  return <Panel>
    <PanelHeader title={it ? (scope === "reptiles" ? "Gestione delle postazioni" : "Posizioni e movimentazione") : (scope === "reptiles" ? "Enclosure management" : "Locations and animal moves")} description={it ? (scope === "reptiles" ? "Crea stanze, rack, ripiani e terrari. Imposta i parametri ambientali condivisi e sposta rapidamente gli esemplari." : "Organizza le strutture in base alla categoria: stanza → rack, struttura → voliera, stanza → acquario o abitazione → area.") : (scope === "reptiles" ? "Create rooms, racks, shelves and enclosures. Set shared environmental targets and move animals in bulk." : "Organize locations by category: room → rack, structure → aviary, room → aquarium or home → area.")} />
    {error && <Alert tone="danger">{error}</Alert>}
    <div className="form-grid">
      <Field label={it ? "Livello" : "Level"}><Select value={kind} onChange={(e) => { setKind(e.target.value); setParentId(""); }}>
        {Object.keys(parentKinds).map((value) => <option value={value} key={value}>{labels[value]}</option>)}
      </Select></Field>
      {(parentKinds[kind] ?? []).length > 0 && <Field label={it ? "Posizione superiore" : "Parent location"}><Select value={parentId} onChange={(e) => setParentId(e.target.value)}><option value="">{kind === "room" ? (it ? "Nessuna (stanza indipendente)" : "None (standalone room)") : "—"}</option>{eligibleParents.map((l) => <option key={l.id} value={l.id}>{pathOf(l.id)}</option>)}</Select></Field>}
      <Field label={it ? "Nome posizione" : "Location name"}><Input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder={it ? "Es. Rack 1" : "e.g. Rack 1"} /></Field>
      <Field label={it ? "Ordine visualizzazione" : "Display order"} hint={it ? "Ordine crescente all'interno della posizione superiore." : "Ascending order within the parent location."}><Input type="number" min="-10000" max="10000" step="1" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} /></Field>
      <div className="animal-location-environment" style={{ gridColumn: "1 / -1" }}>
        <strong>{it ? "Parametri ambientali condivisi" : "Shared environmental settings"}</strong>
        <p className="muted-note">{it ? "Sono salvati una sola volta su questa posizione e possono essere condivisi da tutti gli animali che la utilizzano. Non inserirli nelle singole schede." : "Saved once on this location and shared by every animal using it. Do not duplicate them in individual profiles."}</p>
        <div className="form-grid">
          <Field label={it ? "Temperatura minima (°C)" : "Minimum temperature (°C)"}><Input type="number" step="0.1" min="-20" max="60" value={environment.temperatureMinC} onChange={(e) => setEnvironment((v) => ({ ...v, temperatureMinC: e.target.value }))} /></Field>
          <Field label={it ? "Temperatura massima (°C)" : "Maximum temperature (°C)"}><Input type="number" step="0.1" min="-20" max="60" value={environment.temperatureMaxC} onChange={(e) => setEnvironment((v) => ({ ...v, temperatureMaxC: e.target.value }))} /></Field>
          <Field label={it ? "Umidità minima (%)" : "Minimum humidity (%)"}><Input type="number" step="1" min="0" max="100" value={environment.humidityMinPct} onChange={(e) => setEnvironment((v) => ({ ...v, humidityMinPct: e.target.value }))} /></Field>
          <Field label={it ? "Umidità massima (%)" : "Maximum humidity (%)"}><Input type="number" step="1" min="0" max="100" value={environment.humidityMaxPct} onChange={(e) => setEnvironment((v) => ({ ...v, humidityMaxPct: e.target.value }))} /></Field>
          <Field label={it ? "Illuminazione" : "Lighting"}><Input maxLength={500} value={environment.lighting} onChange={(e) => setEnvironment((v) => ({ ...v, lighting: e.target.value }))} placeholder={it ? "Es. UVB 6%, spot basking…" : "e.g. UVB 6%, basking spot…"} /></Field>
          <Field label={it ? "Fotoperiodo (ore)" : "Photoperiod (hours)"}><Input type="number" min="0" max="24" step="0.5" value={environment.photoperiodHours} onChange={(e) => setEnvironment((v) => ({ ...v, photoperiodHours: e.target.value }))} /></Field>
          <Field label={it ? "Note ambientali" : "Environmental notes"}><Textarea rows={2} value={environment.notes} onChange={(e) => setEnvironment((v) => ({ ...v, notes: e.target.value }))} /></Field>
        </div>
      </div>
      <div className="inline-actions" style={{ alignItems: "end" }}><Button disabled={busy || !name.trim() || (kind !== "room" && (parentKinds[kind] ?? []).length > 0 && !parentId)} onClick={() => void saveLocation()}>{editing ? (it ? "Aggiorna" : "Update") : (it ? "Crea posizione" : "Create location")}</Button>{editing && <Button variant="secondary" onClick={() => { setEditing(null); setName(""); setSortOrder("0"); loadEnvironmentProfile(null); }}> {it ? "Annulla" : "Cancel"}</Button>}</div>
    </div>
    <div className="record-list" style={{ marginTop: 14 }}>{locations.map((l) => <div className="record-row" key={l.id}><div><strong>{labels[l.kind] ?? l.kind} · {l.name} {!l.isActive ? (it ? "(inattiva)" : "(inactive)") : ""}</strong><small>{pathOf(l.id)} · {l._count?.animals ?? 0} {it ? "animali" : "animals"} · {l._count?.children ?? 0} {it ? "figli" : "children"}</small></div><div className="row-actions"><Button size="sm" variant="secondary" onClick={() => { setEditing(l.id); setName(l.name); setSortOrder(String(l.sortOrder)); loadEnvironmentProfile(l.environmentProfile); }}>{it ? "Modifica" : "Edit"}</Button><Button size="sm" variant="secondary" onClick={() => void api.patch("/animals/locations/" + l.id, { isActive: !l.isActive }).then(reload).catch((e) => setError(e instanceof ApiError ? e.message : "Update failed"))}>{l.isActive ? (it ? "Disattiva" : "Deactivate") : (it ? "Riattiva" : "Reactivate")}</Button><Button size="sm" variant="danger" onClick={() => void deleteLocation(l)}>{it ? "Elimina" : "Delete"}</Button></div></div>)}</div>
    <div className="divider" />
    <PanelHeader title={it ? "Spostamento multiplo" : "Bulk move"} description={it ? "Seleziona gli animali, filtra per posizione e scegli la destinazione." : "Select animals, filter by current location and choose a destination."} />
    <div className="form-grid">
      <Field label={it ? "Filtra per posizione (include discendenti)" : "Filter by location (includes descendants)"}><Select value={filter} onChange={(e) => setFilter(e.target.value)}><option value="">{it ? "Tutte le posizioni" : "All locations"}</option>{locationOptions.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</Select></Field>
      <Field label={it ? "Destinazione" : "Destination"}><Select value={destination} onChange={(e) => setDestination(e.target.value)}><option value="">{it ? "Senza posizione" : "Unassigned"}</option>{locationOptions.filter((l) => l.isActive).map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</Select></Field>
      <Field label={it ? "Motivo (facoltativo)" : "Reason (optional)"}><Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></Field>
    </div>
    <div className="inline-actions" style={{ justifyContent: "space-between", margin: "12px 0" }}><label className="checkbox-field"><input type="checkbox" checked={visibleAnimals.length > 0 && visibleAnimals.every((a) => selected.includes(a.id))} onChange={(e) => setSelected(e.target.checked ? Array.from(new Set([...selected, ...visibleAnimals.map((a) => a.id)])) : selected.filter((id) => !visibleAnimals.some((a) => a.id === id)))} />{it ? "Seleziona tutti i risultati" : "Select all results"} ({visibleAnimals.length})</label><Button disabled={!selected.length || busy} onClick={() => void moveAnimals()}>{it ? `Sposta ${selected.length} selezionati` : `Move ${selected.length} selected`}</Button></div>
    <div className="record-list">{visibleAnimals.map((a) => <label className="record-row" key={a.id} style={{ cursor: "pointer" }}><span style={{ display: "flex", gap: 10, alignItems: "center" }}><input type="checkbox" checked={selected.includes(a.id)} onChange={(e) => setSelected(e.target.checked ? [...selected, a.id] : selected.filter((id) => id !== a.id))} /><span><strong>{a.name}</strong><small>{a.identifier || a.species} · {pathOf(a.locationId)}</small></span></span></label>)}</div>
    {toast}
  </Panel>;
}
