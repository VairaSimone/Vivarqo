import { useMemo, useState } from "react";
import type { FeedingEntryDto, FeedingSessionDto } from "@vivarqo/contracts/care";
import type { AnimalNoteDto, CareRecordDto, ShedDto, WeightDto } from "@vivarqo/contracts/animals";
import { Badge, Button, EmptyState, Icon, IconButton, Pagination, Panel, PanelHeader } from "../../components/ui";
import { formatDateTime, formatWeight, getString } from "../../lib/domain";
import type { Locale } from "../../lib/domain";

type HistoryKind = "feeding" | "weight" | "shed" | "note";
type TimelineEvent =
  | { id: string; kind: "feeding"; occurredAt: string; title: string; detail: string; outcome: string; session: FeedingSessionDto; entry: FeedingEntryDto }
  | { id: string; kind: "weight"; occurredAt: string; title: string; detail: string; record: WeightDto }
  | { id: string; kind: "shed"; occurredAt: string; title: string; detail: string; record: ShedDto }
  | { id: string; kind: "note"; occurredAt: string; title: string; detail: string; record: AnimalNoteDto };

interface Props {
  animal: { id: string; name: string; category: string };
  locale: Locale;
  navigate: (path: string) => void;
  readOnly: boolean;
  sessions: FeedingSessionDto[];
  weights: WeightDto[];
  sheds: ShedDto[];
  notes: AnimalNoteDto[];
  feedingPagination?: { page: number; totalPages: number };
  onFeedingPageChange: (page: number) => void;
  onEditFeeding: (session: FeedingSessionDto, entry: FeedingEntryDto) => void;
  onDeleteFeeding: (entry: FeedingEntryDto) => void;
  onEditCare: (kind: "weight" | "shed" | "note", record: CareRecordDto) => void;
  onDeleteCare: (kind: "weight" | "shed" | "note", record: CareRecordDto) => void;
  onNewFeeding: () => void;
  onNewWeight: () => void;
  onNewShed: () => void;
  onNewNote: () => void;
}

export function AnimalHistoryTimeline({
  animal, locale, navigate, readOnly, sessions, weights, sheds, notes, feedingPagination,
  onFeedingPageChange, onEditFeeding, onDeleteFeeding, onEditCare, onDeleteCare,
  onNewFeeding, onNewWeight, onNewShed, onNewNote,
}: Props) {
  const it = locale === "it";
  const [filter, setFilter] = useState<"all" | HistoryKind>("all");
  const events = useMemo<TimelineEvent[]>(() => {
    const feedingEvents: TimelineEvent[] = sessions.flatMap((session) => session.entries
      .filter((entry) => entry.animalId === animal.id)
      .map((entry) => {
        const outcome = getString(entry, "outcome", "unknown");
        const food = [getString(entry, "foodType"), getString(entry, "foodSize")].filter(Boolean).join(" · ");
        const weight = getString(entry, "foodWeightG");
        const preyState = getString(entry, "preyState");
        const preyLabel = preyState === "frozen" ? (it ? "Congelata" : "Frozen")
          : preyState === "thawed" ? (it ? "Scongelata" : "Thawed")
            : preyState === "live" ? (it ? "Viva" : "Live") : "";
        const detail = [
          food || (it ? "Alimento non specificato" : "Food not specified"),
          weight ? formatWeight(weight, locale) : "",
          preyLabel,
          getString(entry, "notes"),
        ].filter(Boolean).join(" · ");
        return {
          id: "feeding:" + entry.id,
          kind: "feeding" as const,
          occurredAt: session.performedAt,
          title: it ? "Alimentazione registrata" : "Feeding recorded",
          detail,
          outcome,
          session,
          entry,
        };
      }));
    const weightEvents: TimelineEvent[] = weights.map((record) => ({
      id: "weight:" + record.id,
      kind: "weight",
      occurredAt: record.measuredAt,
      title: formatAnimalWeight(Number(record.weightG), locale, animal.category),
      detail: record.notes ?? "",
      record,
    }));
    const shedEvents: TimelineEvent[] = sheds.map((record) => ({
      id: "shed:" + record.id,
      kind: "shed",
      occurredAt: record.occurredAt,
      title: record.outcome === "complete" ? (it ? "Muta completa" : "Complete shed")
        : record.outcome === "partial" ? (it ? "Muta parziale" : "Partial shed")
          : (it ? "Muta da verificare" : "Shed to review"),
      detail: record.notes ?? "",
      record,
    }));
    const noteEvents: TimelineEvent[] = notes.map((record) => ({
      id: "note:" + record.id,
      kind: "note",
      occurredAt: record.occurredAt,
      title: record.title?.trim() || (it ? "Nota · " + record.category : "Note · " + record.category),
      detail: record.body,
      record,
    }));
    return [...feedingEvents, ...weightEvents, ...shedEvents, ...noteEvents]
      .sort((left, right) => Date.parse(right.occurredAt) - Date.parse(left.occurredAt));
  }, [animal.id, animal.category, sessions, weights, sheds, notes, it, locale]);

  const visibleEvents = filter === "all" ? events : events.filter((event) => event.kind === filter);
  const filters: Array<{ key: "all" | HistoryKind; label: string; count: number }> = [
    { key: "all", label: it ? "Tutti" : "All", count: events.length },
    { key: "feeding", label: it ? "Alimentazioni" : "Feedings", count: events.filter((event) => event.kind === "feeding").length },
    { key: "weight", label: it ? "Pesi" : "Weights", count: events.filter((event) => event.kind === "weight").length },
    ...(animal.category === "reptiles" ? [{ key: "shed" as const, label: it ? "Mute" : "Sheds", count: events.filter((event) => event.kind === "shed").length }] : []),
    { key: "note", label: it ? "Note" : "Notes", count: events.filter((event) => event.kind === "note").length },
  ];

  const categoryLabel: Record<HistoryKind, string> = {
    feeding: it ? "Alimentazione" : "Feeding",
    weight: it ? "Peso" : "Weight",
    shed: it ? "Muta" : "Shed",
    note: it ? "Nota" : "Note",
  };
  const categoryIcon: Record<HistoryKind, string> = { feeding: "feed", weight: "weight", shed: "leaf", note: "file" };

  return (
    <Panel className="animal-history-timeline">
      <PanelHeader
        title={it ? "Cronologia dell'animale" : "Animal timeline"}
        description={it ? "Alimentazioni, pesature, mute e note in un'unica sequenza cronologica." : "Feedings, weights, sheds and notes in one chronological sequence."}
        action={!readOnly ? <div className="inline-actions">
          <Button size="sm" variant="secondary" onClick={onNewFeeding}><Icon name="feed" size={14} />{it ? "Pasto" : "Feeding"}</Button>
          <Button size="sm" variant="ghost" onClick={onNewWeight}><Icon name="weight" size={14} />{it ? "Peso" : "Weight"}</Button>
          {animal.category === "reptiles" && <Button size="sm" variant="ghost" onClick={onNewShed}><Icon name="leaf" size={14} />{it ? "Muta" : "Shed"}</Button>}
          <Button size="sm" variant="ghost" onClick={onNewNote}><Icon name="plus" size={14} />{it ? "Nota" : "Note"}</Button>
        </div> : undefined}
      />
      <div className="animal-history-filters" role="group" aria-label={it ? "Filtra lo storico" : "Filter history"}>
        {filters.map((item) => (
          <button type="button" key={item.key} className={filter === item.key ? "is-active" : ""} aria-pressed={filter === item.key} onClick={() => setFilter(item.key)}>
            {item.label}<span>{item.count}</span>
          </button>
        ))}
      </div>
      {visibleEvents.length === 0
        ? <EmptyState
            title={filter === "all" ? (it ? "Nessuna attività registrata" : "No activity recorded yet") : (it ? "Nessun evento per questo filtro" : "No events for this filter")}
            description={filter === "all"
              ? (it ? "Lo storico si popola quando registri alimentazioni, pesature, mute o note." : "Your timeline fills in as you record feedings, weights, sheds or notes.")
              : (it ? "Prova un'altra categoria oppure registra il primo evento." : "Choose another category or record the first event.")}
            nextStep={filter === "all"
              ? (it ? "Inizia da un'operazione semplice: registra il primo pasto o una pesatura." : "Start with one simple action: record the first feeding or weight.")
              : undefined}
            action={!readOnly && filter === "all" ? <Button size="sm" onClick={onNewFeeding}><Icon name="feed" size={14} />{it ? "Registra il primo pasto" : "Record first feeding"}</Button> : undefined}
          />
        : <ol className="animal-history-list">
            {visibleEvents.map((event) => (
              <li className="animal-history-event" key={event.id}>
                <span className={"animal-history-event-icon is-" + event.kind}><Icon name={categoryIcon[event.kind]} size={15} /></span>
                <div className="animal-history-event-body">
                  <div className="animal-history-event-meta">
                    <time dateTime={event.occurredAt}>{formatDateTime(event.occurredAt, locale)}</time>
                    <Badge>{categoryLabel[event.kind]}</Badge>
                    {event.kind === "feeding" && <Badge tone={event.outcome === "ate" ? "success" : event.outcome === "refused" ? "warning" : "neutral"}>
                      {event.outcome === "ate" ? (it ? "Accettato" : "Accepted")
                        : event.outcome === "refused" ? (it ? "Rifiutato" : "Refused")
                          : event.outcome === "unknown" ? (it ? "Non noto" : "Unknown") : event.outcome}
                    </Badge>}
                  </div>
                  <strong>{event.title}</strong>
                  {event.detail && <p>{event.detail}</p>}
                  <button type="button" className="animal-history-animal-link" onClick={() => navigate("/animals/" + encodeURIComponent(animal.id))}>
                    {animal.name} <Icon name="chevron" size={12} />
                  </button>
                </div>
                {!readOnly && <div className="row-actions animal-history-event-actions">
                  {event.kind === "feeding"
                    ? <>
                        <IconButton label={it ? "Modifica alimentazione" : "Edit feeding"} onClick={() => onEditFeeding(event.session, event.entry)}><Icon name="edit" size={14} /></IconButton>
                        <IconButton label={it ? "Elimina alimentazione" : "Delete feeding"} onClick={() => onDeleteFeeding(event.entry)}><Icon name="trash" size={14} /></IconButton>
                      </>
                    : <>
                        <IconButton label={it ? "Modifica evento" : "Edit event"} onClick={() => onEditCare(event.kind, event.record)}><Icon name="edit" size={14} /></IconButton>
                        <IconButton label={it ? "Elimina evento" : "Delete event"} onClick={() => onDeleteCare(event.kind, event.record)}><Icon name="trash" size={14} /></IconButton>
                      </>}
                </div>}
              </li>
            ))}
          </ol>}
      {feedingPagination && feedingPagination.totalPages > 1 && <div className="animal-history-pagination">
        <p>{it ? "La paginazione carica le altre alimentazioni; gli altri eventi restano ordinati nella stessa cronologia." : "Pagination loads more feedings; other event types stay in the same chronological list."}</p>
        <Pagination page={feedingPagination.page} totalPages={feedingPagination.totalPages} onChange={onFeedingPageChange} label={it ? "Pagine alimentazioni" : "Feeding pages"} />
      </div>}
    </Panel>
  );
}

function formatAnimalWeight(weightG: number, locale: Locale, category: string): string {
  if (!Number.isFinite(weightG)) return "—";
  if (category === "dogs_cats") {
    return (weightG / 1000).toLocaleString(locale === "it" ? "it-IT" : "en-GB", { maximumFractionDigits: 3 }) + " kg";
  }
  return formatWeight(weightG, locale);
}
