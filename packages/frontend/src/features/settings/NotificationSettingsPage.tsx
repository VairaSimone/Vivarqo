import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../../lib/api";
import { formatDateTime, getString } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import type { NotificationPreferencesDto, PushSubscriptionDto } from "@vivarqo/contracts/settings";
import { translate } from "../../lib/i18n";
import { useResource } from "../../hooks/useResource";
import {
  Alert, Button, EmptyState, ErrorState, Field, Icon, IconButton,
  Input, LoadingState, PageHeader, Panel, PanelHeader, Select, useToast
} from "../../components/ui";
import { requestConfirmation } from "../../components/GlobalDialogHost";
import "./NotificationSettingsPage.css";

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
  pushBrowserNote: string;
  registerBrowser: string;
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
    preferencesDescription: "Tutti i canali e le categorie sono attivi per impostazione predefinita. Puoi disattivarli in qualsiasi momento.",
    inApp: "Centro notifiche",
    inAppDescription: "Salva gli avvisi nella inbox interna di Vivarqo, consultabile dall'app.",
    push: "Notifiche push",
    pushDescription: "Preferenza attiva per impostazione predefinita. Per ricevere gli avvisi su ciascun browser devi collegarlo una volta e autorizzare le notifiche.",
    pushBrowserNote: "Il permesso del browser è richiesto separatamente su ogni dispositivo e non viene richiesto automaticamente.",
    registerBrowser: "Collega questo browser",
    email: "Promemoria via email",
    emailDescription: "Invia all'indirizzo verificato del tuo account i promemoria delle attività quando raggiungono la scadenza. Le attività già scadute prima dell'attivazione non vengono inviate retroattivamente.",
    emailVerificationRequired: "Verifica l'indirizzo del tuo account per poter ricevere i promemoria via email.",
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
    preferencesDescription: "All channels and categories are enabled by default. You can turn any of them off at any time.",
    inApp: "Notification centre",
    inAppDescription: "Save alerts in Vivarqo's in-app inbox, available from the application.",
    push: "Push notifications",
    pushDescription: "Enabled by default. To receive alerts in each browser, connect it once and grant notification permission.",
    pushBrowserNote: "Browser permission is requested separately on each device and is never requested automatically.",
    registerBrowser: "Connect this browser",
    email: "Email reminders",
    emailDescription: "Send task reminders to your verified account email address when they become due. Tasks that were already overdue before activation are not sent retroactively.",
    emailVerificationRequired: "Verify your account email address to receive email reminders.",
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
  const [values, setValues] = useState<NotificationSettingsValues>({
    inAppEnabled: true,
    pushEnabled: true,
    emailEnabled: true,
    serviceEmailEnabled: true,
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

              {values.pushEnabled && (
                <div className="notification-push-register">
                  <small>{text.pushBrowserNote}</small>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void enablePush()}
                    disabled={pushBusy || permissionUnsupported}
                  >
                    <Icon name="bell" size={16} />
                    {text.registerBrowser}
                  </Button>
                </div>
              )}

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

      {toast}
    </div>
  );
}
