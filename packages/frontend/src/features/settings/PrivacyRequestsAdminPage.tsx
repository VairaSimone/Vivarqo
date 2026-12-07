import { useEffect, useState } from "react";
import { api, ApiError } from "../../lib/api";
import { Alert, Badge, Button, Icon, LoadingState, PageHeader, Panel, PanelHeader } from "../../components/ui";
import type { Locale } from "../../lib/domain";
import "./PrivacyRequestsAdminPage.css";

type PrivacyRequestStatus =
  | "received"
  | "in_review"
  | "waiting_for_information"
  | "completed"
  | "rejected";

type StaffUser = { id: string; displayName: string; email: string };
type PrivacyRequestEvent = {
  id: string;
  eventType: "created" | "status_changed" | "assigned" | "unassigned" | "public_response" | "internal_note";
  previousStatus: string | null;
  newStatus: string | null;
  publicMessage: string | null;
  internalNote: string | null;
  createdAt: string;
  actor: StaffUser | null;
};
type PrivacyRequest = {
  id: string;
  requestType: string;
  message: string;
  status: PrivacyRequestStatus;
  assignedToUserId: string | null;
  assignedAt: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  user: StaffUser;
  assignedTo: StaffUser | null;
  events: PrivacyRequestEvent[];
};
type Draft = {
  status: PrivacyRequestStatus;
  responseMessage: string;
  internalNote: string;
};

const statuses: Record<Locale, Array<{ value: PrivacyRequestStatus; label: string }>> = {
  it: [
    { value: "received", label: "Ricevuta" },
    { value: "in_review", label: "In lavorazione" },
    { value: "waiting_for_information", label: "In attesa di informazioni" },
    { value: "completed", label: "Completata" },
    { value: "rejected", label: "Non accolta" },
  ],
  en: [
    { value: "received", label: "Received" },
    { value: "in_review", label: "In review" },
    { value: "waiting_for_information", label: "Waiting for information" },
    { value: "completed", label: "Completed" },
    { value: "rejected", label: "Not approved" },
  ],
};

const requestTypes: Record<Locale, Record<string, string>> = {
  it: {
    access: "Accesso ai dati",
    rectification: "Rettifica dei dati",
    erasure: "Cancellazione dei dati",
    restriction: "Limitazione del trattamento",
    portability: "Portabilità dei dati",
    objection: "Opposizione al trattamento",
    consent_withdrawal: "Revoca del consenso",
    other: "Altra richiesta privacy",
  },
  en: {
    access: "Access to personal data",
    rectification: "Rectification of data",
    erasure: "Erasure of data",
    restriction: "Restriction of processing",
    portability: "Data portability",
    objection: "Objection to processing",
    consent_withdrawal: "Withdraw consent",
    other: "Other privacy request",
  },
};

export function PrivacyRequestsAdminPage({ locale, navigate }: {
  locale: Locale;
  navigate: (path: string) => void;
}) {
  const it = locale === "it";
  const [actorUserId, setActorUserId] = useState("");
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [requests, setRequests] = useState<PrivacyRequest[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [filter, setFilter] = useState<"all" | PrivacyRequestStatus>("all");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");

  function formatDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat(it ? "it-IT" : "en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date);
  }

  function statusLabel(status: string): string {
    return statuses[locale].find((item) => item.value === status)?.label ?? status;
  }

  function apiErrorMessage(reason: unknown): string {
    if (reason instanceof ApiError) {
      if (reason.status === 403) return it
        ? "Il tuo account non è autorizzato a gestire le richieste privacy."
        : "Your account is not authorised to manage privacy requests.";
      if (reason.status === 503 || reason.code === "PRIVACY_ADMIN_NOT_CONFIGURED") return it
        ? "Il backoffice privacy non è configurato sul server. Contatta chi gestisce il deployment."
        : "The privacy backoffice has not been configured on the server. Contact the deployment operator.";
      if (reason.code === "PRIVACY_REQUEST_ASSIGNED") return it
        ? "La pratica è già assegnata a un altro operatore."
        : "This request is already assigned to another staff member.";
      if (reason.code === "PRIVACY_REQUEST_ASSIGNMENT_REQUIRED") return it
        ? "Prendi in carico la pratica prima di modificarla."
        : "Take ownership of this request before editing it.";
      return reason.message;
    }
    return reason instanceof Error ? reason.message : (it ? "Operazione non riuscita." : "The operation failed.");
  }

  async function loadQueue() {
    setLoading(true);
    setError("");
    try {
      const access = await api.get<{ isPrivacyAdmin: boolean; userId: string }>("/privacy-requests/admin/access");
      setIsAdmin(access.isPrivacyAdmin);
      setActorUserId(access.userId);
      if (!access.isPrivacyAdmin) {
        setRequests([]);
        return;
      }
      const result = await api.get<{ requests: PrivacyRequest[] }>(
        "/privacy-requests/admin?status=" + encodeURIComponent(filter),
      );
      setRequests(result.requests);
      setDrafts(Object.fromEntries(result.requests.map((item) => [item.id, {
        status: item.status,
        responseMessage: "",
        internalNote: "",
      }])));
    } catch (reason) {
      setError(apiErrorMessage(reason));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadQueue();
  }, [filter]);

  function updateDraft(id: string, field: keyof Draft, value: string) {
    setDrafts((current) => ({
      ...current,
      [id]: { ...current[id]!, [field]: value },
    }));
  }

  async function updateRequest(id: string, payload: Record<string, unknown>) {
    if (busyId) return;
    setBusyId(id);
    setError("");
    try {
      await api.patch("/privacy-requests/admin/" + encodeURIComponent(id), payload);
      await loadQueue();
    } catch (reason) {
      setError(apiErrorMessage(reason));
    } finally {
      setBusyId("");
    }
  }

  function saveDraft(item: PrivacyRequest) {
    const draft = drafts[item.id];
    if (!draft) return;
    const payload: Record<string, unknown> = {};
    if (draft.status !== item.status) payload.status = draft.status;
    if (draft.responseMessage.trim()) payload.responseMessage = draft.responseMessage.trim();
    if (draft.internalNote.trim()) payload.internalNote = draft.internalNote.trim();
    if (Object.keys(payload).length) void updateRequest(item.id, payload);
  }

  if (isAdmin === false && !loading) {
    return (
      <div className="page-stack privacy-admin-page">
        <PageHeader eyebrow={it ? "AREA RISERVATA" : "RESTRICTED AREA"}
          title={it ? "Gestione richieste privacy" : "Privacy request management"}
          description={it ? "Questa sezione è riservata agli account autorizzati." : "This area is restricted to authorised accounts."} />
        <Alert tone="danger">{error || (it ? "Account non autorizzato." : "Account not authorised.")}</Alert>
        <div><Button variant="secondary" onClick={() => navigate("/settings/privacy")}>{it ? "Torna al Centro privacy" : "Back to Privacy centre"}</Button></div>
      </div>
    );
  }

  return (
    <div className="page-stack privacy-admin-page">
      <PageHeader
        eyebrow={it ? "AREA RISERVATA AL TEAM" : "STAFF ONLY"}
        title={it ? "Gestione richieste privacy" : "Privacy request management"}
        description={it
          ? "Coda delle pratiche ricevute. Le note interne sono visibili soltanto agli account autorizzati; i messaggi al richiedente compaiono nel suo Centro privacy."
          : "Queue of received cases. Internal notes are visible only to authorised accounts; requester-facing messages appear in their Privacy centre."}
      />

      <Panel className="privacy-admin-queue-panel">
        <PanelHeader
          title={it ? "Coda pratiche" : "Case queue"}
          description={it
            ? "Le richieste più recenti sono mostrate per prime. La lista è limitata alle 200 più recenti."
            : "Newest requests appear first. The list is limited to the latest 200 cases."}
          action={<Button variant="secondary" size="sm" onClick={() => void loadQueue()} disabled={loading || Boolean(busyId)}>
            <Icon name="refresh-cw" size={15} />{it ? "Aggiorna" : "Refresh"}
          </Button>}
        />
        <div className="privacy-admin-filters">
          <label>
            <span>{it ? "Filtra per stato" : "Filter by status"}</span>
            <select value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)} disabled={loading}>
              <option value="all">{it ? "Tutti gli stati" : "All statuses"}</option>
              {statuses[locale].map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}
            </select>
          </label>
          <span>{requests.length} {it ? "pratiche mostrate" : "cases shown"}</span>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
      </Panel>

      {loading ? <LoadingState /> : requests.length === 0 ? (
        <Panel><p className="privacy-admin-empty">{it ? "Non ci sono richieste per questo filtro." : "There are no requests for this filter."}</p></Panel>
      ) : (
        <div className="privacy-admin-list">
          {requests.map((item) => {
            const draft = drafts[item.id] ?? { status: item.status, responseMessage: "", internalNote: "" };
            const assignedToMe = item.assignedToUserId === actorUserId;
            const unassigned = item.assignedToUserId === null;
            const hasDraftChanges = draft.status !== item.status || Boolean(draft.responseMessage.trim()) || Boolean(draft.internalNote.trim());
            const requestLabel = requestTypes[locale][item.requestType] ?? item.requestType;
            return (
              <Panel className="privacy-admin-request" key={item.id}>
                <div className="privacy-admin-request-heading">
                  <div>
                    <h2>{requestLabel}</h2>
                    <span>PRV-{item.id.slice(0, 8).toUpperCase()}</span>
                  </div>
                  <Badge tone={item.status === "completed" ? "success" : item.status === "rejected" ? "danger" : item.status === "received" ? "warning" : "info"}>
                    {statusLabel(item.status)}
                  </Badge>
                </div>

                <div className="privacy-admin-request-meta">
                  <span><strong>{item.user.displayName}</strong> · {item.user.email}</span>
                  <span>{it ? "Ricevuta" : "Received"}: {formatDate(item.createdAt)}</span>
                  {item.resolvedAt && <span>{it ? "Conclusa" : "Resolved"}: {formatDate(item.resolvedAt)}</span>}
                </div>

                <div className="privacy-admin-request-message">
                  <strong>{it ? "Testo del richiedente" : "Requester message"}</strong>
                  <p>{item.message}</p>
                </div>

                <div className="privacy-admin-assignment">
                  {unassigned ? (
                    <>
                      <span>{it ? "Non assegnata" : "Unassigned"}</span>
                      <Button size="sm" onClick={() => void updateRequest(item.id, { assignedToMe: true })} disabled={Boolean(busyId)}>
                        <Icon name="hand" size={15} />{it ? "Prendi in carico" : "Take ownership"}
                      </Button>
                    </>
                  ) : (
                    <span>
                      <strong>{it ? "In carico a" : "Assigned to"}:</strong>{" "}
                      {item.assignedTo?.displayName ?? item.assignedTo?.email ?? "—"}
                      {item.assignedTo?.id === actorUserId && (it ? " (tu)" : " (you)")}
                    </span>
                  )}
                </div>

                {assignedToMe ? (
                  <div className="privacy-admin-editor">
                    <label>
                      <span>{it ? "Stato della pratica" : "Case status"}</span>
                      <select value={draft.status} onChange={(event) => updateDraft(item.id, "status", event.target.value)}>
                        {statuses[locale].map((status) => <option value={status.value} key={status.value}>{status.label}</option>)}
                      </select>
                    </label>
                    <label>
                      <span>{it ? "Messaggio visibile al richiedente" : "Message visible to requester"}</span>
                      <textarea value={draft.responseMessage}
                        onChange={(event) => updateDraft(item.id, "responseMessage", event.target.value)}
                        rows={3} maxLength={5000}
                        placeholder={it ? "Scrivi un aggiornamento che comparirà nel Centro privacy dell'utente." : "Write an update that will appear in the user's Privacy centre."} />
                    </label>
                    <label>
                      <span>{it ? "Nota interna (non visibile all'utente)" : "Internal note (not visible to user)"}</span>
                      <textarea value={draft.internalNote}
                        onChange={(event) => updateDraft(item.id, "internalNote", event.target.value)}
                        rows={3} maxLength={5000}
                        placeholder={it ? "Annotazioni per il team." : "Notes for the staff team."} />
                    </label>
                    <div className="privacy-admin-editor-actions">
                      <Button onClick={() => saveDraft(item)} disabled={!hasDraftChanges || Boolean(busyId)}>
                        <Icon name="save" size={15} />{busyId === item.id ? (it ? "Salvataggio…" : "Saving…") : (it ? "Salva aggiornamenti" : "Save updates")}
                      </Button>
                      <Button variant="secondary" onClick={() => void updateRequest(item.id, { assignedToMe: false })} disabled={Boolean(busyId)}>
                        {it ? "Rilascia pratica" : "Release case"}
                      </Button>
                    </div>
                  </div>
                ) : !unassigned && (
                  <Alert tone="info">
                    {it
                      ? "La pratica è assegnata a un altro operatore. Per evitare modifiche concorrenti non puoi cambiarne stato o note."
                      : "This case belongs to another staff member. Status and notes are locked to avoid concurrent edits."}
                  </Alert>
                )}

                {item.events.length > 0 && (
                  <details className="privacy-admin-history">
                    <summary>{it ? "Cronologia completa" : "Full history"} · {item.events.length}</summary>
                    <ol>
                      {item.events.map((event) => (
                        <li key={event.id}>
                          <div>
                            <strong>{event.eventType === "created"
                              ? (it ? "Richiesta ricevuta" : "Request received")
                              : event.eventType === "status_changed"
                                ? (it ? "Stato modificato" : "Status changed")
                                : event.eventType === "assigned"
                                  ? (it ? "Pratica presa in carico" : "Case assigned")
                                  : event.eventType === "unassigned"
                                    ? (it ? "Pratica rilasciata" : "Case released")
                                    : event.eventType === "public_response"
                                      ? (it ? "Messaggio al richiedente" : "Requester-facing message")
                                      : (it ? "Nota interna" : "Internal note")}</strong>
                            <span>{formatDate(event.createdAt)} · {event.actor?.displayName ?? (it ? "Account non disponibile" : "Account unavailable")}</span>
                          </div>
                          {event.eventType === "status_changed" && <p>{statusLabel(event.previousStatus ?? "")} → {statusLabel(event.newStatus ?? "")}</p>}
                          {event.publicMessage && <p className="privacy-admin-history-public">{event.publicMessage}</p>}
                          {event.internalNote && <p className="privacy-admin-history-private">{event.internalNote}</p>}
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </Panel>
            );
          })}
        </div>
      )}

      <div className="privacy-admin-back">
        <Button variant="secondary" onClick={() => navigate("/settings/privacy")}>
          <Icon name="arrow-left" size={15} />{it ? "Torna al Centro privacy" : "Back to Privacy centre"}
        </Button>
      </div>
    </div>
  );
}
