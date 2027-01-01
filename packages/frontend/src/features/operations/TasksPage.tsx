import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../../lib/api";
import { dateTimeInputToUtc, dateTimeInputValue, formatDateTime, getString, localDateTimeValue, queryString, todayDate } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import type { ReminderRuleDto, TaskDto } from "@vivarqo/contracts/operations";
import { translate } from "../../lib/i18n";
import { useResource } from "../../hooks/useResource";
import { RemoteSelect } from "../../components/RemoteSelect";
import { Alert, Badge, Button, EmptyState, ErrorState, Field, FormSection, Icon, IconButton, Input, ListToolbar, LoadingState, Modal, PageHeader, Pagination, Panel, PanelHeader, Select, Textarea, useToast } from "../../components/ui";
import { eventDayInTimezone } from "./date-utils";
import { requestConfirmation } from "../../components/GlobalDialogHost";

const categories = ["feeding", "weighing", "shed_check", "cleaning", "reproduction", "incubation", "document", "inventory", "health", "custom"] as const;

type TaskWithReminder = TaskDto & {
  assignedTo?: { id: string; displayName: string; email: string } | null;
  reminderRule?: { id: string; intervalDays: number; isEnabled: boolean } | null;
};
type TaskAssignee = { id: string; displayName: string; email: string; isOwner: boolean };
type TaskAssigneesResponse = { members: TaskAssignee[] };
type ReminderRuleWithAnimal = ReminderRuleDto & {
  animal?: { id: string; name: string; identifier?: string | null } | null;
};
type TaskListResponse = {
  tasks: TaskWithReminder[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
};
type ReminderListResponse = {
  reminderRules: ReminderRuleWithAnimal[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
};

type AgendaSection = {
  key: "overdue" | "today" | "upcoming" | "completed" | "dismissed";
  title: string;
  description: string;
  tasks: TaskWithReminder[];
};

function sortTasksByDueDate(tasks: TaskWithReminder[], direction: "asc" | "desc" = "asc") {
  return [...tasks].sort((a, b) => {
    const aTime = Date.parse(getString(a, "dueAt"));
    const bTime = Date.parse(getString(b, "dueAt"));
    const left = Number.isFinite(aTime) ? aTime : Number.POSITIVE_INFINITY;
    const right = Number.isFinite(bTime) ? bTime : Number.POSITIVE_INFINITY;
    return direction === "asc" ? left - right : right - left;
  });
}

function groupTasksByDay(tasks: TaskWithReminder[], timezone: string) {
  const groups = new Map<string, TaskWithReminder[]>();
  for (const task of sortTasksByDueDate(tasks)) {
    const key = eventDayInTimezone(getString(task, "dueAt"), timezone) || "unknown";
    const current = groups.get(key) ?? [];
    current.push(task);
    groups.set(key, current);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a === "unknown" ? 1 : b === "unknown" ? -1 : a.localeCompare(b))
    .map(([key, dayTasks]) => ({ key, tasks: dayTasks }));
}

function formatAgendaDate(key: string, locale: Locale) {
  if (key === "unknown") return locale === "it" ? "Data non disponibile" : "Date unavailable";
  return new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-GB", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC"
  }).format(new Date(`${key}T12:00:00.000Z`));
}

function categoryTranslationKey(category: string) {
  return "category" + (category ? category[0]!.toUpperCase() + category.slice(1) : "");
}

export function TasksPage({ locale, path, timezone, navigate }: { locale: Locale; path: string; timezone: string; navigate: (path: string) => void }) {
  const t = (key: string) => translate(locale, key);
  const params = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?")) : "");
  const taskId = path.match(/^\/tasks\/([^/?]+)/)?.[1] ?? params.get("open");
  const tab = params.get("tab") === "reminders" ? "reminders" : "tasks";
  const [page, setPage] = useState(1);
  const [reminderPage, setReminderPage] = useState(1);
  const [status, setStatus] = useState(params.has("q") ? "all" : "open");
  const [category, setCategory] = useState("");
  const [animalId, setAnimalId] = useState(params.get("animalId") ?? "");
  const [assignedTo, setAssignedTo] = useState(params.get("assignedTo") ?? "");
  const [q, setQ] = useState(params.get("q") ?? "");
  const [modal, setModal] = useState(Boolean(params.get("create")));
  const [editing, setEditing] = useState<TaskWithReminder | null>(null);
  const [pendingEditTask, setPendingEditTask] = useState<TaskWithReminder | null>(null);
  const [busy, setBusy] = useState(false);
  const [cleaningImportedSnakeBeeTasks, setCleaningImportedSnakeBeeTasks] = useState(false);
  const [error, setError] = useState("");
  const [taskDirty, setTaskDirty] = useState(false);
  const [reminderDirty, setReminderDirty] = useState(false);
  const [form, setForm] = useState({ title: "", description: "", category: "custom", dueAt: localDateTimeValue(new Date(), timezone), animalId: "", assignedToUserId: "" });
  const [reminderForm, setReminderForm] = useState({ title: "", description: "", category: "custom", intervalDays: "7", nextDueAt: localDateTimeValue(new Date(), timezone), animalId: "" });
  const [reminderModal, setReminderModal] = useState(false);
  const [reminderEdit, setReminderEdit] = useState<ReminderRuleWithAnimal | null>(null);
  const { toast, show } = useToast();

  useEffect(() => {
    const currentParams = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?")) : "");
    setQ(currentParams.get("q") ?? "");
    setStatus(currentParams.has("q") ? "all" : "open");
    setAnimalId(currentParams.get("animalId") ?? "");
    setAssignedTo(currentParams.get("assignedTo") ?? "");
    setPage(1);
    if (currentParams.get("tab") === "reminders" && currentParams.has("create")) {
      setModal(false);
      setEditing(null);
      setReminderEdit(null);
      setReminderForm({ title: "", description: "", category: "custom", intervalDays: "7", nextDueAt: localDateTimeValue(new Date(), timezone), animalId: "" });
      setError("");
      setReminderDirty(false);
      setReminderModal(true);
    } else if (currentParams.has("create")) {
      setReminderModal(false);
      setEditing(null);
      setForm({ title: "", description: "", category: "custom", dueAt: localDateTimeValue(new Date(), timezone), animalId: currentParams.get("animalId") ?? "", assignedToUserId: "" });
      setError("");
      setTaskDirty(false);
      setModal(true);
    } else {
      setModal(false);
      setReminderModal(false);
    }
  }, [path, timezone]);

  const taskUrl = "/tasks" + queryString({ page, pageSize: 25, status, category, animalId, assignedTo, q });
  const tasks = useResource<TaskListResponse>(tab === "tasks" ? taskUrl : null);
  const assignees = useResource<TaskAssigneesResponse>(tab === "tasks" ? "/tasks/assignees" : null);
  const importedSnakeBeeOverdue = useResource<{ count: number }>(tab === "tasks" ? "/tasks/imports/snakebee/overdue" : null);
  const reminders = useResource<ReminderListResponse>(tab === "reminders" ? "/tasks/reminder-rules" + queryString({ page: reminderPage, pageSize: 25, enabled: "all" }) : null);
  const detail = useResource<{ task: TaskWithReminder }>(taskId ? `/tasks/${encodeURIComponent(taskId)}` : null);

  function openCreate() {
    setEditing(null);
    setForm({ title: "", description: "", category: "custom", dueAt: localDateTimeValue(new Date(), timezone), animalId: "", assignedToUserId: "" });
    setError("");
    setTaskDirty(false);
    setModal(true);
  }

  function openEdit(task: TaskWithReminder) {
    setEditing(task);
    setForm({
      title: getString(task, "title"),
      description: getString(task, "description"),
      category: getString(task, "category", "custom"),
      dueAt: dateTimeInputValue(getString(task, "dueAt"), timezone),
      animalId: getString(task, "animalId"),
      assignedToUserId: getString(task, "assignedToUserId")
    });
    setError("");
    setTaskDirty(false);
    setModal(true);
  }

  useEffect(() => {
    if (!pendingEditTask || taskId) return;
    openEdit(pendingEditTask);
    setPendingEditTask(null);
  }, [pendingEditTask, taskId]);

  async function saveTask(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const body = {
        title: form.title.trim(),
        description: form.description.trim() || null,
        category: form.category,
        dueAt: dateTimeInputToUtc(form.dueAt, timezone),
        animalId: form.animalId || null,
        assignedToUserId: form.assignedToUserId || null
      };
      if (editing) await api.patch(`/tasks/${getString(editing, "id")}`, body);
      else await api.post("/tasks", body);
      setModal(false);
      setTaskDirty(false);
      tasks.reload();
      detail.reload();
      show(t("saveSuccess"));
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : reason instanceof RangeError ? reason.message : t("operationFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function updateTask(task: TaskWithReminder, action: "complete" | "dismiss" | "delete") {
    const id = getString(task, "id");
    const statusValue = getString(task, "status");
    const reminder = task.reminderRule;
    const hasNextOccurrence = Boolean(reminder?.isEnabled) && statusValue === "open";
    const interval = reminder?.intervalDays ?? 0;
    const nextOccurrenceExplanation = locale === "it"
      ? `La regola resterà attiva e verrà creata la prossima attività secondo l'intervallo di ${interval} giorni.`
      : `The reminder rule will stay enabled and its next task will be created using the ${interval}-day interval.`;
    const message = action === "complete"
      ? (hasNextOccurrence
        ? (locale === "it"
          ? `Completare questa attività? ${nextOccurrenceExplanation}`
          : `Complete this task? ${nextOccurrenceExplanation}`)
        : (locale === "it" ? "Confermi il completamento di questa attività?" : "Confirm completing this task?"))
      : action === "dismiss"
        ? (hasNextOccurrence
          ? (locale === "it"
            ? `Ignorare questa occorrenza? Non verrà completata, ma ${nextOccurrenceExplanation}`
            : `Ignore this occurrence? It will not be marked complete, but ${nextOccurrenceExplanation}`)
          : (locale === "it" ? "Ignorare questa attività? Resterà nello storico con stato Ignorata." : "Ignore this task? It will remain in history with the Ignored status."))
        : (hasNextOccurrence
          ? (locale === "it"
            ? `Eliminare questa occorrenza dallo storico? La regola ricorrente non verrà eliminata. ${nextOccurrenceExplanation}`
            : `Delete this occurrence from history? The recurring rule will not be deleted. ${nextOccurrenceExplanation}`)
          : (locale === "it" ? "Eliminare definitivamente questa attività? L'operazione non può essere annullata." : "Permanently delete this task? This cannot be undone."));
    const confirmed = await requestConfirmation({
      title: action === "complete"
        ? (locale === "it" ? "Completa attività" : "Complete task")
        : action === "dismiss"
          ? (locale === "it" ? "Ignora attività" : "Dismiss task")
          : (locale === "it" ? "Elimina attività" : "Delete task"),
      description: <><strong>{getString(task, "title")}</strong><p>{message}</p></>,
      confirmLabel: action === "complete"
        ? (locale === "it" ? "Completa attività" : "Complete task")
        : action === "dismiss"
          ? (locale === "it" ? "Ignora attività" : "Dismiss task")
          : (locale === "it" ? "Elimina attività" : "Delete task"),
      cancelLabel: t("cancel"),
      danger: action === "delete"
    });
    if (!confirmed) return;

    try {
      if (action === "complete") await api.post(`/tasks/${id}/complete`);
      else if (action === "dismiss") await api.patch(`/tasks/${id}`, { status: "dismissed" });
      else await api.delete(`/tasks/${id}`);
      tasks.reload();
      if (action !== "delete") detail.reload();
      show(action === "complete" ? t("taskCompleted") : action === "dismiss" ? (locale === "it" ? "Attività ignorata." : "Task ignored.") : t("delete"));
      if (taskId && taskId === id) navigate("/tasks");
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    }
  }

  async function cleanupImportedSnakeBeeTasks() {
    const count = importedSnakeBeeOverdue.data?.count ?? 0;
    if (count < 1 || cleaningImportedSnakeBeeTasks) return;
    const confirmed = await requestConfirmation({
      title: locale === "it" ? "Rimuovi promemoria SnakeBee scaduti" : "Remove overdue SnakeBee reminders",
      description: locale === "it"
        ? <>Verranno eliminate definitivamente <strong>{count}</strong> attività aperte di alimentazione importate da SnakeBee con scadenza passata. I pasti nello storico, le note e le attività create manualmente non verranno modificati.</>
        : <>This permanently deletes <strong>{count}</strong> overdue open feeding tasks imported from SnakeBee. Feeding history, notes and manually created tasks will not be changed.</>,
      confirmLabel: locale === "it" ? "Elimina promemoria scaduti" : "Delete overdue reminders",
      cancelLabel: t("cancel"),
      danger: true
    });
    if (!confirmed) return;
    setCleaningImportedSnakeBeeTasks(true);
    try {
      const result = await api.delete<{ deletedCount: number }>("/tasks/imports/snakebee/overdue");
      show(locale === "it"
        ? `${result.deletedCount} promemoria scaduti rimossi.`
        : `${result.deletedCount} overdue reminders removed.`);
      importedSnakeBeeOverdue.reload();
      tasks.reload();
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    } finally {
      setCleaningImportedSnakeBeeTasks(false);
    }
  }

  function openReminder(rule?: ReminderRuleWithAnimal) {
    setReminderEdit(rule ?? null);
    setReminderForm({
      title: getString(rule, "title"),
      description: getString(rule, "description"),
      category: getString(rule, "category", "custom"),
      intervalDays: getString(rule, "intervalDays", "7"),
      nextDueAt: rule ? dateTimeInputValue(getString(rule, "nextDueAt"), timezone) : localDateTimeValue(new Date(), timezone),
      animalId: getString(rule, "animalId")
    });
    setError("");
    setReminderDirty(false);
    setReminderModal(true);
  }

  async function saveReminder(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const body = {
        title: reminderForm.title.trim(),
        description: reminderForm.description.trim() || null,
        category: reminderForm.category,
        intervalDays: Number(reminderForm.intervalDays),
        nextDueAt: dateTimeInputToUtc(reminderForm.nextDueAt, timezone),
        animalId: reminderForm.animalId || null,
        isEnabled: true
      };
      if (!Number.isInteger(body.intervalDays) || body.intervalDays < 1 || body.intervalDays > 3650) {
        throw new RangeError(locale === "it" ? "L'intervallo deve essere compreso tra 1 e 3650 giorni." : "The interval must be between 1 and 3650 days.");
      }
      if (reminderEdit) await api.patch(`/tasks/reminder-rules/${getString(reminderEdit, "id")}`, body);
      else await api.post("/tasks/reminder-rules", body);
      setReminderModal(false);
      setReminderDirty(false);
      reminders.reload();
      tasks.reload();
      show(t("saveSuccess"));
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : reason instanceof RangeError ? reason.message : t("operationFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function toggleReminder(rule: ReminderRuleWithAnimal) {
    const currentlyEnabled = Boolean(rule.isEnabled);
    if (currentlyEnabled) {
      const message = locale === "it"
        ? "Disattivare questa regola? Le prossime attività non verranno più create e l'eventuale occorrenza ancora aperta verrà contrassegnata come ignorata."
        : "Disable this rule? No further tasks will be created and any open occurrence will be marked as ignored.";
      const confirmed = await requestConfirmation({
        title: locale === "it" ? "Disattiva regola promemoria" : "Disable reminder rule",
        description: <><strong>{getString(rule, "title")}</strong><p>{message}</p></>,
        confirmLabel: locale === "it" ? "Disattiva regola" : "Disable rule",
        cancelLabel: t("cancel")
      });
      if (!confirmed) return;
    }
    try {
      await api.patch(`/tasks/reminder-rules/${getString(rule, "id")}`, { isEnabled: !currentlyEnabled });
      reminders.reload();
      tasks.reload();
      show(currentlyEnabled
        ? (locale === "it" ? "Promemoria disattivato." : "Reminder disabled.")
        : (locale === "it" ? "Promemoria riattivato." : "Reminder enabled."));
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    }
  }

  async function removeReminder(rule: ReminderRuleWithAnimal) {
    const confirmed = await requestConfirmation({
      title: locale === "it" ? "Rimuovi regola promemoria" : "Remove reminder rule",
      description: locale === "it"
        ? <>Rimuovere <strong>{getString(rule, "title")}</strong>? La regola verrà disattivata e scollegata dall'animale. Le attività non gestite già registrate resteranno nello storico; quelle ancora aperte verranno ignorate.</>
        : <>Remove <strong>{getString(rule, "title")}</strong>? The rule will be disabled and detached from the animal. Existing unmanaged task history will be kept; open occurrences will be dismissed.</>,
      confirmLabel: locale === "it" ? "Rimuovi regola" : "Remove rule",
      cancelLabel: t("cancel"),
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.delete(`/tasks/reminder-rules/${getString(rule, "id")}`);
      reminders.reload();
      tasks.reload();
      show(locale === "it" ? "Regola rimossa e scollegata dall'animale." : "Reminder rule removed and detached from the animal.");
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    }
  }

  if (taskId && detail.loading && !detail.data) return <LoadingState />;
  if (taskId && (detail.error || !detail.data?.task)) return <ErrorState message={detail.error?.message ?? t("noRecords")} retry={detail.reload} />;

  const list = tasks.data?.tasks ?? [];
  const todayKey = todayDate(new Date(), timezone);
  const openTasks = list.filter((task) => getString(task, "status") === "open");
  const agendaSections: AgendaSection[] = [
    {
      key: "overdue",
      title: locale === "it" ? "Scadute" : "Overdue",
      description: locale === "it" ? "Attività aperte con una scadenza precedente a oggi." : "Open tasks with a due date before today.",
      tasks: sortTasksByDueDate(openTasks.filter((task) => {
        const day = eventDayInTimezone(getString(task, "dueAt"), timezone);
        return Boolean(day && day < todayKey);
      }))
    },
    {
      key: "today",
      title: locale === "it" ? "Oggi" : "Today",
      description: locale === "it" ? "Attività da gestire entro la giornata." : "Tasks due today.",
      tasks: sortTasksByDueDate(openTasks.filter((task) => eventDayInTimezone(getString(task, "dueAt"), timezone) === todayKey))
    },
    {
      key: "upcoming",
      title: locale === "it" ? "Prossime" : "Upcoming",
      description: locale === "it" ? "Attività pianificate per i prossimi giorni." : "Tasks scheduled for the coming days.",
      tasks: sortTasksByDueDate(openTasks.filter((task) => {
        const day = eventDayInTimezone(getString(task, "dueAt"), timezone);
        return !day || day > todayKey;
      }))
    },
    {
      key: "completed",
      title: locale === "it" ? "Completate" : "Completed",
      description: locale === "it" ? "Attività concluse, mantenute nello storico." : "Finished tasks retained in history.",
      tasks: sortTasksByDueDate(list.filter((task) => getString(task, "status") === "completed"), "desc")
    },
    {
      key: "dismissed",
      title: locale === "it" ? "Ignorate" : "Ignored",
      description: locale === "it" ? "Occorrenze saltate senza segnarle come completate." : "Occurrences skipped without marking them complete.",
      tasks: sortTasksByDueDate(list.filter((task) => getString(task, "status") === "dismissed"), "desc")
    }
  ];
  const visibleAgendaSections = agendaSections.filter((section) => section.tasks.length > 0);
  const activeFilters = [q, status !== "open" ? status : "", category, animalId, assignedTo].filter(Boolean).length;
  const currentTask = detail.data?.task;
  const currentReminder = currentTask?.reminderRule;
  const currentTaskStatus = getString(currentTask, "status");
  const currentTaskManaged = getString(currentTask, "category") === "health";
  const currentAnimalName = getString(currentTask?.animal, "name");
  const currentTaskHasNextOccurrence = Boolean(currentReminder?.isEnabled && currentTaskStatus === "open");

  return <div className="page-stack tasks-page">
    <PageHeader
      eyebrow={t("navWorkspace")}
      title={t("tasksTitle")}
      description={t("tasksSubtitle")}
      action={<div className="inline-actions">
        <Button variant="secondary" onClick={() => navigate("/calendar")}><Icon name="calendar" />{t("calendarTitle")}</Button>
        <Button onClick={tab === "reminders" ? () => openReminder() : openCreate}><Icon name="plus" size={15} />{tab === "reminders" ? t("createReminder") : t("addTask")}</Button>
      </div>}
    />

    <div className="tabs-line tasks-tabs" role="tablist" aria-label={locale === "it" ? "Gestione attività e promemoria" : "Tasks and reminders"}>
      <button type="button" role="tab" aria-selected={tab === "tasks"} className={tab === "tasks" ? "selected" : ""} onClick={() => navigate("/tasks")}>
        <span>{locale === "it" ? "Attività" : "Tasks"}</span><small>{locale === "it" ? "Cosa devo fare" : "What I need to do"}</small>
      </button>
      <button type="button" role="tab" aria-selected={tab === "reminders"} className={tab === "reminders" ? "selected" : ""} onClick={() => navigate("/tasks?tab=reminders")}>
        <span>{locale === "it" ? "Promemoria" : "Reminders"}</span><small>{locale === "it" ? "Cosa si ripete" : "What repeats"}</small>
      </button>
    </div>

    {tab === "tasks" && (importedSnakeBeeOverdue.data?.count ?? 0) > 0 && <Panel className="tasks-import-cleanup-panel">
      <PanelHeader
        title={locale === "it" ? "Promemoria importati già scaduti" : "Imported reminders already overdue"}
        description={locale === "it"
          ? `Sono stati trovati ${importedSnakeBeeOverdue.data?.count ?? 0} promemoria di alimentazione creati dall'import SnakeBee con una data passata. Puoi rimuoverli in blocco senza toccare lo storico dei pasti.`
          : `${importedSnakeBeeOverdue.data?.count ?? 0} past-due feeding reminders from the SnakeBee import were found. Remove them together without changing feeding history.`}
        action={<Button variant="secondary" disabled={cleaningImportedSnakeBeeTasks} onClick={() => void cleanupImportedSnakeBeeTasks()}>
          {cleaningImportedSnakeBeeTasks
            ? (locale === "it" ? "Rimozione…" : "Removing…")
            : (locale === "it" ? `Elimina ${importedSnakeBeeOverdue.data?.count ?? 0} scadute` : `Delete ${importedSnakeBeeOverdue.data?.count ?? 0} overdue`)}
        </Button>}
      />
    </Panel>}

    {tab === "tasks" ? <Panel className="tasks-agenda-panel">
      <ListToolbar
        searchValue={q}
        onSearchChange={(value) => { setQ(value); setPage(1); }}
        searchPlaceholder={t("search")}
        filters={<details className="task-filter-drawer">
          <summary><Icon name="sliders" size={15} />{locale === "it" ? "Filtri" : "Filters"}{activeFilters > 0 && <span>{activeFilters}</span>}</summary>
          <div className="task-filter-controls">
            <Select aria-label={t("status")} value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
              <option value="open">{t("open")}</option>
              <option value="all">{t("all")}</option>
              <option value="completed">{t("completed")}</option>
              <option value="dismissed">{t("dismissed")}</option>
            </Select>
            <Select aria-label={t("category")} value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }}>
              <option value="">{t("category")} · {t("all")}</option>
              {categories.map((value) => <option value={value} key={value}>{t(categoryTranslationKey(value))}</option>)}
            </Select>
            <Select aria-label={locale === "it" ? "Assegnazione" : "Assignment"} value={assignedTo} onChange={(event) => { setAssignedTo(event.target.value); setPage(1); }}>
              <option value="">{locale === "it" ? "Tutte le assegnazioni" : "All assignments"}</option>
              <option value="mine">{locale === "it" ? "Assegnate a me" : "Assigned to me"}</option>
              <option value="unassigned">{locale === "it" ? "Senza assegnatario" : "Unassigned"}</option>
            </Select>
            <RemoteSelect
              label={locale === "it" ? "Animale" : "Animal"}
              value={animalId}
              onChange={(value) => { setAnimalId(value); setPage(1); }}
              endpoint="/animals"
              responseKey="animals"
              filters={{ status: "active", sort: "name" }}
              detailEndpoint={(id) => `/animals/${encodeURIComponent(id)}`}
              detailKey="animal"
              locale={locale}
              emptyLabel={locale === "it" ? "Tutti gli animali" : "All animals"}
            />
          </div>
        </details>}
        activeFilterCount={activeFilters}
        onClearFilters={() => { setQ(""); setStatus("open"); setCategory(""); setAnimalId(""); setAssignedTo(""); setPage(1); }}
        resultCount={tasks.data?.pagination.total}
        onRefresh={tasks.reload}
        loading={tasks.loading}
      />

      {tasks.loading && !tasks.data ? <LoadingState /> : tasks.error ? <ErrorState message={tasks.error.message} retry={tasks.reload} /> :
        visibleAgendaSections.length ? <div className="task-agenda task-agenda-sections">
          {visibleAgendaSections.map((section) => <section className={`task-agenda-section task-agenda-section-${section.key}`} key={section.key}>
            <header className="task-agenda-section-heading">
              <div><h2>{section.title}</h2><p>{section.description}</p></div>
              <Badge>{section.tasks.length}</Badge>
            </header>
            {groupTasksByDay(section.tasks, timezone).map((dayGroup) => <div className="task-agenda-day" key={dayGroup.key}>
              <header className="task-agenda-heading">
                <strong>{formatAgendaDate(dayGroup.key, locale)}</strong>
                <span>{dayGroup.tasks.length} {locale === "it" ? (dayGroup.tasks.length === 1 ? "attività" : "attività") : (dayGroup.tasks.length === 1 ? "task" : "tasks")}</span>
              </header>
              <div className="task-list">
                {dayGroup.tasks.map((task) => {
                  const taskStatus = getString(task, "status");
                  const dueDay = eventDayInTimezone(getString(task, "dueAt"), timezone);
                  const priority = taskStatus !== "open" ? taskStatus : dueDay && dueDay < todayKey ? "overdue" : dueDay === todayKey ? "today" : "upcoming";
                  return <TaskRow
                    key={getString(task, "id")}
                    task={task}
                    locale={locale}
                    timezone={timezone}
                    priority={priority}
                    onComplete={() => void updateTask(task, "complete")}
                    onDismiss={() => void updateTask(task, "dismiss")}
                    onEdit={() => openEdit(task)}
                    onDelete={() => void updateTask(task, "delete")}
                    onOpen={() => navigate(getString(task, "category") === "health" ? "/companion-care" : "/tasks/" + getString(task, "id"))}
                    assignedToName={task.assignedTo?.displayName ?? ""}
                    t={t}
                  />;
                })}
              </div>
            </div>)}
          </section>)}
        </div> : <EmptyState
          title={t("noTasksList")}
          description={status === "open"
            ? (locale === "it" ? "Non ci sono attività aperte con questi filtri. Puoi creare una nuova attività o consultare quelle completate." : "There are no open tasks matching these filters. Create a task or review completed ones.")
            : t("emptyHint")}
          nextStep={locale === "it" ? "Inizia con un titolo e una scadenza: categoria e animale si possono modificare dopo." : "Start with a title and due date: category and animal can be added later."}
          action={<Button onClick={openCreate}><Icon name="plus" size={15} />{t("addTask")}</Button>}
        />}
      {tasks.data?.pagination && <Pagination page={tasks.data.pagination.page} totalPages={tasks.data.pagination.totalPages} onChange={setPage} label={t("page")} />}
    </Panel> : <Panel className="reminders-panel">
      <PanelHeader
        title={locale === "it" ? "Regole ricorrenti" : "Recurring rules"}
        description={locale === "it" ? "Definisci cosa si ripete, ogni quanto e quando deve comparire la prossima attività." : "Define what repeats, how often and when the next task should appear."}
        action={<Button onClick={() => openReminder()}><Icon name="plus" />{t("createReminder")}</Button>}
      />
      {reminders.loading && !reminders.data ? <LoadingState /> : reminders.error ? <ErrorState message={reminders.error.message} retry={reminders.reload} /> :
        reminders.data?.reminderRules.length ? <div className="reminder-rule-list">
          {reminders.data.reminderRules.map((rule) => {
            const animal = rule.animal;
            const enabled = Boolean(rule.isEnabled);
            return <article className={`reminder-rule-card ${enabled ? "is-enabled" : "is-disabled"}`} key={getString(rule, "id")}>
              <span className="reminder-rule-icon"><Icon name="repeat" size={18} /></span>
              <div className="reminder-rule-main">
                <strong>{getString(rule, "title")}</strong>
                <span>{t(categoryTranslationKey(getString(rule, "category", "custom")))}{animal?.name ? ` · ${animal.name}` : ""}</span>
                {getString(rule, "description") && <p>{getString(rule, "description")}</p>}
              </div>
              <div className="reminder-rule-schedule">
                <strong>{locale === "it" ? `Ogni ${rule.intervalDays} giorni` : `Every ${rule.intervalDays} days`}</strong>
                <span>{locale === "it" ? "Prossima esecuzione" : "Next occurrence"}</span>
                <time dateTime={getString(rule, "nextDueAt")}>{formatDateTime(getString(rule, "nextDueAt"), locale, timezone)}</time>
              </div>
              <Badge tone={enabled ? "success" : "neutral"}>{enabled ? t("enabled") : t("disabled")}</Badge>
              <div className="row-actions reminder-rule-actions">
                <IconButton label={t("edit")} onClick={() => openReminder(rule)}><Icon name="edit" size={15} /></IconButton>
                <Button size="sm" variant="secondary" onClick={() => void toggleReminder(rule)}>
                  {enabled ? (locale === "it" ? "Disattiva" : "Disable") : (locale === "it" ? "Riattiva" : "Enable")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void removeReminder(rule)}>
                  {locale === "it" ? "Rimuovi" : "Remove"}
                </Button>
              </div>
            </article>;
          })}
        </div> : <EmptyState
          title={locale === "it" ? "Nessun promemoria ricorrente" : "No recurring reminders"}
          description={locale === "it" ? "Crea una regola per generare automaticamente attività a intervalli regolari." : "Create a rule to automatically generate tasks at regular intervals."}
          action={<Button onClick={() => openReminder()}><Icon name="plus" size={15} />{t("createReminder")}</Button>}
        />}
      {reminders.data?.pagination && <Pagination page={reminders.data.pagination.page} totalPages={reminders.data.pagination.totalPages} onChange={setReminderPage} label={t("page")} />}
    </Panel>}

    <Button className="tasks-mobile-fab" size="lg" onClick={tab === "reminders" ? () => openReminder() : openCreate} aria-label={tab === "reminders" ? t("createReminder") : t("addTask")}>
      <Icon name="plus" size={19} />{tab === "reminders" ? t("createReminder") : t("addTask")}
    </Button>

    {modal && <Modal
      title={editing ? t("edit") : t("addTask")}
      onClose={() => { setModal(false); setTaskDirty(false); }}
      hasUnsavedChanges={taskDirty}
      discardMessage={locale === "en" ? "Discard unsaved task changes?" : "Scartare le modifiche non salvate all'attività?"}
      className="task-editor-modal"
      backdropClassName="task-editor-backdrop"
    >
      <form className="form-stack guided-form" onSubmit={saveTask}>
        {error && <Alert tone="danger">{error}</Alert>}
        <FormSection title={locale === "it" ? "Cosa devi fare" : "What needs to be done"} description={locale === "it" ? "Definisci un'azione concreta e la relativa scadenza." : "Define a concrete action and its due date."}>
          <Field label={t("taskTitle")} hint={locale === "it" ? "Esempio: Pesare la femmina adulta." : "Example: Weigh the adult female."}>
            <Input required maxLength={160} value={form.title} onChange={(event) => { setForm({ ...form, title: event.target.value }); setTaskDirty(true); }} />
          </Field>
          <div className="form-grid">
            <Field label={t("category")}>
              <Select value={form.category} onChange={(event) => { setForm({ ...form, category: event.target.value }); setTaskDirty(true); }}>
                {categories.map((value) => <option key={value} value={value}>{t(categoryTranslationKey(value))}</option>)}
              </Select>
            </Field>
            <Field label={t("dueAt")} hint={locale === "it" ? `Data e ora nel fuso dell'account: ${timezone}.` : `Date and time in the account timezone: ${timezone}.`}>
              <Input required type="datetime-local" value={form.dueAt} onChange={(event) => { setForm({ ...form, dueAt: event.target.value }); setTaskDirty(true); }} />
            </Field>
          </div>
        </FormSection>
        <FormSection title={locale === "it" ? "Contesto" : "Context"} description={locale === "it" ? "Collega l'attività a un animale e aggiungi indicazioni utili." : "Link the task to an animal and add useful instructions."}>
          <RemoteSelect
            label={t("animalDetail")}
            value={form.animalId}
            onChange={(animalId) => { setForm({ ...form, animalId }); setTaskDirty(true); }}
            endpoint="/animals"
            responseKey="animals"
            filters={{ status: "active", sort: "name" }}
            detailEndpoint={(id) => `/animals/${encodeURIComponent(id)}`}
            detailKey="animal"
            locale={locale}
          />
          <Field label={locale === "it" ? "Assegnatario" : "Assignee"} hint={locale === "it" ? "Il responsabile deve appartenere a questo workspace." : "The assignee must belong to this workspace."}>
            <Select value={form.assignedToUserId} onChange={(event) => { setForm({ ...form, assignedToUserId: event.target.value }); setTaskDirty(true); }}>
              <option value="">{locale === "it" ? "Non assegnata" : "Unassigned"}</option>
              {(assignees.data?.members ?? []).map((member) => <option key={member.id} value={member.id}>{member.displayName}{member.isOwner ? (locale === "it" ? " (proprietario)" : " (owner)") : ""}</option>)}
            </Select>
          </Field>
          <Field label={t("description")} hint={locale === "it" ? "Istruzioni o dettagli necessari per completare l'attività." : "Instructions or context needed to complete the task."}>
            <Textarea rows={3} maxLength={10000} value={form.description} onChange={(event) => { setForm({ ...form, description: event.target.value }); setTaskDirty(true); }} />
          </Field>
        </FormSection>
        <div className="modal-actions task-editor-actions">
          <Button variant="secondary" type="button" onClick={async () => {
            if (!taskDirty || await requestConfirmation({
              title: locale === "it" ? "Scarta attività" : "Discard task",
              description: locale === "it" ? "Le modifiche non salvate all'attività andranno perse." : "Unsaved task changes will be lost.",
              confirmLabel: locale === "it" ? "Scarta modifiche" : "Discard changes",
              cancelLabel: locale === "it" ? "Continua a modificare" : "Keep editing"
            })) { setModal(false); setTaskDirty(false); }
          }}>{t("cancel")}</Button>
          <Button type="submit" disabled={busy}>{busy ? t("loading") : t("save")}</Button>
        </div>
      </form>
    </Modal>}

    {reminderModal && <Modal
      title={reminderEdit ? t("edit") : t("createReminder")}
      onClose={() => { setReminderModal(false); setReminderDirty(false); }}
      hasUnsavedChanges={reminderDirty}
      discardMessage={locale === "en" ? "Discard unsaved reminder changes?" : "Scartare le modifiche non salvate al promemoria?"}
      className="task-editor-modal reminder-editor-modal"
      backdropClassName="task-editor-backdrop"
    >
      <form className="form-stack" onSubmit={saveReminder}>
        {error && <Alert tone="danger">{error}</Alert>}
        <FormSection title={locale === "it" ? "Cosa si ripete" : "What repeats"} description={locale === "it" ? "La regola genera una nuova attività a ogni intervallo finché resta attiva." : "The rule creates a new task at each interval while it remains enabled."}>
          <Field label={t("taskTitle")}>
            <Input required maxLength={160} value={reminderForm.title} onChange={(event) => { setReminderForm({ ...reminderForm, title: event.target.value }); setReminderDirty(true); }} />
          </Field>
          <Field label={t("category")}>
            <Select value={reminderForm.category} onChange={(event) => { setReminderForm({ ...reminderForm, category: event.target.value }); setReminderDirty(true); }}>
              {categories.map((value) => <option value={value} key={value}>{t(categoryTranslationKey(value))}</option>)}
            </Select>
          </Field>
          <Field label={t("description")}>
            <Textarea rows={3} maxLength={10000} value={reminderForm.description} onChange={(event) => { setReminderForm({ ...reminderForm, description: event.target.value }); setReminderDirty(true); }} />
          </Field>
        </FormSection>
        <FormSection title={locale === "it" ? "Frequenza e prossima scadenza" : "Frequency and next due date"} description={locale === "it" ? "L'intervallo è espresso in giorni. La prima attività viene creata alla prossima scadenza indicata." : "The interval is measured in days. The first task is created for the next due date shown."}>
          <div className="form-grid">
            <Field label={t("intervalDays")} hint={locale === "it" ? "Da 1 a 3650 giorni." : "Between 1 and 3650 days."}>
              <Input required type="number" min="1" max="3650" step="1" value={reminderForm.intervalDays} onChange={(event) => { setReminderForm({ ...reminderForm, intervalDays: event.target.value }); setReminderDirty(true); }} />
            </Field>
            <Field label={t("nextDueAt")} hint={locale === "it" ? `Data e ora nel fuso dell'account: ${timezone}.` : `Date and time in the account timezone: ${timezone}.`}>
              <Input required type="datetime-local" value={reminderForm.nextDueAt} onChange={(event) => { setReminderForm({ ...reminderForm, nextDueAt: event.target.value }); setReminderDirty(true); }} />
            </Field>
          </div>
        </FormSection>
        <FormSection title={locale === "it" ? "A chi si applica" : "Who it applies to"}>
          <RemoteSelect
            label={t("animalDetail")}
            value={reminderForm.animalId}
            onChange={(animalId) => { setReminderForm({ ...reminderForm, animalId }); setReminderDirty(true); }}
            endpoint="/animals"
            responseKey="animals"
            filters={{ status: "active", sort: "name" }}
            detailEndpoint={(id) => `/animals/${encodeURIComponent(id)}`}
            detailKey="animal"
            locale={locale}
          />
        </FormSection>
        <div className="modal-actions task-editor-actions">
          <Button variant="secondary" type="button" onClick={async () => {
            if (!reminderDirty || await requestConfirmation({
              title: locale === "it" ? "Scarta promemoria" : "Discard reminder",
              description: locale === "it" ? "Le modifiche non salvate alla regola verranno perse." : "Unsaved reminder rule changes will be lost.",
              confirmLabel: locale === "it" ? "Scarta modifiche" : "Discard changes",
              cancelLabel: locale === "it" ? "Continua a modificare" : "Keep editing"
            })) { setReminderModal(false); setReminderDirty(false); }
          }}>{t("cancel")}</Button>
          <Button type="submit" disabled={busy}>{busy ? t("loading") : t("save")}</Button>
        </div>
      </form>
    </Modal>}

    {taskId && currentTask && <Modal
      title={getString(currentTask, "title")}
      onClose={() => navigate("/tasks")}
      className="task-detail-modal"
      backdropClassName="task-detail-backdrop"
    >
      <div className="task-detail-content">
        <div className="task-detail-status">
          <Badge tone={currentTaskStatus === "completed" ? "success" : currentTaskStatus === "open" ? "info" : "neutral"}>{t(currentTaskStatus)}</Badge>
          <span>{t(categoryTranslationKey(getString(currentTask, "category", "custom")))}</span>
        </div>
        <div className="task-detail-grid">
          <div className="detail-field"><span>{locale === "it" ? "Animale" : "Animal"}</span><strong>{currentAnimalName || (locale === "it" ? "Nessun animale collegato" : "No animal linked")}</strong></div>
          <div className="detail-field"><span>{t("dueAt")}</span><strong>{formatDateTime(getString(currentTask, "dueAt"), locale, timezone)}</strong><small>{timezone}</small></div>
          <div className="detail-field"><span>{t("status")}</span><strong>{t(currentTaskStatus)}</strong></div>
          <div className="detail-field"><span>{locale === "it" ? "Assegnatario" : "Assignee"}</span><strong>{currentTask?.assignedTo?.displayName || (locale === "it" ? "Non assegnata" : "Unassigned")}</strong></div>
        </div>
        <section className="task-detail-description">
          <h3>{t("description")}</h3>
          <p>{getString(currentTask, "description") || (locale === "it" ? "Nessuna descrizione aggiunta." : "No description added.")}</p>
        </section>
        <section className="task-detail-recurrence">
          <div><Icon name="repeat" size={17} /><strong>{locale === "it" ? "Ricorrenza" : "Recurrence"}</strong></div>
          {currentReminder ? (
            <p>{currentReminder.isEnabled
              ? (locale === "it"
                ? `Ogni ${currentReminder.intervalDays} giorni. ${currentTaskHasNextOccurrence ? "Completando o ignorando questa occorrenza verrà programmata la successiva." : "La regola è attiva, ma questa attività non genererà una nuova occorrenza."}`
                : `Every ${currentReminder.intervalDays} days. ${currentTaskHasNextOccurrence ? "Completing or ignoring this occurrence schedules the next one." : "The rule is enabled, but this task will not create another occurrence."}`)
              : (locale === "it" ? "Regola collegata ma disattivata: non verranno create altre attività." : "The linked rule is disabled: no further tasks will be created.")}</p>
          ) : (
            <p>{locale === "it" ? "Attività singola, senza ricorrenza." : "One-off task with no recurrence."}</p>
          )}
        </section>
        {currentTaskManaged && <Alert tone="info">{locale === "it" ? "Questa attività è gestita da Cura e salute. Modifica ed eliminazione vanno eseguite dalla relativa scheda." : "This task is managed by Health & care. Edit and delete it from its care record."}</Alert>}
      </div>
      <div className="modal-actions task-detail-actions">
        {currentTaskStatus === "open" && <Button onClick={() => void updateTask(currentTask, "complete")}><Icon name="checkCircle" size={15} />{locale === "it" ? "Completa" : "Complete"}</Button>}
        {currentTaskStatus === "open" && !currentTaskManaged && <Button variant="secondary" onClick={() => { setPendingEditTask(currentTask); navigate("/tasks"); }}><Icon name="edit" size={15} />{t("edit")}</Button>}
        {currentTaskStatus === "open" && !currentTaskManaged && <Button variant="ghost" onClick={() => void updateTask(currentTask, "dismiss")}><Icon name="close" size={15} />{locale === "it" ? "Ignora" : "Ignore"}</Button>}
        {!currentTaskManaged && <Button variant="danger" onClick={() => void updateTask(currentTask, "delete")}><Icon name="trash" size={15} />{t("delete")}</Button>}
      </div>
    </Modal>}
    {toast}
  </div>;
}

function TaskRow({ task, locale, timezone, priority, assignedToName, onComplete, onDismiss, onEdit, onDelete, onOpen, t }: {
  task: TaskWithReminder;
  assignedToName: string;
  locale: Locale;
  timezone: string;
  priority: string;
  onComplete: () => void;
  onDismiss: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onOpen: () => void;
  t: (key: string) => string;
}) {
  const status = getString(task, "status");
  const managedByCareRecord = getString(task, "category") === "health";
  const animal = task.animal;
  const title = getString(task, "title");
  const priorityLabel = priority === "overdue"
    ? (locale === "it" ? "Scaduta" : "Overdue")
    : priority === "today"
      ? (locale === "it" ? "Oggi" : "Today")
      : priority === "upcoming"
        ? (locale === "it" ? "Prossima" : "Upcoming")
        : priority === "completed" ? t("completed") : t("dismissed");
  const priorityTone = priority === "overdue" ? "danger" : priority === "today" ? "warning" : priority === "completed" ? "success" : "neutral";
  return <article className={`operation-task-row ${priority === "overdue" ? "is-overdue" : ""} ${status !== "open" ? "is-closed" : ""}`}>
    <button
      type="button"
      className={`task-check ${status === "completed" ? "task-check-complete" : ""}`}
      disabled={status !== "open"}
      aria-label={`${t("completeTask")}: ${title}`}
      title={status === "open" ? t("completeTask") : t(status)}
      onClick={onComplete}
    >
      {status === "completed" ? <Icon name="checkCircle" /> : status === "dismissed" ? <Icon name="close" /> : <Icon name="check" size={14} />}
    </button>
    <button type="button" className="operation-task-main" onClick={onOpen} aria-label={locale === "it" ? `Apri attività: ${title}` : `Open task: ${title}`}>
      <strong>{title}</strong>
      <span className="operation-task-meta">
        <span>{getString(animal, "name") || (locale === "it" ? "Nessun animale" : "No animal")}</span>
        <span aria-hidden="true">·</span>
        <span>{t(categoryTranslationKey(getString(task, "category", "custom")))}</span>
        <span aria-hidden="true">·</span>
        <time dateTime={getString(task, "dueAt")}>{formatDateTime(getString(task, "dueAt"), locale, timezone)}</time>
        {assignedToName && <><span aria-hidden="true">·</span><span>{locale === "it" ? "A carico di" : "Assigned to"} {assignedToName}</span></>}
      </span>
    </button>
    <Badge tone={priorityTone}>{priorityLabel}</Badge>
    <div className="row-actions operation-task-actions">
      {status === "open" && !managedByCareRecord && <IconButton label={t("edit")} onClick={onEdit}><Icon name="edit" size={15} /></IconButton>}
      {status === "open" && !managedByCareRecord && <IconButton label={locale === "it" ? "Ignora attività" : "Ignore task"} onClick={onDismiss}><Icon name="close" size={15} /></IconButton>}
      {!managedByCareRecord && <IconButton label={t("delete")} onClick={onDelete}><Icon name="trash" size={15} /></IconButton>}
    </div>
    {managedByCareRecord && <span className="operation-task-managed">{locale === "it" ? "Gestita da Cura e salute" : "Managed by Health & care"}</span>}
  </article>;
}
