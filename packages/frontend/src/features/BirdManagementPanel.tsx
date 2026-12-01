import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import type { Locale } from "../lib/domain";
import { Alert, Button } from "../components/ui";

type Bird = { id: string; name: string; species: string; sex: string; identifier: string | null };
type Profile = { ringType: string; ringYear: number | null; citesAnnex: string | null; citesAuthority: string | null; citesIssuedAt: string | null; citesExpiresAt: string | null; notes: string | null };
type Identifiers = { microchip: string; ring: string; cites: string };
type AnimalResponse = { animal: { identifiers?: Array<{ identifierType: string; value: string }> } };
type Pair = { id: string; pairedAt: string; status: string; female: { id: string; name: string; species: string }; male: { id: string; name: string; species: string }; cycle: { id: string; _count: { clutches: number; offspringBatches: number } } };
type Maintenance = { id: string; occurredAt: string; action: string; area: string | null; products: string | null; nextDueAt: string | null; notes: string | null };
type Section = "birds" | "pairs" | "maintenance";

const emptyProfile: Profile = { ringType: "none", ringYear: null, citesAnnex: null, citesAuthority: null, citesIssuedAt: null, citesExpiresAt: null, notes: null };
const emptyIdentifiers: Identifiers = { microchip: "", ring: "", cites: "" };
const localDate = () => { const date = new Date(); date.setMinutes(date.getMinutes() - date.getTimezoneOffset()); return date.toISOString().slice(0, 10); };
const dateLabel = (value: string, locale: Locale) => new Date(value).toLocaleDateString(locale === "it" ? "it-IT" : "en-GB");
const dateTimeLabel = (value: string, locale: Locale) => new Date(value).toLocaleString(locale === "it" ? "it-IT" : "en-GB");
const actionLabel = (action: string, it: boolean) => ({ cleaning: it ? "Pulizia" : "Cleaning", disinfection: it ? "Disinfezione" : "Disinfection", inspection: it ? "Ispezione" : "Inspection", repair: it ? "Riparazione" : "Repair", other: it ? "Altro" : "Other" }[action] ?? action);
const statusLabel = (status: string, it: boolean) => ({ active: it ? "In corso" : "Active", paused: it ? "In pausa" : "Paused", completed: it ? "Conclusa" : "Completed", cancelled: it ? "Annullata" : "Cancelled" }[status] ?? status);

export function BirdManagementPanel({ locale, birds, aviaryId, assignedBirdIds, section, navigate }: {
  locale: Locale; birds: Bird[]; aviaryId: string | null; assignedBirdIds: string[]; section: Section; navigate: (path: string) => void;
}) {
  const it = locale === "it";
  const [birdId, setBirdId] = useState("");
  const [profile, setProfile] = useState<Profile>(emptyProfile);
  const [identifiers, setIdentifiers] = useState<Identifiers>(emptyIdentifiers);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [maintenance, setMaintenance] = useState<Maintenance[]>([]);
  const [femaleId, setFemaleId] = useState("");
  const [maleId, setMaleId] = useState("");
  const [pairedAt, setPairedAt] = useState(localDate);
  const [maintenanceAction, setMaintenanceAction] = useState("cleaning");
  const [maintenanceArea, setMaintenanceArea] = useState("");
  const [maintenanceProducts, setMaintenanceProducts] = useState("");
  const [maintenanceNextDue, setMaintenanceNextDue] = useState("");
  const [maintenanceNotes, setMaintenanceNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const assignedBirds = useMemo(() => birds.filter((bird) => assignedBirdIds.includes(bird.id)), [birds, assignedBirdIds]);

  useEffect(() => {
    if (!birds.some((bird) => bird.id === birdId)) setBirdId(assignedBirds[0]?.id ?? birds[0]?.id ?? "");
  }, [birds, assignedBirds, birdId]);
  useEffect(() => {
    if (!assignedBirds.some((bird) => bird.id === femaleId && bird.sex === "female")) setFemaleId(assignedBirds.find((bird) => bird.sex === "female")?.id ?? "");
    if (!assignedBirds.some((bird) => bird.id === maleId && bird.sex === "male")) setMaleId(assignedBirds.find((bird) => bird.sex === "male")?.id ?? "");
  }, [assignedBirds, femaleId, maleId]);

  useEffect(() => {
    let active = true;
    if (!birdId) { setProfile(emptyProfile); setIdentifiers(emptyIdentifiers); return () => { active = false; }; }
    Promise.all([
      api.get<{ profile: Profile | null }>(`/birds/${encodeURIComponent(birdId)}/profile`),
      api.get<AnimalResponse>(`/animals/${encodeURIComponent(birdId)}`),
    ]).then(([profileResult, animalResult]) => {
      if (!active) return;
      const saved = animalResult.animal.identifiers ?? [];
      setProfile(profileResult.profile ?? emptyProfile);
      setIdentifiers({
        microchip: saved.find((item) => item.identifierType === "microchip")?.value ?? "",
        ring: saved.find((item) => item.identifierType === "ring")?.value ?? "",
        cites: saved.find((item) => item.identifierType === "cites")?.value ?? "",
      });
    }).catch((reason: unknown) => { if (active) setError(reason instanceof ApiError ? reason.message : (it ? "Impossibile caricare la scheda uccello." : "Could not load bird profile.")); });
    return () => { active = false; };
  }, [birdId, it]);
  useEffect(() => {
    let active = true;
    Promise.all([
      api.get<{ pairs: Pair[] }>("/bird-breeding-pairs"),
      aviaryId ? api.get<{ records: Maintenance[] }>(`/aviaries/${encodeURIComponent(aviaryId)}/maintenance`) : Promise.resolve({ records: [] as Maintenance[] }),
    ]).then(([pairResult, maintenanceResult]) => {
      if (active) { setPairs(pairResult.pairs); setMaintenance(maintenanceResult.records); }
    }).catch((reason: unknown) => { if (active) setError(reason instanceof ApiError ? reason.message : (it ? "Impossibile caricare i registri." : "Could not load registers.")); });
    return () => { active = false; };
  }, [aviaryId, it]);

  async function run(event: FormEvent, action: () => Promise<void>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try { await action(); }
    catch (reason) { setError(reason instanceof ApiError ? reason.message : (it ? "Operazione non riuscita." : "Operation failed.")); }
    finally { setBusy(false); }
  }
  async function saveProfile(event: FormEvent) {
    await run(event, async () => {
      const typedIdentifiers = [
        ...(identifiers.microchip.trim() ? [{ type: "microchip", value: identifiers.microchip.trim() }] : []),
        ...(identifiers.ring.trim() ? [{ type: "ring", value: identifiers.ring.trim() }] : []),
        ...(identifiers.cites.trim() ? [{ type: "cites", value: identifiers.cites.trim() }] : []),
      ];
      await api.patch(`/animals/${encodeURIComponent(birdId)}`, { identifiers: typedIdentifiers, birdProfile: profile });
      setNotice(it ? "Identificativi e dati CITES salvati." : "Identifiers and CITES details saved.");
    });
  }
  async function createPair(event: FormEvent) {
    await run(event, async () => {
      await api.post("/bird-breeding-pairs", { femaleAnimalId: femaleId, maleAnimalId: maleId, pairedAt });
      setPairs((await api.get<{ pairs: Pair[] }>("/bird-breeding-pairs")).pairs);
      setNotice(it ? "Coppia registrata. Il ciclo riproduttivo è pronto per deposizioni e covate." : "Pair recorded. Its reproduction cycle is ready for eggs and clutches.");
    });
  }
  async function updatePair(pair: Pair, status: "paused" | "active" | "completed") {
    setBusy(true); setError(""); setNotice("");
    try {
      await api.patch(`/bird-breeding-pairs/${encodeURIComponent(pair.id)}`, { status, ...(["completed"].includes(status) ? { separatedAt: localDate() } : {}) });
      setPairs((await api.get<{ pairs: Pair[] }>("/bird-breeding-pairs")).pairs);
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : (it ? "Aggiornamento non riuscito." : "Update failed.")); }
    finally { setBusy(false); }
  }
  async function createMaintenance(event: FormEvent) {
    if (!aviaryId) return;
    await run(event, async () => {
      await api.post(`/aviaries/${encodeURIComponent(aviaryId)}/maintenance`, {
        occurredAt: new Date().toISOString(), action: maintenanceAction, area: maintenanceArea || null,
        products: maintenanceProducts || null,
        nextDueAt: maintenanceNextDue ? new Date(maintenanceNextDue + "T12:00:00").toISOString() : null,
        notes: maintenanceNotes || null,
      });
      setMaintenance((await api.get<{ records: Maintenance[] }>(`/aviaries/${encodeURIComponent(aviaryId)}/maintenance`)).records);
      setMaintenanceArea(""); setMaintenanceProducts(""); setMaintenanceNextDue(""); setMaintenanceNotes("");
      setNotice(it ? "Manutenzione registrata." : "Maintenance recorded.");
    });
  }
  const field = (label: string, value: string, onChange: (value: string) => void, type = "text") => (
    <label className="field"><span className="field-label">{label}</span><input className="control" type={type} value={value} onChange={(event) => onChange(event.target.value)} /></label>
  );
  const visiblePairs = pairs.filter((pair) => assignedBirdIds.includes(pair.female.id) || assignedBirdIds.includes(pair.male.id));
  const planned = maintenance.filter((record) => record.nextDueAt).sort((a, b) => new Date(a.nextDueAt!).getTime() - new Date(b.nextDueAt!).getTime());
  const performed = [...maintenance].sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
  const now = Date.now();

  if (!birds.length && section === "birds") return <section className="panel"><h3>{it ? "Gestione individuale e riproduzione" : "Individual care and breeding"}</h3><p className="ecosys-empty">{it ? "Registra prima gli uccelli e assegnali a questa voliera." : "Add birds and assign them to this aviary first."}</p></section>;

  return <section className="panel ecosys-details aviary-management-section">
    {error && <Alert tone="danger">{error}</Alert>}{notice && <Alert tone="success">{notice}</Alert>}
    {section === "birds" && <>
      <div className="panel-header"><div><h2>{it ? "Scheda individuale" : "Individual profile"}</h2><p>{it ? "Identificativi e documentazione del soggetto selezionato." : "Identifiers and documents for the selected bird."}</p></div></div>
      <label className="field"><span className="field-label">{it ? "Uccello" : "Bird"}</span><select className="control" value={birdId} onChange={(event) => setBirdId(event.target.value)}>{birds.map((bird) => <option key={bird.id} value={bird.id}>{bird.name} · {bird.species}</option>)}</select></label>
      {birdId && <div className="aviary-bird-profile-summary"><strong>{birds.find((bird) => bird.id === birdId)?.name}</strong><span>{birds.find((bird) => bird.id === birdId)?.species}</span><Button size="sm" variant="secondary" onClick={() => navigate(`/animals/${birdId}`)}>{it ? "Apri scheda animale" : "Open animal record"}</Button></div>}
      <details className="aviary-form-disclosure"><summary>{it ? "Modifica identificativi e dati individuali" : "Edit identifiers and individual details"}</summary>
        <form className="form-grid aviary-form-grid" onSubmit={(event) => void saveProfile(event)}>
          <h3>{it ? "Identificativi individuali" : "Individual identifiers"}</h3>
          {field("Microchip", identifiers.microchip, (value) => setIdentifiers((current) => ({ ...current, microchip: value })))}
          {field(it ? "Numero anello" : "Ring number", identifiers.ring, (value) => setIdentifiers((current) => ({ ...current, ring: value })))}
          <label className="field"><span className="field-label">{it ? "Tipo di anello" : "Ring type"}</span><select className="control" value={profile.ringType} onChange={(event) => setProfile((current) => ({ ...current, ringType: event.target.value }))}><option value="none">{it ? "Nessuno" : "None"}</option><option value="unspecified">{it ? "Non specificato" : "Unspecified"}</option><option value="closed">{it ? "Chiuso" : "Closed"}</option><option value="open">{it ? "Aperto" : "Open"}</option><option value="microchip">Microchip</option></select></label>
          {field(it ? "Anno anello" : "Ring year", profile.ringYear === null ? "" : String(profile.ringYear), (value) => setProfile((current) => ({ ...current, ringYear: value === "" ? null : Number(value) })), "number")}
          <section className="aviary-cites-document">
            <div className="aviary-cites-heading"><h3>{it ? "Documentazione CITES" : "CITES documentation"}</h3><p>{it ? "Dati del certificato e dell'autorità emittente." : "Certificate details and issuing authority."}</p></div>
            <dl className="aviary-cites-summary">
              <div><dt>{it ? "Numero certificato" : "Certificate number"}</dt><dd>{identifiers.cites || (it ? "Non indicato" : "Not provided")}</dd></div>
              <div><dt>{it ? "Appendice / allegato" : "Annex"}</dt><dd>{profile.citesAnnex || "—"}</dd></div>
              <div><dt>{it ? "Autorità emittente" : "Issuing authority"}</dt><dd>{profile.citesAuthority || "—"}</dd></div>
              <div><dt>{it ? "Rilascio" : "Issued"}</dt><dd>{profile.citesIssuedAt ? dateLabel(profile.citesIssuedAt, locale) : "—"}</dd></div>
              <div><dt>{it ? "Scadenza" : "Expiry"}</dt><dd>{profile.citesExpiresAt ? dateLabel(profile.citesExpiresAt, locale) : "—"}</dd></div>
            </dl>
            {field(it ? "Numero certificato CITES" : "CITES certificate number", identifiers.cites, (value) => setIdentifiers((current) => ({ ...current, cites: value })))}
            <div className="aviary-cites-fields">
              {field(it ? "Appendice / allegato" : "Annex", profile.citesAnnex ?? "", (value) => setProfile((current) => ({ ...current, citesAnnex: value || null })))}
              {field(it ? "Autorità emittente" : "Issuing authority", profile.citesAuthority ?? "", (value) => setProfile((current) => ({ ...current, citesAuthority: value || null })))}
              {field(it ? "Data rilascio" : "Issue date", profile.citesIssuedAt?.slice(0, 10) ?? "", (value) => setProfile((current) => ({ ...current, citesIssuedAt: value || null })), "date")}
              {field(it ? "Data scadenza" : "Expiry date", profile.citesExpiresAt?.slice(0, 10) ?? "", (value) => setProfile((current) => ({ ...current, citesExpiresAt: value || null })), "date")}
            </div>
          </section>
          <label className="field field-span-full"><span className="field-label">{it ? "Note sulla scheda" : "Profile notes"}</span><textarea className="control" value={profile.notes ?? ""} onChange={(event) => setProfile((current) => ({ ...current, notes: event.target.value || null }))} /></label>
          <div className="field-span-full"><Button type="submit" disabled={busy || !birdId}>{it ? "Salva scheda" : "Save profile"}</Button></div>
        </form>
      </details>
      <div className="inline-actions"><Button type="button" variant="secondary" onClick={() => navigate(`/animals/${birdId}`)} disabled={!birdId}>{it ? "Apri cartella sanitaria, foto e referti" : "Open health record, photos and reports"}</Button><Button type="button" variant="secondary" onClick={() => navigate("/documents")}>{it ? "Apri archivio documenti" : "Open document archive"}</Button></div>
    </>}
    {section === "pairs" && <>
      <div className="panel-header"><div><h2>{it ? "Coppie riproduttive" : "Breeding pairs"}</h2><p>{it ? "I due soggetti sono presentati insieme e collegati al rispettivo ciclo." : "Both birds are shown together and linked to their reproduction cycle."}</p></div></div>
      <details className="aviary-form-disclosure"><summary>{it ? "Registra una coppia" : "Record a pair"}</summary>
        <form className="form-grid aviary-form-grid" onSubmit={(event) => void createPair(event)}>
          <label className="field"><span className="field-label">{it ? "Femmina" : "Female"}</span><select className="control" required value={femaleId} onChange={(event) => setFemaleId(event.target.value)}>{assignedBirds.filter((bird) => bird.sex === "female").map((bird) => <option key={bird.id} value={bird.id}>{bird.name} · {bird.species}</option>)}</select></label>
          <label className="field"><span className="field-label">{it ? "Maschio" : "Male"}</span><select className="control" required value={maleId} onChange={(event) => setMaleId(event.target.value)}>{assignedBirds.filter((bird) => bird.sex === "male").map((bird) => <option key={bird.id} value={bird.id}>{bird.name} · {bird.species}</option>)}</select></label>
          {field(it ? "Data formazione coppia" : "Pairing date", pairedAt, setPairedAt, "date")}
          <div className="field-span-full"><Button type="submit" disabled={busy || !femaleId || !maleId || femaleId === maleId || !assignedBirds.some((bird) => bird.sex === "female") || !assignedBirds.some((bird) => bird.sex === "male")}>{it ? "Registra coppia" : "Record pair"}</Button></div>
        </form>
      </details>
      {visiblePairs.length === 0 ? <p className="ecosys-empty">{it ? "Nessuna coppia registrata per gli uccelli assegnati a questa voliera." : "No breeding pairs recorded for birds assigned to this aviary."}</p> :
        <div className="aviary-pair-list">{visiblePairs.map((pair) => <article className="aviary-pair-card" key={pair.id}>
          <div className="aviary-pair-subjects"><div><small>{it ? "Femmina" : "Female"}</small><strong>{pair.female.name}</strong><span>{pair.female.species}</span></div><span className="aviary-pair-link" aria-hidden="true">↔</span><div><small>{it ? "Maschio" : "Male"}</small><strong>{pair.male.name}</strong><span>{pair.male.species}</span></div></div>
          <div className="aviary-pair-meta"><span>{it ? "Dal " : "Since "}{dateLabel(pair.pairedAt, locale)}</span><strong>{statusLabel(pair.status, it)}</strong><span>{pair.cycle._count.clutches} {it ? "covate" : "clutches"} · {pair.cycle._count.offspringBatches} {it ? "registri piccoli" : "offspring batches"}</span></div>
          <div className="inline-actions"><Button size="sm" onClick={() => navigate(`/reproduction-cycles/${pair.cycle.id}`)}>{it ? "Apri ciclo" : "Open cycle"}</Button>{pair.status === "active" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void updatePair(pair, "paused")}>{it ? "Sospendi" : "Pause"}</Button>}{pair.status === "paused" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void updatePair(pair, "active")}>{it ? "Riattiva" : "Resume"}</Button>}{["active", "paused"].includes(pair.status) && <Button size="sm" variant="danger" disabled={busy} onClick={() => void updatePair(pair, "completed")}>{it ? "Concludi coppia" : "End pair"}</Button>}</div>
        </article>)}</div>}
    </>}
    {section === "maintenance" && <>
      <div className="panel-header"><div><h2>{it ? "Manutenzione" : "Maintenance"}</h2><p>{it ? "Interventi registrati e prossime date indicate." : "Recorded work and next dates entered."}</p></div></div>
      <details className="aviary-form-disclosure"><summary>{it ? "Registra manutenzione" : "Record maintenance"}</summary>
        <form className="form-grid aviary-form-grid" onSubmit={(event) => void createMaintenance(event)}>
          <label className="field"><span className="field-label">{it ? "Intervento" : "Action"}</span><select className="control" value={maintenanceAction} onChange={(event) => setMaintenanceAction(event.target.value)}><option value="cleaning">{it ? "Pulizia" : "Cleaning"}</option><option value="disinfection">{it ? "Disinfezione" : "Disinfection"}</option><option value="inspection">{it ? "Ispezione" : "Inspection"}</option><option value="repair">{it ? "Riparazione" : "Repair"}</option><option value="other">{it ? "Altro" : "Other"}</option></select></label>
          {field(it ? "Area / componente" : "Area / component", maintenanceArea, setMaintenanceArea)}
          {field(it ? "Prodotti utilizzati" : "Products used", maintenanceProducts, setMaintenanceProducts)}
          {field(it ? "Prossima manutenzione prevista" : "Next maintenance due", maintenanceNextDue, setMaintenanceNextDue, "date")}
          <label className="field field-span-full"><span className="field-label">{it ? "Note sull'intervento" : "Maintenance notes"}</span><textarea className="control" value={maintenanceNotes} onChange={(event) => setMaintenanceNotes(event.target.value)} /></label>
          <div className="field-span-full"><Button type="submit" disabled={busy || !aviaryId}>{it ? "Registra intervento" : "Record maintenance"}</Button></div>
        </form>
      </details>
      <section className="aviary-maintenance-planned"><h3>{it ? "Prossime date indicate" : "Upcoming dates noted"}</h3>
        {planned.filter((record) => new Date(record.nextDueAt!).getTime() >= now).length === 0 ? <p className="ecosys-empty">{it ? "Nessuna prossima manutenzione indicata." : "No upcoming maintenance date recorded."}</p> : planned.filter((record) => new Date(record.nextDueAt!).getTime() >= now).map((record) => <article className="aviary-maintenance-card" key={record.id}><strong>{actionLabel(record.action, it)} · {record.area || (it ? "Area non indicata" : "Area not specified")}</strong><time dateTime={record.nextDueAt!}>{dateLabel(record.nextDueAt!, locale)}</time>{record.products && <span>{record.products}</span>}</article>)}
        {planned.filter((record) => new Date(record.nextDueAt!).getTime() < now).length > 0 && <div className="aviary-maintenance-overdue"><h4>{it ? "Date previste trascorse" : "Past due dates"}</h4>{planned.filter((record) => new Date(record.nextDueAt!).getTime() < now).map((record) => <article className="aviary-maintenance-card" key={record.id}><strong>{actionLabel(record.action, it)}</strong><time dateTime={record.nextDueAt!}>{dateLabel(record.nextDueAt!, locale)}</time></article>)}</div>}
      </section>
      <section className="aviary-maintenance-history"><h3>{it ? "Interventi registrati" : "Recorded maintenance"}</h3>
        {performed.length === 0 ? <p className="ecosys-empty">{it ? "Nessun intervento registrato." : "No maintenance recorded."}</p> : <ol className="aviary-timeline">{performed.map((record) => <li key={record.id}><time dateTime={record.occurredAt}>{dateTimeLabel(record.occurredAt, locale)}</time><div><strong>{actionLabel(record.action, it)}</strong>{record.area && <span>{record.area}</span>}{record.products && <span>{it ? "Prodotti: " : "Products: "}{record.products}</span>}{record.notes && <p>{record.notes}</p>}{record.nextDueAt && <small>{it ? "Prossima data indicata: " : "Next date noted: "}{dateLabel(record.nextDueAt, locale)}</small>}</div></li>)}</ol>}
      </section>
    </>}
  </section>;
}
