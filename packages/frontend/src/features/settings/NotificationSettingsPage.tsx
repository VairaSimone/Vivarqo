import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../../lib/api";
import { formatDateTime, getString, queryString } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import type { NotificationPreferencesDto, PushSubscriptionDto } from "@vivarqo/contracts/settings";
import { translate } from "../../lib/i18n";
import { useResource } from "../../hooks/useResource";
import {
  Alert, Badge, Button, EmptyState, ErrorState, Field, Icon, IconButton,
  Input, LoadingState, PageHeader, Pagination, Panel, PanelHeader, Select, useToast
} from "../../components/ui";
import { requestConfirmation } from "../../components/GlobalDialogHost";
import "./NotificationSettingsPage.css";

type PushAttempt = {
  id: string;
  attemptNumber: number;
  status: string;
  scheduledAt: string;
  attemptedAt: string | null;
  sentAt: string | null;
  nextAttemptAt: string | null;
  httpStatus: number | null;
  errorCode: string | null;
  createdAt: string;
};

type PushAttemptsResponse = {
  attempts: PushAttempt[];
  pagination: { page: number; totalPages: number; total: number };
};

type EmailAttempt = {
  id: string;
  emailKind: string | null;
  preferenceCategory: string | null;
  attemptNumber: number;
  status: string;
  scheduledAt: string;
  attemptedAt: string | null;
  sentAt: string | null;
  nextAttemptAt: string | null;
  errorCode: string | null;
  createdAt: string;
};

type EmailAttemptsResponse = {
  attempts: EmailAttempt[];
  pagination: { page: number; totalPages: number; total: number };
};

type NotificationSettingsValues = {
  inAppEnabled: boolean;
  pushEnabled: boolean;
  emailEnabled: boolean;
  serviceEmailEnabled: boolean;
  reminderMode: "digest" | "individual";
  quietHoursStart: string;
  quietHoursEnd: string;
  categories: Record<string, boolean>;
};

type NotificationPreferencesResponse = {
  preferences: NotificationPreferencesDto;
  email: { address: string; verified: boolean };
};

type BrowserPermission = NotificationPermission | "unsupported";

type Copy = {
  title: string;
  description: string;
  preferences: string;
  preferencesDescription: string;
  inApp: string;
  inAppDescription: string;
  push: string;
  pushDescription: string;
  email: string;
  emailDescription: string;
  emailVerificationRequired: string;
  serviceEmail: string;
  serviceEmailDescription: string;
  reminderMode: string;
  reminderModeDescription: string;
  digestMode: string;
  individualMode: string;
  pushDeliveryTitle: string;
  pushDeliveryNotice: string;
  enabled: string;
  disabled: string;
  unsupported: string;
  categories: string;
  categoriesDescription: string;
  quietHours: string;
  quietHoursDescription: string;
  quietHoursPairError: string;
  quietHoursSameError: string;
  from: string;
  to: string;
  save: string;
  devices: string;
  devicesDescription: string;
  noDevices: string;
  registered: string;
  lastDelivery: string;
  neverDelivered: string;
  remove: string;
  removeConfirm: (name: string) => string;
  deviceRemoved: string;
  deviceRemovedPending: string;
  testPush: string;
  testPushQueued: (count: number) => string;
  testPushSkippedQuiet: string;
  testPushSkippedDisabled: string;
  testPushSkippedOther: string;
  deliveryDisclaimer: string;
  permissionDeniedTitle: string;
  permissionDeniedDescription: string;
  permissionDeniedSteps: string[];
  browserUnsupported: string;
  diagnostics: string;
  diagnosticsDescription: string;
  diagnosticsDisclaimer: string;
  filters: string;
  allStatuses: string;
  httpStatus: string;
  created: string;
  status: string;
  attempt: string;
  nextAttempt: string;
  details: string;
  technicalCodes: string;
  noAttempts: string;
  noAttemptsDescription: string;
  page: string;
  retry: string;
  on: string;
  off: string;
  saveSuccess: string;
  operationFailed: string;
  pushNotConfigured: string;
  pushSubscriptionRequired: string;
  pushAlreadyRegistered: string;
  pushEnableError: string;
};

const copy: Record<Locale, Copy> = {
  it: {
    title: "Preferenze notifiche",
    description: "Gestisci separatamente il Centro notifiche interno, Web Push ed email. I promemoria via email vengono inviati all'indirizzo verificato del tuo account.",
    preferences: "Preferenze",
    preferencesDescription: "Decidi cosa viene registrato nell'app e quali categorie possono generare avvisi.",
    inApp: "Centro notifiche",
    inAppDescription: "Salva gli avvisi nella inbox interna di Vivarqo, consultabile dall'app.",
    push: "Notifiche push",
    pushDescription: "Ricevi avvisi sul browser o sul dispositivo anche quando Vivarqo non è aperto. La ricezione dipende dal servizio push, dal browser e dalle impostazioni del dispositivo.",
    email: "Promemoria via email",
    emailDescription: "Invia all'indirizzo verificato del tuo account i promemoria delle attività che raggiungono la scadenza da quando attivi l'opzione. Le attività già scadute non vengono inviate retroattivamente.",
    emailVerificationRequired: "Per attivare i promemoria email devi prima verificare l'indirizzo del tuo account.",
    serviceEmail: "Email operative",
    serviceEmailDescription: "Ricevi aggiornamenti su inventario, collaboratori e importazioni/esportazioni. Le comunicazioni essenziali di sicurezza, pagamenti e privacy restano attive.",
    reminderMode: "Modalità promemoria",
    reminderModeDescription: "Il riepilogo giornaliero viene inviato una volta al giorno dopo le 08:00 nel fuso orario dell’account. Salute e riproduzione restano immediate. La modalità singola invia un avviso per ogni attività.",
    digestMode: "Riepilogo giornaliero",
    individualMode: "Notifiche singole",
    pushDeliveryTitle: "Nota sulla consegna",
    pushDeliveryNotice: "Il server invia richieste cifrate al servizio push, ma l'accettazione da parte del provider non conferma che il browser o il dispositivo abbia ricevuto o mostrato la notifica. Per gli avvisi importanti, consulta anche il Centro notifiche interno.",
    enabled: "Attive",
    disabled: "Disattive",
    unsupported: "Non supportato",
    categories: "Categorie di notifica",
    categoriesDescription: "Le categorie disattivate non generano avvisi. Riproduzione e incubazione, salute, alimentazione e cura avvisano quando le relative attività raggiungono la scadenza; non inviano un avviso per ogni modifica a un registro. Le fasce silenziose riguardano solo Web Push.",
    quietHours: "Fascia silenziosa Web Push",
    quietHoursDescription: "Durante questa fascia le notifiche push vengono rinviate. Lascia entrambi i campi vuoti per non impostare una fascia silenziosa.",
    quietHoursPairError: "Per impostare una fascia silenziosa, compila sia l'ora iniziale sia quella finale.",
    quietHoursSameError: "L'ora iniziale e quella finale devono essere diverse.",
    from: "Dalle",
    to: "Alle",
    save: "Salva preferenze",
    devices: "Browser e dispositivi autorizzati",
    devicesDescription: "Ogni browser autorizzato mantiene una propria sottoscrizione Web Push. La data dell’ultimo invio indica l’accettazione da parte del provider, non la ricezione sul dispositivo. Disattivare il push non rimuove i dispositivi registrati.",
    noDevices: "Nessun browser registrato",
    registered: "Sottoscrizione registrata",
    lastDelivery: "Ultima accettazione dal provider",
    neverDelivered: "Nessun invio accettato registrato",
    remove: "Rimuovi dispositivo",
    removeConfirm: (name) => "Rimuovere " + name + " dai dispositivi autorizzati? Questo browser non riceverà più notifiche push da Vivarqo.",
    deviceRemoved: "Dispositivo rimosso.",
    deviceRemovedPending: "Dispositivo rimosso dall'account. Il browser non ha confermato la revoca locale: la sottoscrizione potrebbe restare nelle impostazioni del browser.",
    testPush: "Accoda test push",
    testPushQueued: (count) => "Test accodato per " + count + (count === 1 ? " dispositivo. La ricezione sul dispositivo non è garantita." : " dispositivi. La ricezione sui dispositivi non è garantita."),
    testPushSkippedQuiet: "Test non accodato: in questo momento è attiva la fascia silenziosa.",
    testPushSkippedDisabled: "Test non accodato: la categoria degli avvisi di sistema è disattivata.",
    testPushSkippedOther: "Il server non ha accodato il test. Controlla preferenze e dispositivi registrati.",
    deliveryDisclaimer: "Il test verifica che il server abbia messo in coda un tentativo. Non conferma che il browser o il dispositivo abbia ricevuto o mostrato la notifica.",
    permissionDeniedTitle: "Permesso notifiche bloccato",
    permissionDeniedDescription: "Il browser ha negato il permesso. Vivarqo non può riattivarlo al posto tuo: modifica l'autorizzazione dalle impostazioni del sito nel browser.",
    permissionDeniedSteps: [
      "Apri le impostazioni del sito dal lucchetto o dall'icona accanto all'indirizzo.",
      "Imposta Notifiche su Consenti.",
      "Ricarica Vivarqo e attiva di nuovo le notifiche push."
    ],
    browserUnsupported: "Questo browser non offre le API necessarie per Web Push. Su iPhone e iPad installa prima Vivarqo sulla schermata Home e aprilo dalla relativa icona. Puoi comunque usare il Centro notifiche interno.",
    diagnostics: "Dettagli tecnici",
    diagnosticsDescription: "Informazioni per verificare i tentativi di consegna e condividere un codice con il supporto.",
    diagnosticsDisclaimer: "“Accettato dal servizio push” indica una risposta positiva del provider. Non equivale alla conferma di visualizzazione sul dispositivo.",
    filters: "Filtra tentativi",
    allStatuses: "Tutti gli stati",
    httpStatus: "Risposta HTTP",
    created: "Creato",
    status: "Stato",
    attempt: "Tentativo",
    nextAttempt: "Prossimo tentativo",
    details: "Dettagli",
    technicalCodes: "Codici tecnici",
    noAttempts: "Nessun tentativo registrato",
    noAttemptsDescription: "I tentativi compariranno qui quando il server accoderà notifiche Web Push.",
    page: "Pagina",
    retry: "Riprova",
    on: "ON",
    off: "OFF",
    saveSuccess: "Preferenze salvate.",
    operationFailed: "Operazione non riuscita. Riprova.",
    pushNotConfigured: "Web Push non è configurato sul server. Contatta il supporto.",
    pushSubscriptionRequired: "Non è stato possibile registrare questo browser. Riprova.",
    pushAlreadyRegistered: "Questa sottoscrizione risulta associata a un altro account.",
    pushEnableError: "Non è stato possibile attivare Web Push. Controlla il permesso del browser e riprova."
  },
  en: {
    title: "Notification preferences",
    description: "Manage the in-app notification centre, Web Push and email separately. Email reminders are sent to your verified account address.",
    preferences: "Preferences",
    preferencesDescription: "Choose what is saved in the app and which categories can generate alerts.",
    inApp: "Notification centre",
    inAppDescription: "Save alerts in Vivarqo's in-app inbox, available from the application.",
    push: "Push notifications",
    pushDescription: "Receive alerts in your browser or on your device while Vivarqo is closed. Receipt depends on the push service, browser and device settings.",
    email: "Email reminders",
    emailDescription: "Send reminders to your verified account email address for tasks that become due after you enable this option. Already overdue tasks are not sent retroactively.",
    emailVerificationRequired: "Verify your account email address before enabling email reminders.",
    serviceEmail: "Service notifications by email",
    serviceEmailDescription: "Receive updates about inventory, collaborators and imports/exports. Essential security, billing and privacy messages remain enabled.",
    reminderMode: "Reminder mode",
    reminderModeDescription: "The daily digest is sent once a day after 08:00 in your account timezone. Health and breeding reminders remain immediate. Individual mode sends one alert for each task.",
    digestMode: "Daily digest",
    individualMode: "Individual notifications",
    pushDeliveryTitle: "Delivery information",
    pushDeliveryNotice: "The server sends encrypted requests to the push service, but provider acceptance does not confirm that the browser or device received or displayed the notification. For important alerts, also check the in-app notification centre.",
    enabled: "Enabled",
    disabled: "Disabled",
    unsupported: "Not supported",
    categories: "Notification categories",
    categoriesDescription: "Disabled categories do not generate alerts. Breeding/incubation, health, feeding and care alerts are generated when their related tasks become due; they are not sent for every register edit. Quiet hours apply only to Web Push.",
    quietHours: "Web Push quiet hours",
    quietHoursDescription: "Push notifications are deferred during this period. Leave both fields empty to avoid setting quiet hours.",
    quietHoursPairError: "Enter both a start time and an end time to set quiet hours.",
    quietHoursSameError: "The start and end times must be different.",
    from: "From",
    to: "To",
    save: "Save preferences",
    devices: "Authorised browsers and devices",
    devicesDescription: "Each authorised browser has its own Web Push subscription. The last-send timestamp means the provider accepted the request; it does not confirm device receipt. Disabling push does not remove registered devices.",
    noDevices: "No browsers registered",
    registered: "Subscription registered",
    lastDelivery: "Last provider acceptance",
    neverDelivered: "No accepted delivery recorded",
    remove: "Remove device",
    removeConfirm: (name) => "Remove " + name + " from authorised devices? This browser will no longer receive push notifications from Vivarqo.",
    deviceRemoved: "Device removed.",
    deviceRemovedPending: "Device removed from your account. The browser did not confirm local revocation; the subscription may remain in browser settings.",
    testPush: "Queue test push",
    testPushQueued: (count) => "Test queued for " + count + (count === 1 ? " device. Receipt on the device is not guaranteed." : " devices. Receipt on the devices is not guaranteed."),
    testPushSkippedQuiet: "Test was not queued: quiet hours are currently active.",
    testPushSkippedDisabled: "Test was not queued: the system notification category is disabled.",
    testPushSkippedOther: "The server did not queue the test. Check your preferences and registered devices.",
    deliveryDisclaimer: "The test checks whether the server queued a delivery attempt. It does not confirm that the browser or device received or displayed the notification.",
    permissionDeniedTitle: "Notification permission is blocked",
    permissionDeniedDescription: "Your browser denied permission. Vivarqo cannot change it for you: update this site's permission in your browser settings.",
    permissionDeniedSteps: [
      "Open site settings from the lock icon or the icon next to the address.",
      "Set Notifications to Allow.",
      "Reload Vivarqo and enable push notifications again."
    ],
    browserUnsupported: "This browser does not provide the APIs required for Web Push. On iPhone and iPad, first add Vivarqo to the Home Screen and open it from its icon. You can still use the in-app notification centre.",
    diagnostics: "Technical details",
    diagnosticsDescription: "Information for checking delivery attempts and sharing a code with support.",
    diagnosticsDisclaimer: "“Accepted by push service” means the provider returned a successful response. It does not confirm that the notification was displayed on the device.",
    filters: "Filter attempts",
    allStatuses: "All statuses",
    httpStatus: "HTTP response",
    created: "Created",
    status: "Status",
    attempt: "Attempt",
    nextAttempt: "Next attempt",
    details: "Details",
    technicalCodes: "Technical codes",
    noAttempts: "No attempts recorded",
    noAttemptsDescription: "Attempts will appear here after the server queues Web Push notifications.",
    page: "Page",
    retry: "Retry",
    on: "ON",
    off: "OFF",
    saveSuccess: "Preferences saved.",
    operationFailed: "The operation failed. Please try again.",
    pushNotConfigured: "Web Push is not configured on the server. Contact support.",
    pushSubscriptionRequired: "This browser could not be registered. Please try again.",
    pushAlreadyRegistered: "This subscription is already associated with another account.",
    pushEnableError: "Web Push could not be enabled. Check your browser permission and try again."
  }
};

const categoryLabels: Record<string, Record<Locale, string>> = {
  task_due: { it: "Promemoria attività generiche", en: "General task reminders" },
  reproduction: { it: "Riproduzione e incubazione", en: "Breeding and incubation" },
  health: { it: "Salute e trattamenti", en: "Health and treatments" },
  care: { it: "Alimentazione e cura", en: "Feeding and care" },
  inventory: { it: "Scorte e inventario", en: "Inventory alerts" },
  system: { it: "Avvisi di sistema e test", en: "System alerts and tests" }
};

const defaultCategories = ["task_due", "reproduction", "health", "care", "inventory", "system"];

const statusLabels: Record<string, Record<Locale, { label: string; description: string; tone: "success" | "warning" | "danger" | "info" | "neutral" }>> = {
  queued: {
    it: { label: "In attesa", description: "Il tentativo è in coda e non è ancora stato elaborato.", tone: "info" },
    en: { label: "Queued", description: "The attempt is queued and has not been processed yet.", tone: "info" }
  },
  processing: {
    it: { label: "Invio in corso", description: "Il server sta elaborando il tentativo.", tone: "info" },
    en: { label: "Sending", description: "The server is processing this attempt.", tone: "info" }
  },
  retry_scheduled: {
    it: { label: "Nuovo tentativo programmato", description: "Il primo invio non è riuscito. Il server riproverà automaticamente.", tone: "warning" },
    en: { label: "Retry scheduled", description: "The first attempt did not succeed. The server will retry automatically.", tone: "warning" }
  },
  sent: {
    it: { label: "Accettato dal servizio push", description: "Il provider ha accettato la richiesta. Non è una conferma di visualizzazione sul dispositivo.", tone: "success" },
    en: { label: "Accepted by push service", description: "The provider accepted the request. This does not confirm display on the device.", tone: "success" }
  },
  failed: {
    it: { label: "Invio non riuscito", description: "Il provider o il server non ha completato l'invio.", tone: "danger" },
    en: { label: "Sending failed", description: "The provider or server could not complete the send.", tone: "danger" }
  },
  subscription_gone: {
    it: { label: "Browser non più raggiungibile", description: "La sottoscrizione è scaduta o non è più valida; il server l'ha rimossa.", tone: "warning" },
    en: { label: "Browser no longer reachable", description: "The subscription expired or is no longer valid; the server removed it.", tone: "warning" }
  }
};

const errorCodeLabels: Record<string, Record<Locale, string>> = {
  related_record_missing: { it: "Record della notifica non trovato", en: "Related notification record was not found" },
  account_inactive: { it: "Account non attivo", en: "Account is not active" },
  notifications_disabled: { it: "Notifiche push disattivate o categoria esclusa", en: "Push notifications are disabled or this category is excluded" },
  quiet_hours: { it: "Rinviato per fascia silenziosa", en: "Deferred because quiet hours are active" },
  subscription_expired: { it: "Sottoscrizione del browser scaduta", en: "Browser subscription expired" },
  push_provider_retryable: { it: "Errore temporaneo del servizio push", en: "Temporary push service error" },
  push_provider_rejected: { it: "Richiesta rifiutata dal servizio push", en: "Request rejected by push service" },
  TimeoutError: { it: "Il servizio push non ha risposto in tempo", en: "The push service did not respond in time" },
  TypeError: { it: "Errore di rete durante la comunicazione con il servizio push", en: "Network error while contacting the push service" },
  AbortError: { it: "Invio interrotto prima della risposta", en: "The send was interrupted before a response" },
  network_error: { it: "Errore di rete", en: "Network error" }
};

function categoryLabel(category: string, locale: Locale): string {
  return categoryLabels[category]?.[locale]
    ?? category.replace(/_/g, " ").replace(/^\p{L}/u, (character) => character.toLocaleUpperCase(locale));
}

function browserLabel(userAgent: string | null, locale: Locale): string {
  const agent = userAgent ?? "";
  const browser = /Edg\//.test(agent) ? "Microsoft Edge"
    : /OPR\//.test(agent) ? "Opera"
    : /Firefox\//.test(agent) ? "Mozilla Firefox"
    : /CriOS\//.test(agent) ? "Chrome"
    : /FxiOS\//.test(agent) ? "Firefox"
    : /Chrome\//.test(agent) && !/Chromium\//.test(agent) ? "Google Chrome"
    : /Safari\//.test(agent) && !/Chrome\//.test(agent) ? "Safari"
    : locale === "it" ? "Browser" : "Browser";
  const platform = /iPhone|iPad|iPod/.test(agent) ? "iOS"
    : /Android/.test(agent) ? "Android"
    : /Windows/.test(agent) ? "Windows"
    : /Mac OS X/.test(agent) ? "macOS"
    : /CrOS/.test(agent) ? "ChromeOS"
    : /Linux/.test(agent) ? "Linux"
    : "";
  return platform ? browser + " · " + platform : browser;
}

function statusInfo(status: string, locale: Locale) {
  return statusLabels[status]?.[locale] ?? {
    label: status.replace(/_/g, " "),
    description: locale === "it" ? "Stato restituito dal sistema." : "Status returned by the system.",
    tone: "neutral" as const
  };
}

function errorCodeDescription(code: string | null, locale: Locale): string {
  if (!code) return locale === "it" ? "Nessun codice di errore." : "No error code.";
  return errorCodeLabels[code]?.[locale]
    ?? (locale === "it" ? "Errore tecnico: " : "Technical error: ") + code;
}

function httpStatusDescription(status: number, locale: Locale): string {
  if (status >= 200 && status < 300) return locale === "it" ? "Richiesta accettata dal servizio push" : "Request accepted by push service";
  if (status === 400) return locale === "it" ? "Richiesta non valida" : "Invalid request";
  if (status === 401 || status === 403) return locale === "it" ? "Autenticazione o autorizzazione rifiutata" : "Authentication or authorisation rejected";
  if (status === 404 || status === 410) return locale === "it" ? "Sottoscrizione del browser non più valida" : "Browser subscription is no longer valid";
  if (status === 408) return locale === "it" ? "Tempo di risposta esaurito" : "Request timed out";
  if (status === 425) return locale === "it" ? "Richiesta temporaneamente non elaborabile" : "Request temporarily unavailable";
  if (status === 429) return locale === "it" ? "Troppe richieste: limite temporaneo raggiunto" : "Too many requests: temporary rate limit reached";
  if (status >= 500) return locale === "it" ? "Errore temporaneo del servizio push" : "Temporary push service error";
  return locale === "it" ? "Risposta del servizio push" : "Push service response";
}

function readBrowserPermission(): BrowserPermission {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

function decodeVapidKey(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  const raw = atob(padded);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

export function NotificationSettingsPage({ locale }: { locale: Locale }) {
  const t = (key: string) => translate(locale, key);
  const text = copy[locale];
  const prefs = useResource<NotificationPreferencesResponse>("/notification-preferences");
  const subscriptions = useResource<{ subscriptions: PushSubscriptionDto[] }>("/push-subscriptions");
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [attemptPage, setAttemptPage] = useState(1);
  const [attemptStatus, setAttemptStatus] = useState("");
  const attempts = useResource<PushAttemptsResponse>(
    diagnosticsOpen ? "/push-delivery-attempts" + queryString({ page: attemptPage, pageSize: 25, status: attemptStatus }) : null
  );
  const emailAttempts = useResource<EmailAttemptsResponse>(
    diagnosticsOpen ? "/email-delivery-attempts?page=1&pageSize=25" : null
  );
  const [values, setValues] = useState<NotificationSettingsValues>({
    inAppEnabled: true,
    pushEnabled: false,
    emailEnabled: false,
    serviceEmailEnabled: false,
    reminderMode: "digest",
    quietHoursStart: "",
    quietHoursEnd: "",
    categories: Object.fromEntries(defaultCategories.map((category) => [category, true]))
  });
  const [saving, setSaving] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [error, setError] = useState("");
  const [permission, setPermission] = useState<BrowserPermission>(readBrowserPermission);
  const { toast, show } = useToast();

  useEffect(() => {
    if (!prefs.data?.preferences) return;
    const value = prefs.data.preferences;
    const savedCategories = typeof value.categories === "object" && value.categories !== null
      ? value.categories as Record<string, boolean>
      : {};
    const allCategories = Array.from(new Set([...defaultCategories, ...Object.keys(savedCategories)]));
    setValues({
      inAppEnabled: Boolean(value.inAppEnabled),
      pushEnabled: Boolean(value.pushEnabled),
      emailEnabled: Boolean(value.emailEnabled),
      serviceEmailEnabled: value.serviceEmailEnabled !== false,
      reminderMode: value.reminderMode === "individual" ? "individual" : "digest",
      quietHoursStart: getString(value, "quietHoursStart"),
      quietHoursEnd: getString(value, "quietHoursEnd"),
      categories: Object.fromEntries(allCategories.map((category) => [
        category,
        typeof savedCategories[category] === "boolean" ? savedCategories[category] : true
      ]))
    });
  }, [prefs.data]);

  useEffect(() => {
    const refreshPermission = () => setPermission(readBrowserPermission());
    window.addEventListener("focus", refreshPermission);
    document.addEventListener("visibilitychange", refreshPermission);
    return () => {
      window.removeEventListener("focus", refreshPermission);
      document.removeEventListener("visibilitychange", refreshPermission);
    };
  }, []);

  async function savePreferences(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (Boolean(values.quietHoursStart) !== Boolean(values.quietHoursEnd)) {
      setError(text.quietHoursPairError);
      return;
    }
    if (values.quietHoursStart && values.quietHoursStart === values.quietHoursEnd) {
      setError(text.quietHoursSameError);
      return;
    }
    setSaving(true);
    try {
      await api.patch("/notification-preferences", {
        inAppEnabled: values.inAppEnabled,
        emailEnabled: values.emailEnabled,
        serviceEmailEnabled: values.serviceEmailEnabled,
        reminderMode: values.reminderMode,
        categories: values.categories,
        quietHoursStart: values.quietHoursStart || null,
        quietHoursEnd: values.quietHoursEnd || null
      });
      prefs.reload();
      show(text.saveSuccess, "success");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : text.operationFailed);
    } finally {
      setSaving(false);
    }
  }

  async function enablePush() {
    if (pushBusy) return;
    setPushBusy(true);
    setError("");

    try {
      if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
        setPermission("unsupported");
        throw new Error(text.browserUnsupported);
      }

      // Start the permission request directly from the user's click, before
      // awaiting network or service-worker work that could consume activation.
      const permissionPromise = Notification.permission === "granted"
        ? Promise.resolve<NotificationPermission>("granted")
        : Notification.requestPermission();

      const [key, currentRegistration, grantedPermission] = await Promise.all([
        api.get<{ publicKey: string | null }>("/push/public-key"),
        navigator.serviceWorker.getRegistration(),
        permissionPromise
      ]);
      setPermission(grantedPermission);
      if (grantedPermission !== "granted") {
        throw new Error(grantedPermission === "denied"
          ? text.permissionDeniedDescription
          : text.pushEnableError);
      }
      if (!currentRegistration) {
        throw new Error(locale === "it"
          ? "Il service worker non è ancora installato. Apri Vivarqo nella versione pubblicata e riprova."
          : "The service worker is not installed yet. Open the deployed version of Vivarqo and try again.");
      }
      if (!key.publicKey) throw new Error(text.pushNotConfigured);

      const registration = currentRegistration.active ? currentRegistration : await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      const subscription = existing ?? await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeVapidKey(key.publicKey) as unknown as BufferSource
      });
      const json = subscription.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error(locale === "it" ? "La sottoscrizione del browser non è valida." : "The browser subscription is invalid.");
      }

      await api.post("/push-subscriptions", {
        endpoint: json.endpoint,
        keys: json.keys,
        userAgent: navigator.userAgent
      });
      await api.patch("/notification-preferences", { pushEnabled: true });
      setValues((current) => ({ ...current, pushEnabled: true }));
      prefs.reload();
      subscriptions.reload();
      show(text.saveSuccess, "success");
    } catch (reason) {
      const message = reason instanceof ApiError
        ? reason.code === "WEB_PUSH_NOT_CONFIGURED" ? text.pushNotConfigured
          : reason.code === "PUSH_ENDPOINT_ALREADY_REGISTERED" ? text.pushAlreadyRegistered
          : reason.code === "PUSH_SUBSCRIPTION_REQUIRED" ? text.pushSubscriptionRequired
          : reason.message
        : reason instanceof Error ? reason.message : text.pushEnableError;
      setError(message);
    } finally {
      setPushBusy(false);
    }
  }

  async function disablePush() {
    if (pushBusy) return;
    setPushBusy(true);
    setError("");
    try {
      await api.patch("/notification-preferences", { pushEnabled: false });
      setValues((current) => ({ ...current, pushEnabled: false }));
      prefs.reload();
      show(text.saveSuccess, "success");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : text.operationFailed);
    } finally {
      setPushBusy(false);
    }
  }

  async function removeSubscription(item: PushSubscriptionDto) {
    const name = browserLabel(item.userAgent, locale);
    const confirmed = await requestConfirmation({
      title: text.remove,
      description: text.removeConfirm(name),
      confirmLabel: text.remove,
      cancelLabel: locale === "it" ? "Annulla" : "Cancel"
    });
    if (!confirmed) return;
    try {
      await api.delete("/push-subscriptions/" + encodeURIComponent(item.id));
      subscriptions.reload();
      const endpoint = getString(item, "endpoint");
      if (endpoint && "serviceWorker" in navigator) {
        try {
          const registration = await navigator.serviceWorker.getRegistration();
          const localSubscription = await registration?.pushManager.getSubscription();
          if (localSubscription?.endpoint === endpoint && !(await localSubscription.unsubscribe())) {
            show(text.deviceRemovedPending, "warning");
            return;
          }
        } catch {
          show(text.deviceRemovedPending, "warning");
          return;
        }
      }
      show(text.deviceRemoved, "success");
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : text.operationFailed, "error");
    }
  }

  async function testPush() {
    if (testBusy) return;
    setTestBusy(true);
    setError("");
    try {
      const result = await api.post<{
        notificationId: string;
        delivery: { attempted?: number; queued?: number; skipped?: string };
      }>("/notifications/test-push");
      const delivery = result.delivery;
      if ((delivery.queued ?? 0) > 0) {
        show(text.testPushQueued(delivery.queued ?? 0), "success");
      } else if (delivery.skipped === "quiet_hours") {
        show(text.testPushSkippedQuiet, "warning");
      } else if (delivery.skipped === "disabled") {
        show(text.testPushSkippedDisabled, "warning");
      } else {
        show(text.testPushSkippedOther, "warning");
      }
    } catch (reason) {
      const message = reason instanceof ApiError
        ? reason.code === "WEB_PUSH_NOT_CONFIGURED" ? text.pushNotConfigured
          : reason.code === "PUSH_NOT_ENABLED" ? text.pushEnableError
          : reason.code === "PUSH_SUBSCRIPTION_REQUIRED" ? text.pushSubscriptionRequired
          : reason.message
        : text.operationFailed;
      setError(message);
    } finally {
      setTestBusy(false);
    }
  }

  async function removeSubscriptionWithRefresh(item: PushSubscriptionDto) {
    await removeSubscription(item);
  }

  const categoryKeys = Object.keys(values.categories).sort((a, b) => {
    const priority = [...defaultCategories, ...Object.keys(values.categories)];
    return priority.indexOf(a) - priority.indexOf(b);
  });
  const attemptsData = attempts.data;
  const permissionDenied = permission === "denied";
  const permissionUnsupported = permission === "unsupported";
  const canTest = values.pushEnabled && (subscriptions.data?.subscriptions.length ?? 0) > 0 && !testBusy;

  return (
    <div className="page-stack notification-settings-page">
      <PageHeader
        eyebrow={t("navPreferences")}
        title={text.title}
        description={text.description}
      />

      <Alert tone="warning">
        <div className="notification-push-delivery-notice">
          <strong>{text.pushDeliveryTitle}</strong>
          <p>{text.pushDeliveryNotice}</p>
        </div>
      </Alert>

      {prefs.error && <ErrorState message={prefs.error.message} retry={prefs.reload} />}
      {error && <Alert tone="danger">{error}</Alert>}

      <Panel className="notification-settings-panel">
        <PanelHeader title={text.preferences} description={text.preferencesDescription} />
        {prefs.loading && !prefs.data ? <LoadingState /> : (
          <form className="notification-preferences-form" onSubmit={(event) => void savePreferences(event)}>
            <div className="notification-switch-list">
              <label className="notification-switch-row">
                <span className="notification-switch-copy">
                  <strong>{text.inApp}</strong>
                  <small>{text.inAppDescription}</small>
                </span>
                <span className="notification-switch-control">
                  <span className={"notification-switch-state " + (values.inAppEnabled ? "is-on" : "")}>{values.inAppEnabled ? text.on : text.off}</span>
                  <input
                    className="notification-switch"
                    type="checkbox"
                    checked={values.inAppEnabled}
                    onChange={(event) => setValues((current) => ({ ...current, inAppEnabled: event.target.checked }))}
                    aria-label={text.inApp}
                  />
                </span>
              </label>

              <label className="notification-switch-row">
                <span className="notification-switch-copy">
                  <strong>{text.push}</strong>
                  <small>{text.pushDescription}</small>
                </span>
                <span className="notification-switch-control">
                  <span className={"notification-switch-state " + (values.pushEnabled ? "is-on" : "")}>{values.pushEnabled ? text.on : text.off}</span>
                  <input
                    className="notification-switch"
                    type="checkbox"
                    checked={values.pushEnabled}
                    onChange={(event) => event.target.checked ? void enablePush() : void disablePush()}
                    disabled={pushBusy || (permissionUnsupported && !values.pushEnabled)}
                    aria-label={text.push}
                  />
                </span>
              </label>

              <label className="notification-switch-row">
                <span className="notification-switch-copy">
                  <strong>{text.email}</strong>
                  <small>{text.emailDescription}</small>
                  {prefs.data?.email?.verified
                    ? <small>{prefs.data.email.address}</small>
                    : <small>{text.emailVerificationRequired}</small>}
                </span>
                <span className="notification-switch-control">
                  <span className={"notification-switch-state " + (values.emailEnabled ? "is-on" : "")}>{values.emailEnabled ? text.on : text.off}</span>
                  <input
                    className="notification-switch"
                    type="checkbox"
                    checked={values.emailEnabled}
                    onChange={(event) => setValues((current) => ({ ...current, emailEnabled: event.target.checked }))}
                    disabled={(!prefs.data?.email?.verified && !values.emailEnabled) || saving}
                    aria-label={text.email}
                  />
                </span>
              </label>

              <label className="notification-switch-row">
                <span className="notification-switch-copy">
                  <strong>{text.serviceEmail}</strong>
                  <small>{text.serviceEmailDescription}</small>
                </span>
                <span className="notification-switch-control">
                  <span className={"notification-switch-state " + (values.serviceEmailEnabled ? "is-on" : "")}>{values.serviceEmailEnabled ? text.on : text.off}</span>
                  <input
                    className="notification-switch"
                    type="checkbox"
                    checked={values.serviceEmailEnabled}
                    onChange={(event) => setValues((current) => ({ ...current, serviceEmailEnabled: event.target.checked }))}
                    aria-label={text.serviceEmail}
                    disabled={saving}
                  />
                </span>
              </label>
            </div>

            <section className="notification-preference-group">
              <div className="notification-preference-heading">
                <h3>{text.reminderMode}</h3>
                <p>{text.reminderModeDescription}</p>
              </div>
              <Field label={text.reminderMode}>
                <Select
                  value={values.reminderMode}
                  onChange={(event) => setValues((current) => ({
                    ...current,
                    reminderMode: event.target.value === "individual" ? "individual" : "digest"
                  }))}
                >
                  <option value="digest">{text.digestMode}</option>
                  <option value="individual">{text.individualMode}</option>
                </Select>
              </Field>
            </section>

            {permissionUnsupported && (
              <Alert tone="warning">{text.browserUnsupported}</Alert>
            )}
            {permission === "granted" && (
              <p className="muted-note">{locale === "it" ? "Il browser ha concesso il permesso alle notifiche. L'invio resta subordinato all'attivazione di Web Push in Vivarqo." : "The browser has granted notification permission. Sending still requires Web Push to be enabled in Vivarqo."}</p>
            )}
            {permissionDenied && (
              <div className="notification-permission-help">
                <Alert tone="warning">
                  <div>
                    <strong>{text.permissionDeniedTitle}</strong>
                    <p>{text.permissionDeniedDescription}</p>
                    <ol>{text.permissionDeniedSteps.map((step) => <li key={step}>{step}</li>)}</ol>
                  </div>
                </Alert>
              </div>
            )}

            <section className="notification-preference-group">
              <div className="notification-preference-heading">
                <h3>{text.categories}</h3>
                <p>{text.categoriesDescription}</p>
              </div>
              <div className="notification-category-list">
                {categoryKeys.map((category) => (
                  <label className="notification-category-row" key={category}>
                    <span>{categoryLabel(category, locale)}</span>
                    <span className="notification-switch-control">
                      <span className={"notification-switch-state " + (values.categories[category] ? "is-on" : "")}>{values.categories[category] ? text.on : text.off}</span>
                      <input
                        className="notification-switch"
                        type="checkbox"
                        checked={Boolean(values.categories[category])}
                        onChange={(event) => setValues((current) => ({
                          ...current,
                          categories: { ...current.categories, [category]: event.target.checked }
                        }))}
                        aria-label={categoryLabel(category, locale)}
                      />
                    </span>
                  </label>
                ))}
              </div>
            </section>

            <section className="notification-preference-group">
              <div className="notification-preference-heading">
                <h3>{text.quietHours}</h3>
                <p>{text.quietHoursDescription}</p>
              </div>
              <div className="notification-quiet-hours">
                <Field label={text.from}>
                  <Input type="time" value={values.quietHoursStart} onChange={(event) => setValues((current) => ({ ...current, quietHoursStart: event.target.value }))} />
                </Field>
                <Field label={text.to}>
                  <Input type="time" value={values.quietHoursEnd} onChange={(event) => setValues((current) => ({ ...current, quietHoursEnd: event.target.value }))} />
                </Field>
              </div>
            </section>

            <div className="notification-preferences-actions">
              <Button type="submit" disabled={saving}>{saving ? (locale === "it" ? "Salvataggio…" : "Saving…") : text.save}</Button>
            </div>
          </form>
        )}
      </Panel>

      <Panel className="notification-settings-panel">
        <PanelHeader title={text.devices} description={text.devicesDescription} />
        {subscriptions.loading && !subscriptions.data ? <LoadingState /> : subscriptions.error ? (
          <ErrorState message={subscriptions.error.message} retry={subscriptions.reload} />
        ) : subscriptions.data?.subscriptions.length ? (
          <div className="notification-device-list">
            {subscriptions.data.subscriptions.map((item) => {
              const browser = browserLabel(item.userAgent, locale);
              return (
                <article className="notification-device-card" key={item.id}>
                  <div className="notification-device-icon" aria-hidden="true"><Icon name="bell" size={20} /></div>
                  <div className="notification-device-copy">
                    <strong>{browser}</strong>
                    <span>{text.registered}: {formatDateTime(item.createdAt, locale)}</span>
                    <span>{text.lastDelivery}: {item.lastSuccessAt ? formatDateTime(item.lastSuccessAt, locale) : text.neverDelivered}</span>
                  </div>
                  <IconButton label={text.remove + ": " + browser} onClick={() => void removeSubscriptionWithRefresh(item)}>
                    <Icon name="trash" />
                  </IconButton>
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState title={text.noDevices} description={text.devicesDescription} />
        )}

        <div className="notification-test-push">
          <div>
            <strong>{text.testPush}</strong>
            <p>{text.deliveryDisclaimer}</p>
          </div>
          <Button variant="secondary" onClick={() => void testPush()} disabled={!canTest}>
            <Icon name="bell" size={16} />
            {testBusy ? (locale === "it" ? "Accodamento…" : "Queuing…") : text.testPush}
          </Button>
        </div>
      </Panel>

      <section className="notification-diagnostics">
        <details
          className="notification-diagnostics-details"
          open={diagnosticsOpen}
          onToggle={(event) => setDiagnosticsOpen(event.currentTarget.open)}
        >
          <summary>
            <span>
              <strong>{text.diagnostics}</strong>
              <small>{text.diagnosticsDescription}</small>
            </span>
            <Icon name="chevron" size={18} />
          </summary>
          {diagnosticsOpen && (
            <div className="notification-diagnostics-content">
              <Alert tone="info">{text.diagnosticsDisclaimer}</Alert>
              <details className="notification-diagnostics-filters">
                <summary><Icon name="sliders" size={15} />{text.filters}</summary>
                <div className="notification-diagnostics-filter-control">
                  <Field label={text.status}>
                    <Select value={attemptStatus} onChange={(event) => { setAttemptStatus(event.target.value); setAttemptPage(1); }}>
                      <option value="">{text.allStatuses}</option>
                      <option value="queued">{locale === "it" ? "In attesa" : "Queued"}</option>
                      <option value="processing">{locale === "it" ? "Invio in corso" : "Sending"}</option>
                      <option value="retry_scheduled">{locale === "it" ? "Nuovo tentativo programmato" : "Retry scheduled"}</option>
                      <option value="sent">{locale === "it" ? "Accettato dal servizio push" : "Accepted by push service"}</option>
                      <option value="failed">{locale === "it" ? "Invio non riuscito" : "Sending failed"}</option>
                      <option value="subscription_gone">{locale === "it" ? "Browser non più raggiungibile" : "Browser no longer reachable"}</option>
                    </Select>
                  </Field>
                  <Button size="sm" variant="secondary" onClick={attempts.reload} disabled={attempts.loading}>
                    <Icon name="refresh" size={14} />{locale === "it" ? "Aggiorna" : "Refresh"}
                  </Button>
                </div>
              </details>

              {attempts.loading && !attemptsData ? <LoadingState /> : attempts.error ? (
                <ErrorState message={attempts.error.message} retry={attempts.reload} />
              ) : attemptsData?.attempts.length ? (
                <div className="notification-attempt-list">
                  {attemptsData.attempts.map((item) => {
                    const state = statusInfo(item.status, locale);
                    return (
                      <article className="notification-attempt-card" key={item.id}>
                        <div className="notification-attempt-top">
                          <time dateTime={item.createdAt}>{text.created}: {formatDateTime(item.createdAt, locale)}</time>
                          <Badge tone={state.tone}>{state.label}</Badge>
                        </div>
                        <p>{state.description}</p>
                        <div className="notification-attempt-meta">
                          <span>{text.attempt}: <strong>{item.attemptNumber}</strong></span>
                          {item.nextAttemptAt && <span>{text.nextAttempt}: <strong>{formatDateTime(item.nextAttemptAt, locale)}</strong></span>}
                        </div>
                        <details className="notification-attempt-technical">
                          <summary>{text.technicalCodes}</summary>
                          <dl>
                            <div><dt>{text.httpStatus}</dt><dd>{item.httpStatus === null ? "—" : "HTTP " + item.httpStatus + " · " + httpStatusDescription(item.httpStatus, locale)}</dd></div>
                            <div><dt>{locale === "it" ? "Codice interno" : "Internal code"}</dt><dd><code>{item.errorCode ?? "—"}</code></dd></div>
                            <div><dt>{locale === "it" ? "Significato" : "Meaning"}</dt><dd>{errorCodeDescription(item.errorCode, locale)}</dd></div>
                            <div><dt>{locale === "it" ? "Programmato" : "Scheduled"}</dt><dd>{formatDateTime(item.scheduledAt, locale)}</dd></div>
                            <div><dt>{locale === "it" ? "Elaborato" : "Processed"}</dt><dd>{item.attemptedAt ? formatDateTime(item.attemptedAt, locale) : "—"}</dd></div>
                            <div><dt>{locale === "it" ? "Risposta positiva" : "Accepted"}</dt><dd>{item.sentAt ? formatDateTime(item.sentAt, locale) : "—"}</dd></div>
                          </dl>
                        </details>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <EmptyState title={text.noAttempts} description={text.noAttemptsDescription} />
              )}
              {attemptsData?.pagination && (
                <Pagination
                  page={attemptsData.pagination.page}
                  totalPages={attemptsData.pagination.totalPages}
                  onChange={setAttemptPage}
                  label={text.page}
                />
              )}

              <div className="notification-preference-group">
                <div className="notification-preference-heading">
                  <h3>{locale === "it" ? "Consegna email" : "Email delivery"}</h3>
                  <p>{locale === "it"
                    ? "Ultimi tentativi email. I contenuti e gli indirizzi destinatari non vengono mostrati in questa diagnostica."
                    : "Latest email attempts. Message contents and recipient addresses are not shown in these diagnostics."}</p>
                </div>
                <div className="notification-preferences-actions">
                  <Button size="sm" variant="secondary" onClick={emailAttempts.reload} disabled={emailAttempts.loading}>
                    <Icon name="refresh" size={14} />{locale === "it" ? "Aggiorna email" : "Refresh email"}
                  </Button>
                </div>
                {emailAttempts.loading && !emailAttempts.data ? <LoadingState /> : emailAttempts.error ? (
                  <ErrorState message={emailAttempts.error.message} retry={emailAttempts.reload} />
                ) : emailAttempts.data?.attempts.length ? (
                  <div className="notification-attempt-list">
                    {emailAttempts.data.attempts.map((item) => {
                      const sent = item.status === "sent";
                      const failed = item.status === "failed";
                      const retry = item.status === "retry_scheduled";
                      const stateLabel = sent
                        ? (locale === "it" ? "Inviata" : "Sent")
                        : failed
                          ? (locale === "it" ? "Fallita" : "Failed")
                          : retry
                            ? (locale === "it" ? "Nuovo tentativo" : "Retry scheduled")
                            : item.status === "processing"
                              ? (locale === "it" ? "In invio" : "Sending")
                              : (locale === "it" ? "In coda" : "Queued");
                      const tone = sent ? "success" as const : failed ? "danger" as const : retry ? "warning" as const : "info" as const;
                      return (
                        <article className="notification-attempt-card" key={item.id}>
                          <div className="notification-attempt-top">
                            <time dateTime={item.createdAt}>{text.created}: {formatDateTime(item.createdAt, locale)}</time>
                            <Badge tone={tone}>{stateLabel}</Badge>
                          </div>
                          <p><strong>{item.emailKind ?? (locale === "it" ? "Promemoria attività" : "Task reminder")}</strong></p>
                          <div className="notification-attempt-meta">
                            <span>{text.attempt}: <strong>{item.attemptNumber}</strong></span>
                            {item.nextAttemptAt && <span>{text.nextAttempt}: <strong>{formatDateTime(item.nextAttemptAt, locale)}</strong></span>}
                          </div>
                          <details className="notification-attempt-technical">
                            <summary>{text.technicalCodes}</summary>
                            <dl>
                              <div><dt>{locale === "it" ? "Categoria" : "Category"}</dt><dd>{item.preferenceCategory ?? "—"}</dd></div>
                              <div><dt>{locale === "it" ? "Codice interno" : "Internal code"}</dt><dd><code>{item.errorCode ?? "—"}</code></dd></div>
                              <div><dt>{locale === "it" ? "Programmato" : "Scheduled"}</dt><dd>{formatDateTime(item.scheduledAt, locale)}</dd></div>
                              <div><dt>{locale === "it" ? "Elaborato" : "Processed"}</dt><dd>{item.attemptedAt ? formatDateTime(item.attemptedAt, locale) : "—"}</dd></div>
                              <div><dt>{locale === "it" ? "Inviata" : "Sent"}</dt><dd>{item.sentAt ? formatDateTime(item.sentAt, locale) : "—"}</dd></div>
                            </dl>
                          </details>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <EmptyState
                    title={locale === "it" ? "Nessun tentativo email" : "No email attempts"}
                    description={locale === "it" ? "I tentativi compariranno qui quando Vivarqo accoderà un messaggio." : "Attempts will appear here when Vivarqo queues an email."}
                  />
                )}
              </div>
            </div>
          )}
        </details>
      </section>
      {toast}
    </div>
  );
}
