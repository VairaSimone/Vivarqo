import { useEffect, useMemo, useState } from "react";
import { formatDate, formatDateTime, getString, queryString, todayDate } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import type { CalendarItemDto } from "@vivarqo/contracts/operations";
import { calendarDaysBetween, dateFromDateString, dateString, eventDayInTimezone, shiftDate, weekStart } from "./date-utils";
import { translate } from "../../lib/i18n";
import { useResource } from "../../hooks/useResource";
import { Badge, Button, EmptyState, ErrorState, Icon, LoadingState, PageHeader, Panel } from "../../components/ui";

type CalendarFilter = "all" | "task" | "reproduction" | "clutch";
type CalendarView = "month" | "week" | "list";
type CalendarItem = CalendarItemDto & {
  category?: string;
  animal?: { id: string; name: string; identifier?: string | null } | null;
};

const filterTypes: CalendarFilter[] = ["all", "task", "reproduction", "clutch"];

export function CalendarPage({ locale, timezone, navigate }: { locale: Locale; timezone: string; navigate: (path: string) => void }) {
  const t = (key: string) => translate(locale, key);
  const today = todayDate(new Date(), timezone);
  const [isMobile] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 680px)").matches);
  const [view, setView] = useState<CalendarView>(() =>
    typeof window !== "undefined" && window.matchMedia("(max-width: 680px)").matches ? "list" : "month"
  );
  const [focus, setFocus] = useState(() => dateFromDateString(todayDate(new Date(), timezone)));
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [filter, setFilter] = useState<CalendarFilter>("all");

  // A timezone change can move the account into a different calendar day.
  useEffect(() => {
    const nextToday = todayDate(new Date(), timezone);
    setFocus(dateFromDateString(nextToday));
    setSelectedDay(null);
  }, [timezone]);

  const start = useMemo(() => {
    const year = focus.getUTCFullYear();
    const month = focus.getUTCMonth();
    if (view === "month") return weekStart(new Date(Date.UTC(year, month, 1, 12)));
    if (view === "week") return weekStart(focus);
    if (selectedDay) return dateFromDateString(selectedDay);
    return new Date(Date.UTC(year, month, 1, 12));
  }, [focus, view, selectedDay]);

  const end = useMemo(() => {
    if (view === "month") return shiftDate(start, 41);
    if (view === "week") return shiftDate(start, 6);
    if (selectedDay) return start;
    return new Date(Date.UTC(focus.getUTCFullYear(), focus.getUTCMonth() + 1, 0, 12));
  }, [start, view, focus, selectedDay]);

  const url = "/calendar" + queryString({ from: dateString(start), to: dateString(end), view });
  const resource = useResource<{ items: CalendarItem[]; truncated?: boolean }>(url);
  const items = resource.data?.items ?? [];
  const visibleItems = useMemo(
    () => filter === "all" ? items : items.filter((item) => getString(item, "type") === filter),
    [items, filter]
  );
  const days = useMemo(() => calendarDaysBetween(start, end), [start, end]);

  const counts = useMemo(() => ({
    task: items.filter((item) => getString(item, "type") === "task").length,
    reproduction: items.filter((item) => getString(item, "type") === "reproduction").length,
    clutch: items.filter((item) => getString(item, "type") === "clutch").length
  }), [items]);

  const monthFormatter = new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-GB", {
    month: "long", year: "numeric", timeZone: "UTC"
  });
  const weekFormatter = new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC"
  });
  const selectedDateTitle = selectedDay
    ? formatDate(selectedDay, locale, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    : "";
  const periodTitle = view === "week"
    ? `${weekFormatter.format(start)} – ${weekFormatter.format(end)}`
    : selectedDay && view === "list"
      ? selectedDateTitle
      : monthFormatter.format(focus);

  const weekDays = locale === "it"
    ? ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"]
    : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  function move(offset: number) {
    if (view === "week") {
      const next = shiftDate(focus, offset * 7);
      setFocus(next);
      setSelectedDay(null);
      return;
    }
    if (view === "list" && selectedDay) {
      const next = shiftDate(dateFromDateString(selectedDay), offset);
      setFocus(next);
      setSelectedDay(dateString(next));
      return;
    }
    const next = new Date(focus);
    next.setUTCDate(1);
    next.setUTCMonth(next.getUTCMonth() + offset);
    setFocus(next);
    setSelectedDay(null);
  }

  function goToday() {
    const next = dateFromDateString(today);
    setFocus(next);
    setSelectedDay(view === "list" ? today : null);
  }

  function openDay(day: Date) {
    const key = dateString(day);
    setFocus(day);
    setSelectedDay(key);
    // On compact mobile month view, keep the grid visible and reveal the
    // selected day's agenda underneath. Other views open the focused agenda.
    if (!(isMobile && view === "month")) setView("list");
  }

  function clearDaySelection() {
    setSelectedDay(null);
    setView("list");
  }

  function itemClick(item: CalendarItem) {
    const target = getString(item, "targetPath");
    if (target) navigate(target);
  }

  function dayItems(dayKey: string) {
    return visibleItems
      .filter((item) => eventDayInTimezone(getString(item, "start"), timezone) === dayKey)
      .sort((a, b) => Date.parse(getString(a, "start")) - Date.parse(getString(b, "start")));
  }

  function eventTitle(item: CalendarItem) {
    const type = getString(item, "type");
    if (type === "clutch") return locale === "it" ? "Deposizione covata" : "Clutch laid";
    if (type === "reproduction") {
      const eventKey = "event_" + getString(item, "category");
      const translated = t(eventKey);
      return translated === eventKey ? getString(item, "title") : translated;
    }
    return getString(item, "title");
  }

  function eventTypeLabel(item: CalendarItem) {
    const type = getString(item, "type");
    if (type === "task") {
      const category = getString(item, "category", "custom");
      const key = "category" + (category ? category[0]!.toUpperCase() + category.slice(1) : "");
      const translated = t(key);
      return translated === key ? (locale === "it" ? "Attività" : "Task") : translated;
    }
    return type === "clutch"
      ? (locale === "it" ? "Covata" : "Clutch")
      : (locale === "it" ? "Riproduzione" : "Breeding");
  }

  function statusLabel(item: CalendarItem) {
    const status = getString(item, "status");
    if (status === "open" || status === "completed" || status === "dismissed") return t(status);
    return locale === "it" ? "Registrato" : "Recorded";
  }

  function renderEvent(item: CalendarItem, compact = false) {
    const type = getString(item, "type");
    const symbol = type === "task" ? "✓" : type === "clutch" ? "🥚" : "↻";
    return <button
      type="button"
      className={`calendar-event calendar-event-${type} ${compact ? "is-compact" : ""}`}
      key={getString(item, "id")}
      title={`${eventTitle(item)} · ${eventTypeLabel(item)}`}
      onClick={(event) => { event.stopPropagation(); itemClick(item); }}
    >
      <span className="calendar-event-symbol" aria-hidden="true">{symbol}</span>
      <span className="calendar-event-title">{eventTitle(item)}</span>
      {!compact && <span className="calendar-event-meta">{eventTypeLabel(item)} · {statusLabel(item)} · {formatDateTime(getString(item, "start"), locale, timezone)}</span>}
    </button>;
  }

  function renderAgenda(dayKey: string, dayItemsForAgenda: CalendarItem[]) {
    return <section className="calendar-agenda-day" key={dayKey}>
      <header className="calendar-agenda-day-heading">
        <h3>{formatDate(dayKey, locale, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</h3>
        <span>{dayItemsForAgenda.length} {locale === "it" ? (dayItemsForAgenda.length === 1 ? "evento" : "eventi") : (dayItemsForAgenda.length === 1 ? "event" : "events")}</span>
      </header>
      {dayItemsForAgenda.length > 0
        ? <div className="calendar-agenda-items">{dayItemsForAgenda.map((item) => renderEvent(item))}</div>
        : <p className="calendar-day-empty">{locale === "it" ? "Nessun evento in questa giornata." : "No events on this day."}</p>}
    </section>;
  }

  const agendaGroups = useMemo(() => {
    const groups = new Map<string, CalendarItem[]>();
    for (const item of visibleItems) {
      const key = eventDayInTimezone(getString(item, "start"), timezone) || "unknown";
      const current = groups.get(key) ?? [];
      current.push(item);
      groups.set(key, current);
    }
    return [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, dayItemsForAgenda]) => ({
        key,
        items: dayItemsForAgenda.sort((a, b) => Date.parse(getString(a, "start")) - Date.parse(getString(b, "start")))
      }));
  }, [visibleItems, timezone]);

  const filteredAgendaGroups = selectedDay
    ? [{ key: selectedDay, items: dayItems(selectedDay) }]
    : agendaGroups;

  const filterLabels: Record<CalendarFilter, string> = {
    all: locale === "it" ? "Tutti" : "All",
    task: locale === "it" ? "Attività" : "Tasks",
    reproduction: locale === "it" ? "Riproduzione" : "Breeding",
    clutch: locale === "it" ? "Covate" : "Clutches"
  };
  const filterCounts: Record<CalendarFilter, number> = {
    all: items.length,
    task: counts.task,
    reproduction: counts.reproduction,
    clutch: counts.clutch
  };

  return <div className="page-stack calendar-page">
    <PageHeader
      eyebrow={t("navWorkspace")}
      title={t("calendarTitle")}
      description={locale === "it" ? "Pianifica attività e consulta gli eventi riproduttivi." : "Plan tasks and review breeding events."}
      action={<div className="inline-actions calendar-header-actions">
        <Button variant="secondary" onClick={() => navigate("/reproduction-cycles")}><Icon name="egg" size={15} />{locale === "it" ? "Riproduzione" : "Breeding"}</Button>
        <Button onClick={() => navigate("/tasks?create=1")}><Icon name="plus" />{t("addTask")}</Button>
      </div>}
    />

    <Panel className="calendar-toolbar">
      <div className="calendar-period-controls">
        <div className="calendar-nav">
          <Button variant="secondary" size="sm" aria-label={locale === "it" ? "Periodo precedente" : "Previous period"} onClick={() => move(-1)}><Icon name="chevron" size={15} className="calendar-previous-icon" /></Button>
          <Button variant="secondary" size="sm" onClick={goToday}>{t("today")}</Button>
          <Button variant="secondary" size="sm" aria-label={locale === "it" ? "Periodo successivo" : "Next period"} onClick={() => move(1)}><Icon name="chevron" size={15} /></Button>
        </div>
        <h2 className="calendar-period-title">{periodTitle}</h2>
      </div>
      <div className="calendar-view-switcher" role="group" aria-label={locale === "it" ? "Vista calendario" : "Calendar view"}>
        {(["list", "week", "month"] as const).map((value) => <button
          key={value}
          type="button"
          className={view === value ? "selected" : ""}
          aria-pressed={view === value}
          onClick={() => { setView(value); setSelectedDay(null); }}
        >{t(value)}</button>)}
      </div>
    </Panel>

    <section className="calendar-filter-bar" aria-label={locale === "it" ? "Filtra eventi calendario" : "Filter calendar events"}>
      <div className="calendar-filter-heading">
        <strong>{locale === "it" ? "Mostra" : "Show"}</strong>
        <span>{locale === "it" ? "Filtra per tipo di elemento" : "Filter by item type"}</span>
      </div>
      <div className="calendar-filter-options">
        {filterTypes.map((value) => <button
          type="button"
          key={value}
          className={`calendar-filter-chip calendar-filter-${value} ${filter === value ? "is-selected" : ""}`}
          aria-pressed={filter === value}
          onClick={() => setFilter(value)}
        >
          <span className="calendar-filter-symbol" aria-hidden="true">{value === "all" ? "◉" : value === "task" ? "✓" : value === "clutch" ? "🥚" : "↻"}</span>
          <span>{filterLabels[value]}</span>
          <strong>{filterCounts[value]}</strong>
        </button>)}
      </div>
    </section>

    <div className="calendar-legend" aria-label={locale === "it" ? "Legenda calendario" : "Calendar legend"}>
      <span><i className="legend-dot task" />✓ {locale === "it" ? "Attività" : "Tasks"}</span>
      <span><i className="legend-dot reproduction" />↻ {locale === "it" ? "Eventi riproduttivi" : "Breeding events"}</span>
      <span><i className="legend-dot clutch" />🥚 {locale === "it" ? "Covate" : "Clutches"}</span>
    </div>

    {resource.loading && !resource.data ? <LoadingState /> : resource.error ? <ErrorState message={resource.error.message} retry={resource.reload} /> : <>
      {view === "list" && <Panel className="calendar-agenda-panel">
        <header className="calendar-agenda-toolbar">
          <div>
            <span className="calendar-view-eyebrow">{locale === "it" ? "AGENDA" : "AGENDA"}</span>
            <h2>{selectedDay ? selectedDateTitle : monthFormatter.format(focus)}</h2>
            <p>{locale === "it" ? "Eventi e attività ordinati per data e ora." : "Events and tasks ordered by date and time."}</p>
          </div>
          {selectedDay && <Button variant="secondary" size="sm" onClick={clearDaySelection}>{locale === "it" ? "Tutto il mese" : "Whole month"}</Button>}
        </header>
        {filteredAgendaGroups.length ? <div className="calendar-agenda-groups">
          {filteredAgendaGroups.map((group) => renderAgenda(group.key, group.items))}
        </div> : <EmptyState title={filter === "all" ? t("noCalendarEvents") : (locale === "it" ? "Nessun elemento per questo filtro" : "No items for this filter")} description={locale === "it" ? "Prova un altro tipo di elemento o cambia periodo." : "Try another item type or change the period."} nextStep={locale === "it" ? "Aggiungi un’attività con una data oppure registra un evento da una scheda animale." : "Add a dated task or record an event from an animal profile."} action={<Button size="sm" onClick={() => navigate("/tasks?create=1")}><Icon name="plus" size={14} />{t("addTask")}</Button>} />}
        {resource.data?.truncated && <p className="muted-note">{t("truncatedNotice")}</p>}
      </Panel>}

      {view !== "list" && <Panel className={`calendar-panel calendar-panel-${view}`}>
        {view === "month" && <div className="calendar-weekday-row">{weekDays.map((day) => <span key={day}>{day}</span>)}</div>}
        {view === "week" && <div className="calendar-week-heading">
          {weekDays.map((day, index) => <span key={day}>{day}</span>)}
        </div>}
        <div className={`calendar-grid ${view === "month" ? "month-grid" : "week-grid"}`}>
          {days.map((day) => {
            const date = dateString(day);
            const itemsForDay = dayItems(date);
            const inMonth = day.getUTCMonth() === focus.getUTCMonth();
            const isToday = date === today;
            const isSelected = date === selectedDay;
            const maxItems = view === "month" ? 3 : 12;
            const visible = itemsForDay.slice(0, maxItems);
            const overflow = Math.max(0, itemsForDay.length - maxItems);
            const label = (locale === "it" ? "Apri agenda del " : "Open agenda for ") + formatDate(date, locale, { dateStyle: "full", timeZone: "UTC" });
            return <div
              className={`calendar-day ${view === "month" && !inMonth ? "out-month" : ""} ${isToday ? "is-today" : ""} ${isSelected ? "is-selected" : ""}`}
              key={date}
              data-today={isToday ? "true" : "false"}
            >
              <button type="button" className="calendar-day-hit" aria-label={label} onClick={() => openDay(day)}>
                <span className="sr-only">{label}</span>
              </button>
              <div className="calendar-day-content">
                <div className="calendar-day-topline">
                  <strong className="calendar-day-number">{day.getUTCDate()}</strong>
                  <span className="calendar-day-type-dots" aria-hidden="true">
                    {[...new Set(itemsForDay.map((item) => getString(item, "type")))].map((type) =>
                      <i className={`calendar-type-dot calendar-type-dot-${type}`} key={type} />
                    )}
                  </span>
                  {itemsForDay.length > 0 && <span className="calendar-day-count">{itemsForDay.length}</span>}
                </div>
                <div className="calendar-day-items">
                  {visible.map((item) => renderEvent(item, true))}
                </div>
                {overflow > 0 && <button type="button" className="calendar-more-events" onClick={(event) => { event.stopPropagation(); openDay(day); }}>
                  +{overflow} {locale === "it" ? "altri" : "more"}
                </button>}
              </div>
            </div>;
          })}
        </div>
        {view === "month" && <section className="calendar-selected-day-panel">
          <header><div><span className="calendar-view-eyebrow">{locale === "it" ? "GIORNO SELEZIONATO" : "SELECTED DAY"}</span><h2>{formatDate(selectedDay ?? today, locale, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</h2></div><Button variant="secondary" size="sm" onClick={() => { setFocus(dateFromDateString(selectedDay ?? today)); setView("list"); }}>{locale === "it" ? "Apri agenda" : "Open agenda"}<Icon name="arrow" size={14} /></Button></header>
          {dayItems(selectedDay ?? today).length
            ? <div className="calendar-agenda-items">{dayItems(selectedDay ?? today).map((item) => renderEvent(item))}</div>
            : <p className="calendar-day-empty">{locale === "it" ? "Nessun evento in questa giornata." : "No events on this day."}</p>}
        </section>}
        {resource.data?.truncated && <p className="muted-note">{t("truncatedNotice")}</p>}
      </Panel>}
    </>}
  </div>;
}
