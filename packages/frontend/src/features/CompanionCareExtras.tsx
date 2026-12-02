import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import type { Locale } from "../lib/domain";
import { Alert, Badge, Button, Field, Input, Panel, Select, Textarea } from "../components/ui";
import { requestConfirmation } from "../components/GlobalDialogHost";

type Log = { id: string; kind: "feeding" | "behavior" | "walk"; occurredAt: string; title: string; foodType: string | null; quantity: string | number | null; quantityUnit: string | null; durationMinutes: number | null; distanceKm: string | number | null; mood: string | null; notes: string | null };
type Policy = { id: string; kind: "insurance" | "document"; title: string; provider: string | null; reference: string | null; expiresAt: string; reminderDays: number; notes: string | null };
type Section = "diary" | "policies";

const dateValue = () => { const date = new Date(); date.setMinutes(date.getMinutes() - date.getTimezoneOffset()); return date.toISOString().slice(0, 10); };
const dateLabel = (value: string, locale: Locale) => new Date(value).toLocaleDateString(locale === "it" ? "it-IT" : "en-GB");

export function CompanionCareExtras({ animalId, locale, section }: { animalId: string; locale: Locale; section: Section }) {
  const it = locale === "it";
  const [logs, setLogs] = useState<Log[]>([]);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [kind, setKind] = useState<Log["kind"]>("feeding");
  const [date, setDate] = useState(dateValue);
  const [title, setTitle] = useState("");
  const [foodType, setFoodType] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("g");
  const [duration, setDuration] = useState("");
  const [distance, setDistance] = useState("");
  const [mood, setMood] = useState("");
  const [notes, setNotes] = useState("");
  const [policyKind, setPolicyKind] = useState<Policy["kind"]>("insurance");
  const [policyTitle, setPolicyTitle] = useState("");
  const [provider, setProvider] = useState("");
  const [reference, setReference] = useState("");
  const [expiry, setExpiry] = useState("");
  const [reminderDays, setReminderDays] = useState("30");
  const [policyNotes, setPolicyNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadRecords() {
    return Promise.all([
      api.get<{ logs: Log[] }>(`/companion-care/logs?animalId=${encodeURIComponent(animalId)}`),
      api.get<{ policies: Policy[] }>(`/companion-care/policies?animalId=${encodeURIComponent(animalId)}`),
    ]);
  }
  async function reload() {
    const [logResult, policyResult] = await loadRecords();
    setLogs(logResult.logs);
    setPolicies(policyResult.policies);
  }
  useEffect(() => {
    let active = true;
    setLogs([]); setPolicies([]); setError(""); setNotice("");
    loadRecords().then(([logResult, policyResult]) => {
      if (!active) return;
      setLogs(logResult.logs);
      setPolicies(policyResult.policies);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof ApiError ? reason.message : (it ? "Caricamento non riuscito." : "Unable to load records."));
    });
    return () => { active = false; };
  }, [animalId, it]);

  async function saveLog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    try {
      await api.post("/companion-care/logs", {
        animalId, kind, occurredAt: new Date(date + "T12:00:00").toISOString(), title,
        foodType: kind === "feeding" ? foodType || null : null,
        quantity: kind === "feeding" ? Number(quantity) : null,
        quantityUnit: kind === "feeding" ? unit : null,
        durationMinutes: kind === "walk" ? Number(duration) : null,
        distanceKm: kind === "walk" && distance ? Number(distance) : null,
        mood: kind !== "feeding" ? mood || null : null,
        notes: notes || null,
      });
      await reload();
      setTitle(""); setFoodType(""); setQuantity(""); setDuration(""); setDistance(""); setMood(""); setNotes("");
      setNotice(it ? "Registrazione aggiunta al diario." : "Journal entry saved.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Salvataggio non riuscito." : "Unable to save."));
    } finally { setSaving(false); }
  }
  async function savePolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    try {
      await api.post("/companion-care/policies", {
        animalId, kind: policyKind, title: policyTitle, provider: provider || null, reference: reference || null,
        expiresAt: expiry, reminderDays: Number(reminderDays), notes: policyNotes || null,
      });
      await reload();
      setPolicyTitle(""); setProvider(""); setReference(""); setExpiry(""); setPolicyNotes("");
      setNotice(it ? "Scadenza salvata e promemoria configurato." : "Expiry saved and reminder configured.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Salvataggio non riuscito." : "Unable to save."));
    } finally { setSaving(false); }
  }
  async function deleteLog(id: string) {
    const entry = logs.find((item) => item.id === id);
    const confirmed = await requestConfirmation({
      title: it ? "Elimina voce del diario" : "Delete journal entry",
      description: it
        ? <>Vuoi eliminare la voce <strong>{entry?.title || entry?.kind || "diario"}</strong> del {entry ? dateLabel(entry.occurredAt, locale) : ""}?</>
        : <>Delete the <strong>{entry?.title || entry?.kind || "journal"}</strong> entry from {entry ? dateLabel(entry.occurredAt, locale) : "the selected date"}?</>,
      confirmLabel: it ? "Elimina voce" : "Delete entry",
      cancelLabel: it ? "Annulla" : "Cancel"
    });
    if (!confirmed) return;
    setSaving(true); setError(""); setNotice("");
    try { await api.delete(`/companion-care/logs/${encodeURIComponent(id)}`); await reload(); }
    catch (reason) { setError(reason instanceof ApiError ? reason.message : (it ? "Eliminazione non riuscita." : "Delete failed.")); }
    finally { setSaving(false); }
  }
  async function deletePolicy(id: string) {
    const policy = policies.find((item) => item.id === id);
    const confirmed = await requestConfirmation({
      title: it ? "Elimina scadenza e promemoria" : "Delete expiry and reminder",
      description: it
        ? <>Vuoi eliminare <strong>{policy?.title || "questa scadenza"}</strong>? Verrà rimosso anche il promemoria collegato.</>
        : <>Delete <strong>{policy?.title || "this expiry"}</strong>? Its linked reminder will also be removed.</>,
      confirmLabel: it ? "Elimina scadenza" : "Delete expiry",
      cancelLabel: it ? "Annulla" : "Cancel"
    });
    if (!confirmed) return;
    setSaving(true); setError(""); setNotice("");
    try { await api.delete(`/companion-care/policies/${encodeURIComponent(id)}`); await reload(); }
    catch (reason) { setError(reason instanceof ApiError ? reason.message : (it ? "Eliminazione non riuscita." : "Delete failed.")); }
    finally { setSaving(false); }
  }

  const orderedLogs = useMemo(() => [...logs].sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()), [logs]);
  const orderedPolicies = useMemo(() => [...policies].sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime()), [policies]);

  return <div className="companion-extras">
    {error && <Alert tone="danger">{error}</Alert>}
    {notice && <Alert tone="success">{notice}</Alert>}
    {section === "diary" && <Panel className="companion-section-panel">
      <div className="companion-section-header"><div><h2>{it ? "Diario quotidiano" : "Daily journal"}</h2><p>{it ? "Registra alimentazione, comportamento e passeggiate." : "Record feeding, behavior and walks."}</p></div></div>
      <details className="companion-form-disclosure"><summary>{it ? "Aggiungi voce al diario" : "Add journal entry"}</summary>
        <form className="form-stack companion-diary-form" onSubmit={(event) => void saveLog(event)}>
          <div className="companion-event-common">
            <Field label={it ? "Tipo" : "Type"}><Select value={kind} onChange={(event) => setKind(event.target.value as Log["kind"])}><option value="feeding">{it ? "Alimentazione" : "Feeding"}</option><option value="behavior">{it ? "Comportamento" : "Behavior"}</option><option value="walk">{it ? "Passeggiata / attività" : "Walk / activity"}</option></Select></Field>
            <Field label={it ? "Data" : "Date"}><Input type="date" required value={date} onChange={(event) => setDate(event.target.value)} /></Field>
            <Field label={kind === "feeding" ? (it ? "Pasto" : "Meal") : kind === "walk" ? (it ? "Attività" : "Activity") : (it ? "Comportamento osservato" : "Observed behavior")}><Input required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
          </div>
          {kind === "feeding" && <div className="companion-event-specific">
            <div className="companion-event-common"><Field label={it ? "Alimento" : "Food"}><Input value={foodType} onChange={(event) => setFoodType(event.target.value)} maxLength={120} /></Field><Field label={it ? "Quantità" : "Quantity"}><Input type="number" min="0.01" step="0.01" required value={quantity} onChange={(event) => setQuantity(event.target.value)} /></Field><Field label={it ? "Unità" : "Unit"}><Select value={unit} onChange={(event) => setUnit(event.target.value)}><option value="g">g</option><option value="kg">kg</option><option value="ml">ml</option><option value="l">l</option><option value="portion">{it ? "porzione" : "portion"}</option></Select></Field></div>
          </div>}
          {kind === "walk" && <div className="companion-event-specific">
            <div className="companion-event-common"><Field label={it ? "Durata (minuti)" : "Duration (minutes)"}><Input type="number" min="1" max="1440" required value={duration} onChange={(event) => setDuration(event.target.value)} /></Field><Field label={it ? "Distanza (km)" : "Distance (km)"}><Input type="number" min="0.01" step="0.01" value={distance} onChange={(event) => setDistance(event.target.value)} /></Field></div>
          </div>}
          {kind !== "feeding" && <Field label={it ? "Umore / stato" : "Mood / state"}><Input maxLength={40} value={mood} onChange={(event) => setMood(event.target.value)} /></Field>}
          <Field label={it ? "Note" : "Notes"}><Textarea rows={2} maxLength={5000} value={notes} onChange={(event) => setNotes(event.target.value)} /></Field>
          <Button type="submit" disabled={saving}>{it ? "Registra nel diario" : "Save journal entry"}</Button>
        </form>
      </details>
      {orderedLogs.length === 0 ? <p className="companion-muted">{it ? "Nessuna registrazione nel diario." : "No journal entries yet."}</p> :
        <div className="companion-event-timeline">{orderedLogs.map((log) => <article className="companion-event-card" key={log.id}>
          <div className="companion-event-card-heading"><div><Badge tone="neutral">{log.kind === "feeding" ? (it ? "Alimentazione" : "Feeding") : log.kind === "walk" ? (it ? "Passeggiata" : "Walk") : (it ? "Comportamento" : "Behavior")}</Badge><strong>{log.title}</strong></div><time dateTime={log.occurredAt}>{dateLabel(log.occurredAt, locale)}</time></div>
          {log.kind === "feeding" && <span>{[log.foodType, log.quantity != null ? String(log.quantity) + " " + log.quantityUnit : ""].filter(Boolean).join(" · ")}</span>}
          {log.kind === "walk" && <span>{[log.durationMinutes ? log.durationMinutes + " min" : "", log.distanceKm ? log.distanceKm + " km" : ""].filter(Boolean).join(" · ")}</span>}
          {log.mood && <span>{log.mood}</span>}{log.notes && <p>{log.notes}</p>}
          <div className="inline-actions"><Button size="sm" variant="danger" disabled={saving} onClick={() => void deleteLog(log.id)}>{it ? "Elimina" : "Delete"}</Button></div>
        </article>)}</div>}
    </Panel>}

    {section === "policies" && <Panel className="companion-section-panel">
      <div className="companion-section-header"><div><h2>{it ? "Assicurazioni e scadenze documentali" : "Insurance and document expiry"}</h2><p>{it ? "Le scadenze registrate generano un promemoria anticipato secondo i giorni impostati." : "Recorded expiry dates create a reminder using the configured lead time."}</p></div></div>
      <details className="companion-form-disclosure"><summary>{it ? "Aggiungi assicurazione o scadenza" : "Add insurance or expiry"}</summary>
        <form className="form-stack companion-policy-form" onSubmit={(event) => void savePolicy(event)}>
          <div className="companion-event-common">
            <Field label={it ? "Tipo" : "Type"}><Select value={policyKind} onChange={(event) => setPolicyKind(event.target.value as Policy["kind"])}><option value="insurance">{it ? "Assicurazione" : "Insurance"}</option><option value="document">{it ? "Documento / certificato" : "Document / certificate"}</option></Select></Field>
            <Field label={it ? "Nome" : "Name"}><Input required maxLength={160} value={policyTitle} onChange={(event) => setPolicyTitle(event.target.value)} /></Field>
            <Field label={it ? "Compagnia / ente" : "Provider"}><Input maxLength={160} value={provider} onChange={(event) => setProvider(event.target.value)} /></Field>
            <Field label={it ? "Numero polizza / riferimento" : "Policy / reference"}><Input maxLength={120} value={reference} onChange={(event) => setReference(event.target.value)} /></Field>
            <Field label={it ? "Data scadenza" : "Expiry date"}><Input type="date" required value={expiry} onChange={(event) => setExpiry(event.target.value)} /></Field>
            <Field label={it ? "Promemoria anticipato (giorni)" : "Reminder in advance (days)"}><Input type="number" min="0" max="365" required value={reminderDays} onChange={(event) => setReminderDays(event.target.value)} /></Field>
          </div>
          <Field label={it ? "Note" : "Notes"}><Textarea rows={2} maxLength={5000} value={policyNotes} onChange={(event) => setPolicyNotes(event.target.value)} /></Field>
          <Button type="submit" disabled={saving}>{it ? "Salva scadenza" : "Save expiry"}</Button>
        </form>
      </details>
      {orderedPolicies.length === 0 ? <p className="companion-muted">{it ? "Nessuna assicurazione o scadenza registrata." : "No insurance or expiry records."}</p> :
        <div className="companion-policy-list">{orderedPolicies.map((policy) => <article className="companion-document-card" key={policy.id}>
          <div><strong>{policy.title}</strong><span>{policy.kind === "insurance" ? (it ? "Assicurazione" : "Insurance") : (it ? "Documento / certificato" : "Document / certificate")}</span></div>
          <div className="companion-document-meta"><span>{policy.provider || (it ? "Ente non indicato" : "Provider not specified")}{policy.reference ? " · " + policy.reference : ""}</span><strong>{it ? "Scade il " : "Expires "}{dateLabel(policy.expiresAt, locale)}</strong></div>
          <span>{it ? "Promemoria " : "Reminder "}{policy.reminderDays} {it ? "giorni prima" : "days before"}</span>
          {policy.notes && <p>{policy.notes}</p>}
          <div className="inline-actions"><Button size="sm" variant="danger" disabled={saving} onClick={() => void deletePolicy(policy.id)}>{it ? "Elimina scadenza" : "Delete expiry"}</Button></div>
        </article>)}</div>}
    </Panel>}
  </div>;
}
