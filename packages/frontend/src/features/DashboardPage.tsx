import { useState } from "react";
import type { DashboardActivityDto, DashboardTaskDto } from "@vivarqo/contracts/operations";
import { parseDashboardActivityResponse } from "@vivarqo/contracts/operations";
import { api, ApiError } from "../lib/api";
import { formatDateTime } from "../lib/domain";
import type { Locale } from "../lib/domain";
import { translate } from "../lib/i18n";
import { useResource } from "../hooks/useResource";
import { Badge, Button, EmptyState, ErrorState, Icon, PageHeader, Panel, PanelHeader, Skeleton, useToast } from "../components/ui";
import "./dashboard.css";

type DashboardTasksResponse = {
  tasks: {
    dueToday: DashboardTaskDto[];
    overdue: DashboardTaskDto[];
    completedToday: DashboardTaskDto[];
    upcoming: DashboardTaskDto[];
  };
  counts: { dueToday: number; overdue: number; completedToday: number; upcoming: number };
  truncated: { dueToday: boolean; overdue: boolean; completedToday: boolean; upcoming: boolean };
};
type FeedingAlert = {
  id: string;
  name: string;
  species: string;
  photoUrl?: string | null;
  lastMealAt: string | null;
  daysSinceLastMeal: number;
  feedingIntervalDays: number;
  feedingStatus: "no_history" | "overdue" | "due_soon";
};
type DashboardOverview = {
  activeAnimals: number;
  feedingsToday: number;
  lowStockItems: Array<{ id: string; name: string; quantityOnHand: string; minimumQuantity: string; unit: string }>;
  lowStockCount: number;
};
type SmartSuggestion = { id: string; type: string; title: string; dueAt: string | null; targetPath: string };

type TaskFilter = "all" | "overdue" | "today" | "upcoming";

export function DashboardPage({ locale, timezone, navigate }: { locale: Locale; timezone: string; navigate: (path: string) => void }) {
  const t = (key: string) => translate(locale, key);
  const tasksResource = useResource<DashboardTasksResponse>("/home/today/tasks");
  const feedingAlertsResource = useResource<{ items: FeedingAlert[] }>("/home/today/feeding-alerts");
  const overviewResource = useResource<DashboardOverview>("/home/today/overview");
  const activityResource = useResource<DashboardActivityDto>("/home/today/activity", parseDashboardActivityResponse);
  const suggestionsResource = useResource<{ smartSuggestions: SmartSuggestion[] }>("/home/today/recent");
  const { toast, show } = useToast();

  const [taskFilter, setTaskFilter] = useState<TaskFilter>("all");
  const [completedOptimistically, setCompletedOptimistically] = useState<string[]>([]);
  const [completing, setCompleting] = useState<string | null>(null);
  const taskData = tasksResource.data;
  const counts = taskData?.counts;
  const overdue = (taskData?.tasks.overdue ?? []).filter((task) => !completedOptimistically.includes(task.id));
  const dueToday = (taskData?.tasks.dueToday ?? []).filter((task) => !completedOptimistically.includes(task.id));
  const upcoming = (taskData?.tasks.upcoming ?? []).filter((task) => !completedOptimistically.includes(task.id));
  const feedingAlerts = feedingAlertsResource.data?.items ?? [];
  const overview = overviewResource.data;
  const smartSuggestions = suggestionsResource.data?.smartSuggestions ?? [];
  const activity = activityResource.data;
  const overdueCount = counts?.overdue ?? overdue.length;
  const dueTodayCount = counts?.dueToday ?? dueToday.length;
  const upcomingCount = counts?.upcoming ?? upcoming.length;
  const totalOpenTasks = overdueCount + dueTodayCount + upcomingCount;
  const dashboardTone = tasksResource.error ? "error" : overdueCount > 0 ? "critical" : dueTodayCount > 0 || feedingAlerts.length > 0 ? "attention" : "calm";

  const greeting = getGreeting(timezone, locale);
  const dayStatus = tasksResource.error
    ? (locale === "it" ? "Non riesco a caricare le scadenze. Riprova tra poco." : "Today's deadlines could not be loaded. Please retry.")
    : tasksResource.loading && !taskData
      ? (locale === "it" ? "Sto preparando il riepilogo della giornata…" : "Preparing today's overview…")
      : overdueCount > 0
        ? (locale === "it" ? `${overdueCount} attività scadute da recuperare.` : `${overdueCount} overdue tasks need attention.`)
        : dueTodayCount > 0
          ? (locale === "it" ? `${dueTodayCount} attività in programma oggi.` : `${dueTodayCount} tasks are scheduled for today.`)
          : (locale === "it" ? "Nessuna scadenza urgente: puoi concentrarti sulla routine." : "No urgent deadlines. You can focus on routine care.");

  function refreshDashboard() {
    tasksResource.reload();
    feedingAlertsResource.reload();
    overviewResource.reload();
    activityResource.reload();
    suggestionsResource.reload();
  }

  async function completeTask(id: string) {
    setCompleting(id);
    setCompletedOptimistically((current) => current.includes(id) ? current : [...current, id]);
    try {
      const result = await api.post<{ nextDueAt: string | null }>(`/tasks/${encodeURIComponent(id)}/complete`);
      show(result.nextDueAt
        ? (locale === "it" ? `Attività completata. Prossima scadenza: ${formatDateTime(result.nextDueAt, locale, timezone)}` : `Task completed. Next due: ${formatDateTime(result.nextDueAt, locale, timezone)}`)
        : t("taskCompleted"));
      tasksResource.reload();
    } catch (error) {
      setCompletedOptimistically((current) => current.filter((taskId) => taskId !== id));
      show(error instanceof ApiError ? error.message : t("operationFailed"), "error");
    } finally {
      setCompleting(null);
    }
  }

  const categoryLabels: Record<string, string> = {
    feeding: locale === "it" ? "Alimentazione" : "Feeding",
    weighing: locale === "it" ? "Peso" : "Weight",
    shed_check: locale === "it" ? "Muta" : "Shed",
    cleaning: locale === "it" ? "Pulizia" : "Cleaning",
    reproduction: locale === "it" ? "Riproduzione" : "Reproduction",
    incubation: locale === "it" ? "Incubazione" : "Incubation",
    document: locale === "it" ? "Documento" : "Document",
    inventory: locale === "it" ? "Scorte" : "Inventory",
    health: locale === "it" ? "Salute" : "Health",
    custom: locale === "it" ? "Personalizzata" : "Custom",
  };

  function renderTask(task: DashboardTaskDto, isOverdue = false) {
    const target = task.category === "health" ? "/companion-care" : `/tasks/${encodeURIComponent(task.id)}`;
    const animal = task.animal?.name;
    return (
      <article className={`dashboard-v2-task${isOverdue ? " is-overdue" : ""}`} key={task.id}>
        <button
          className="dashboard-v2-task-check"
          aria-label={locale === "it" ? `Completa: ${task.title}` : `Complete: ${task.title}`}
          title={locale === "it" ? "Segna come completata" : "Mark as complete"}
          disabled={completing === task.id}
          onClick={() => void completeTask(task.id)}
        >
          <Icon name="check" size={15} />
        </button>
        <button className="dashboard-v2-task-main" aria-label={`${locale === "it" ? "Apri attività" : "Open task"}: ${task.title}`} onClick={() => navigate(target)}>
          <strong>{task.title}</strong>
          <span>
            {categoryLabels[task.category] ?? categoryLabels.custom}
            {animal ? ` · ${animal}` : ""}
            { ` · ${formatDateTime(task.dueAt, locale, timezone)}` }
          </span>
        </button>
        <Badge tone={isOverdue ? "danger" : "warning"}>{isOverdue ? (locale === "it" ? "In ritardo" : "Overdue") : (locale === "it" ? "Oggi" : "Today")}</Badge>
        <button className="dashboard-v2-task-open" aria-label={locale === "it" ? `Apri ${task.title}` : `Open ${task.title}`} onClick={() => navigate(target)}>
          <Icon name="chevron" size={16} />
        </button>
      </article>
    );
  }

  const taskGroups = taskFilter === "all"
    ? [
        { key: "overdue", title: locale === "it" ? "In ritardo" : "Overdue", count: overdueCount, items: overdue.slice(0, 3), isOverdue: true },
        { key: "today", title: locale === "it" ? "Da fare oggi" : "Due today", count: dueTodayCount, items: dueToday.slice(0, 4), isOverdue: false },
        { key: "upcoming", title: locale === "it" ? "Nei prossimi 7 giorni" : "Next 7 days", count: upcomingCount, items: upcoming.slice(0, 3), isOverdue: false },
      ]
    : taskFilter === "overdue"
      ? [{ key: "overdue", title: locale === "it" ? "In ritardo" : "Overdue", count: overdueCount, items: overdue.slice(0, 8), isOverdue: true }]
      : taskFilter === "today"
        ? [{ key: "today", title: locale === "it" ? "Da fare oggi" : "Due today", count: dueTodayCount, items: dueToday.slice(0, 8), isOverdue: false }]
        : [{ key: "upcoming", title: locale === "it" ? "Nei prossimi 7 giorni" : "Next 7 days", count: upcomingCount, items: upcoming.slice(0, 8), isOverdue: false }];

  const noTasksInSelection = taskGroups.every((group) => group.items.length === 0);
  const activityMax = Math.max(1, ...(activity?.days ?? []).map((day) => day.total));
  const metricValue = (value: number | undefined, loading: boolean, hasData: boolean, failed: boolean) => loading && !hasData ? "…" : failed && !hasData ? "—" : value ?? 0;
  const suggestions = smartSuggestions.slice(0, 3);

  return (
    <div className="page-stack dashboard-page dashboard-page-v2">
      <PageHeader
        eyebrow={formatPageDate(new Date(), locale, timezone)}
        title={t("dashboardTitle")}
        description={locale === "it" ? "Le priorità del tuo allevamento, senza rumore." : "Your collection priorities, without the noise."}
        action={<Button variant="secondary" onClick={() => navigate("/calendar")}><Icon name="calendar" size={16} />{t("openCalendar")}</Button>}
      />

      <section className={`dashboard-v2-hero tone-${dashboardTone}`} aria-live="polite">
        <div className="dashboard-v2-hero-copy">
          <span className="eyebrow">{locale === "it" ? "IL PUNTO DELLA GIORNATA" : "TODAY AT A GLANCE"}</span>
          <h2>{greeting}</h2>
          <p>{dayStatus}</p>
          <div className="dashboard-v2-hero-meta">
            {overviewResource.loading && !overview ? (locale === "it" ? "Caricamento allevamento…" : "Loading collection…") : overview
              ? `${overview.activeAnimals} ${locale === "it" ? "animali attivi" : "active animals"} · ${overview.feedingsToday} ${locale === "it" ? "alimentazioni oggi" : "feedings today"}`
              : (locale === "it" ? "Dati di riepilogo non disponibili" : "Summary data unavailable")}
          </div>
        </div>
        <div className="dashboard-v2-hero-actions">
          <Button onClick={() => navigate("/feeding?bulk=1")}><Icon name="feed" size={16} />{locale === "it" ? "Registra pasti" : "Record feedings"}</Button>
          <Button variant="secondary" onClick={() => navigate("/tasks?create=1")}><Icon name="plus" size={16} />{t("addTask")}</Button>
          <Button variant="ghost" onClick={() => navigate("/animals")}><Icon name="weight" size={16} />{locale === "it" ? "Registra pesi" : "Record weights"}</Button>
          <Button variant="ghost" onClick={refreshDashboard} aria-label={locale === "it" ? "Aggiorna dashboard" : "Refresh dashboard"}><Icon name="refresh" size={16} />{locale === "it" ? "Aggiorna" : "Refresh"}</Button>
        </div>
      </section>

      <section className="dashboard-v2-metrics" aria-label={locale === "it" ? "Indicatori operativi" : "Operational indicators"}>
        <button className="dashboard-v2-metric metric-danger" onClick={() => setTaskFilter("overdue")}>
          <span>{locale === "it" ? "Scadute" : "Overdue"}</span>
          <strong>{metricValue(counts?.overdue, tasksResource.loading, Boolean(taskData), Boolean(tasksResource.error))}</strong>
          <small>{locale === "it" ? "Attività da recuperare" : "Tasks to catch up"}</small>
        </button>
        <button className="dashboard-v2-metric metric-warning" onClick={() => setTaskFilter("today")}>
          <span>{locale === "it" ? "Oggi" : "Today"}</span>
          <strong>{metricValue(counts?.dueToday, tasksResource.loading, Boolean(taskData), Boolean(tasksResource.error))}</strong>
          <small>{locale === "it" ? "Attività in programma" : "Scheduled tasks"}</small>
        </button>
        <button className="dashboard-v2-metric metric-attention" onClick={() => document.getElementById("dashboard-v2-animals")?.scrollIntoView({ behavior: "smooth", block: "start" })}>
          <span>{locale === "it" ? "Animali da controllare" : "Animals to check"}</span>
          <strong>{metricValue(feedingAlerts.length, feedingAlertsResource.loading, Boolean(feedingAlertsResource.data), Boolean(feedingAlertsResource.error))}</strong>
          <small>{locale === "it" ? "Intervallo alimentare" : "Feeding interval"}</small>
        </button>
        <button className="dashboard-v2-metric metric-stock" onClick={() => navigate("/inventory?lowStock=true")}>
          <span>{locale === "it" ? "Scorte insufficienti" : "Low stock"}</span>
          <strong>{metricValue(overview?.lowStockCount, overviewResource.loading, Boolean(overview), Boolean(overviewResource.error))}</strong>
          <small>{locale === "it" ? "Sotto la soglia impostata" : "Below configured threshold"}</small>
        </button>
      </section>

      <section className="dashboard-v2-main-grid">
        <Panel className="dashboard-v2-panel dashboard-v2-priorities">
          <PanelHeader
            title={locale === "it" ? "Cosa devo fare?" : "What needs doing?"}
            action={<Button variant="ghost" size="sm" onClick={() => navigate("/tasks")}>{t("viewAll")} <Icon name="arrow" size={14} /></Button>}
          />
          <div className="dashboard-v2-filters" role="group" aria-label={locale === "it" ? "Filtra scadenze" : "Filter deadlines"}>
            {([
              ["all", locale === "it" ? "Priorità" : "Priorities", totalOpenTasks],
              ["overdue", locale === "it" ? "Scadute" : "Overdue", overdueCount],
              ["today", locale === "it" ? "Oggi" : "Today", dueTodayCount],
              ["upcoming", locale === "it" ? "Prossimi 7 gg" : "Next 7 days", upcomingCount],
            ] as const).map(([key, label, count]) => (
              <button key={key} className={taskFilter === key ? "is-active" : ""} aria-pressed={taskFilter === key} onClick={() => setTaskFilter(key)}>
                {label}<span>{count}</span>
              </button>
            ))}
          </div>
          {tasksResource.loading && !taskData ? <Skeleton rows={5} /> : tasksResource.error
            ? <ErrorState message={tasksResource.error.message} retry={tasksResource.reload} />
            : noTasksInSelection
              ? <EmptyState
                  title={taskFilter === "upcoming" ? (locale === "it" ? "Nessuna scadenza nei prossimi 7 giorni" : "No deadlines in the next 7 days") : (locale === "it" ? "Tutto sotto controllo" : "All clear")}
                  description={taskFilter === "upcoming" ? (locale === "it" ? "Le prossime attività compariranno qui." : "Upcoming tasks will appear here.") : (locale === "it" ? "Non ci sono attività aperte in questo intervallo." : "There are no open tasks in this time range.")}
                  action={<Button size="sm" variant="secondary" onClick={() => navigate("/tasks?create=1")}><Icon name="plus" size={14} />{t("addTask")}</Button>}
                />
              : <div className="dashboard-v2-task-groups">
                  {taskGroups.filter((group) => group.items.length > 0).map((group) => (
                    <section className="dashboard-v2-task-group" key={group.key}>
                      <div className="dashboard-v2-group-heading">
                        <h3>{group.title}</h3>
                        <Badge tone={group.isOverdue ? "danger" : "warning"}>{group.count}</Badge>
                      </div>
                      {group.items.map((task) => renderTask(task, group.isOverdue))}
                      {group.count > group.items.length && <p className="dashboard-v2-more">{locale === "it" ? `Altre ${group.count - group.items.length} attività. Apri il registro per visualizzarle tutte.` : `${group.count - group.items.length} more tasks. Open the task list to see them all.`}</p>}
                    </section>
                  ))}
                  {(taskData?.truncated.overdue || taskData?.truncated.dueToday || taskData?.truncated.upcoming) && <p className="dashboard-v2-more">{t("truncatedNotice")}</p>}
                </div>}
          {suggestions.length > 0 && (
            <div className="dashboard-v2-suggestions">
              <strong>{locale === "it" ? "Altre scadenze da tenere d'occhio" : "Other dates to keep an eye on"}</strong>
              {suggestions.map((item) => (
                <button key={item.id} onClick={() => navigate(item.targetPath)}>
                  <Icon name={item.type === "expected_hatch" ? "egg" : "clock"} size={15} />
                  <span>{item.title}</span>
                  <small>{item.dueAt ? formatDateTime(item.dueAt, locale, timezone) : ""}</small>
                  <Icon name="chevron" size={14} />
                </button>
              ))}
            </div>
          )}
        </Panel>

        <div className="dashboard-v2-side">
          <div id="dashboard-v2-animals" className="dashboard-v2-anchor">
          <Panel className="dashboard-v2-panel">
            <PanelHeader
              title={locale === "it" ? "Quali animali richiedono attenzione?" : "Which animals need attention?"}
              action={<Badge tone={feedingAlerts.length ? "warning" : "success"}>{feedingAlerts.length}</Badge>}
            />
            <p className="dashboard-v2-panel-hint">{locale === "it" ? "Basato sugli intervalli di alimentazione configurati nelle schede." : "Based on the feeding intervals configured on each animal."}</p>
            {feedingAlertsResource.loading && !feedingAlertsResource.data ? <Skeleton rows={3} /> : feedingAlertsResource.error
              ? <ErrorState message={feedingAlertsResource.error.message} retry={feedingAlertsResource.reload} />
              : feedingAlerts.length === 0
                ? <EmptyState title={locale === "it" ? "Nessun controllo in sospeso" : "No animals to check"} description={locale === "it" ? "Non risultano alimentazioni in ritardo o vicine alla scadenza." : "No feeding intervals are overdue or approaching."} />
                : <div className="dashboard-v2-alert-list">
                    {feedingAlerts.slice(0, 5).map((animal) => {
                      const noHistory = animal.feedingStatus === "no_history";
                      const late = animal.feedingStatus === "overdue";
                      const status = noHistory
                        ? (locale === "it" ? "Nessun pasto registrato" : "No feeding history")
                        : late ? (locale === "it" ? "Alimentazione in ritardo" : "Feeding overdue") : (locale === "it" ? "Da programmare" : "Due soon");
                      const detail = noHistory
                        ? (locale === "it" ? "Registra il primo pasto per iniziare il monitoraggio." : "Record the first meal to start tracking.")
                        : (locale === "it"
                            ? `Ultimo pasto ${formatDateTime(animal.lastMealAt, locale, timezone)} · ${animal.daysSinceLastMeal}/${animal.feedingIntervalDays} giorni`
                            : `Last meal ${formatDateTime(animal.lastMealAt, locale, timezone)} · ${animal.daysSinceLastMeal}/${animal.feedingIntervalDays} days`);
                      return (
                        <button className="dashboard-v2-animal" key={animal.id} onClick={() => navigate(`/animals/${encodeURIComponent(animal.id)}`)}>
                          {animal.photoUrl
                            ? <img src={animal.photoUrl} alt="" loading="lazy" />
                            : <span className="dashboard-v2-animal-placeholder"><Icon name="snake" size={18} /></span>}
                          <span className="dashboard-v2-animal-copy">
                            <strong>{animal.name}</strong>
                            <small>{animal.species} · {detail}</small>
                            <em className={late ? "is-late" : noHistory ? "is-unknown" : "is-soon"}>{status}</em>
                          </span>
                          <Icon name="chevron" size={15} />
                        </button>
                      );
                    })}
                  </div>}
            {feedingAlerts.length > 5 && <Button size="sm" variant="ghost" onClick={() => navigate("/animals")}>{locale === "it" ? `Vedi tutti i ${feedingAlerts.length} animali` : `View all ${feedingAlerts.length} animals`} <Icon name="arrow" size={13} /></Button>}
          </Panel>
          </div>

          <Panel className="dashboard-v2-panel dashboard-v2-stock">
            <PanelHeader
              title={locale === "it" ? "Scorte da reintegrare" : "Stock to replenish"}
              action={<Button size="sm" variant="ghost" onClick={() => navigate("/inventory?lowStock=true")}>{t("viewAll")} <Icon name="arrow" size={13} /></Button>}
            />
            {overviewResource.loading && !overview ? <Skeleton rows={2} /> : overviewResource.error
              ? <ErrorState message={overviewResource.error.message} retry={overviewResource.reload} />
              : overview?.lowStockItems.length
                ? <div className="dashboard-v2-stock-list">
                    {overview.lowStockItems.slice(0, 3).map((item) => (
                      <button key={item.id} onClick={() => navigate(`/inventory?item=${encodeURIComponent(item.id)}`)}>
                        <span><strong>{item.name}</strong><small>{locale === "it" ? "Disponibile" : "On hand"}: {item.quantityOnHand} {item.unit}</small></span>
                        <Badge tone="danger">{locale === "it" ? `Min. ${item.minimumQuantity}` : `Min. ${item.minimumQuantity}`}</Badge>
                      </button>
                    ))}
                  </div>
                : <EmptyState title={locale === "it" ? "Scorte sufficienti" : "Stock levels are healthy"} description={locale === "it" ? "Nessun articolo è sotto la soglia minima impostata." : "No item is below its configured minimum level."} />}
          </Panel>
        </div>
      </section>

      <Panel className="dashboard-v2-panel dashboard-v2-activity">
        <PanelHeader
          title={locale === "it" ? "Come sta andando l'allevamento?" : "How is the collection doing?"}
          action={<span className="dashboard-v2-period">{locale === "it" ? "Ultimi 7 giorni" : "Last 7 days"}</span>}
        />
        {activityResource.loading && !activity ? <Skeleton rows={4} /> : activityResource.error
          ? <ErrorState message={activityResource.error.message} retry={activityResource.reload} />
          : <>
              <div className="dashboard-v2-activity-summary">
                <strong>{activity?.totals.total ?? 0}</strong>
                <span>{locale === "it" ? "attività registrate" : "recorded activities"}</span>
                <small>
                  {locale === "it"
                    ? `${activity?.totals.feedings ?? 0} alimentazioni · ${activity?.totals.completedTasks ?? 0} attività completate · ${activity?.totals.careRecords ?? 0} controlli e note`
                    : `${activity?.totals.feedings ?? 0} feedings · ${activity?.totals.completedTasks ?? 0} tasks completed · ${activity?.totals.careRecords ?? 0} checks and notes`}
                </small>
              </div>
              <div className="dashboard-v2-chart" role="img" aria-label={locale === "it" ? "Grafico delle attività registrate negli ultimi sette giorni, suddivise tra alimentazioni, attività completate e controlli o note." : "Chart of activity recorded over the last seven days, split into feedings, completed tasks, and checks or notes."}>
                {(activity?.days ?? []).map((day) => {
                  const dateLabel = formatDayLabel(day.date, locale);
                  const segments = [
                    { key: "care", value: day.careRecords, className: "is-care" },
                    { key: "tasks", value: day.completedTasks, className: "is-tasks" },
                    { key: "feedings", value: day.feedings, className: "is-feedings" },
                  ];
                  return (
                    <div className="dashboard-v2-chart-column" key={day.date} aria-hidden="true" title={`${day.date}: ${day.total} ${locale === "it" ? "attività" : "activities"}`}>
                      <strong>{day.total}</strong>
                      <div className="dashboard-v2-chart-track">
                        {segments.map((segment) => (
                          <span
                            key={segment.key}
                            className={segment.className}
                            style={{ height: `${segment.value / activityMax * 100}%` }}
                          />
                        ))}
                      </div>
                      <small>{dateLabel.weekday}</small>
                      <span className="dashboard-v2-chart-day">{dateLabel.day}</span>
                    </div>
                  );
                })}
              </div>
              <div className="dashboard-v2-legend">
                <span><i className="is-feedings" />{locale === "it" ? "Alimentazioni" : "Feedings"}</span>
                <span><i className="is-tasks" />{locale === "it" ? "Attività completate" : "Completed tasks"}</span>
                <span><i className="is-care" />{locale === "it" ? "Controlli e note" : "Checks and notes"}</span>
              </div>
            </>}
      </Panel>
      {toast}
    </div>
  );
}

function formatPageDate(value: Date, locale: Locale, timezone: string): string {
  return new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-GB", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: timezone,
  }).format(value);
}

function getGreeting(timezone: string, locale: Locale): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: timezone }).format(new Date()));
  if (locale === "it") return hour < 12 ? "Buongiorno" : hour < 18 ? "Buon pomeriggio" : "Buonasera";
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

function formatDayLabel(date: string, locale: Locale): { weekday: string; day: string } {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year!, month! - 1, day!, 12));
  const weekday = new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-GB", { weekday: "short", timeZone: "UTC" })
    .format(value).replace(/\.$/, "");
  return { weekday, day: String(day) };
}
