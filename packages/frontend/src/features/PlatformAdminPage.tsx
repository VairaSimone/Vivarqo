import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api, ApiError } from "../lib/api";
import type { Locale } from "../lib/domain";
import { translate } from "../lib/i18n";
import {
  Alert, Badge, Button, ConfirmDialog, Input, LoadingState, MetricItem, MetricStrip,
  Panel, PanelHeader, Select, Textarea,
} from "../components/ui";
import "./PlatformAdminPage.css";
import { PlatformBroadcastPanel } from "./PlatformBroadcastPanel";
import "./PlatformBroadcastPanel.css";

type SupportCounts = {
  animals: number;
  documents: number;
  tasks: number;
  feedingSessions: number;
  reproductionCycles: number;
  inventoryItems: number;
  financeEntries: number;
  notifications?: number;
};

type SupportSubscription = {
  status: string;
  currentPeriodEnd: string | null;
  stripePriceId?: string | null;
  currentPeriodStart?: string | null;
  cancelAtPeriodEnd?: boolean;
} | null;

type SupportUser = {
  id: string;
  email: string;
  displayName: string;
  locale: string;
  timezone: string;
  emailVerifiedAt: string | null;
  termsAcceptedAt?: string | null;
  termsVersion?: string | null;
  accountStatus: string;
  isPlatformAdmin: boolean;
  createdAt: string;
  updatedAt?: string;
  subscription: SupportSubscription;
  _count: SupportCounts;
};

type SupportAnimal = {
  id: string;
  name: string;
  identifier: string | null;
  species: string;
  category: string;
  domainProfile: unknown;
  morph: string | null;
  sex: string;
  birthDate: string | null;
  birthDateEstimated: boolean;
  acquiredDate: string | null;
  collectionEntryDate: string | null;
  originScope: string | null;
  originType: string | null;
  originPlace: string | null;
  previousOwner: string | null;
  originDescription: string | null;
  previousBreeder: string | null;
  locationLabel: string | null;
  feedingIntervalDays: number | null;
  status: string;
  notes: string | null;
  geneticsNotes: string | null;
  motherDescription: string | null;
  fatherDescription: string | null;
  hasPhoto: boolean;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  _count: {
    measurements: number;
    feedingEntries: number;
    weightMeasurements: number;
    shedRecords: number;
    notesHistory: number;
    healthRecords: number;
    documents: number;
    tasks: number;
    reproductiveEvents: number;
    geneticTraits: number;
  };
};

type SupportDetail = {
  user: SupportUser;
  animals: SupportAnimal[];
  animalsPagination: { page: number; pageSize: number; total: number; totalPages: number };
  recent: {
    feedings: Array<{ id: string; animalId: string; outcome: string; foodType: string | null; foodSize: string | null; foodWeightG: string | null; preyState: string; notes: string | null; createdAt: string; animal: { name: string } }>;
    weights: Array<{ id: string; animalId: string; measuredAt: string; weightG: string; notes: string | null; animal: { name: string } }>;
    healthRecords: Array<{ id: string; animalId: string; recordType: string; status: string; occurredAt: string; title: string; symptoms: string | null; diagnosis: string | null; suspectedCondition: string | null; veterinarian: string | null; clinic: string | null; medication: string | null; dosage: string | null; frequency: string | null; treatmentStartAt: string | null; treatmentEndAt: string | null; nextDueAt: string | null; notes: string | null; animal: { name: string } }>;
    tasks: Array<{ id: string; animalId: string | null; title: string; description: string | null; category: string; dueAt: string; status: string; completedAt: string | null; createdAt: string; animal: { name: string } | null }>;
    documents: Array<{ id: string; animalId: string | null; cycleId: string | null; originalFilename: string; mimeType: string; sizeBytes: string; category: string; note: string | null; expiresAt: string | null; createdAt: string; deletedAt: string | null; animal: { name: string } | null }>;
    financeEntries: Array<{ id: string; animalId: string | null; entryType: string; occurredOn: string; amountCents: string; currency: string; category: string; description: string; createdAt: string; animal: { name: string } | null }>;
    inventoryItems: Array<{ id: string; name: string; category: string; unit: string; quantityOnHand: string; minimumQuantity: string | null; isActive: boolean; notes: string | null; createdAt: string; updatedAt: string }>;
    qrPurchases: Array<{ id: string; templateId: string; status: string; amountTotal: number | null; currency: string | null; paidAt: string | null; unlockedAt: string | null; createdAt: string }>;
  };
};

type UserListResponse = {
  actorUserId: string;
  users: SupportUser[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
};

type SupportAnimalDossier = {
  animal: Record<string, unknown>;
  records: Record<string, unknown>;
  limits: { recordsPerSection: number };
};

type PendingAction = {
  kind: "grant-admin" | "revoke-admin" | "block" | "unblock";
  user: SupportUser;
};

const dateText = (value: string | null | undefined, locale: Locale) => value
  ? new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value))
  : "—";

const numberText = (value: number, locale: Locale) =>
  new Intl.NumberFormat(locale === "it" ? "it-IT" : "en-GB").format(value);

const moneyText = (cents: string, currency: string, locale: Locale) => {
  const value = Number(cents) / 100;
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat(locale === "it" ? "it-IT" : "en-GB", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(value);
};

function subscriptionLabel(subscription: SupportSubscription, isAdmin: boolean, locale: Locale): string {
  if (isAdmin) return locale === "it" ? "Esente · admin" : "Exempt · admin";
  if (!subscription) return locale === "it" ? "Nessun abbonamento" : "No subscription";
  return subscription.status;
}

function InfoLine({ label, value }: { label: string; value: ReactNode }) {
  return <div className="platform-admin-info-line"><span>{label}</span><strong>{value}</strong></div>;
}

function RecentSection({ title, children, empty }: { title: string; children: ReactNode; empty: boolean }) {
  return <Panel className="platform-admin-recent-card">
    <PanelHeader title={title} />
    {empty ? <p className="platform-admin-muted">—</p> : <div className="platform-admin-recent-list">{children}</div>}
  </Panel>;
}

function supportFieldLabel(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/^./, (value) => value.toUpperCase());
}

function supportValue(value: unknown, locale: Locale): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? (locale === "it" ? "Sì" : "Yes") : (locale === "it" ? "No" : "No");
  if (typeof value === "string" || typeof value === "number") return String(value);
  try {
    const serialized = JSON.stringify(value);
    return serialized.length > 360 ? serialized.slice(0, 357) + "…" : serialized;
  } catch {
    return String(value);
  }
}

function AnimalRecordSection({ title, items, locale, limit }: {
  title: string;
  items: Record<string, unknown>[];
  locale: Locale;
  limit: number;
}) {
  if (items.length === 0) return null;
  return <section className="platform-admin-dossier-section">
    <h4>{title} <span>{items.length === limit ? (locale === "it" ? "· ultimi 100" : "· latest 100") : "· " + items.length}</span></h4>
    <div className="platform-admin-dossier-records">
      {items.map((record, index) => {
        const primary = record.title ?? record.name ?? record.traitName ?? record.identifierType ?? record.eventType ?? record.measurementType ?? record.kind;
        const entries = Object.entries(record).filter(([key, value]) =>
          !["id", "animalId", "userId", "cycleId", "createdAt", "updatedAt"].includes(key) &&
          value !== null && value !== undefined && value !== ""
        );
        return <article className="platform-admin-dossier-record" key={String(record.id ?? index)}>
          <strong>{primary === undefined ? (locale === "it" ? "Registrazione" : "Record") : supportValue(primary, locale)}</strong>
          <dl>
            {entries.map(([key, value]) => <div key={key}>
              <dt>{supportFieldLabel(key)}</dt>
              <dd>{supportValue(value, locale)}</dd>
            </div>)}
          </dl>
        </article>;
      })}
    </div>
  </section>;
}

export function PlatformAdminPage({ locale }: { locale: Locale }) {
  const t = (key: string) => translate(locale, key);
  const english = locale === "en";
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "blocked">("all");
  const [page, setPage] = useState(1);
  const [list, setList] = useState<UserListResponse | null>(null);
  const [listBusy, setListBusy] = useState(true);
  const [listError, setListError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SupportDetail | null>(null);
  const [animalPage, setAnimalPage] = useState(1);
  const [selectedAnimalId, setSelectedAnimalId] = useState<string | null>(null);
  const [animalDossier, setAnimalDossier] = useState<SupportAnimalDossier | null>(null);
  const [animalDossierBusy, setAnimalDossierBusy] = useState(false);
  const [animalDossierError, setAnimalDossierError] = useState("");
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [reloadList, setReloadList] = useState(0);
  const [reloadDetail, setReloadDetail] = useState(0);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [reason, setReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setListBusy(true);
    setListError("");
    const params = new URLSearchParams({
      page: String(page),
      pageSize: "25",
      status,
      ...(query ? { q: query } : {}),
    });
    api.get<UserListResponse>("/admin/users?" + params.toString(), { signal: controller.signal })
      .then((response) => {
        if (controller.signal.aborted) return;
        setList(response);
        setSelectedId((current) => {
          const next = current && response.users.some((user) => user.id === current)
            ? current
            : response.users[0]?.id ?? null;
          if (next !== current) setAnimalPage(1);
          return next;
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setListError(error instanceof ApiError ? error.message : (english ? "Could not load platform accounts." : "Impossibile caricare gli account della piattaforma."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setListBusy(false);
      });
    return () => controller.abort();
  }, [page, query, status, reloadList, english]);

  useEffect(() => {
    setAnimalPage(1);
    setSelectedAnimalId(null);
    setAnimalDossier(null);
    setAnimalDossierError("");
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    const controller = new AbortController();
    setDetailBusy(true);
    setDetailError("");
    api.get<SupportDetail>("/admin/users/" + encodeURIComponent(selectedId) + "?animalsPage=" + animalPage + "&animalsPageSize=50", { signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted) setDetail(response);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setDetail(null);
        setDetailError(error instanceof ApiError ? error.message : (english ? "Could not load the account support detail." : "Impossibile caricare il dettaglio di supporto."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailBusy(false);
      });
    return () => controller.abort();
  }, [selectedId, reloadDetail, animalPage, english]);

  useEffect(() => {
    if (!selectedId || !selectedAnimalId) {
      setAnimalDossier(null);
      return;
    }
    const controller = new AbortController();
    setAnimalDossierBusy(true);
    setAnimalDossierError("");
    api.get<SupportAnimalDossier>(
      "/admin/users/" + encodeURIComponent(selectedId) + "/animals/" + encodeURIComponent(selectedAnimalId),
      { signal: controller.signal },
    )
      .then((response) => {
        if (!controller.signal.aborted) setAnimalDossier(response);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setAnimalDossier(null);
        setAnimalDossierError(error instanceof ApiError
          ? error.message
          : (english ? "Could not load the animal dossier." : "Impossibile caricare il dossier dell'animale."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setAnimalDossierBusy(false);
      });
    return () => controller.abort();
  }, [selectedId, selectedAnimalId, english]);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setQuery(queryInput.trim());
  }

  function openAction(kind: PendingAction["kind"], user: SupportUser) {
    setPendingAction({ kind, user });
    setActionError("");
    setMessage("");
  }

  async function confirmAction() {
    if (!pendingAction || actionBusy) return;
    setActionBusy(true);
    setActionError("");
    try {
      if (pendingAction.kind === "grant-admin" || pendingAction.kind === "revoke-admin") {
        await api.patch("/admin/users/" + encodeURIComponent(pendingAction.user.id) + "/role", {
          isPlatformAdmin: pendingAction.kind === "grant-admin",
        });
        setMessage(pendingAction.kind === "grant-admin"
          ? (english ? "Platform administrator role granted." : "Ruolo di amministratore piattaforma assegnato.")
          : (english ? "Platform administrator role revoked." : "Ruolo di amministratore piattaforma revocato."));
      } else {
        const accountStatus = pendingAction.kind === "block" ? "blocked" : "active";
        await api.patch("/admin/users/" + encodeURIComponent(pendingAction.user.id) + "/status", {
          accountStatus,
          ...(reason.trim() ? { reason: reason.trim() } : {}),
        });
        setMessage(pendingAction.kind === "block"
          ? (english ? "Account blocked and all active sessions revoked." : "Account bloccato e tutte le sessioni attive revocate.")
          : (english ? "Account unblocked." : "Account sbloccato."));
      }
      setPendingAction(null);
      setReason("");
      setReloadList((value) => value + 1);
      setReloadDetail((value) => value + 1);
    } catch (error) {
      setActionError(error instanceof ApiError ? error.message : (english ? "The operation could not be completed." : "Non è stato possibile completare l'operazione."));
    } finally {
      setActionBusy(false);
    }
  }

  const actionCopy = (action: PendingAction | null) => {
    if (!action) return { title: "", description: "", confirm: "" };
    switch (action.kind) {
      case "grant-admin":
        return {
          title: english ? "Grant platform administrator" : "Nomina amministratore piattaforma",
          description: english
            ? "This verified account will gain access to all platform users and support data, unlimited entitlements and every QR layout. The change is audited."
            : "Questo account verificato potrà accedere agli utenti e ai dati di supporto della piattaforma, avrà limiti illimitati e tutti i modelli QR sbloccati. L'operazione viene registrata.",
          confirm: english ? "Grant role" : "Assegna ruolo",
        };
      case "revoke-admin":
        return {
          title: english ? "Revoke platform administrator" : "Revoca amministratore piattaforma",
          description: english
            ? "This account will return to normal subscription and quota rules. Another active platform administrator must remain."
            : "L'account tornerà alle normali regole di abbonamento e alle quote. Deve rimanere almeno un altro amministratore attivo.",
          confirm: english ? "Revoke role" : "Revoca ruolo",
        };
      case "block":
        return {
          title: english ? "Block account" : "Blocca account",
          description: english
            ? "The user will not be able to sign in. All active sessions will be revoked. A blocked platform administrator must be demoted first."
            : "L'utente non potrà più accedere. Tutte le sessioni attive verranno revocate. Un amministratore piattaforma deve prima essere retrocesso.",
          confirm: english ? "Block account" : "Blocca account",
        };
      case "unblock":
        return {
          title: english ? "Unblock account" : "Sblocca account",
          description: english
            ? "The user will be able to sign in again. Existing sessions are not restored."
            : "L'utente potrà nuovamente accedere. Le vecchie sessioni non verranno ripristinate.",
          confirm: english ? "Unblock account" : "Sblocca account",
        };
    }
  };

  const copy = actionCopy(pendingAction);
  const actorUserId = list?.actorUserId ?? "";
  const user = detail?.user;
  const recent = detail?.recent;
  const italian = !english;

  return <div className="page-stack platform-admin-page">
    <header className="page-heading">
      <div>
        <span className="eyebrow">{english ? "PLATFORM SUPPORT" : "SUPPORTO PIATTAFORMA"}</span>
        <h1>{english ? "Platform administration" : "Amministrazione piattaforma"}</h1>
        <p>{english
          ? "Review accounts and animal records to troubleshoot support requests. Every account detail view is logged."
          : "Consulta account e registri degli animali per gestire le richieste di assistenza. Ogni apertura del dettaglio viene registrata."}</p>
      </div>
      <Badge tone="warning">{english ? "Privileged access" : "Accesso privilegiato"}</Badge>
    </header>

    <Alert tone="info">
      {english
        ? "Support access is read-only for customer data. You can only change platform role or account status from this console. Passwords, session tokens and raw document files are never displayed."
        : "L'accesso ai dati dei clienti è in sola lettura. Da questa console puoi modificare soltanto il ruolo piattaforma e lo stato dell'account. Password, token di sessione e file originali non vengono mostrati."}
    </Alert>

    <PlatformBroadcastPanel locale={locale} />

    {message && <Alert tone="success">{message}</Alert>}
    {actionError && <Alert tone="danger">{actionError}</Alert>}

    <Panel className="platform-admin-users-panel">
      <PanelHeader
        title={english ? "Accounts" : "Account"}
        description={list ? (english
          ? `${numberText(list.pagination.total, locale)} accounts`
          : `${numberText(list.pagination.total, locale)} account`) : undefined}
        action={<Button size="sm" variant="secondary" onClick={() => setReloadList((value) => value + 1)}>{english ? "Refresh" : "Aggiorna"}</Button>}
      />
      <form className="platform-admin-filters" onSubmit={submitSearch}>
        <label>
          <span>{english ? "Search by name or email" : "Cerca per nome o email"}</span>
          <Input value={queryInput} onChange={(event) => setQueryInput(event.target.value)} placeholder={english ? "Name or email" : "Nome o email"} />
        </label>
        <label>
          <span>{english ? "Account status" : "Stato account"}</span>
          <Select value={status} onChange={(event) => { setStatus(event.target.value as typeof status); setPage(1); }}>
            <option value="all">{english ? "All" : "Tutti"}</option>
            <option value="active">{english ? "Active" : "Attivi"}</option>
            <option value="blocked">{english ? "Blocked" : "Bloccati"}</option>
          </Select>
        </label>
        <Button type="submit">{english ? "Search" : "Cerca"}</Button>
      </form>
      {listError && <Alert tone="danger">{listError}</Alert>}
      {listBusy && !list && <LoadingState />}
      {!listBusy && list && list.users.length === 0 && <p className="platform-admin-muted">{english ? "No accounts match the filters." : "Nessun account corrisponde ai filtri."}</p>}
      {list && list.users.length > 0 && (
        <div className="platform-admin-user-list">
          {list.users.map((account) => (
            <button
              type="button"
              key={account.id}
              className={"platform-admin-user-row" + (selectedId === account.id ? " is-selected" : "")}
              onClick={() => { setSelectedId(account.id); setAnimalPage(1); }}
            >
              <span className="platform-admin-user-main">
                <strong>{account.displayName}</strong>
                <small>{account.email}</small>
              </span>
              <span className="platform-admin-user-meta">
                {account.isPlatformAdmin && <Badge tone="warning">{english ? "Platform admin" : "Admin piattaforma"}</Badge>}
                <Badge tone={account.accountStatus === "blocked" ? "danger" : "success"}>{account.accountStatus}</Badge>
                <small>{numberText(account._count.animals, locale)} {english ? "animals" : "animali"}</small>
              </span>
            </button>
          ))}
        </div>
      )}
      {list && list.pagination.totalPages > 1 && (
        <div className="platform-admin-pagination">
          <span>{english ? `Page ${list.pagination.page} of ${list.pagination.totalPages}` : `Pagina ${list.pagination.page} di ${list.pagination.totalPages}`}</span>
          <div>
            <Button size="sm" variant="secondary" disabled={page <= 1 || listBusy} onClick={() => setPage((value) => Math.max(1, value - 1))}>{english ? "Previous" : "Precedente"}</Button>
            <Button size="sm" variant="secondary" disabled={page >= list.pagination.totalPages || listBusy} onClick={() => setPage((value) => value + 1)}>{english ? "Next" : "Successiva"}</Button>
          </div>
        </div>
      )}
    </Panel>

    <section className="platform-admin-detail-area" aria-live="polite">
      {detailBusy && <Panel><LoadingState /></Panel>}
      {detailError && <Alert tone="danger">{detailError}</Alert>}
      {!detailBusy && !detail && !detailError && <Panel><p className="platform-admin-muted">{english ? "Select an account to inspect its support detail." : "Seleziona un account per consultarne il dettaglio di supporto."}</p></Panel>}
      {user && recent && <>
        <Panel className="platform-admin-account-panel">
          <PanelHeader
            title={user.displayName}
            description={user.email}
            action={<div className="platform-admin-status-badges">
              {user.isPlatformAdmin && <Badge tone="warning">{english ? "Platform admin" : "Admin piattaforma"}</Badge>}
              <Badge tone={user.accountStatus === "blocked" ? "danger" : "success"}>{user.accountStatus}</Badge>
            </div>}
          />
          <MetricStrip label={english ? "Account summary" : "Riepilogo account"}>
            <MetricItem label={english ? "Animals" : "Animali"} value={numberText(user._count.animals, locale)} />
            <MetricItem label={english ? "Documents" : "Documenti"} value={numberText(user._count.documents, locale)} />
            <MetricItem label={english ? "Tasks" : "Attività"} value={numberText(user._count.tasks, locale)} />
            <MetricItem label={english ? "Finance entries" : "Movimenti contabili"} value={numberText(user._count.financeEntries, locale)} />
          </MetricStrip>
          <div className="platform-admin-account-info">
            <InfoLine label={english ? "Email verified" : "Email verificata"} value={user.emailVerifiedAt ? dateText(user.emailVerifiedAt, locale) : (english ? "No" : "No")} />
            <InfoLine label={english ? "Registered" : "Registrato"} value={dateText(user.createdAt, locale)} />
            <InfoLine label={english ? "Locale / timezone" : "Lingua / fuso"} value={user.locale + " · " + user.timezone} />
            <InfoLine label={english ? "Subscription" : "Abbonamento"} value={subscriptionLabel(user.subscription, user.isPlatformAdmin, locale)} />
            <InfoLine label={english ? "Accepted terms" : "Termini accettati"} value={user.termsAcceptedAt ? dateText(user.termsAcceptedAt, locale) : "—"} />
            {user.subscription?.currentPeriodEnd && <InfoLine label={english ? "Subscription period end" : "Fine periodo abbonamento"} value={dateText(user.subscription.currentPeriodEnd, locale)} />}
          </div>
          {actorUserId === user.id && <Alert tone="info">{english ? "You cannot change your own platform role or block your own account." : "Non puoi modificare il tuo ruolo piattaforma né bloccare il tuo account."}</Alert>}
          <div className="platform-admin-actions">
            {user.isPlatformAdmin
              ? <Button variant="secondary" disabled={actionBusy || actorUserId === user.id} onClick={() => openAction("revoke-admin", user)}>{english ? "Revoke admin role" : "Revoca ruolo admin"}</Button>
              : <Button disabled={actionBusy || actorUserId === user.id || user.accountStatus !== "active" || !user.emailVerifiedAt} onClick={() => openAction("grant-admin", user)}>{english ? "Grant admin role" : "Nomina admin"}</Button>}
            {!user.isPlatformAdmin && (user.accountStatus === "blocked"
              ? <Button variant="secondary" disabled={actionBusy} onClick={() => openAction("unblock", user)}>{english ? "Unblock account" : "Sblocca account"}</Button>
              : <Button variant="danger" disabled={actionBusy || actorUserId === user.id} onClick={() => openAction("block", user)}>{english ? "Block account" : "Blocca account"}</Button>)}
          </div>
          {user.accountStatus === "active" && !user.emailVerifiedAt && !user.isPlatformAdmin && (
            <p className="platform-admin-muted">{english ? "Email verification is required before granting admin access." : "Per assegnare il ruolo admin è necessario verificare l'email."}</p>
          )}
          {!user.isPlatformAdmin && <label className="platform-admin-reason">
            <span>{english ? "Reason for the account-status audit log (optional)" : "Motivo per il registro del blocco/sblocco (facoltativo)"}</span>
            <Textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} rows={2} placeholder={english ? "Support or moderation note" : "Nota di assistenza o moderazione"} />
          </label>}
        </Panel>

        <Panel>
          <PanelHeader
            title={english ? "Animal profiles" : "Schede animali"}
            description={english
              ? `${numberText(detail.animalsPagination.total, locale)} profiles · page ${detail.animalsPagination.page} of ${Math.max(1, detail.animalsPagination.totalPages)}`
              : `${numberText(detail.animalsPagination.total, locale)} schede · pagina ${detail.animalsPagination.page} di ${Math.max(1, detail.animalsPagination.totalPages)}`}
          />
          {detail?.animals.length === 0
            ? <p className="platform-admin-muted">{english ? "No animal profiles." : "Nessuna scheda animale."}</p>
            : <div className="platform-admin-table-wrap"><table className="platform-admin-table">
                <thead><tr>
                  <th>{english ? "Animal" : "Animale"}</th><th>{english ? "Species / morph" : "Specie / morph"}</th>
                  <th>{english ? "Status" : "Stato"}</th><th>{english ? "Records" : "Registri"}</th><th>{english ? "Support" : "Supporto"}</th>
                </tr></thead>
                <tbody>{detail!.animals.map((animal) => (
                  <tr key={animal.id}>
                    <td><strong>{animal.name}</strong><small>{animal.identifier || animal.category} {animal.hasPhoto ? "· 📷" : ""}</small></td>
                    <td>{animal.species}{animal.morph ? " · " + animal.morph : ""}<small>{animal.sex}{animal.birthDate ? " · " + dateText(animal.birthDate, locale) : ""}</small></td>
                    <td><Badge tone={animal.status === "active" ? "success" : "neutral"}>{animal.status}</Badge></td>
                    <td>
                      <small>{animal._count.feedingEntries} {english ? "feedings" : "pasti"} · {animal._count.weightMeasurements} {english ? "weights" : "pesi"} · {animal._count.healthRecords} {english ? "health" : "sanitari"}</small>
                      <small>{animal._count.documents} {english ? "documents" : "documenti"} · {animal._count.tasks} {english ? "tasks" : "attività"}</small>
                    </td>
                    <td><Button size="sm" variant="secondary" onClick={() => setSelectedAnimalId((current) => current === animal.id ? null : animal.id)}>
                      {selectedAnimalId === animal.id
                        ? (english ? "Close dossier" : "Chiudi dossier")
                        : (english ? "Open dossier" : "Apri dossier")}
                    </Button></td>
                  </tr>
                ))}</tbody>
              </table></div>}
          {detail.animalsPagination.totalPages > 1 && <div className="platform-admin-pagination">
            <span>{english
              ? `Showing ${numberText(detail.animals.length, locale)} of ${numberText(detail.animalsPagination.total, locale)} animals`
              : `Visualizzati ${numberText(detail.animals.length, locale)} di ${numberText(detail.animalsPagination.total, locale)} animali`}</span>
            <div>
              <Button size="sm" variant="secondary" disabled={animalPage <= 1 || detailBusy} onClick={() => setAnimalPage((value) => Math.max(1, value - 1))}>{english ? "Previous animals" : "Animali precedenti"}</Button>
              <Button size="sm" variant="secondary" disabled={animalPage >= detail.animalsPagination.totalPages || detailBusy} onClick={() => setAnimalPage((value) => value + 1)}>{english ? "Next animals" : "Altri animali"}</Button>
            </div>
          </div>}
        </Panel>

        {animalDossierBusy && <Panel><LoadingState /></Panel>}
        {animalDossierError && <Alert tone="danger">{animalDossierError}</Alert>}
        {animalDossier && selectedAnimalId && <Panel className="platform-admin-dossier-panel">
          <PanelHeader
            title={supportValue(animalDossier.animal.name, locale)}
            description={supportValue(animalDossier.animal.species, locale) + (animalDossier.animal.morph ? " · " + supportValue(animalDossier.animal.morph, locale) : "")}
            action={<Button size="sm" variant="secondary" onClick={() => setSelectedAnimalId(null)}>{english ? "Close dossier" : "Chiudi dossier"}</Button>}
          />
          <div className="platform-admin-dossier-summary">
            {["identifier", "sex", "status", "birthDate", "locationLabel", "originPlace", "previousBreeder"].map((key) => (
              animalDossier.animal[key] !== null && animalDossier.animal[key] !== undefined && animalDossier.animal[key] !== "" &&
              <InfoLine key={key} label={supportFieldLabel(key)} value={supportValue(animalDossier.animal[key], locale)} />
            ))}
            {typeof animalDossier.animal.notes === "string" && animalDossier.animal.notes && <p>{animalDossier.animal.notes}</p>}
            {typeof animalDossier.animal.geneticsNotes === "string" && animalDossier.animal.geneticsNotes && <p>{animalDossier.animal.geneticsNotes}</p>}
          </div>
          <div className="platform-admin-dossier-grid">
            {([
              ["identifiers", english ? "Identifiers" : "Identificativi"],
              ["measurements", english ? "Measurements" : "Misurazioni"],
              ["feedings", english ? "Feeding history" : "Storico alimentazioni"],
              ["weights", english ? "Weight history" : "Storico pesi"],
              ["sheds", english ? "Shedding history" : "Mute"],
              ["notes", english ? "Animal notes" : "Note animale"],
              ["healthRecords", english ? "Health records" : "Registri sanitari"],
              ["tasks", english ? "Tasks" : "Attività"],
              ["documents", english ? "Documents" : "Documenti"],
              ["financeEntries", english ? "Finance entries" : "Movimenti economici"],
              ["reproductiveEvents", english ? "Reproductive events" : "Eventi riproduttivi"],
              ["reproductionCycles", english ? "Reproduction cycles" : "Cicli riproduttivi"],
              ["geneticTraits", english ? "Genetic traits" : "Caratteri genetici"],
              ["geneticHistory", english ? "Genetic history" : "Storico genetico"],
              ["customFields", english ? "Custom fields" : "Campi personalizzati"],
              ["locationMoves", english ? "Location history" : "Storico spostamenti"],
              ["transfers", english ? "Transfers" : "Cessioni e trasferimenti"],
              ["companionCare", english ? "Care records" : "Registri di cura"],
              ["companionLogs", english ? "Care log" : "Diario di cura"],
              ["birdProfile", english ? "Bird profile" : "Profilo volatile"],
              ["hatchlingCare", english ? "Hatchling care" : "Cura neonato"],
            ] as const).map(([key, title]) => {
              const value = animalDossier.records[key];
              const items = Array.isArray(value)
                ? value as Record<string, unknown>[]
                : value && typeof value === "object" ? [value as Record<string, unknown>] : [];
              return <AnimalRecordSection key={key} title={title} items={items} locale={locale} limit={animalDossier.limits.recordsPerSection} />;
            })}
          </div>
          <p className="platform-admin-muted">{english
            ? "Only the latest 100 records per section are shown. Document metadata is visible; private files and storage keys are not."
            : "Sono mostrati al massimo gli ultimi 100 record per sezione. I metadati dei documenti sono visibili; file privati e chiavi di storage non vengono esposti."}</p>
        </Panel>}

        <div className="platform-admin-recent-grid">
          <RecentSection title={english ? "Recent feedings" : "Alimentazioni recenti"} empty={recent.feedings.length === 0}>
            {recent.feedings.slice(0, 10).map((entry) => <div className="platform-admin-record" key={entry.id}>
              <strong>{entry.animal.name} · {entry.outcome}</strong>
              <small>{entry.foodType || "—"}{entry.foodSize ? " · " + entry.foodSize : ""} · {dateText(entry.createdAt, locale)}</small>
              {entry.notes && <small>{entry.notes}</small>}
            </div>)}
          </RecentSection>
          <RecentSection title={english ? "Recent weights" : "Pesate recenti"} empty={recent.weights.length === 0}>
            {recent.weights.slice(0, 10).map((entry) => <div className="platform-admin-record" key={entry.id}>
              <strong>{entry.animal.name} · {entry.weightG} g</strong>
              <small>{dateText(entry.measuredAt, locale)}{entry.notes ? " · " + entry.notes : ""}</small>
            </div>)}
          </RecentSection>
          <RecentSection title={english ? "Health records" : "Schede sanitarie"} empty={recent.healthRecords.length === 0}>
            {recent.healthRecords.slice(0, 10).map((entry) => <div className="platform-admin-record" key={entry.id}>
              <strong>{entry.animal.name} · {entry.title}</strong>
              <small>{entry.recordType} · {entry.status} · {dateText(entry.occurredAt, locale)}</small>
              {entry.diagnosis && <small>{english ? "Diagnosis: " : "Diagnosi: "}{entry.diagnosis}</small>}
              {entry.medication && <small>{english ? "Medication: " : "Farmaco: "}{entry.medication}{entry.dosage ? " · " + entry.dosage : ""}</small>}
            </div>)}
          </RecentSection>
          <RecentSection title={english ? "Tasks" : "Attività"} empty={recent.tasks.length === 0}>
            {recent.tasks.slice(0, 10).map((entry) => <div className="platform-admin-record" key={entry.id}>
              <strong>{entry.title}</strong>
              <small>{entry.animal?.name ? entry.animal.name + " · " : ""}{entry.status} · {dateText(entry.dueAt, locale)}</small>
              {entry.description && <small>{entry.description}</small>}
            </div>)}
          </RecentSection>
          <RecentSection title={english ? "Documents" : "Documenti"} empty={recent.documents.length === 0}>
            {recent.documents.slice(0, 10).map((entry) => <div className="platform-admin-record" key={entry.id}>
              <strong>{entry.originalFilename}</strong>
              <small>{entry.category} · {(Number(entry.sizeBytes) / 1024 / 1024).toFixed(2)} MiB · {dateText(entry.createdAt, locale)}</small>
              {entry.animal?.name && <small>{english ? "Animal: " : "Animale: "}{entry.animal.name}</small>}
              {entry.deletedAt && <Badge tone="neutral">{english ? "Deleted" : "Eliminato"}</Badge>}
              {entry.note && <small>{entry.note}</small>}
            </div>)}
          </RecentSection>
          <RecentSection title={english ? "Finance" : "Finanze"} empty={recent.financeEntries.length === 0}>
            {recent.financeEntries.slice(0, 10).map((entry) => <div className="platform-admin-record" key={entry.id}>
              <strong>{entry.description} · {moneyText(entry.amountCents, entry.currency, locale)}</strong>
              <small>{entry.entryType} · {entry.category} · {dateText(entry.occurredOn, locale)}</small>
              {entry.animal?.name && <small>{entry.animal.name}</small>}
            </div>)}
          </RecentSection>
          <RecentSection title={english ? "Inventory" : "Inventario"} empty={recent.inventoryItems.length === 0}>
            {recent.inventoryItems.slice(0, 10).map((entry) => <div className="platform-admin-record" key={entry.id}>
              <strong>{entry.name}</strong>
              <small>{entry.category} · {entry.quantityOnHand} {entry.unit}{entry.minimumQuantity ? " · min " + entry.minimumQuantity : ""}</small>
              {entry.notes && <small>{entry.notes}</small>}
            </div>)}
          </RecentSection>
          <RecentSection title={english ? "QR template purchases" : "Acquisti modelli QR"} empty={recent.qrPurchases.length === 0}>
            {recent.qrPurchases.slice(0, 10).map((entry) => <div className="platform-admin-record" key={entry.id}>
              <strong>{entry.templateId}</strong>
              <small>{entry.status}{entry.amountTotal != null ? " · " + moneyText(String(entry.amountTotal), entry.currency || "EUR", locale) : ""}</small>
              <small>{dateText(entry.createdAt, locale)}{entry.unlockedAt ? " · " + (english ? "unlocked" : "sbloccato") : ""}</small>
            </div>)}
          </RecentSection>
        </div>
      </>}
    </section>

    {pendingAction && <ConfirmDialog
      title={copy.title}
      description={<div className="platform-admin-confirm-copy">
        <p>{copy.description}</p>
        <strong>{pendingAction.user.displayName} · {pendingAction.user.email}</strong>
        {pendingAction.kind === "block" && reason.trim() && <p>{english ? "Audit reason: " : "Motivo registrato: "}{reason.trim()}</p>}
      </div>}
      confirmLabel={copy.confirm}
      cancelLabel={t("cancel")}
      busy={actionBusy}
      onClose={() => setPendingAction(null)}
      onConfirm={() => void confirmAction()}
    />}
  </div>;
}
