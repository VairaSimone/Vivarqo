import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../../lib/api";
import { dateTimeInputToUtc, dateTimeInputValue, formatDate, formatDateTime, getArray, getString, localDateTimeValue, queryString, todayDate } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import type { CalendarItemDto, ReminderRuleDto, TaskDto } from "@vivarqo/contracts/operations";
import { translate } from "../../lib/i18n";
import { useResource } from "../../hooks/useResource";
import { RemoteSelect } from "../../components/RemoteSelect";
import { Alert, Badge, Button, EmptyState, ErrorState, Field, FormSection, Icon, IconButton, Input, ListToolbar, LoadingState, Modal, PageHeader, Pagination, Panel, PanelHeader, Select, Textarea, useToast } from "../../components/ui";
import { eventDayInTimezone } from "./date-utils";
const categories = ["feeding", "weighing", "shed_check", "cleaning", "reproduction", "incubation", "document", "inventory", "health", "custom"] as const;

export function TasksPage({ locale, path, timezone, navigate }: { locale: Locale; path: string; timezone: string; navigate: (path: string) => void }) {
  const t = (key: string) => translate(locale, key);
  const params = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?")) : "");
  const taskId = path.match(/^\/tasks\/([^/?]+)/)?.[1] ?? params.get("open");
  const tab = params.get("tab") === "reminders" ? "reminders" : "tasks";
  const [page, setPage] = useState(1);
  const [reminderPage, setReminderPage] = useState(1);
  const [status, setStatus] = useState(params.has("q") ? "all" : "open");
  const [category, setCategory] = useState("");
  const [q, setQ] = useState(params.get("q") ?? "");
  const [modal, setModal] = useState(Boolean(params.get("create")));
  const [editing, setEditing] = useState<TaskDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [taskDirty, setTaskDirty] = useState(false);
  const [reminderDirty, setReminderDirty] = useState(false);
  // A route opened directly with ?create=1 must be ready for submission too.
  // Keeping dueAt empty here made native required-field validation block the
  // form before the API request was ever sent.
  const [form, setForm] = useState({ title: "", description: "", category: "custom", dueAt: localDateTimeValue(new Date(), timezone), animalId: "" });
  useEffect(() => {
    const currentParams = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?")) : "");
    setQ(currentParams.get("q") ?? "");
    setStatus(currentParams.has("q") ? "all" : "open");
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
      setForm({ title: "", description: "", category: "custom", dueAt: localDateTimeValue(new Date(), timezone), animalId: "" });
      setError("");
      setTaskDirty(false);
      setModal(true);
    } else {
      setModal(false);
      setReminderModal(false);
    }
  }, [path, timezone]);
  const [reminderForm, setReminderForm] = useState({ title: "", description: "", category: "custom", intervalDays: "7", nextDueAt: "", animalId: "" });
  const [reminderModal, setReminderModal] = useState(false);
  const [reminderEdit, setReminderEdit] = useState<ReminderRuleDto | null>(null);
  const taskUrl = "/tasks" + queryString({ page, pageSize: 25, status, category, q });
  const tasks = useResource<{ tasks: TaskDto[]; pagination: { page: number; pageSize: number; total: number; totalPages: number } }>(tab === "tasks" ? taskUrl : null);
  const reminders = useResource<{ reminderRules: ReminderRuleDto[]; pagination: { page: number; pageSize: number; total: number; totalPages: number } }>("/tasks/reminder-rules?page=" + reminderPage + "&pageSize=25&enabled=all");
  const detail = useResource<{ task: TaskDto }>(taskId ? `/tasks/${encodeURIComponent(taskId)}` : null);
  const { toast, show } = useToast();

  function openCreate() { setEditing(null); setForm({ title: "", description: "", category: "custom", dueAt: localDateTimeValue(new Date(), timezone), animalId: "" }); setError(""); setTaskDirty(false); setModal(true); }
  function openEdit(task: TaskDto) {
    setEditing(task);
    setForm({ title: getString(task, "title"), description: getString(task, "description"), category: getString(task, "category", "custom"), dueAt: dateTimeInputValue(getString(task, "dueAt"), timezone), animalId: getString(task, "animalId") });
    setError(""); setTaskDirty(false); setModal(true);
  }
  async function saveTask(event: FormEvent) {
    event.preventDefault(); if (busy) return; setBusy(true); setError("");
    try {
      const body = { title: form.title, description: form.description || null, category: form.category, dueAt: dateTimeInputToUtc(form.dueAt, timezone), animalId: form.animalId || null };
      if (editing) await api.patch(`/tasks/${getString(editing, "id")}`, body); else await api.post("/tasks", body);
      setModal(false); setTaskDirty(false); tasks.reload(); detail.reload(); show(t("saveSuccess"));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : reason instanceof RangeError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }
  async function updateTask(task: TaskDto, action: "complete" | "dismiss" | "delete") {
    const id = getString(task, "id");
    try {
      if (action === "complete") await api.post(`/tasks/${id}/complete`);
      else if (action === "dismiss") await api.patch(`/tasks/${id}`, { status: "dismissed" });
      else { if (!window.confirm(t("confirmDelete"))) return; await api.delete(`/tasks/${id}`); }
      tasks.reload(); detail.reload(); show(action === "complete" ? t("taskCompleted") : t("saveSuccess"));
    } catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
  }
  function openReminder(rule?: ReminderRuleDto) {
    setReminderEdit(rule ?? null);
    setReminderForm({
      title: getString(rule, "title"), description: getString(rule, "description"), category: getString(rule, "category", "custom"),
      intervalDays: getString(rule, "intervalDays", "7"),
      nextDueAt: rule ? dateTimeInputValue(getString(rule, "nextDueAt"), timezone) : localDateTimeValue(new Date(), timezone),
      animalId: getString(rule, "animalId")
    });
    setError(""); setReminderDirty(false); setReminderModal(true);
  }
  async function saveReminder(event: FormEvent) {
    event.preventDefault(); if (busy) return; setBusy(true); setError("");
    try {
      const body = { ...reminderForm, description: reminderForm.description.trim() || null, intervalDays: Number(reminderForm.intervalDays), nextDueAt: dateTimeInputToUtc(reminderForm.nextDueAt, timezone), animalId: reminderForm.animalId || null, isEnabled: true };
      if (reminderEdit) await api.patch(`/tasks/reminder-rules/${getString(reminderEdit, "id")}`, body);
      else await api.post("/tasks/reminder-rules", body);
      setReminderModal(false); setReminderDirty(false); reminders.reload(); tasks.reload(); show(t("saveSuccess"));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : reason instanceof RangeError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }
  async function toggleReminder(rule: ReminderRuleDto) {
    try { await api.patch(`/tasks/reminder-rules/${getString(rule, "id")}`, { isEnabled: !Boolean(rule.isEnabled) }); reminders.reload(); tasks.reload(); }
    catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
  }

  if (taskId && detail.loading && !detail.data) return <LoadingState />;
  if (taskId && (detail.error || !detail.data?.task)) return <ErrorState message={detail.error?.message ?? t("noRecords")} retry={detail.reload} />;

  const list = tasks.data?.tasks ?? [];
  const todayKey = todayDate(new Date(), timezone);
  const agendaGroups = (() => {
    const grouped = new Map<string, TaskDto[]>();
    const ordered = [...list].sort((a, b) => {
      const aTime = Date.parse(getString(a, "dueAt"));
      const bTime = Date.parse(getString(b, "dueAt"));
      return (Number.isFinite(aTime) ? aTime : Number.POSITIVE_INFINITY) - (Number.isFinite(bTime) ? bTime : Number.POSITIVE_INFINITY);
    });
    for (const task of ordered) {
      const key = eventDayInTimezone(getString(task, "dueAt"), timezone) || "unknown";
      const group = grouped.get(key) ?? [];
      group.push(task);
      grouped.set(key, group);
    }
    return [...grouped.entries()]
      .sort(([a], [b]) => a === "unknown" ? 1 : b === "unknown" ? -1 : a.localeCompare(b))
      .map(([key, groupTasks]) => ({ key, tasks: groupTasks }));
  })();
  return <div className="page-stack">
    <PageHeader eyebrow={t("navWorkspace")} title={t("tasksTitle")} description={t("tasksSubtitle")} action={<div className="inline-actions"><Button variant="secondary" onClick={() => navigate("/calendar")}><Icon name="calendar" />{t("calendarTitle")}</Button><Button onClick={tab === "reminders" ? () => openReminder() : openCreate}><Icon name="plus" size={15} />{tab === "reminders" ? t("createReminder") : t("addTask")}</Button></div>} />
    <div className="tabs-line"><button className={tab === "tasks" ? "selected" : ""} onClick={() => navigate("/tasks")}>{t("tasksTitle")}</button><button className={tab === "reminders" ? "selected" : ""} onClick={() => navigate("/tasks?tab=reminders")}>{t("reminders")}</button></div>
    {tab === "tasks" ? <>
      <Panel>
        <ListToolbar searchValue={q} onSearchChange={(value) => { setQ(value); setPage(1); }} searchPlaceholder={t("search")}
          filters={<><Select aria-label={t("status")} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="open">{t("open")}</option><option value="all">{t("all")}</option><option value="completed">{t("completed")}</option><option value="dismissed">{t("dismissed")}</option></Select>
          <Select aria-label={t("category")} value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}><option value="">{t("category")} · {t("all")}</option>{categories.map((value) => <option value={value} key={value}>{t("category" + value[0]!.toUpperCase() + value.slice(1))}</option>)}</Select></>}
          activeFilterCount={[q, status !== "open" ? status : "", category].filter(Boolean).length}
          onClearFilters={() => { setQ(""); setStatus("open"); setCategory(""); setPage(1); }}
          resultCount={tasks.data?.pagination.total} onRefresh={tasks.reload} loading={tasks.loading} />
        {tasks.loading && !tasks.data ? <LoadingState /> : tasks.error ? <ErrorState message={tasks.error.message} retry={tasks.reload} /> :
          <div className="task-agenda">{list.length ? agendaGroups.map((group) => {
            const dateLabel = group.key === "unknown"
              ? (locale === "it" ? "Data non disponibile" : "Date unavailable")
              : new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${group.key}T12:00:00.000Z`));
            const isToday = group.key === todayKey;
            const isOverdue = group.key !== "unknown" && group.key < todayKey && group.tasks.some((task) => getString(task, "status") === "open");
            return <section className="task-agenda-day" data-today={isToday ? "true" : "false"} data-overdue={isOverdue ? "true" : "false"} key={group.key}>
              <header className="task-agenda-heading">
                <div><span>{isToday ? (locale === "it" ? "OGGI" : "TODAY") : isOverdue ? (locale === "it" ? "SCADUTE" : "OVERDUE") : (locale === "it" ? "SCADENZA" : "DUE DATE")}</span><strong>{dateLabel}</strong></div>
                <Badge>{group.tasks.length} {locale === "it" ? (group.tasks.length === 1 ? "attività" : "attività") : (group.tasks.length === 1 ? "task" : "tasks")}</Badge>
              </header>
              <div className="task-list">{group.tasks.map((task) => <TaskRow key={getString(task, "id")} task={task} locale={locale} timezone={timezone} onComplete={() => void updateTask(task, "complete")} onDismiss={() => void updateTask(task, "dismiss")} onEdit={() => openEdit(task)} onDelete={() => void updateTask(task, "delete")} onOpen={() => navigate(getString(task, "category") === "health" ? "/companion-care" : "/tasks/" + getString(task, "id"))} t={t} />)}</div>
            </section>;
          }) : <EmptyState title={t("noTasksList")} description={locale === "it" ? "Qui trovi le attività ancora da svolgere. Quando ne crei una, puoi collegarla a un animale e impostare una scadenza." : "This list shows tasks that still need action. When creating one, you can link an animal and set a due date."} nextStep={locale === "it" ? "Inizia con un titolo e una scadenza: categoria e animale si possono modificare dopo." : "Start with a title and due date: category and animal can be added later."} action={<Button onClick={openCreate}>{t("addTask")}</Button>} />}</div>}
        {tasks.data?.pagination && <Pagination page={tasks.data.pagination.page} totalPages={tasks.data.pagination.totalPages} onChange={setPage} label={t("page")} />}
      </Panel>
    </> : <Panel><PanelHeader title={t("reminders")} action={<Button onClick={() => openReminder()}><Icon name="plus" />{t("createReminder")}</Button>} />
      {reminders.loading && !reminders.data ? <LoadingState /> : reminders.error ? <ErrorState message={reminders.error.message} retry={reminders.reload} /> : reminders.data?.reminderRules.length ? <div className="task-list">{reminders.data.reminderRules.map((rule) => <div className="task-row reminder-row" key={getString(rule, "id")}><span className="task-check muted"><Icon name="clock" /></span><div className="task-main"><strong>{getString(rule, "title")}</strong><small>{formatDateTime(getString(rule, "nextDueAt"), locale, timezone)} · {getString(rule, "intervalDays")} {locale === "it" ? "giorni" : "days"}</small></div><Badge tone={Boolean(rule.isEnabled) ? "success" : "neutral"}>{Boolean(rule.isEnabled) ? t("enabled") : t("disabled")}</Badge><div className="row-actions"><IconButton label={t("edit")} onClick={() => openReminder(rule)}><Icon name="edit" /></IconButton><Button size="sm" variant="secondary" onClick={() => void toggleReminder(rule)}>{Boolean(rule.isEnabled) ? t("disabled") : t("enabled")}</Button></div></div>)}</div> : <EmptyState title={locale === "it" ? "Nessun promemoria ricorrente" : "No recurring reminders"} description={locale === "it" ? "I promemoria generano automaticamente nuove attività secondo l’intervallo impostato." : "Reminders automatically create new tasks based on the interval you configure."} nextStep={locale === "it" ? "Crea una regola solo per le attività che si ripetono; per una scadenza singola usa una normale attività." : "Create a rule only for repeating care; use a regular task for a one-off deadline."} action={<Button size="sm" onClick={() => openReminder()}><Icon name="plus" size={14} />{t("createReminder")}</Button>} />}
      {reminders.data?.pagination && <Pagination page={reminders.data.pagination.page} totalPages={reminders.data.pagination.totalPages} onChange={setReminderPage} label={t("page")} />}
    </Panel>}

    {modal && <Modal title={editing ? t("edit") : t("addTask")} onClose={() => { setModal(false); setTaskDirty(false); }} hasUnsavedChanges={taskDirty} discardMessage={locale === "en" ? "Discard unsaved task changes?" : "Scartare le modifiche non salvate all'attività?"}>
      <form className="form-stack guided-form" onSubmit={saveTask}>{error && <Alert tone="danger">{error}</Alert>}
        <FormSection title={locale === "it" ? "Attività e scadenza" : "Task and due date"} description={locale === "it" ? "Definisci cosa bisogna fare e quando. Il collegamento a un animale è facoltativo." : "Define what needs to be done and when. Linking an animal is optional."}>
          <Field label={t("taskTitle")} hint={locale === "it" ? "Scrivi un'azione concreta, per esempio “Pesare la femmina adulta”." : "Use a concrete action, for example “Weigh the adult female”."}>
            <Input required maxLength={160} value={form.title} onChange={(e) => { setForm({ ...form, title: e.target.value }); setTaskDirty(true); }} />
          </Field>
          <div className="form-grid">
            <Field label={t("category")}><Select value={form.category} onChange={(e) => { setForm({ ...form, category: e.target.value }); setTaskDirty(true); }}>{categories.map((value) => <option key={value} value={value}>{t(`category${value[0]!.toUpperCase()}${value.slice(1)}`)}</option>)}</Select></Field>
            <Field label={t("dueAt")} hint={locale === "it" ? "La data viene interpretata nel fuso orario del tuo account." : "The date is interpreted in your account timezone."}><Input required type="datetime-local" value={form.dueAt} onChange={(e) => { setForm({ ...form, dueAt: e.target.value }); setTaskDirty(true); }} /></Field>
          </div>
        </FormSection>
        <details className="form-optional-details" open={Boolean(form.animalId || form.description.trim())}>
          <summary>{locale === "it" ? "Collega un animale e aggiungi dettagli" : "Link an animal and add details"}</summary>
          <RemoteSelect label={t("animalDetail")} value={form.animalId} onChange={(animalId) => { setForm({ ...form, animalId }); setTaskDirty(true); }} endpoint="/animals" responseKey="animals" filters={{ status: "active", sort: "name" }} detailEndpoint={(id) => `/animals/${encodeURIComponent(id)}`} detailKey="animal" locale={locale} />
          <Field label={t("description")} hint={locale === "it" ? "Aggiungi istruzioni o dettagli utili per completare l'attività." : "Add instructions or context that will help complete the task."}><Textarea rows={3} maxLength={20000} value={form.description} onChange={(e) => { setForm({ ...form, description: e.target.value }); setTaskDirty(true); }} /></Field>
        </details>
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={() => { if (!taskDirty || window.confirm(locale === "en" ? "Discard unsaved task changes?" : "Scartare le modifiche non salvate all'attività?")) { setModal(false); setTaskDirty(false); } }}>{t("cancel")}</Button><Button type="submit" disabled={busy}>{busy ? t("loading") : t("save")}</Button></div>
      </form>
    </Modal>}
    {reminderModal && <Modal title={reminderEdit ? t("edit") : t("createReminder")} onClose={() => { setReminderModal(false); setReminderDirty(false); }} hasUnsavedChanges={reminderDirty} discardMessage={locale === "en" ? "Discard unsaved reminder changes?" : "Scartare le modifiche non salvate al promemoria?"}>
      <form className="form-stack" onSubmit={saveReminder}>{error && <Alert tone="danger">{error}</Alert>}
        <Field label={t("taskTitle")}><Input required value={reminderForm.title} onChange={(e) => { setReminderForm({ ...reminderForm, title: e.target.value }); setReminderDirty(true); }} /></Field>
        <Field label={t("description")}><Textarea rows={3} value={reminderForm.description} onChange={(e) => { setReminderForm({ ...reminderForm, description: e.target.value }); setReminderDirty(true); }} /></Field>
        <div className="form-grid"><Field label={t("category")}><Select value={reminderForm.category} onChange={(e) => { setReminderForm({ ...reminderForm, category: e.target.value }); setReminderDirty(true); }}>{categories.map((value) => <option value={value} key={value}>{t(`category${value[0]!.toUpperCase()}${value.slice(1)}`)}</option>)}</Select></Field>
        <Field label={t("intervalDays")}><Input required type="number" min="1" max="3650" value={reminderForm.intervalDays} onChange={(e) => { setReminderForm({ ...reminderForm, intervalDays: e.target.value }); setReminderDirty(true); }} /></Field>
        <Field label={t("nextDueAt")}><Input required type="datetime-local" value={reminderForm.nextDueAt} onChange={(e) => { setReminderForm({ ...reminderForm, nextDueAt: e.target.value }); setReminderDirty(true); }} /></Field></div>
        <RemoteSelect label={t("animalDetail")} value={reminderForm.animalId} onChange={(animalId) => { setReminderForm({ ...reminderForm, animalId }); setReminderDirty(true); }} endpoint="/animals" responseKey="animals" filters={{ status: "active", sort: "name" }} detailEndpoint={(id) => `/animals/${encodeURIComponent(id)}`} detailKey="animal" locale={locale} />
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={() => { if (!reminderDirty || window.confirm(locale === "en" ? "Discard unsaved reminder changes?" : "Scartare le modifiche non salvate al promemoria?")) { setReminderModal(false); setReminderDirty(false); } }}>{t("cancel")}</Button><Button type="submit" disabled={busy}>{t("save")}</Button></div>
      </form>
    </Modal>}
    {taskId && detail.data?.task && <Modal title={getString(detail.data.task, "title")} onClose={() => navigate("/tasks")}>
      <div className="detail-fields"><div className="detail-field"><span>{t("category")}</span><strong>{getString(detail.data.task, "category")}</strong></div><div className="detail-field"><span>{t("dueAt")}</span><strong>{formatDateTime(getString(detail.data.task, "dueAt"), locale, timezone)}</strong></div><div className="detail-field"><span>{t("status")}</span><strong>{t(getString(detail.data.task, "status"))}</strong></div></div>
      <p className="detail-copy">{getString(detail.data.task, "description")}</p>
      <div className="modal-actions"><Button variant="secondary" onClick={() => openEdit(detail.data!.task)}>{t("edit")}</Button><Button onClick={() => void updateTask(detail.data!.task, "complete")}>{t("completed")}</Button></div>
    </Modal>}
    {toast}
  </div>;
}

function TaskRow({ task, locale, timezone, onComplete, onDismiss, onEdit, onDelete, onOpen, t }: { task: TaskDto; locale: Locale; timezone: string; onComplete: () => void; onDismiss: () => void; onEdit: () => void; onDelete: () => void; onOpen: () => void; t: (key: string) => string }) {
  const status = getString(task, "status");
  const managedByCareRecord = getString(task, "category") === "health";
  const animal = task.animal;
  return <div className="task-row">
    <button className="task-check" disabled={status !== "open"} aria-label={t("completed")} onClick={onComplete}>{status === "completed" ? <Icon name="checkCircle" /> : <Icon name="check" size={14} />}</button>
    <button className="task-main" onClick={onOpen}><strong>{getString(task, "title")}</strong><small>{getString(animal, "name") || getString(task, "category")} · {formatDateTime(getString(task, "dueAt"), locale, timezone)}</small></button>
    <Badge tone={status === "open" ? "info" : status === "completed" ? "success" : "neutral"}>{t(status)}</Badge>
    {!managedByCareRecord && <div className="row-actions"><IconButton label={t("edit")} onClick={onEdit}><Icon name="edit" /></IconButton>{status === "open" && <IconButton label={t("dismissed")} onClick={onDismiss}><Icon name="close" /></IconButton>}<IconButton label={t("delete")} onClick={onDelete}><Icon name="trash" /></IconButton></div>}
    {managedByCareRecord && <span className="muted-note">{locale === "it" ? "Gestisci dalla scheda Cura e salute" : "Manage from Health & care"}</span>}
  </div>;
}