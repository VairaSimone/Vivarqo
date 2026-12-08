import { useState } from "react";
import { api, ApiError } from "../../lib/api";
import { formatDate, formatTime } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import type { NotificationDto } from "@vivarqo/contracts/settings";
import { useResource } from "../../hooks/useResource";
import { EmptyState, ErrorState, Button, Icon, LoadingState, PageHeader, Pagination, Panel, useToast } from "../../components/ui";
import "./NotificationsPage.css";

type NotificationsResponse = {
  notifications: NotificationDto[];
  unreadCount: number;
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
};

type NotificationGroup = {
  key: string;
  label: string;
  items: NotificationDto[];
};

const notificationCategoryLabels: Record<string, Record<Locale, string>> = {
  task_due: { it: "Attività", en: "Task" },
  reproduction: { it: "Riproduzione", en: "Breeding" },
  health: { it: "Salute", en: "Health" },
  care: { it: "Alimentazione e cura", en: "Feeding and care" },
  inventory: { it: "Inventario", en: "Inventory" },
  system: { it: "Sistema", en: "System" }
};

function notificationCategoryLabel(category: string, locale: Locale): string {
  const known = notificationCategoryLabels[category];
  if (known) return known[locale];
  return category
    .replace(/_/g, " ")
    .trim()
    .replace(/^\p{L}/u, (character) => character.toLocaleUpperCase(locale));
}

function safeNotificationTarget(targetPath: string | null): string | null {
  const target = targetPath?.trim();
  if (!target || !target.startsWith("/") || target.startsWith("//") || target.includes("\\") || /[\u0000-\u001f]/.test(target)) {
    return null;
  }
  return target;
}

function groupNotifications(items: NotificationDto[], locale: Locale): NotificationGroup[] {
  const sorted = [...items].sort((first, second) => {
    const firstTime = Date.parse(first.createdAt);
    const secondTime = Date.parse(second.createdAt);
    return (Number.isFinite(secondTime) ? secondTime : 0) - (Number.isFinite(firstTime) ? firstTime : 0);
  });
  const groups = new Map<string, NotificationGroup>();
  for (const item of sorted) {
    const date = formatDate(item.createdAt, locale, { year: "numeric", month: "2-digit", day: "2-digit" });
    const key = date === "—" ? "undated" : date;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        label: date === "—"
          ? (locale === "it" ? "Data non disponibile" : "Date unavailable")
          : formatDate(item.createdAt, locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
        items: []
      };
      groups.set(key, group);
    }
    group.items.push(item);
  }
  return Array.from(groups.values());
}

const copy: Record<Locale, {
  eyebrow: string;
  title: string;
  unread: (count: number) => string;
  markAllRead: string;
  preferences: string;
  emptyTitle: string;
  emptyDescription: string;
  markRead: string;
  markedRead: string;
  markedAllRead: string;
  read: string;
  unreadState: string;
  open: string;
  operationFailed: string;
  page: string;
}> = {
  it: {
    eyebrow: "CENTRO NOTIFICHE",
    title: "Notifiche",
    unread: (count) => count === 1 ? "1 notifica non letta" : count + " notifiche non lette",
    markAllRead: "Segna tutte come lette",
    preferences: "Preferenze notifiche",
    emptyTitle: "Non ci sono notifiche",
    emptyDescription: "Qui trovi promemoria di attività, riproduzione, salute, alimentazione, cura e aggiornamenti sulle scorte.",
    markRead: "Segna come letta",
    markedRead: "Notifica segnata come letta.",
    markedAllRead: "Tutte le notifiche sono state segnate come lette.",
    read: "Letta",
    unreadState: "Non letta",
    open: "Apri",
    operationFailed: "Non è stato possibile aggiornare le notifiche. Riprova.",
    page: "Pagina"
  },
  en: {
    eyebrow: "NOTIFICATION CENTER",
    title: "Notifications",
    unread: (count) => count === 1 ? "1 unread notification" : count + " unread notifications",
    markAllRead: "Mark all as read",
    preferences: "Notification preferences",
    emptyTitle: "No notifications",
    emptyDescription: "Task, breeding, health, feeding, care and inventory updates will appear here.",
    markRead: "Mark as read",
    markedRead: "Notification marked as read.",
    markedAllRead: "All notifications have been marked as read.",
    read: "Read",
    unreadState: "Unread",
    open: "Open",
    operationFailed: "Notifications could not be updated. Please try again.",
    page: "Page"
  }
};

export function NotificationsPage({ locale, navigate }: { locale: Locale; navigate: (path: string) => void }) {
  const text = copy[locale];
  const [page, setPage] = useState(1);
  const [pendingReadIds, setPendingReadIds] = useState<Set<string>>(() => new Set());
  const [readingAll, setReadingAll] = useState(false);
  const resource = useResource<NotificationsResponse>("/notifications?page=" + page + "&pageSize=25");
  const { toast, show } = useToast();

  const notifications = resource.data?.notifications ?? [];
  const unreadCount = resource.data?.unreadCount ?? 0;
  const groups = groupNotifications(notifications, locale);

  async function markRead(item: NotificationDto, showFeedback = true) {
    if (item.readAt || pendingReadIds.has(item.id)) return;
    setPendingReadIds((current) => new Set(current).add(item.id));
    try {
      await api.patch("/notifications/" + encodeURIComponent(item.id) + "/read", {});
      resource.reload();
      if (showFeedback) show(text.markedRead, "success");
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : text.operationFailed, "error");
    } finally {
      setPendingReadIds((current) => {
        const next = new Set(current);
        next.delete(item.id);
        return next;
      });
    }
  }

  async function markAllRead() {
    if (readingAll || unreadCount === 0) return;
    setReadingAll(true);
    try {
      await api.post("/notifications/read-all");
      resource.reload();
      show(text.markedAllRead, "success");
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : text.operationFailed, "error");
    } finally {
      setReadingAll(false);
    }
  }

  function openNotification(item: NotificationDto) {
    const target = safeNotificationTarget(item.targetPath);
    if (!target) return;
    if (!item.readAt) void markRead(item, false);
    navigate(target);
  }

  return (
    <div className="page-stack notifications-page">
      <PageHeader
        eyebrow={text.eyebrow}
        title={text.title}
        description={text.unread(unreadCount)}
        action={
          <div className="notifications-header-actions">
            {unreadCount > 0 && (
              <Button variant="secondary" onClick={() => void markAllRead()} disabled={readingAll}>
                <Icon name="checkCircle" size={16} />
                {text.markAllRead}
              </Button>
            )}
            <a
              className="notifications-preferences-link"
              href="/settings/notifications"
              onClick={(event) => {
                event.preventDefault();
                navigate("/settings/notifications");
              }}
            >
              <Icon name="settings" size={16} />
              {text.preferences}
            </a>
          </div>
        }
      />

      <Panel className="notifications-panel">
        {resource.loading && !resource.data ? (
          <LoadingState />
        ) : resource.error ? (
          <ErrorState message={resource.error.message} retry={resource.reload} />
        ) : groups.length === 0 ? (
          <EmptyState title={text.emptyTitle} description={text.emptyDescription} />
        ) : (
          <div className="notifications-groups">
            {groups.map((group, groupIndex) => (
              <section className="notifications-group" key={group.key} aria-labelledby={"notifications-day-" + groupIndex}>
                <h2 className="notifications-group-title" id={"notifications-day-" + groupIndex}>{group.label}</h2>
                <div className="notifications-group-list" role="list">
                  {group.items.map((item) => {
                    const target = safeNotificationTarget(item.targetPath);
                    const unread = !item.readAt;
                    const pending = pendingReadIds.has(item.id);
                    const content = (
                      <>
                        <span className="notifications-open-title">
                          <strong>{item.title}</strong>
                          {target && <span className="notifications-open-cue"><span>{text.open}</span><Icon name="arrow" size={14} /></span>}
                        </span>
                        <span className="notifications-body">{item.body}</span>
                      </>
                    );

                    return (
                      <article
                        className={"notifications-item " + (unread ? "is-unread" : "is-read")}
                        key={item.id}
                        role="listitem"
                      >
                        <span
                          className={"notifications-state-indicator " + (unread ? "is-unread" : "is-read")}
                          role="img"
                          aria-label={unread ? text.unreadState : text.read}
                          title={unread ? text.unreadState : text.read}
                        />
                        <div className="notifications-content">
                          {target ? (
                            <button type="button" className="notifications-open" onClick={() => openNotification(item)}>
                              {content}
                            </button>
                          ) : (
                            <div className="notifications-open is-static">{content}</div>
                          )}
                          <div className="notifications-meta">
                            <span className="notifications-type">{notificationCategoryLabel(item.category, locale)}</span>
                            <time dateTime={item.createdAt}>{formatTime(item.createdAt, locale)}</time>
                          </div>
                        </div>
                        {unread && (
                          <Button
                            className="notifications-mark-read"
                            variant="ghost"
                            size="sm"
                            disabled={pending}
                            aria-label={text.markRead + ": " + item.title}
                            onClick={() => void markRead(item)}
                          >
                            <Icon name="check" size={15} />
                            {text.markRead}
                          </Button>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}

        {resource.data?.pagination && resource.data.pagination.totalPages > 1 && (
          <Pagination
            page={resource.data.pagination.page}
            totalPages={resource.data.pagination.totalPages}
            onChange={setPage}
            label={text.page}
          />
        )}
      </Panel>
      {toast}
    </div>
  );
}
