import { useEffect, useMemo, useState } from "react";
import { api, ApiError } from "../lib/api";
import type { Locale } from "../lib/domain";
import {
  Alert, Badge, Button, ConfirmDialog, Input, LoadingState, Panel, PanelHeader, Select, Textarea,
} from "../components/ui";

type BroadcastChannel = "email" | "push" | "both";
type BroadcastFilters = {
  locale: "all" | "it" | "en";
  subscription: "all" | "free" | "paid";
  hasAnimals: "all" | "yes" | "no";
  emailVerification: "all" | "verified" | "unverified";
  registeredAfter: string;
  registeredBefore: string;
  includePlatformAdmins: boolean;
};
type AudiencePreview = {
  matchedUsers: number;
  emailRecipients: number;
  pushRecipients: number;
  filterKey: string;
};
type BroadcastHistoryItem = {
  id: string;
  channel: BroadcastChannel;
  status: "queued" | "processing" | "completed" | "failed";
  titleIt: string;
  titleEn: string;
  matchedUsers: number;
  processedUsers: number;
  emailQueued: number;
  pushQueued: number;
  createdAt: string;
  completedAt: string | null;
  errorCode: string | null;
};
type BroadcastHistoryResponse = { broadcasts: BroadcastHistoryItem[] };
type BroadcastCreateResponse = {
  campaign: { id: string; status: string; matchedUsers: number };
  audience: { matchedUsers: number; emailRecipients: number; pushRecipients: number };
};

const initialFilters: BroadcastFilters = {
  locale: "all",
  subscription: "all",
  hasAnimals: "all",
  emailVerification: "all",
  registeredAfter: "",
  registeredBefore: "",
  includePlatformAdmins: false,
};

const dateText = (value: string, locale: Locale) => new Intl.DateTimeFormat(
  locale === "it" ? "it-IT" : "en-GB",
  { dateStyle: "medium", timeStyle: "short" },
).format(new Date(value));

function channelLabel(channel: BroadcastChannel, english: boolean): string {
  if (channel === "email") return "Email";
  if (channel === "push") return english ? "Push notification" : "Notifica push";
  return english ? "Email + push" : "Email + push";
}

function statusLabel(status: BroadcastHistoryItem["status"], english: boolean): string {
  const labels = {
    queued: english ? "Queued" : "In coda",
    processing: english ? "Sending" : "In elaborazione",
    completed: english ? "Completed" : "Completata",
    failed: english ? "Failed" : "Errore",
  };
  return labels[status];
}

function filtersForApi(filters: BroadcastFilters) {
  return {
    locale: filters.locale,
    subscription: filters.subscription,
    hasAnimals: filters.hasAnimals,
    emailVerification: filters.emailVerification,
    ...(filters.registeredAfter ? { registeredAfter: filters.registeredAfter } : {}),
    ...(filters.registeredBefore ? { registeredBefore: filters.registeredBefore } : {}),
    includePlatformAdmins: filters.includePlatformAdmins,
  };
}

export function PlatformBroadcastPanel({ locale }: { locale: Locale }) {
  const english = locale === "en";
  const [channel, setChannel] = useState<BroadcastChannel>("both");
  const [filters, setFilters] = useState<BroadcastFilters>(initialFilters);
  const [italian, setItalian] = useState({ title: "", body: "" });
  const [englishContent, setEnglishContent] = useState({ title: "", body: "" });
  const [preview, setPreview] = useState<AudiencePreview | null>(null);
  const [history, setHistory] = useState<BroadcastHistoryItem[]>([]);
  const [historyBusy, setHistoryBusy] = useState(true);
  const [historyReload, setHistoryReload] = useState(0);
  const [busy, setBusy] = useState<"preview" | "send" | null>(null);
  const [confirmSend, setConfirmSend] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");

  const filterKey = useMemo(() => JSON.stringify({ channel, filters }), [channel, filters]);
  const previewIsCurrent = preview?.filterKey === filterKey;
  const canSend = Boolean(
    previewIsCurrent &&
    preview && preview.matchedUsers > 0 &&
    italian.title.trim() && italian.body.trim() &&
    englishContent.title.trim() && englishContent.body.trim()
  );

  useEffect(() => {
    let active = true;
    setHistoryBusy(true);
    api.get<BroadcastHistoryResponse>("/admin/broadcasts")
      .then((response) => {
        if (active) setHistory(response.broadcasts);
      })
      .catch(() => {
        if (active) setHistory([]);
      })
      .finally(() => {
        if (active) setHistoryBusy(false);
      });
    return () => { active = false; };
  }, [historyReload]);

  function updateFilter<K extends keyof BroadcastFilters>(key: K, value: BroadcastFilters[K]) {
    setFilters((current) => ({ ...current, [key]: value }));
    setFeedback("");
    setError("");
  }

  async function calculatePreview() {
    setBusy("preview");
    setError("");
    setFeedback("");
    const key = filterKey;
    try {
      const result = await api.post<Omit<AudiencePreview, "filterKey">>("/admin/broadcasts/preview", {
        channel,
        filters: filtersForApi(filters),
      });
      setPreview({ ...result, filterKey: key });
    } catch (reason) {
      setPreview(null);
      setError(reason instanceof ApiError
        ? reason.message
        : (english ? "Could not calculate the recipient audience." : "Impossibile calcolare i destinatari."));
    } finally {
      setBusy(null);
    }
  }

  async function queueBroadcast() {
    if (!canSend || !preview) return;
    setBusy("send");
    setError("");
    setFeedback("");
    try {
      const result = await api.post<BroadcastCreateResponse>("/admin/broadcasts", {
        channel,
        filters: filtersForApi(filters),
        italian,
        english: englishContent,
      });
      setConfirmSend(false);
      setPreview(null);
      setFeedback(english
        ? "Campaign queued for " + result.audience.matchedUsers.toLocaleString("en-GB") + " users. Delivery will continue in the background."
        : "Campagna accodata per " + result.audience.matchedUsers.toLocaleString("it-IT") + " utenti. L'invio proseguirà in background.");
      setHistoryReload((value) => value + 1);
    } catch (reason) {
      setConfirmSend(false);
      setError(reason instanceof ApiError
        ? reason.message
        : (english ? "Could not queue the campaign." : "Impossibile accodare la campagna."));
    } finally {
      setBusy(null);
    }
  }

  return <>
    <Panel className="platform-broadcast-panel">
      <PanelHeader
        title={english ? "Send an announcement" : "Invia una comunicazione"}
        description={english
          ? "Compose an email, a push notification, or both. Preview the audience before queuing the campaign."
          : "Componi un'email, una notifica push o entrambe. Controlla i destinatari prima di accodare la campagna."}
      />
      {error && <Alert tone="danger">{error}</Alert>}
      {feedback && <Alert tone="success">{feedback}</Alert>}

      <div className="platform-broadcast-section">
        <h3>{english ? "Delivery channel" : "Canale di invio"}</h3>
        <label>
          <span>{english ? "Send through" : "Invia tramite"}</span>
          <Select value={channel} onChange={(event) => { setChannel(event.target.value as BroadcastChannel); setFeedback(""); }}>
            <option value="both">{english ? "Email and push" : "Email e push"}</option>
            <option value="email">Email</option>
            <option value="push">{english ? "Push notification" : "Notifica push"}</option>
          </Select>
        </label>
      </div>

      <div className="platform-broadcast-section">
        <h3>{english ? "Recipient filters" : "Filtri destinatari"}</h3>
        <p className="platform-broadcast-note">
          {english
            ? "Only active accounts are considered. Deleted and blocked accounts are always excluded; platform admins are excluded unless you explicitly include them."
            : "Vengono considerati solo gli account attivi. Gli account eliminati o bloccati sono sempre esclusi; gli admin sono esclusi salvo inclusione esplicita."}
        </p>
        <div className="platform-broadcast-filters">
          <label>
            <span>{english ? "Account language" : "Lingua account"}</span>
            <Select value={filters.locale} onChange={(event) => updateFilter("locale", event.target.value as BroadcastFilters["locale"])}>
              <option value="all">{english ? "All languages" : "Tutte le lingue"}</option>
              <option value="it">Italiano</option>
              <option value="en">English</option>
            </Select>
          </label>
          <label>
            <span>{english ? "Subscription" : "Abbonamento"}</span>
            <Select value={filters.subscription} onChange={(event) => updateFilter("subscription", event.target.value as BroadcastFilters["subscription"])}>
              <option value="all">{english ? "All plans" : "Tutti i piani"}</option>
              <option value="free">{english ? "Free / no active plan" : "Free / senza piano attivo"}</option>
              <option value="paid">{english ? "Premium / active subscription" : "Premium / abbonamento attivo"}</option>
            </Select>
          </label>
          <label>
            <span>{english ? "Animal profiles" : "Schede animali"}</span>
            <Select value={filters.hasAnimals} onChange={(event) => updateFilter("hasAnimals", event.target.value as BroadcastFilters["hasAnimals"])}>
              <option value="all">{english ? "With or without animals" : "Con o senza animali"}</option>
              <option value="yes">{english ? "At least one animal" : "Almeno un animale"}</option>
              <option value="no">{english ? "No animals" : "Nessun animale"}</option>
            </Select>
          </label>
          <label>
            <span>{english ? "Email verification" : "Verifica email"}</span>
            <Select value={filters.emailVerification} onChange={(event) => updateFilter("emailVerification", event.target.value as BroadcastFilters["emailVerification"])}>
              <option value="all">{english ? "All accounts" : "Tutti gli account"}</option>
              <option value="verified">{english ? "Verified" : "Verificata"}</option>
              <option value="unverified">{english ? "Not verified" : "Non verificata"}</option>
            </Select>
          </label>
          <label>
            <span>{english ? "Registered from" : "Registrati dal"}</span>
            <input className="control" type="date" value={filters.registeredAfter} onChange={(event) => updateFilter("registeredAfter", event.target.value)} />
          </label>
          <label>
            <span>{english ? "Registered until" : "Registrati fino al"}</span>
            <input className="control" type="date" value={filters.registeredBefore} onChange={(event) => updateFilter("registeredBefore", event.target.value)} />
          </label>
          <label className="platform-broadcast-checkbox">
            <input
              type="checkbox"
              checked={filters.includePlatformAdmins}
              onChange={(event) => updateFilter("includePlatformAdmins", event.target.checked)}
            />
            <span>{english ? "Include platform administrators" : "Includi gli amministratori piattaforma"}</span>
          </label>
        </div>
      </div>

      <div className="platform-broadcast-section">
        <h3>{english ? "Italian message" : "Messaggio in italiano"}</h3>
        <label>
          <span>{english ? "Italian subject / title" : "Oggetto / titolo italiano"}</span>
          <Input value={italian.title} maxLength={160} onChange={(event) => setItalian((current) => ({ ...current, title: event.target.value }))} placeholder={english ? "Message title" : "Titolo del messaggio"} />
        </label>
        <label>
          <span>{english ? "Italian message" : "Testo del messaggio in italiano"}</span>
          <Textarea rows={3} maxLength={900} value={italian.body} onChange={(event) => setItalian((current) => ({ ...current, body: event.target.value }))} placeholder={english ? "Write the Italian version…" : "Scrivi la versione italiana…"} />
        </label>
      </div>

      <div className="platform-broadcast-section">
        <h3>English message</h3>
        <label>
          <span>{english ? "English subject / title" : "Oggetto / titolo inglese"}</span>
          <Input value={englishContent.title} maxLength={160} onChange={(event) => setEnglishContent((current) => ({ ...current, title: event.target.value }))} placeholder="Message title" />
        </label>
        <label>
          <span>{english ? "English message" : "Testo del messaggio in inglese"}</span>
          <Textarea rows={3} maxLength={900} value={englishContent.body} onChange={(event) => setEnglishContent((current) => ({ ...current, body: event.target.value }))} placeholder="Write the English version…" />
        </label>
      </div>

      <div className="platform-broadcast-actions">
        <Button type="button" variant="secondary" disabled={busy !== null} onClick={() => void calculatePreview()}>
          {busy === "preview" ? (english ? "Calculating…" : "Calcolo…") : (english ? "Preview recipients" : "Calcola destinatari")}
        </Button>
        <Button type="button" disabled={!canSend || busy !== null} onClick={() => setConfirmSend(true)}>
          {english ? "Queue campaign" : "Accoda campagna"}
        </Button>
      </div>

      {previewIsCurrent && preview && (
        <div className="platform-broadcast-preview" role="status">
          <div><strong>{preview.matchedUsers.toLocaleString(english ? "en-GB" : "it-IT")}</strong><span>{english ? "eligible users" : "utenti raggiungibili"}</span></div>
          {channel !== "push" && <div><strong>{preview.emailRecipients.toLocaleString(english ? "en-GB" : "it-IT")}</strong><span>Email</span></div>}
          {channel !== "email" && <div><strong>{preview.pushRecipients.toLocaleString(english ? "en-GB" : "it-IT")}</strong><span>{english ? "Push-enabled users" : "Utenti con push attivo"}</span></div>}
          {preview.matchedUsers === 0 && <p>{english ? "No users match these filters and delivery preferences." : "Nessun utente corrisponde ai filtri e alle preferenze di invio."}</p>}
        </div>
      )}
      <p className="platform-broadcast-note">
        {english
          ? "Email is queued only for verified addresses with service emails enabled. Push is queued only for users with push enabled and at least one registered device. Delivery preferences are checked again by the workers."
          : "Le email vengono accodate solo per indirizzi verificati con email di servizio abilitate. Le push solo per utenti con notifiche push attive e almeno un dispositivo registrato. I worker ricontrollano le preferenze prima della consegna."}
      </p>
    </Panel>

    <Panel className="platform-broadcast-history">
      <PanelHeader
        title={english ? "Recent campaigns" : "Campagne recenti"}
        action={<Button size="sm" variant="secondary" onClick={() => setHistoryReload((value) => value + 1)}>{english ? "Refresh" : "Aggiorna"}</Button>}
      />
      {historyBusy ? <LoadingState /> : history.length === 0
        ? <p className="platform-broadcast-note">{english ? "No campaigns have been queued yet." : "Non è stata ancora accodata alcuna campagna."}</p>
        : <div className="platform-broadcast-history-list">
          {history.map((item) => (
            <article key={item.id} className="platform-broadcast-history-item">
              <div>
                <strong>{english ? item.titleEn : item.titleIt}</strong>
                <small>{channelLabel(item.channel, english)} · {dateText(item.createdAt, locale)}</small>
              </div>
              <div className="platform-broadcast-history-meta">
                <Badge tone={item.status === "failed" ? "danger" : item.status === "completed" ? "success" : "neutral"}>{statusLabel(item.status, english)}</Badge>
                <small>{item.processedUsers.toLocaleString(english ? "en-GB" : "it-IT")} / {item.matchedUsers.toLocaleString(english ? "en-GB" : "it-IT")} {english ? "users processed" : "utenti elaborati"}</small>
                <small>{item.emailQueued} email · {item.pushQueued} {english ? "push devices" : "dispositivi push"}</small>
                {item.errorCode && <small>{english ? "Error: " : "Errore: "}{item.errorCode}</small>}
              </div>
            </article>
          ))}
        </div>}
    </Panel>

    {confirmSend && preview && <ConfirmDialog
      title={english ? "Queue this campaign?" : "Accodare questa campagna?"}
      description={<div className="platform-broadcast-confirm">
        <p>{english
          ? "The campaign will be queued for " + preview.matchedUsers.toLocaleString("en-GB") + " users. The background worker will handle delivery and retries."
          : "La campagna verrà accodata per " + preview.matchedUsers.toLocaleString("it-IT") + " utenti. Il worker gestirà invio e tentativi successivi."}</p>
        <strong>{channelLabel(channel, english)}</strong>
        <p>{english
          ? "Only users currently eligible for the selected channels will receive the message. This action cannot be recalled after delivery starts."
          : "Riceveranno il messaggio solo gli utenti attualmente idonei per i canali selezionati. L'operazione non può essere annullata una volta avviata la consegna."}</p>
      </div>}
      confirmLabel={english ? "Queue campaign" : "Accoda campagna"}
      cancelLabel={english ? "Cancel" : "Annulla"}
      busy={busy === "send"}
      onClose={() => setConfirmSend(false)}
      onConfirm={() => void queueBroadcast()}
    />}
  </>;
}
