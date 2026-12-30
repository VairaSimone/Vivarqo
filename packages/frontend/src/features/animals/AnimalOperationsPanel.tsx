import type { TaskDto } from "@vivarqo/contracts/operations";
import { useResource } from "../../hooks/useResource";
import { formatDate, formatDateTime, queryString } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import { Button, Icon, Panel, PanelHeader, Badge, LoadingState, ErrorState } from "../../components/ui";
import "./AnimalOperationsPanel.css";

type HealthRecord = { id: string; title: string; status: "ongoing" | "resolved" | "chronic"; nextDueAt: string | null };
type ReproductionCycle = {
  id: string;
  name: string | null;
  startedOn: string;
  status: string;
  parentAAnimalId: string | null;
  parentBAnimalId: string | null;
  _count?: { clutches: number; offspringBatches: number };
};
type WeightGrowth = {
  current?: { count: number; firstWeightG: number | null; lastWeightG: number | null; changeG: number | null; changePercent: number | null };
  alerts?: Array<{ type: "loss" | "variation"; measuredAt: string; changePercent: number }>;
};
type CompanionReproduction = {
  id: string;
  femaleAnimalId: string;
  maleAnimalId: string;
  matedAt: string;
  pregnancyConfirmedAt: string | null;
  expectedDueAt: string | null;
  deliveredAt: string | null;
  status: "mated" | "pregnant" | "delivered" | "unsuccessful" | "cancelled";
  totalBorn: number | null;
  liveBorn: number | null;
};

export function AnimalOperationsPanel({
  animalId, category, statusLabel, locale, readOnly, healthRecords,
  onNewFeeding, onBulkFeeding, onNewWeight, onNewShed, onNewNote, onNewTask,
  onOpenHealth, onOpenReproduction,
}: {
  animalId: string;
  category: string;
  statusLabel: string;
  locale: Locale;
  readOnly: boolean;
  healthRecords: HealthRecord[];
  onNewFeeding: () => void;
  onBulkFeeding: () => void;
  onNewWeight: () => void;
  onNewShed?: () => void;
  onNewNote: () => void;
  onNewTask: () => void;
  onOpenHealth: () => void;
  onOpenReproduction: () => void;
}) {
  const english = locale === "en";
  const tasks = useResource<{ tasks: TaskDto[] }>(
    `/tasks${queryString({ animalId, status: "open", page: 1, pageSize: 5 })}`,
  );
  const weightGrowth = useResource<WeightGrowth>(`/animals/${encodeURIComponent(animalId)}/weight-growth?periodDays=90`);
  const cycles = useResource<{ cycles: ReproductionCycle[] }>(
    category === "reptiles" || category === "birds"
      ? "/reproduction-cycles?status=active&page=1&pageSize=100"
      : null,
  );
  const companionReproductions = useResource<{ records: CompanionReproduction[] }>(
    category === "dogs_cats" ? "/companion-reproductions" : null,
  );

  const activeHealthRecords = healthRecords.filter((record) => record.status !== "resolved");
  const now = Date.now();
  const nextHealthChecks = activeHealthRecords
    .filter((record) => {
      if (!record.nextDueAt) return false;
      const due = Date.parse(record.nextDueAt);
      return Number.isFinite(due) && due <= now + 30 * 86_400_000;
    })
    .sort((a, b) => Date.parse(a.nextDueAt!) - Date.parse(b.nextDueAt!))
    .slice(0, 3);
  const animalCycles = (cycles.data?.cycles ?? []).filter((cycle) =>
    cycle.parentAAnimalId === animalId || cycle.parentBAnimalId === animalId,
  );
  const animalCompanionReproductions = (companionReproductions.data?.records ?? []).filter((record) =>
    record.femaleAnimalId === animalId || record.maleAnimalId === animalId,
  );
  const changePercent = weightGrowth.data?.current?.changePercent;
  const weightCount = weightGrowth.data?.current?.count ?? 0;
  const hasWeightAlert = weightGrowth.data?.alerts?.some((alert) => alert.type === "loss") ?? false;
  const openTasks = tasks.data?.tasks ?? [];

  return <section className="animal-operations-panel" aria-label={english ? "Animal operational overview" : "Riepilogo operativo animale"}>
    <div className="animal-operations-heading">
      <div>
        <span className="animal-operations-eyebrow">{english ? "DAILY MANAGEMENT" : "GESTIONE QUOTIDIANA"}</span>
        <h2>{english ? "Operational overview" : "Centro operativo"}</h2>
        <p>{english ? "The latest information and the next actions for this animal." : "Le informazioni più recenti e le prossime azioni per questo animale."}</p>
      </div>
      <Badge tone={statusLabel.toLocaleLowerCase().includes("attiv") || statusLabel.toLocaleLowerCase().includes("active") ? "success" : "neutral"}>{statusLabel}</Badge>
    </div>

    {!readOnly && <div className="animal-operations-actions" aria-label={english ? "Quick actions" : "Azioni rapide"}>
      <Button size="sm" onClick={onNewFeeding}><Icon name="feed" size={15} />{english ? "Record feeding" : "Alimentazione"}</Button>
      <Button size="sm" variant="secondary" onClick={onBulkFeeding}><Icon name="layers" size={15} />{english ? "Bulk feeding" : "Alimentazione multipla"}</Button>
      <Button size="sm" variant="secondary" onClick={onNewWeight}><Icon name="scale" size={15} />{english ? "Add weight" : "Registra peso"}</Button>
      {onNewShed && <Button size="sm" variant="secondary" onClick={onNewShed}><Icon name="activity" size={15} />{english ? "Record shed" : "Registra muta"}</Button>}
      <Button size="sm" variant="secondary" onClick={onNewTask}><Icon name="calendar-plus" size={15} />{english ? "New task" : "Nuova attività"}</Button>
      <Button size="sm" variant="ghost" onClick={onNewNote}><Icon name="sticky-note" size={15} />{english ? "Add note" : "Aggiungi nota"}</Button>
    </div>}

    <div className="animal-operations-grid">
      <Panel>
        <PanelHeader title={english ? "Weight trend · 90 days" : "Andamento peso · 90 giorni"} />
        {weightGrowth.loading && !weightGrowth.data ? <LoadingState /> : weightGrowth.error
          ? <ErrorState message={weightGrowth.error.message} retry={weightGrowth.reload} />
          : weightCount < 2
            ? <div className="animal-operations-empty">{english ? "Add at least two weigh-ins to calculate a trend." : "Registra almeno due pesate per calcolare l'andamento."}</div>
            : <div className="animal-operations-metric">
              <strong className={changePercent != null && changePercent < 0 ? "is-negative" : "is-positive"}>
                {changePercent == null ? "—" : (changePercent > 0 ? "+" : "") + changePercent.toLocaleString(english ? "en-GB" : "it-IT", { maximumFractionDigits: 2 }) + "%"}
              </strong>
              <span>{english ? "change across" : "variazione su"} {weightCount} {english ? "measurements" : "pesate"}</span>
              {hasWeightAlert && <small className="animal-operations-warning">{english ? "A weight loss of at least 5% was detected between two consecutive weigh-ins." : "Rilevata una perdita di peso di almeno il 5% tra due pesate consecutive."}</small>}
            </div>}
      </Panel>

      <Panel>
        <PanelHeader title={english ? "Upcoming tasks" : "Prossime attività"} action={<Button size="sm" variant="ghost" onClick={onNewTask} disabled={readOnly}><Icon name="plus" size={14} />{english ? "Add" : "Aggiungi"}</Button>} />
        {tasks.loading && !tasks.data ? <LoadingState /> : tasks.error
          ? <ErrorState message={tasks.error.message} retry={tasks.reload} />
          : openTasks.length
            ? <ul className="animal-operations-list">
              {openTasks.slice(0, 4).map((task) => <li key={task.id}>
                <span><strong>{task.title}</strong><small>{formatDateTime(task.dueAt, locale)}</small></span>
                <Badge tone={Date.parse(task.dueAt) < now ? "warning" : "neutral"}>{Date.parse(task.dueAt) < now ? (english ? "Overdue" : "Scaduta") : (english ? "Open" : "Aperta")}</Badge>
              </li>)}
            </ul>
            : <div className="animal-operations-empty">{english ? "No open tasks linked to this animal." : "Nessuna attività aperta collegata a questo animale."}</div>}
      </Panel>

      <Panel>
        <PanelHeader title={english ? "Health" : "Salute"} action={<Button size="sm" variant="ghost" onClick={onOpenHealth}>{english ? "Open" : "Apri"}</Button>} />
        <div className="animal-operations-health-summary">
          <strong>{activeHealthRecords.length}</strong>
          <span>{english ? "ongoing or chronic records" : "problemi in corso o cronici"}</span>
        </div>
        {nextHealthChecks.length
          ? <ul className="animal-operations-compact-list">{nextHealthChecks.map((record) => <li key={record.id}><strong>{record.title}</strong><span>{formatDate(record.nextDueAt!, locale)}</span></li>)}</ul>
          : <div className="animal-operations-empty">{english ? "No health check due in the next 30 days." : "Nessun controllo sanitario in scadenza nei prossimi 30 giorni."}</div>}
      </Panel>

      {(category === "reptiles" || category === "birds") && <Panel>
        <PanelHeader title={english ? "Reproduction" : "Riproduzione"} action={<Button size="sm" variant="ghost" onClick={onOpenReproduction}>{english ? "Open" : "Apri"}</Button>} />
        {cycles.loading && !cycles.data ? <LoadingState /> : cycles.error
          ? <ErrorState message={cycles.error.message} retry={cycles.reload} />
          : animalCycles.length
            ? <ul className="animal-operations-compact-list">{animalCycles.slice(0, 3).map((cycle) => <li key={cycle.id}>
              <strong>{cycle.name || (english ? "Cycle started " : "Ciclo iniziato ") + formatDate(cycle.startedOn, locale)}</strong>
              <span>{cycle._count?.clutches ?? 0} {english ? "clutches" : "covate"} · {cycle._count?.offspringBatches ?? 0} {english ? "birth batches" : "gruppi nati"}</span>
            </li>)}</ul>
            : <div className="animal-operations-empty">{english ? "No active reproduction cycle linked to this animal." : "Nessun ciclo riproduttivo attivo collegato a questo animale."}</div>}
      </Panel>}
      {category === "dogs_cats" && <Panel>
        <PanelHeader title={english ? "Reproduction" : "Riproduzione"} action={<Button size="sm" variant="ghost" onClick={onOpenReproduction}>{english ? "Open" : "Apri"}</Button>} />
        {companionReproductions.loading && !companionReproductions.data ? <LoadingState /> : companionReproductions.error
          ? <ErrorState message={companionReproductions.error.message} retry={companionReproductions.reload} />
          : animalCompanionReproductions.length
            ? <ul className="animal-operations-compact-list">{animalCompanionReproductions.slice(0, 3).map((record) => {
              const due = record.expectedDueAt ? formatDate(record.expectedDueAt, locale) : null;
              const status = record.status === "pregnant" ? (english ? "Pregnancy confirmed" : "Gravidanza confermata")
                : record.status === "delivered" ? (english ? "Delivered" : "Parto completato")
                : record.status === "mated" ? (english ? "Mated" : "Accoppiamento registrato")
                : record.status === "unsuccessful" ? (english ? "Unsuccessful" : "Non riuscito")
                : (english ? "Cancelled" : "Annullato");
              return <li key={record.id}>
                <strong>{status}</strong>
                <span>{due ? (english ? "Expected delivery: " : "Parto previsto: ") + due : (english ? "Mating: " : "Accoppiamento: ") + formatDate(record.matedAt, locale)}
                  {record.status === "delivered" && record.totalBorn != null ? " · " + record.liveBorn + "/" + record.totalBorn + (english ? " live-born" : " nati vivi") : ""}
                </span>
              </li>;
            })}</ul>
            : <div className="animal-operations-empty">{english ? "No mating or pregnancy records linked to this animal." : "Nessun accoppiamento o gravidanza collegato a questo animale."}</div>}
      </Panel>}

    </div>
  </section>;
}
