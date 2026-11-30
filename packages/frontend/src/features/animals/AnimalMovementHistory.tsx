import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api, ApiError } from "../../lib/api";
import { Alert, Badge, Button, EmptyState, Field, Icon, Input, Panel, PanelHeader, Select, Textarea, useToast } from "../../components/ui";
import type { Locale } from "../../lib/domain";
import { formatDateTime } from "../../lib/domain";

type Move = {
  id: string;
  movedAt: string;
  reason?: string | null;
  fromLocation?: { name: string } | null;
  toLocation?: { name: string } | null;
};
type Transfer = {
  id: string;
  transferType: string;
  recipientName: string;
  recipientEmail?: string | null;
  recipientBreeder?: string | null;
  transferredAt: string;
  priceCents?: string | null;
  notes?: string | null;
};
type MovementEvent =
  | { id: string; kind: "move"; occurredAt: string; title: string; detail: string }
  | { id: string; kind: "transfer"; occurredAt: string; title: string; detail: string };

export function AnimalMovementHistory({ id, locale, readOnly, onTransferRecorded }: {
  id: string;
  locale: Locale;
  readOnly: boolean;
  onTransferRecorded: () => void;
}) {
  const it = locale === "it";
  const [moves, setMoves] = useState<Move[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [type, setType] = useState("sale");
  const [recipientName, setRecipientName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [recipientBreeder, setRecipientBreeder] = useState("");
  const [date, setDate] = useState(() => {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    return now.toISOString().slice(0, 16);
  });
  const [price, setPrice] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const { toast, show } = useToast();

  async function reload() {
    const [moveResponse, transferResponse] = await Promise.all([
      api.get<{ moves: Move[] }>(`/animals/${encodeURIComponent(id)}/location-history`),
      api.get<{ transfers: Transfer[] }>(`/animals/${encodeURIComponent(id)}/transfers`),
    ]);
    setMoves(moveResponse.moves);
    setTransfers(transferResponse.transfers);
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void Promise.all([
      api.get<{ moves: Move[] }>(`/animals/${encodeURIComponent(id)}/location-history`),
      api.get<{ transfers: Transfer[] }>(`/animals/${encodeURIComponent(id)}/transfers`),
    ]).then(([moveResponse, transferResponse]) => {
      if (!active) return;
      setMoves(moveResponse.moves);
      setTransfers(transferResponse.transfers);
    }).catch((reason: unknown) => {
      if (!active) return;
      setError(reason instanceof ApiError ? reason.message : (it ? "Impossibile caricare lo storico." : "Unable to load history."));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [id, it]);

  const events = useMemo<MovementEvent[]>(() => [
    ...moves.map((move): MovementEvent => ({
      id: "move:" + move.id,
      kind: "move",
      occurredAt: move.movedAt,
      title: (move.fromLocation?.name ?? (it ? "Non assegnato" : "Unassigned"))
        + " → " + (move.toLocation?.name ?? (it ? "Non assegnato" : "Unassigned")),
      detail: move.reason ?? "",
    })),
    ...transfers.map((transfer): MovementEvent => {
      const transferType = transfer.transferType === "sale" ? (it ? "Vendita" : "Sale")
        : transfer.transferType === "gift" ? (it ? "Cessione gratuita" : "Gift")
          : (it ? "Trasferimento ad allevatore" : "Breeder transfer");
      const priceLabel = transfer.priceCents == null ? "" : (Number(transfer.priceCents) / 100)
        .toLocaleString(it ? "it-IT" : "en-GB", { style: "currency", currency: "EUR" });
      return {
        id: "transfer:" + transfer.id,
        kind: "transfer",
        occurredAt: transfer.transferredAt,
        title: transfer.recipientName + " · " + transferType,
        detail: [transfer.recipientBreeder, priceLabel, transfer.notes].filter(Boolean).join(" · "),
      };
    }),
  ].sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt)), [moves, transfers, it]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post(`/animals/${encodeURIComponent(id)}/transfers`, {
        type,
        recipientName: recipientName.trim(),
        recipientEmail: recipientEmail.trim() || null,
        recipientBreeder: recipientBreeder.trim() || null,
        transferredAt: new Date(date).toISOString(),
        priceCents: price === "" ? null : Math.round(Number(price) * 100),
        notes: notes.trim() || null,
      });
      setRecipientName("");
      setRecipientEmail("");
      setRecipientBreeder("");
      setPrice("");
      setNotes("");
      setFormOpen(false);
      await reload();
      onTransferRecorded();
      show(it ? "Cessione registrata." : "Transfer recorded.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Impossibile registrare la cessione." : "Unable to record the transfer."));
    } finally {
      setBusy(false);
    }
  }

  return <Panel className="animal-movement-history">
    <PanelHeader
      title={it ? "Spostamenti e cessioni" : "Movements and transfers"}
      description={it ? "Un'unica cronologia per cambi di posizione e passaggi di proprietà." : "One timeline for location changes and ownership transfers."}
      action={!readOnly ? <Button size="sm" variant={formOpen ? "secondary" : "primary"} onClick={() => setFormOpen((open) => !open)}>
        <Icon name={formOpen ? "x" : "plus"} size={14} />{formOpen ? (it ? "Chiudi" : "Close") : (it ? "Registra cessione" : "Record transfer")}
      </Button> : undefined}
    />
    {error && <Alert tone="danger">{error}</Alert>}
    {formOpen && !readOnly && <form className="form-stack animal-transfer-form" onSubmit={submit}>
      <div className="form-grid">
        <Field label={it ? "Tipo" : "Type"}>
          <Select value={type} onChange={(event) => setType(event.target.value)}>
            <option value="sale">{it ? "Vendita" : "Sale"}</option>
            <option value="gift">{it ? "Cessione gratuita" : "Gift"}</option>
            <option value="breeder_transfer">{it ? "Trasferimento ad allevatore" : "Breeder transfer"}</option>
          </Select>
        </Field>
        <Field label={it ? "Destinatario" : "Recipient"}>
          <Input required maxLength={160} value={recipientName} onChange={(event) => setRecipientName(event.target.value)} />
        </Field>
        <Field label={it ? "Data e ora" : "Date and time"}>
          <Input required type="datetime-local" value={date} onChange={(event) => setDate(event.target.value)} />
        </Field>
      </div>
      <details className="form-optional-details" open={Boolean(recipientEmail || recipientBreeder || price || notes.trim())}>
        <summary>{it ? "Aggiungi contatti, prezzo e note" : "Add contact, price and notes"}</summary>
        <div className="form-grid">
          <Field label="Email"><Input type="email" maxLength={254} value={recipientEmail} onChange={(event) => setRecipientEmail(event.target.value)} /></Field>
          <Field label={it ? "Allevatore / attività" : "Breeder / business"}><Input maxLength={160} value={recipientBreeder} onChange={(event) => setRecipientBreeder(event.target.value)} /></Field>
          <Field label={it ? "Prezzo (€)" : "Price (€)"}><Input type="number" min="0" max="1000000" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} /></Field>
          <Field label={it ? "Note" : "Notes"}><Textarea rows={2} maxLength={5000} value={notes} onChange={(event) => setNotes(event.target.value)} /></Field>
        </div>
      </details>
      <div className="modal-actions">
        <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>{it ? "Annulla" : "Cancel"}</Button>
        <Button type="submit" disabled={busy || !recipientName.trim()}>{busy ? (it ? "Salvataggio…" : "Saving…") : (it ? "Registra cessione" : "Record transfer")}</Button>
      </div>
    </form>}
    {loading ? <div className="loading-state"><span className="spinner" /><span className="loading-state-label">{it ? "Caricamento storico" : "Loading history"}</span></div>
      : events.length
        ? <ol className="animal-movement-timeline">
            {events.map((event) => <li className="animal-movement-event" key={event.id}>
              <span className={"animal-movement-marker is-" + event.kind}><Icon name={event.kind === "move" ? "map-pin" : "arrow-left-right"} size={15} /></span>
              <div>
                <div className="animal-movement-meta"><time dateTime={event.occurredAt}>{formatDateTime(event.occurredAt, locale)}</time><Badge>{event.kind === "move" ? (it ? "Spostamento" : "Move") : (it ? "Cessione" : "Transfer")}</Badge></div>
                <strong>{event.title}</strong>
                {event.detail && <p>{event.detail}</p>}
              </div>
            </li>)}
          </ol>
        : <EmptyState
            title={it ? "Nessuno spostamento o trasferimento" : "No movements or transfers yet"}
            description={it ? "Quando cambi la posizione dell'animale o lo cedi, gli eventi compariranno qui in ordine cronologico." : "When you move or transfer this animal, the events will appear here in chronological order."}
            nextStep={it ? "Puoi iniziare registrando una cessione oppure spostando l'animale dalla sezione Posizione." : "Start by recording a transfer or moving the animal from the Location section."}
            action={!readOnly ? <Button size="sm" onClick={() => setFormOpen(true)}><Icon name="plus" size={14} />{it ? "Registra cessione" : "Record transfer"}</Button> : undefined}
          />}
    {toast}
  </Panel>;
}
