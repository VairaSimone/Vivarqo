import { useEffect, useState } from "react";
import { parseDashboardActivityResponse, type DashboardActivityDto, type DashboardTaskDto } from "@vivarqo/contracts/operations";
import { api, ApiError } from "../lib/api";
import { formatDateTime, getString } from "../lib/domain";
import type { Locale } from "../lib/domain";
import { translate } from "../lib/i18n";
import { useResource } from "../hooks/useResource";
import { OnboardingChecklist } from "../components/OnboardingChecklist";
import { PlanUsageSummary } from "../components/PlanUsageSummary";
import { Badge, Button, ErrorState, Icon, PageHeader, Panel, PanelHeader, Skeleton, useToast } from "../components/ui";
import "./dashboard-operations.css";

type TaskFilter = "all" | "overdue" | "today" | "upcoming" | "completed";
type WidgetKey = "operations" | "priorities" | "quickActions" | "feedingAlerts" | "reminders" | "recent" | "summary" | "onboarding" | "plan";
type ReorderableWidgetKey = Exclude<WidgetKey, "plan">;

const reorderableWidgetKeys: ReorderableWidgetKey[] = ["operations", "priorities", "quickActions", "feedingAlerts", "reminders", "summary", "recent", "onboarding"];
const defaultWidgetOrder: ReorderableWidgetKey[] = [...reorderableWidgetKeys];
const defaultVisibility: Record<WidgetKey, boolean> = {
  operations: true, priorities: true, quickActions: true, feedingAlerts: true, reminders: true,
  recent: true, summary: true, onboarding: true, plan: false
};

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

type Overview = {
  activeAnimals: number;
  feedingsToday: number;
  lowStockItems: Array<{ id: string; name: string; quantityOnHand: string; minimumQuantity: string; unit: string }>;
  lowStockCount: number;
};

type CollectionOverview = {
  totals: { total: number; active: number; archived: number };
  categories: Array<{ category: string; total: number; active: number; archived: number }>;
  upcoming: Array<{ id: string; title: string; dueAt: string; category: string; animal: { id: string; name: string; category: string } | null; targetPath: string }>;
  recentNotes: Array<{ id: string; title: string; occurredAt: string; animal: { id: string; name: string; category: string }; targetPath: string }>;
};

export function DashboardPage({ locale, timezone, navigate }: { locale: Locale; timezone: string; navigate: (path: string) => void }) {
  const t = (key: string) => translate(locale, key);
  const english = locale === "en";
  const tasksResource = useResource<DashboardTasksResponse>("/home/today/tasks");
  const remindersResource = useResource<{ items: Array<Record<string, unknown>>; count: number; truncated: boolean }>("/home/today/reminders");
  const feedingAlertsResource = useResource<{ items: FeedingAlert[] }>("/home/today/feeding-alerts");
  const overviewResource = useResource<Overview>("/home/today/overview");
  const collectionResource = useResource<CollectionOverview>("/home/today/collection");
  const recentResource = useResource<{ events: Array<{ type: string; occurredAt: string; title: string; targetPath: string }>; smartSuggestions: Array<{ id: string; type: string; title: string; dueAt: string | null; targetPath: string }> }>("/home/today/recent");
  const activityResource = useResource<DashboardActivityDto>("/home/today/activity", parseDashboardActivityResponse);
  const accountPreferences = useResource<{ preferences: { dashboardLayout?: { order?: string[]; visibility?: Record<string, boolean> } } }>("/account/preferences");
  const { toast, show } = useToast();

  const [layoutReady, setLayoutReady] = useState(false);
  const [layoutSaveStatus, setLayoutSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [widgetVisibility, setWidgetVisibility] = useState<Record<WidgetKey, boolean>>(defaultVisibility);
  const [widgetSettingsOpen, setWidgetSettingsOpen] = useState(false);
  const [widgetOrder, setWidgetOrder] = useState<ReorderableWidgetKey[]>(defaultWidgetOrder);
  const [completing, setCompleting] = useState<string | null>(null);
  const [taskFilter, setTaskFilter] = useState<TaskFilter>("all");
  const [optimisticallyCompleted, setOptimisticallyCompleted] = useState<string[]>([]);
  const [focusPrioritiesRequested, setFocusPrioritiesRequested] = useState(false);

  const widgetLabels: Record<WidgetKey, string> = {
    operations: english ? "Today at a glance" : "Riepilogo operativo",
    priorities: english ? "Tasks and priorities" : "Attività e priorità",
    quickActions: english ? "Quick actions" : "Azioni rapide",
    feedingAlerts: english ? "Alerts to review" : "Avvisi da gestire",
    reminders: english ? "Reminders" : "Promemoria",
    summary: english ? "Collection overview" : "Panoramica allevamento",
    recent: english ? "Recent activity" : "Attività recenti",
    onboarding: english ? "Getting started" : "Primi passi e onboarding",
    plan: english ? "Plan and usage" : "Piano e utilizzo",
  };

  function showLayoutSaveError() {
    setLayoutSaveStatus("error");
    show(english
      ? "Couldn't save the dashboard layout. Change a setting to retry."
      : "Impossibile salvare il layout della dashboard. Modifica un'opzione per riprovare.", "error");
  }

  useEffect(() => {
    const layout = accountPreferences.data?.preferences.dashboardLayout;
    if (!layoutReady && accountPreferences.data) {
      const valid = Array.isArray(layout?.order)
        ? [...new Set(layout.order.filter((key): key is ReorderableWidgetKey => reorderableWidgetKeys.includes(key as ReorderableWidgetKey)))]
        : [];
      const mergedOrder = [...valid, ...defaultWidgetOrder.filter((key) => !valid.includes(key))];
      // Preserve an existing custom order; insert the new overview first for older saved layouts.
      if (!valid.includes("operations")) mergedOrder.unshift("operations");
      setWidgetOrder(mergedOrder);
      setWidgetVisibility({ ...defaultVisibility, ...(layout?.visibility ?? {}) });
      setLayoutReady(true);
    }
  }, [accountPreferences.data, layoutReady]);

  useEffect(() => {
    if (!layoutReady) return;
    setLayoutSaveStatus("saving");
    const timer = window.setTimeout(() => {
      void api.patch("/account/preferences", {
        dashboardLayout: { order: widgetOrder, visibility: widgetVisibility }
      }).then(() => {
        setLayoutSaveStatus("saved");
        accountPreferences.reload();
      }).catch(showLayoutSaveError);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [layoutReady, widgetOrder, widgetVisibility]);

  useEffect(() => {
    if (!focusPrioritiesRequested || !widgetVisibility.priorities) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("dashboard-priorities")?.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start"
    });
    setFocusPrioritiesRequested(false);
  }, [focusPrioritiesRequested, widgetVisibility.priorities]);

  function focusPriorityFilter(filter: "overdue" | "today") {
    setTaskFilter(filter);
    if (!widgetVisibility.priorities) {
      setWidgetVisibility((current) => ({ ...current, priorities: true }));
    }
    setFocusPrioritiesRequested(true);
  }

  function resetDashboardLayout() {
    setWidgetVisibility({ ...defaultVisibility });
    setWidgetOrder([...defaultWidgetOrder]);
  }

  function moveWidget(key: ReorderableWidgetKey, direction: -1 | 1) {
    setWidgetOrder((current) => {
      const index = current.indexOf(key);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function toggleWidget(key: WidgetKey, visible: boolean) {
    setWidgetVisibility((current) => ({ ...current, [key]: visible }));
  }

  const taskData = tasksResource.data;
  const due = taskData?.tasks.dueToday ?? [];
  const overdue = taskData?.tasks.overdue ?? [];
  const upcoming = taskData?.tasks.upcoming ?? [];
  const serverCompleted = taskData?.tasks.completedToday ?? [];
  const taskLookup = [...overdue, ...due, ...upcoming];
  const completedOptimistically = taskLookup.filter((task) =>
    optimisticallyCompleted.includes(task.id) && !serverCompleted.some((done) => done.id === task.id)
  );
  const completed = [...serverCompleted, ...completedOptimistically];

  const visibleOverdue = overdue.filter((task) => !optimisticallyCompleted.includes(task.id));
  const visibleDue = due.filter((task) => !optimisticallyCompleted.includes(task.id));
  const visibleUpcoming = upcoming.filter((task) => !optimisticallyCompleted.includes(task.id));
  const optimisticOverdueCount = overdue.filter((task) => optimisticallyCompleted.includes(task.id)).length;
  const optimisticDueCount = due.filter((task) => optimisticallyCompleted.includes(task.id)).length;
  const optimisticUpcomingCount = upcoming.filter((task) => optimisticallyCompleted.includes(task.id)).length;
  const counts = taskData?.counts;

  const filterCounts: Record<TaskFilter, number> = {
    all: Math.max(0, (counts?.overdue ?? overdue.length) - optimisticOverdueCount)
      + Math.max(0, (counts?.dueToday ?? due.length) - optimisticDueCount)
      + Math.max(0, (counts?.upcoming ?? upcoming.length) - optimisticUpcomingCount),
    overdue: Math.max(0, (counts?.overdue ?? overdue.length) - optimisticOverdueCount),
    today: Math.max(0, (counts?.dueToday ?? due.length) - optimisticDueCount),
    upcoming: Math.max(0, (counts?.upcoming ?? upcoming.length) - optimisticUpcomingCount),
    completed: Math.max(counts?.completedToday ?? 0, completed.length),
  };

  const reminders = remindersResource.data?.items ?? [];
  const feedingAlerts = feedingAlertsResource.data?.items ?? [];
  const overview = overviewResource.data;
  const recent = recentResource.data?.events ?? [];
  const activity = activityResource.data;
  const activityMax = Math.max(1, ...(activity?.days ?? []).map((day) => day.total));
  const technicalSuggestions = (recentResource.data?.smartSuggestions ?? [])
    .filter((item) => item.type === "incubator_maintenance" || item.type === "expected_hatch");

  const openNextWeekIds = new Set(upcoming.map((task) => task.id));
  // The collection endpoint spans 14 days; remove tasks already returned by the 7-day endpoint.
  const upcomingDaysEightToFourteen = taskData
    ? (collectionResource.data?.upcoming ?? []).filter((item) => !openNextWeekIds.has(item.id))
    : [];

  const greeting = getGreeting(timezone, locale);
  const priorityStatus = tasksResource.error
    ? (english ? "Today’s priorities could not be loaded." : "Non è stato possibile caricare le priorità di oggi.")
    : tasksResource.loading && !taskData
      ? (english ? "Loading today’s priorities…" : "Caricamento delle priorità…")
      : visibleOverdue.length > 0
        ? (english ? "Start with the overdue tasks, then work through today’s list." : "Inizia dalle attività scadute, poi passa a quelle di oggi.")
        : visibleDue.length > 0
          ? (english ? "These tasks are scheduled for today." : "Queste attività sono in programma per oggi.")
          : (english ? "No urgent tasks today. You can focus on routine care." : "Nessuna urgenza oggi: puoi dedicarti alla routine.");

  async function complete(id: string) {
    setCompleting(id);
    setOptimisticallyCompleted((current) => current.includes(id) ? current : [...current, id]);
    try {
      const result = await api.post<{ nextTask: { dueAt: string } | null; nextDueAt: string | null }>(`/tasks/${id}/complete`);
      show(result.nextDueAt
        ? (english ? `Task completed. Next due: ${formatDateTime(result.nextDueAt, locale, timezone)}` : `Attività completata. Prossima scadenza: ${formatDateTime(result.nextDueAt, locale, timezone)}`)
        : t("taskCompleted"));
      tasksResource.reload();
    } catch (reason) {
      setOptimisticallyCompleted((current) => current.filter((taskId) => taskId !== id));
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    } finally {
      setCompleting(null);
    }
  }

  const taskCard = (task: DashboardTaskDto, late = false, isComplete = false) => {
    const id = task.id;
    const animal = task.animal;
    const category = task.category || "custom";
    const categoryIcon = category === "feeding" ? "feed"
      : category === "weighing" ? "weight"
      : category === "shed_check" ? "leaf"
      : category === "reproduction" || category === "incubation" ? "egg"
      : category === "inventory" ? "box"
      : category === "document" ? "file"
      : category === "health" ? "shield" : "calendar";
    const categoryLabel: Record<string, string> = {
      feeding: english ? "Feeding" : "Alimentazione",
      weighing: english ? "Weight" : "Peso",
      shed_check: english ? "Shed" : "Muta",
      cleaning: english ? "Cleaning" : "Pulizia",
      reproduction: english ? "Reproduction" : "Riproduzione",
      incubation: english ? "Incubation" : "Incubazione",
      document: english ? "Document" : "Documento",
      inventory: english ? "Stock" : "Scorte",
      health: english ? "Health and veterinary" : "Salute e veterinario",
      custom: english ? "Custom" : "Personalizzata"
    };
    const detailPath = category === "health" ? "/companion-care" : `/tasks/${encodeURIComponent(id)}`;

    return <div className={`task-row dashboard-task-row${late ? " task-row-overdue" : ""}${isComplete ? " is-complete" : ""}`} key={id}>
      {isComplete
        ? <span className="task-check task-check-complete" aria-label={english ? "Completed" : "Completata"}><Icon name="check" size={17} /></span>
        : <button
            className="task-check"
            aria-label={`${t("completeTask")}: ${task.title}`}
            title={english ? "Complete task" : "Completa attività"}
            disabled={completing === id}
            onClick={() => void complete(id)}
          ><Icon name="check" size={17} /></button>}
      <div className="dashboard-task-content">
        <button className="task-main" aria-label={`${t("openTask")}: ${task.title}`} onClick={() => navigate(detailPath)}>
          <strong>{task.title}</strong>
          <small>{formatDateTime(task.dueAt, locale, timezone)}</small>
        </button>
        <div className="dashboard-task-meta">
          <span className="dashboard-task-category"><Icon name={categoryIcon} size={14} />{categoryLabel[category] ?? categoryLabel.custom}</span>
          {animal && <button className="dashboard-task-animal" onClick={() => navigate(`/animals/${encodeURIComponent(getString(animal, "id"))}`)}>{getString(animal, "name")}</button>}
          {task.recurrence?.enabled && <span className="dashboard-task-recurrence">
            {isComplete
              ? (english ? `Next due ${formatDateTime(task.recurrence.nextDueAt, locale, timezone)}` : `Prossima scadenza ${formatDateTime(task.recurrence.nextDueAt, locale, timezone)}`)
              : (english ? `Repeats every ${task.recurrence.intervalDays} days` : `Ricorrente ogni ${task.recurrence.intervalDays} giorni`)}
          </span>}
        </div>
      </div>
      {late && <Badge tone="danger">{t("overdue")}</Badge>}
      {isComplete && <Badge tone="success">{t("completed")}</Badge>}
      <button className="dashboard-row-open" aria-label={english ? `Open details: ${task.title}` : `Apri dettaglio: ${task.title}`} title={t("openTask")} onClick={() => navigate(detailPath)}>
        <Icon name="chevron" size={17} />
      </button>
    </div>;
  };

  const renderTaskGroup = (title: string, items: DashboardTaskDto[], late = false, isComplete = false, limit = 4) => {
    if (!items.length) return null;
    return <section className="dashboard-task-group">
      <h3>{title}</h3>
      {items.slice(0, limit).map((task) => taskCard(task, late, isComplete))}
      {items.length > limit && <p className="dashboard-list-more">{english ? `Showing ${limit} of ${items.length} tasks.` : `Mostrate ${limit} attività su ${items.length}.`}</p>}
    </section>;
  };

  const taskFilterLabels: Record<TaskFilter, string> = {
    all: english ? "All" : "Tutte",
    overdue: english ? "Overdue" : "Scadute",
    today: english ? "Today" : "Oggi",
    upcoming: english ? "Next 7 days" : "Prossimi 7 giorni",
    completed: english ? "Completed" : "Completate",
  };

  const categoryLabels: Record<string, string> = {
    reptiles: english ? "Reptiles" : "Rettili",
    fish: english ? "Fish" : "Pesci",
    birds: english ? "Birds" : "Uccelli",
    dogs_cats: english ? "Dogs and cats" : "Cani e gatti",
  };

  return <div className="page-stack dashboard-page">
    <PageHeader
      eyebrow={formatDate(new Date(), locale, timezone)}
      title={t("dashboardTitle")}
      description={greeting}
      action={<Button onClick={() => navigate("/calendar")} variant="secondary"><Icon name="calendar" size={16} />{t("openCalendar")}</Button>}
    />

    <section className="dashboard-customization" aria-label={english ? "Dashboard customization" : "Personalizzazione dashboard"}>
      <button
        type="button"
        className="dashboard-customize-trigger"
        aria-expanded={widgetSettingsOpen}
        aria-controls="dashboard-customize-panel"
        onClick={() => setWidgetSettingsOpen((open) => !open)}
      >
        <Icon name="settings" size={18} />
        <span>{english ? "Customize dashboard" : "Personalizza dashboard"}</span>
        <small>{english ? "Show, hide and reorder sections" : "Mostra, nascondi e riordina le sezioni"}</small>
        <Icon className={widgetSettingsOpen ? "is-open" : ""} name="chevron" size={18} />
      </button>
      <div id="dashboard-customize-panel" className="dashboard-customize-panel" hidden={!widgetSettingsOpen}>
        <div className="dashboard-customize-heading">
          <p>{english ? "Choose which sections to show and set their order." : "Scegli quali sezioni mostrare e in quale ordine."}</p>
          <Button size="sm" variant="secondary" onClick={resetDashboardLayout}>
            <Icon name="refresh" size={15} />{english ? "Reset layout" : "Ripristina"}
          </Button>
        </div>
        <div className="dashboard-widget-settings">
          {widgetOrder.map((key, index) => <div className="dashboard-widget-setting" key={key}>
            <label>
              <input type="checkbox" checked={widgetVisibility[key]} onChange={(event) => toggleWidget(key, event.target.checked)} />
              <span>{widgetLabels[key]}</span>
            </label>
            <span className="dashboard-widget-order-actions">
              <Button size="sm" variant="ghost" disabled={index === 0} onClick={() => moveWidget(key, -1)} aria-label={english ? `Move ${widgetLabels[key]} up` : `Sposta ${widgetLabels[key]} su`} title={english ? "Move up" : "Sposta su"}>↑</Button>
              <Button size="sm" variant="ghost" disabled={index === widgetOrder.length - 1} onClick={() => moveWidget(key, 1)} aria-label={english ? `Move ${widgetLabels[key]} down` : `Sposta ${widgetLabels[key]} giù`} title={english ? "Move down" : "Sposta giù"}>↓</Button>
            </span>
          </div>)}
        </div>
        <div className="dashboard-widget-setting dashboard-widget-setting-fixed">
          <label>
            <input type="checkbox" checked={widgetVisibility.plan} onChange={(event) => toggleWidget("plan", event.target.checked)} />
            <span>{widgetLabels.plan} <small>{english ? "Stays in the Account section" : "Resta nella sezione Account"}</small></span>
          </label>
        </div>
        <p className="dashboard-layout-status" role="status">
          {layoutSaveStatus === "saving"
            ? (english ? "Saving layout…" : "Salvataggio layout…")
            : layoutSaveStatus === "saved"
              ? (english ? "Layout saved." : "Layout salvato.")
              : layoutSaveStatus === "error"
                ? (english ? "Layout not saved." : "Layout non salvato.")
                : (english ? "Changes are saved automatically." : "Le modifiche vengono salvate automaticamente.")}
        </p>
      </div>
    </section>

    <div className="dashboard-widgets">
      {widgetVisibility.operations && <div className="dashboard-widget dashboard-widget-operations" style={{ order: 10 + widgetOrder.indexOf("operations") * 10 }}>
        <Panel className="dashboard-operations-panel">
          <PanelHeader
            title={english ? "Today at a glance" : "La giornata in sintesi"}
            description={english ? "Open the next task or check the records that need attention." : "Apri la prossima attività o controlla i registri che richiedono attenzione."}
          />
          <div className="dashboard-operations-metrics" aria-label={english ? "Daily operational indicators" : "Indicatori operativi giornalieri"}>
            <button
              type="button"
              className="dashboard-operations-metric metric-overdue"
              aria-label={english
                ? `Overdue tasks: ${tasksResource.loading && !taskData ? "loading" : tasksResource.error ? "unavailable" : filterCounts.overdue}`
                : `Attività scadute: ${tasksResource.loading && !taskData ? "in caricamento" : tasksResource.error ? "non disponibili" : filterCounts.overdue}`}
              onClick={() => focusPriorityFilter("overdue")}
            >
              <span className="dashboard-operations-metric-label"><Icon name="alert" size={16} />{english ? "Overdue" : "Scadute"}</span>
              <strong>{tasksResource.loading && !taskData ? "…" : tasksResource.error ? "—" : filterCounts.overdue}</strong>
              <small>{english ? "Tasks past their due date" : "Attività oltre la scadenza"}</small>
            </button>
            <button
              type="button"
              className="dashboard-operations-metric metric-today"
              aria-label={english
                ? `Tasks today: ${tasksResource.loading && !taskData ? "loading" : tasksResource.error ? "unavailable" : filterCounts.today}`
                : `Attività di oggi: ${tasksResource.loading && !taskData ? "in caricamento" : tasksResource.error ? "non disponibili" : filterCounts.today}`}
              onClick={() => focusPriorityFilter("today")}
            >
              <span className="dashboard-operations-metric-label"><Icon name="calendar" size={16} />{english ? "Today" : "Oggi"}</span>
              <strong>{tasksResource.loading && !taskData ? "…" : tasksResource.error ? "—" : filterCounts.today}</strong>
              <small>{english ? "Tasks scheduled for today" : "Attività in programma oggi"}</small>
            </button>
            <button
              type="button"
              className="dashboard-operations-metric metric-animals"
              aria-label={english
                ? `Animals to check: ${feedingAlertsResource.loading && !feedingAlertsResource.data ? "loading" : feedingAlertsResource.error ? "unavailable" : feedingAlerts.length}`
                : `Animali da controllare: ${feedingAlertsResource.loading && !feedingAlertsResource.data ? "in caricamento" : feedingAlertsResource.error ? "non disponibili" : feedingAlerts.length}`}
              onClick={() => navigate("/animals")}
            >
              <span className="dashboard-operations-metric-label"><Icon name="feed" size={16} />{english ? "Animals to check" : "Animali da controllare"}</span>
              <strong>{feedingAlertsResource.loading && !feedingAlertsResource.data ? "…" : feedingAlertsResource.error ? "—" : feedingAlerts.length}</strong>
              <small>{english ? "Feeding history and intervals" : "Storico e intervalli alimentari"}</small>
            </button>
            <button
              type="button"
              className="dashboard-operations-metric metric-stock"
              aria-label={english
                ? `Low-stock items: ${overviewResource.loading && !overview ? "loading" : overviewResource.error ? "unavailable" : overview?.lowStockCount ?? 0}`
                : `Articoli sotto scorta: ${overviewResource.loading && !overview ? "in caricamento" : overviewResource.error ? "non disponibili" : overview?.lowStockCount ?? 0}`}
              onClick={() => navigate("/inventory?lowStock=true")}
            >
              <span className="dashboard-operations-metric-label"><Icon name="box" size={16} />{english ? "Low stock" : "Scorte basse"}</span>
              <strong>{overviewResource.loading && !overview ? "…" : overviewResource.error ? "—" : overview?.lowStockCount ?? 0}</strong>
              <small>{english ? "Items below the minimum" : "Articoli sotto la soglia minima"}</small>
            </button>
          </div>
          <section className="dashboard-operations-activity" aria-labelledby="dashboard-operations-activity-title">
            <div className="dashboard-operations-activity-heading">
              <div>
                <h3 id="dashboard-operations-activity-title">{english ? "Activity over the last 7 days" : "Attività ultimi 7 giorni"}</h3>
                <p>{english ? "Feedings, completed tasks and care records." : "Alimentazioni, attività completate e registrazioni di cura."}</p>
              </div>
              {activity && <strong className="dashboard-operations-activity-total" aria-label={english ? "Total records this week" : "Totale registrazioni della settimana"}>{activity.totals.total}</strong>}
            </div>
            {activityResource.loading && !activity
              ? <Skeleton rows={2} />
              : activityResource.error
                ? <ErrorState message={activityResource.error.message} retry={activityResource.reload} />
                : activity
                  ? <>
                      <div className="dashboard-operations-chart" role="list" aria-label={english ? "Daily activity for the last seven days" : "Attività giornaliera degli ultimi sette giorni"}>
                        {activity.days.map((day) => {
                          const dayLabel = formatActivityWeekday(day.date, locale);
                          return <div
                            className="dashboard-operations-day"
                            key={day.date}
                            role="listitem"
                            aria-label={english
                              ? `${day.date}: ${day.feedings} feedings, ${day.completedTasks} completed tasks, ${day.careRecords} care records`
                              : `${day.date}: ${day.feedings} alimentazioni, ${day.completedTasks} attività completate, ${day.careRecords} registrazioni di cura`}
                          >
                            <strong>{day.total}</strong>
                            <div className="dashboard-operations-bar" aria-hidden="true">
                              <span className="is-care" style={{ height: `${(day.careRecords / activityMax) * 100}%` }} />
                              <span className="is-tasks" style={{ height: `${(day.completedTasks / activityMax) * 100}%` }} />
                              <span className="is-feedings" style={{ height: `${(day.feedings / activityMax) * 100}%` }} />
                            </div>
                            <small>{dayLabel}</small>
                            <time dateTime={day.date}>{day.date.slice(8, 10)}</time>
                          </div>;
                        })}
                      </div>
                      <div className="dashboard-operations-legend" aria-label={english ? "Chart legend" : "Legenda grafico"}>
                        <span><i className="is-feedings" />{english ? "Feedings" : "Alimentazioni"}</span>
                        <span><i className="is-tasks" />{english ? "Completed tasks" : "Attività completate"}</span>
                        <span><i className="is-care" />{english ? "Care records" : "Registri di cura"}</span>
                      </div>
                      {activity.totals.total === 0 && <p className="dashboard-operations-empty">{english ? "No activity has been recorded in this period yet." : "Non risultano ancora registrazioni in questo periodo."}</p>}
                    </>
                  : null}
          </section>
        </Panel>
      </div>}
      {widgetVisibility.priorities && <div id="dashboard-priorities" className="dashboard-widget dashboard-widget-priorities" style={{ order: 10 + widgetOrder.indexOf("priorities") * 10 }}>
        {tasksResource.loading && !taskData
          ? <Panel><PanelHeader title={english ? "To do" : "Da fare"} /><Skeleton rows={5} /></Panel>
          : tasksResource.error
            ? <Panel><PanelHeader title={english ? "To do" : "Da fare"} /><ErrorState message={tasksResource.error.message} retry={tasksResource.reload} /></Panel>
            : <Panel className="dashboard-priorities">
                <PanelHeader title={english ? "To do" : "Da fare"} description={priorityStatus} />
                <div className="dashboard-task-filters" role="group" aria-label={english ? "Filter tasks" : "Filtra attività"}>
                  {(Object.keys(taskFilterLabels) as TaskFilter[]).map((key) => <button
                    key={key}
                    type="button"
                    className={taskFilter === key ? "dashboard-task-filter is-active" : "dashboard-task-filter"}
                    aria-pressed={taskFilter === key}
                    onClick={() => setTaskFilter(key)}
                  >
                    <span>{taskFilterLabels[key]}</span>
                    <span className="dashboard-task-filter-count">{filterCounts[key]}</span>
                  </button>)}
                </div>

                {taskFilter === "all" && <>
                  {renderTaskGroup(english ? "Overdue" : "Scadute", visibleOverdue, true)}
                  {renderTaskGroup(english ? "Due today" : "In programma oggi", visibleDue)}
                  {!visibleOverdue.length && !visibleDue.length && <div className="dashboard-task-empty" role="status">
                    <Icon name="checkCircle" size={19} />
                    <span>{english ? "No urgent tasks today. The next ones are listed below." : "Nessuna urgenza oggi. Le prossime attività sono riepilogate qui sotto."}</span>
                  </div>}
                  {visibleUpcoming.length > 0 && <details className="dashboard-future-tasks">
                    <summary>{english ? "Next 7 days" : "Prossimi 7 giorni"} <span>{filterCounts.upcoming}</span></summary>
                    {visibleUpcoming.slice(0, 5).map((task) => taskCard(task))}
                    {Boolean(taskData?.truncated.upcoming) && <p className="dashboard-list-more">{t("truncatedNotice")}</p>}
                    <Button size="sm" variant="ghost" onClick={() => navigate("/tasks")}>{t("viewAll")} <Icon name="arrow" size={14} /></Button>
                  </details>}
                </>}

                {taskFilter === "overdue" && (visibleOverdue.length
                  ? renderTaskGroup(english ? "Overdue tasks" : "Attività scadute", visibleOverdue, true, false, 8)
                  : <div className="dashboard-task-empty" role="status"><Icon name="checkCircle" size={19} /><span>{english ? "No overdue tasks." : "Non ci sono attività scadute."}</span></div>)}

                {taskFilter === "today" && (visibleDue.length
                  ? renderTaskGroup(english ? "Tasks scheduled for today" : "Attività in programma oggi", visibleDue, false, false, 8)
                  : <div className="dashboard-task-empty" role="status"><Icon name="checkCircle" size={19} /><span>{english ? "Nothing else is scheduled for today." : "Non ci sono altre attività in programma oggi."}</span></div>)}

                {taskFilter === "upcoming" && (visibleUpcoming.length
                  ? renderTaskGroup(english ? "Next 7 days" : "Prossimi 7 giorni", visibleUpcoming, false, false, 10)
                  : <div className="dashboard-task-empty" role="status"><Icon name="calendar" size={19} /><span>{english ? "No tasks are scheduled in the next 7 days." : "Non ci sono attività in programma nei prossimi 7 giorni."}</span></div>)}

                {taskFilter === "completed" && (completed.length
                  ? renderTaskGroup(english ? "Completed today" : "Completate oggi", completed, false, true, 8)
                  : <div className="dashboard-task-empty" role="status"><Icon name="checkCircle" size={19} /><span>{english ? "No tasks completed yet today." : "Non hai ancora completato attività oggi."}</span></div>)}

                {taskFilter === "all" && <>
                  {Boolean(taskData?.truncated.overdue) && <p className="dashboard-list-more">{english ? "Some overdue tasks are not shown here." : "Alcune attività scadute non sono mostrate in questa anteprima."}</p>}
                  {Boolean(taskData?.truncated.dueToday) && <p className="dashboard-list-more">{english ? "Some tasks due today are not shown here." : "Alcune attività di oggi non sono mostrate in questa anteprima."}</p>}
                </>}
                {taskFilter === "completed" && Boolean(taskData?.truncated.completedToday) && <p className="dashboard-list-more">{t("truncatedNotice")}</p>}
              </Panel>}
      </div>}

      {widgetVisibility.quickActions && <div className="dashboard-widget" style={{ order: 10 + widgetOrder.indexOf("quickActions") * 10 }}>
        <Panel className="dashboard-quick-actions-panel">
          <PanelHeader title={t("quickActions")} />
          <div className="quick-action-grid dashboard-primary-actions">
            <QuickAction icon="feed" label={english ? "Record feedings" : "Registra pasti"} onClick={() => navigate("/feeding?bulk=1")} />
            <QuickAction icon="calendar" label={t("addTask")} onClick={() => navigate("/tasks?create=1")} />
            <QuickAction icon="snake" label={t("addAnimal")} onClick={() => navigate("/animals?create=1")} />
          </div>
        </Panel>
      </div>}

      {widgetVisibility.feedingAlerts && <div className="dashboard-widget" style={{ order: 10 + widgetOrder.indexOf("feedingAlerts") * 10 }}>
        <Panel className="dashboard-alerts-panel">
          <PanelHeader title={english ? "Alerts to review" : "Avvisi da gestire"} />
          <div className="dashboard-alert-group">
            <div className="dashboard-alert-heading">
              <h3>{english ? "Animals to check" : "Animali da controllare"}</h3>
              {!feedingAlertsResource.loading && !feedingAlertsResource.error && <Badge tone={feedingAlerts.length ? "warning" : "success"}>{feedingAlerts.length}</Badge>}
            </div>
            {feedingAlertsResource.loading && !feedingAlertsResource.data
              ? <Skeleton rows={3} />
              : feedingAlertsResource.error
                ? <ErrorState message={feedingAlertsResource.error.message} retry={feedingAlertsResource.reload} />
                : feedingAlerts.length
                  ? <>
                      {feedingAlerts.slice(0, 5).map((animal) => {
                        const noHistory = animal.feedingStatus === "no_history";
                        const overdueMeal = animal.feedingStatus === "overdue";
                        const status = noHistory
                          ? (english ? "No feeding history" : "Nessuna alimentazione registrata")
                          : overdueMeal
                            ? (english ? "Feeding overdue" : "Alimentazione in ritardo")
                            : (english ? "Due soon" : "In prossimità della scadenza");
                        return <button className={`simple-row dashboard-alert-row dashboard-animal-alert${overdueMeal ? " dashboard-reminder-overdue" : ""}`} key={animal.id} onClick={() => navigate(`/animals/${encodeURIComponent(animal.id)}`)}>
                          {animal.photoUrl
                            ? <img className="dashboard-animal-photo" src={animal.photoUrl} alt="" loading="lazy" />
                            : <span className="simple-row-icon"><Icon name={noHistory ? "info" : overdueMeal ? "alert" : "clock"} size={17} /></span>}
                          <span className="dashboard-reminder-copy">
                            <strong>{animal.name}</strong>
                            <small>{animal.species} · {noHistory
                              ? (english ? "No meal recorded" : "Nessun pasto nello storico")
                              : (english
                                ? `Last meal ${formatDateTime(animal.lastMealAt, locale, timezone)} · ${animal.daysSinceLastMeal}d / interval ${animal.feedingIntervalDays}d`
                                : `Ultimo pasto ${formatDateTime(animal.lastMealAt, locale, timezone)} · ${animal.daysSinceLastMeal} gg / intervallo ${animal.feedingIntervalDays} gg`)}</small>
                            <span className={`dashboard-animal-status${overdueMeal ? " is-overdue" : animal.feedingStatus === "due_soon" ? " is-near" : ""}`}>{status}</span>
                          </span>
                          <Icon name="chevron" size={16} />
                        </button>;
                      })}
                      {feedingAlerts.length > 5 && <Button size="sm" variant="ghost" onClick={() => navigate("/animals")}>{t("viewAll")} <Icon name="arrow" size={14} /></Button>}
                    </>
                  : <p className="dashboard-quiet-state">{english ? "No animals need a feeding check based on their configured intervals." : "Nessun animale richiede un controllo in base agli intervalli di alimentazione configurati."}</p>}
          </div>

          <div className="dashboard-alert-group">
            <div className="dashboard-alert-heading">
              <h3>{english ? "Low stock" : "Scorte basse"}</h3>
              {!overviewResource.loading && !overviewResource.error && <Badge tone={(overview?.lowStockCount ?? 0) > 0 ? "warning" : "success"}>{overview?.lowStockCount ?? 0}</Badge>}
            </div>
            {overviewResource.loading && !overview
              ? <Skeleton rows={2} />
              : overviewResource.error
                ? <ErrorState message={overviewResource.error.message} retry={overviewResource.reload} />
                : overview?.lowStockItems.length
                  ? <>
                      <div className="dashboard-low-stock-list">
                        {overview.lowStockItems.slice(0, 4).map((item) => <button key={item.id} onClick={() => navigate(`/inventory?item=${encodeURIComponent(item.id)}`)}>
                          <span>{item.name}</span><small>{item.quantityOnHand} / {item.minimumQuantity} {item.unit}</small>
                        </button>)}
                      </div>
                      <Button size="sm" variant="ghost" onClick={() => navigate("/inventory?lowStock=true")}>{t("viewAll")} <Icon name="arrow" size={14} /></Button>
                    </>
                  : <p className="dashboard-quiet-state">{english ? "No items are below their minimum stock level." : "Nessun articolo è sotto la soglia minima di scorta."}</p>}
          </div>
        </Panel>
      </div>}

      {widgetVisibility.reminders && <div className="dashboard-widget" style={{ order: 10 + widgetOrder.indexOf("reminders") * 10 }}>
        <Panel className="dashboard-reminders-panel">
          <PanelHeader
            title={t("upcomingReminders")}
            action={<Button variant="ghost" size="sm" onClick={() => navigate("/tasks?tab=reminders")}>{t("viewAll")} <Icon name="arrow" size={14} /></Button>}
          />
          {remindersResource.loading && !remindersResource.data
            ? <Skeleton rows={3} />
            : remindersResource.error
              ? <ErrorState message={remindersResource.error.message} retry={remindersResource.reload} />
              : reminders.length
                ? <>
                    {reminders.slice(0, 5).map((rule) => {
                      const reminderOverdue = Date.parse(getString(rule, "nextDueAt")) < Date.now();
                      return <button className={`simple-row dashboard-reminder-row${reminderOverdue ? " dashboard-reminder-overdue" : ""}`} key={getString(rule, "id")} onClick={() => navigate("/tasks?tab=reminders")}>
                        <span className="simple-row-icon"><Icon name="clock" size={17} /></span>
                        <span className="dashboard-reminder-copy"><strong>{getString(rule, "title")}</strong><small>{getString(getObject(rule, "animal"), "name") || t("noAnimalLinked")} · {formatDateTime(getString(rule, "nextDueAt"), locale, timezone)}</small></span>
                        {reminderOverdue && <Badge tone="danger">{t("overdue")}</Badge>}
                        <Icon name="chevron" size={16} />
                      </button>;
                    })}
                    {Boolean(remindersResource.data?.truncated) && <p className="dashboard-list-more">{t("truncatedNotice")}</p>}
                  </>
                : <p className="dashboard-quiet-state">{english ? "No upcoming reminders." : "Nessun promemoria in arrivo."}</p>}
        </Panel>
      </div>}

      {widgetVisibility.summary && <div className="dashboard-widget dashboard-widget-summary" style={{ order: 10 + widgetOrder.indexOf("summary") * 10 }}>
        <Panel className="dashboard-summary">
          <PanelHeader title={english ? "Collection overview" : "Panoramica allevamento"} />
          {overviewResource.loading && !overview
            ? <Skeleton rows={2} />
            : overviewResource.error
              ? <ErrorState message={overviewResource.error.message} retry={overviewResource.reload} />
              : <div className="dashboard-kpi-strip">
                  <div><strong>{overview?.activeAnimals ?? 0}</strong><span>{english ? "Active animals" : "Animali attivi"}</span></div>
                  <div><strong>{overview?.feedingsToday ?? 0}</strong><span>{english ? "Feedings today" : "Pasti registrati oggi"}</span></div>
                </div>}

          {upcomingDaysEightToFourteen.length > 0 && <section className="dashboard-outlook-section">
            <div className="dashboard-alert-heading">
              <h3>{english ? "Due in 8–14 days" : "Scadenze tra 8 e 14 giorni"}</h3>
            </div>
            {upcomingDaysEightToFourteen.slice(0, 5).map((item) => <button className="simple-row dashboard-outlook-row" key={item.id} onClick={() => navigate(item.targetPath)}>
              <span className="simple-row-icon"><Icon name="calendar" size={16} /></span>
              <span className="dashboard-reminder-copy"><strong>{item.title}</strong><small>{item.animal?.name ?? (english ? "General task" : "Attività generale")} · {formatDateTime(item.dueAt, locale, timezone)}</small></span>
              <Icon name="chevron" size={16} />
            </button>)}
          </section>}

          {technicalSuggestions.length > 0 && <section className="dashboard-outlook-section">
            <div className="dashboard-alert-heading"><h3>{english ? "Worth keeping an eye on" : "Da tenere d'occhio"}</h3></div>
            {technicalSuggestions.slice(0, 4).map((item) => <button className="simple-row dashboard-outlook-row" key={item.id} onClick={() => navigate(item.targetPath)}>
              <span className="simple-row-icon"><Icon name={item.type === "expected_hatch" ? "egg" : "clock"} size={16} /></span>
              <span className="dashboard-reminder-copy"><strong>{item.title}</strong><small>{item.dueAt ? formatDateTime(item.dueAt, locale, timezone) : (english ? "Date not set" : "Data non impostata")}</small></span>
              <Icon name="chevron" size={16} />
            </button>)}
          </section>}

          <details className="dashboard-collection-details">
            <summary>{english ? "Categories and recent notes" : "Categorie e note recenti"} <Icon name="chevron" size={17} /></summary>
            {collectionResource.loading && !collectionResource.data
              ? <Skeleton rows={3} />
              : collectionResource.error
                ? <ErrorState message={collectionResource.error.message} retry={collectionResource.reload} />
                : <>
                    <h3>{english ? "Animals by category" : "Animali per categoria"}</h3>
                    <div className="dashboard-collection-categories">
                      {(collectionResource.data?.categories ?? []).map((item) => <button className="simple-row" key={item.category} onClick={() => navigate("/animals?category=" + encodeURIComponent(item.category))}>
                        <span className="dashboard-category-copy">
                          <strong>{categoryLabels[item.category] ?? item.category}</strong>
                          <small>{item.active} {english ? "active" : "attivi"} · {item.archived} {english ? "archived" : "archiviati"}</small>
                        </span>
                        <Badge>{item.total}</Badge>
                        <Icon name="chevron" size={15} />
                      </button>)}
                      {!collectionResource.data?.categories.length && <p className="dashboard-quiet-state">{english ? "No animals registered yet." : "Non ci sono ancora animali registrati."}</p>}
                    </div>
                    {(collectionResource.data?.recentNotes.length ?? 0) > 0 && <>
                      <h3 className="dashboard-collection-subheading">{english ? "Recent animal notes" : "Note recenti"}</h3>
                      {(collectionResource.data?.recentNotes ?? []).slice(0, 4).map((item) => <button className="simple-row dashboard-outlook-row" key={item.id} onClick={() => navigate(item.targetPath)}>
                        <span className="simple-row-icon"><Icon name="file" size={16} /></span>
                        <span className="dashboard-reminder-copy"><strong>{item.title}</strong><small>{item.animal.name} · {formatDateTime(item.occurredAt, locale, timezone)}</small></span>
                        <Icon name="chevron" size={15} />
                      </button>)}
                    </>}
                  </>}
          </details>
        </Panel>
      </div>}

      {widgetVisibility.recent && <div className="dashboard-widget" style={{ order: 10 + widgetOrder.indexOf("recent") * 10 }}>
        <Panel className="dashboard-recent">
          <PanelHeader title={t("recentActivity")} action={<Button variant="ghost" size="sm" onClick={() => navigate("/animals")}>{t("viewAll")} <Icon name="arrow" size={14} /></Button>} />
          {recentResource.loading && !recentResource.data
            ? <Skeleton rows={4} />
            : recentResource.error
              ? <ErrorState message={recentResource.error.message} retry={recentResource.reload} />
              : recent.length
                ? <div className="activity-list">{recent.slice(0, 8).map((event, index) => {
                    const target = getString(event, "targetPath");
                    const eventType = getString(event, "type");
                    const rawTitle = getString(event, "title");
                    const eventTitle = eventType === "feeding" ? (english ? "Feeding recorded" : "Alimentazione registrata")
                      : eventType === "weight" ? (english ? "Weight recorded" : "Peso registrato")
                      : eventType === "shed" ? (english ? "Shed recorded" : "Muta registrata")
                      : eventType === "reproduction" ? ({
                          mating: english ? "Mating recorded" : "Accoppiamento registrato",
                          laying: english ? "Egg laying recorded" : "Deposizione registrata"
                        } as Record<string, string>)[rawTitle] ?? rawTitle
                      : eventType === "birth" ? (english ? rawTitle.replace("Nascita:", "Birth:") : rawTitle.replace("Nascita:", "Nascita registrata:"))
                      : eventType === "incubation" ? (english ? rawTitle.replace("Manutenzione incubatrice:", "Incubator maintenance:") : rawTitle)
                      : eventType === "animal_update" ? (english ? rawTitle.replace("Scheda aggiornata:", "Animal profile updated:") : rawTitle)
                      : eventType === "aquarium_reading" ? (english ? rawTitle.replace("Misurazione:", "Water reading:") : rawTitle)
                      : eventType === "aviary_movement" ? (english ? rawTitle.replace("Spostamento:", "Bird moved:") : rawTitle)
                      : eventType === "aviary_note" ? (english ? rawTitle.replace("Nota:", "Aviary note:") : rawTitle)
                      : rawTitle;
                    const eventIcon = eventType === "feeding" ? "feed"
                      : eventType === "weight" ? "weight"
                      : eventType === "reproduction" || eventType === "birth" ? "egg"
                      : eventType === "incubation" ? "clock"
                      : eventType === "animal_update" ? "settings"
                      : eventType === "aquarium_reading" ? "calendar"
                      : eventType === "aviary_movement" ? "leaf"
                      : eventType === "aviary_note" || eventType === "note" ? "file" : "leaf";
                    return <button className="activity-row" key={`${eventType}-${index}`} onClick={() => navigate(target || "/animals")}>
                      <span className="activity-dot"><Icon name={eventIcon} size={16} /></span>
                      <span className="activity-copy"><strong>{eventTitle}</strong><small>{formatDateTime(getString(event, "occurredAt"), locale, timezone)}</small></span>
                      <Icon name="chevron" size={16} />
                    </button>;
                  })}</div>
                : <p className="dashboard-quiet-state">{english ? "Your recent care records and updates will appear here." : "Qui compariranno le registrazioni e gli aggiornamenti recenti."}</p>}
        </Panel>
      </div>}

      {widgetVisibility.onboarding && <div className="dashboard-widget" style={{ order: 10 + widgetOrder.indexOf("onboarding") * 10 }}>
        <OnboardingChecklist locale={locale} onNavigate={navigate} />
      </div>}
    </div>

    <div className="dashboard-account-widgets">
      <div className="dashboard-section-heading">
        <span className="eyebrow">{english ? "ACCOUNT" : "ACCOUNT"}</span>
        <p>{english ? "Plan and settings, separate from daily work." : "Piano e impostazioni, separati dal lavoro quotidiano."}</p>
      </div>
      {widgetVisibility.plan && <div className="dashboard-account-widget"><PlanUsageSummary locale={locale} compact onNavigate={navigate} /></div>}
    </div>
    {toast}
  </div>;
}

function getObject(value: unknown, key: string): unknown {
  if (!value || typeof value !== "object") return null;
  return (value as Record<string, unknown>)[key] ?? null;
}

function formatActivityWeekday(value: string, locale: Locale): string {
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value.slice(5);
  return new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-GB", { weekday: "short" })
    .format(date)
    .replace(".", "");
}

function formatDate(value: Date, locale: Locale, timezone: string): string {
  return new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-GB", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: timezone
  }).format(value);
}

function getGreeting(timezone: string, locale: Locale): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit", hourCycle: "h23", timeZone: timezone
  }).format(new Date()));
  if (locale === "it") return hour < 12 ? "Buongiorno" : hour < 18 ? "Buon pomeriggio" : "Buonasera";
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

function QuickAction({ label, icon, onClick }: {
  label: string;
  icon: "snake" | "feed" | "calendar";
  onClick: () => void;
}) {
  return <button className="quick-action" onClick={onClick}>
    <span><Icon name={icon} size={20} /></span>
    <strong>{label}</strong>
    <Icon name="arrow" size={15} />
  </button>;
}
