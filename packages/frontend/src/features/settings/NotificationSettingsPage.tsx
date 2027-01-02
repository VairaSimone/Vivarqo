import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../../lib/api";
import { formatDateTime, getString } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import type { NotificationPreferencesDto, PushSubscriptionDto } from "@vivarqo/contracts/settings";
import { translate } from "../../lib/i18n";
import { useResource } from "../../hooks/useResource";
import {
  Alert, Badge, Button, EmptyState, ErrorState, Field, Icon, IconButton,
  Input, LoadingState, PageHeader, Panel, PanelHeader, Select, useToast
} from "../../components/ui";
import { requestConfirmation } from "../../components/GlobalDialogHost";
import { detectPushEnvironment, getPushPermissionSteps, type PushEnvironment } from "./push-notification-setup";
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
type DeferredPwaInstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};
type PwaInstallWindow = Window & { __deferredPwaInstallPrompt?: DeferredPwaInstallPrompt };

type Copy = {
  title: string;
  description: string;
  preferences: string;
  preferencesDescription: string;
  inApp: string;
  inAppDescription: string;
  push: string;
  pushDescription: string;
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
    pushDescription: "Questa preferenza vale per tutti i dispositivi collegati. Usa la procedura qui sopra per attivare le notifiche su questo dispositivo.",
    registerBrowser: "Attiva notifiche su questo dispositivo",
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
    browserUnsupported: "Questo browser non supporta le notifiche push. Prova con una versione aggiornata di Safari, Chrome, Edge o Firefox. Puoi comunque usare il Centro notifiche interno.",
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
    pushDescription: "This preference applies to all connected devices. Use the guide above to enable notifications on this device.",
    registerBrowser: "Enable notifications on this device",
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
    browserUnsupported: "This browser does not support push notifications. Try an up-to-date version of Safari, Chrome, Edge or Firefox. You can still use the in-app notification centre.",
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


function readPushEnvironment(): PushEnvironment {
  const appleNavigator = navigator as Navigator & { standalone?: boolean };
  return detectPushEnvironment({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    displayModeStandalone: window.matchMedia("(display-mode: standalone)").matches,
    legacyStandalone: appleNavigator.standalone === true,
    secureContext: window.isSecureContext,
    notificationApi: "Notification" in window,
    serviceWorkerApi: "serviceWorker" in navigator,
    pushManagerApi: "PushManager" in window
  });
}

async function waitForServiceWorkerReady(locale: Locale, timeoutMs = 12_000): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration();
  if (!existing) {
    throw new Error(locale === "it"
      ? "Vivarqo non ha ancora preparato il servizio notifiche. Ricarica la pagina e riprova."
      : "Vivarqo has not prepared the notification service yet. Reload the page and try again.");
  }
  if (existing.active) return existing;
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      reject(new Error(locale === "it" ? "Il servizio notifiche non è ancora pronto. Ricarica Vivarqo e riprova." : "The notification service is not ready yet. Reload Vivarqo and try again."));
    }, timeoutMs);
    void navigator.serviceWorker.ready.then(
      (registration) => {
        window.clearTimeout(timeout);
        resolve(registration);
      },
      (reason: unknown) => {
        window.clearTimeout(timeout);
        reject(reason);
      }
    );
  });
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
  const [pushEnvironment, setPushEnvironment] = useState<PushEnvironment>(readPushEnvironment);
  const [currentDeviceRegistered, setCurrentDeviceRegistered] = useState(false);
  const [installPromptAvailable, setInstallPromptAvailable] = useState(() => Boolean((window as PwaInstallWindow).__deferredPwaInstallPrompt));
  const [installBusy, setInstallBusy] = useState(false);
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
    const refreshEnvironment = () => {
      setPermission(readBrowserPermission());
      setPushEnvironment(readPushEnvironment());
      setInstallPromptAvailable(Boolean((window as PwaInstallWindow).__deferredPwaInstallPrompt));
    };
    window.addEventListener("focus", refreshEnvironment);
    window.addEventListener("pwa-install-available", refreshEnvironment);
    window.addEventListener("appinstalled", refreshEnvironment);
    document.addEventListener("visibilitychange", refreshEnvironment);
    return () => {
      window.removeEventListener("focus", refreshEnvironment);
      window.removeEventListener("pwa-install-available", refreshEnvironment);
      window.removeEventListener("appinstalled", refreshEnvironment);
      document.removeEventListener("visibilitychange", refreshEnvironment);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function checkCurrentDevice() {
      if (!pushEnvironment.supported || !subscriptions.data) {
        setCurrentDeviceRegistered(false);
        return;
      }
      try {
        const registration = await navigator.serviceWorker.getRegistration();
        const localSubscription = await registration?.pushManager.getSubscription();
        if (cancelled) return;
        setCurrentDeviceRegistered(Boolean(
          localSubscription
          && subscriptions.data?.subscriptions.some((item) => item.endpoint === localSubscription.endpoint)
        ));
      } catch {
        if (!cancelled) setCurrentDeviceRegistered(false);
      }
    }
    void checkCurrentDevice();
    return () => { cancelled = true; };
  }, [pushEnvironment.supported, permission, subscriptions.data]);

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
      const environment = readPushEnvironment();
      setPushEnvironment(environment);
      if (environment.requiresHomeScreenInstall) {
        throw new Error(locale === "it"
          ? "Prima aggiungi Vivarqo alla schermata Home e aprilo dalla nuova icona."
          : "First add Vivarqo to your Home Screen and open it from the new icon.");
      }
      if (!environment.supported) {
        setPermission("unsupported");
        throw new Error(text.browserUnsupported);
      }

      // The permission prompt must be opened immediately from this click.
      const permissionPromise = Notification.permission === "granted"
        ? Promise.resolve<NotificationPermission>("granted")
        : Notification.requestPermission();

      const [key, grantedPermission] = await Promise.all([
        api.get<{ publicKey: string | null }>("/push/public-key"),
        permissionPromise
      ]);
      setPermission(grantedPermission);
      if (grantedPermission !== "granted") {
        throw new Error(grantedPermission === "denied"
          ? text.permissionDeniedDescription
          : text.pushEnableError);
      }
      if (!key.publicKey) throw new Error(text.pushNotConfigured);

      const registration = await waitForServiceWorkerReady(locale);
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
      setCurrentDeviceRegistered(true);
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

  async function installVivarqo() {
    const target = window as PwaInstallWindow;
    const prompt = target.__deferredPwaInstallPrompt;
    if (!prompt || installBusy) return;
    setInstallBusy(true);
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      delete target.__deferredPwaInstallPrompt;
      setInstallPromptAvailable(false);
      show(choice.outcome === "accepted"
        ? (locale === "it" ? "Vivarqo è stato aggiunto alle app del dispositivo." : "Vivarqo was added to your apps.")
        : (locale === "it" ? "Puoi installare Vivarqo anche più tardi." : "You can install Vivarqo later."), "info");
    } catch {
      setError(locale === "it" ? "Non è stato possibile aprire la procedura di installazione." : "The installation prompt could not be opened.");
    } finally {
      setInstallBusy(false);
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
  const permissionUnsupported = !pushEnvironment.supported && !pushEnvironment.requiresHomeScreenInstall;
  const pushConnectedOnThisDevice = currentDeviceRegistered && values.pushEnabled && permission === "granted";
  const canTest = values.pushEnabled && (subscriptions.data?.subscriptions.length ?? 0) > 0 && !testBusy;

  return (
    <div className="page-stack notification-settings-page">
      <PageHeader
        eyebrow={t("navPreferences")}
        title={text.title}
        description={text.description}
      />

      <Panel className="notification-push-setup">
        <div className="notification-push-setup-heading">
          <div>
            <h2>{locale === "it" ? "Configura le notifiche su questo dispositivo" : "Set up notifications on this device"}</h2>
            <p>{locale === "it"
              ? "Ti guidiamo noi: bastano pochi passaggi e Vivarqo potrà avvisarti anche quando non è aperto."
              : "We will guide you through it. A few steps are all it takes for Vivarqo to alert you when it is not open."}</p>
          </div>
          {pushConnectedOnThisDevice && <Badge tone="success">{locale === "it" ? "Dispositivo collegato" : "Device connected"}</Badge>}
        </div>

        {pushEnvironment.requiresHomeScreenInstall ? (
          <div className="notification-push-setup-ios">
            <Alert tone="info">
              <div>
                <strong>{locale === "it" ? "Su iPhone e iPad serve prima aggiungere Vivarqo alla schermata Home" : "On iPhone and iPad, add Vivarqo to the Home Screen first"}</strong>
                <p>{locale === "it"
                  ? "È un requisito di Apple: le notifiche push funzionano nella versione web app installata, non nella normale scheda di Safari."
                  : "This is an Apple requirement: web push works in the installed Home Screen web app, not in a normal Safari tab."}</p>
              </div>
            </Alert>
            <ol>
              <li>{locale === "it" ? "Apri Vivarqo in Safari." : "Open Vivarqo in Safari."}</li>
              <li>{locale === "it" ? "Tocca Menu pagina o Condividi, poi scegli Aggiungi alla schermata Home." : "Tap the Page menu or Share, then choose Add to Home Screen."}</li>
              <li>{locale === "it" ? "Attiva Apri come app Web, se compare, poi tocca Aggiungi." : "Turn on Open as Web App, if shown, then tap Add."}</li>
            </ol>
            <p className="notification-push-setup-note">{locale === "it"
              ? "Importante: dopo averla aggiunta, chiudi Safari e apri Vivarqo dalla nuova icona. Da lì potrai premere Attiva notifiche."
              : "Important: after adding it, close Safari and open Vivarqo from the new icon. Then you can tap Enable notifications."}</p>
          </div>
        ) : !pushEnvironment.supported ? (
          <Alert tone="warning">{pushEnvironment.platform === "ios" && pushEnvironment.installed
            ? (locale === "it"
                ? "Aggiorna iOS o iPadOS alla versione 16.4 o successiva per usare le notifiche push. Puoi comunque usare il Centro notifiche interno."
                : "Update iOS or iPadOS to version 16.4 or later to use push notifications. You can still use the in-app notification centre.")
            : text.browserUnsupported}</Alert>
        ) : permissionDenied ? (
          <div className="notification-permission-help">
            <Alert tone="warning">
              <div>
                <strong>{text.permissionDeniedTitle}</strong>
                <p>{text.permissionDeniedDescription}</p>
                <ol>{getPushPermissionSteps(locale, pushEnvironment.platform, pushEnvironment.browser).map((step) => <li key={step}>{step}</li>)}</ol>
              </div>
            </Alert>
            <Button type="button" variant="secondary" disabled={pushBusy} onClick={() => {
              const nextPermission = readBrowserPermission();
              setPermission(nextPermission);
              setPushEnvironment(readPushEnvironment());
              if (nextPermission !== "denied") void enablePush();
            }}>
              {locale === "it" ? "Ho aggiornato il permesso, riprova" : "I updated the permission, try again"}
            </Button>
          </div>
        ) : pushConnectedOnThisDevice ? (
          <div className="notification-push-setup-connected">
            <Alert tone="success">
              {locale === "it"
                ? "Questo dispositivo è collegato e le notifiche push sono attive."
                : "This device is connected and push notifications are enabled."}
            </Alert>
            <Button type="button" variant="secondary" onClick={() => void testPush()} disabled={!canTest}>
              <Icon name="bell" size={16} />
              {testBusy
                ? (locale === "it" ? "Invio test…" : "Sending test…")
                : (locale === "it" ? "Invia una notifica di prova" : "Send a test notification")}
            </Button>
          </div>
        ) : (
          <div className="notification-push-setup-actions">
            {permission === "granted" && currentDeviceRegistered && !values.pushEnabled && (
              <Alert tone="info">
                {locale === "it"
                  ? "Il dispositivo è già collegato, ma le notifiche push sono disattivate nelle preferenze Vivarqo."
                  : "This device is already connected, but push notifications are disabled in your Vivarqo preferences."}
              </Alert>
            )}
            <Button type="button" onClick={() => void enablePush()} disabled={pushBusy}>
              <Icon name="bell" size={16} />
              {pushBusy
                ? (locale === "it" ? "Attivazione…" : "Enabling…")
                : permission === "granted"
                  ? (locale === "it" ? "Completa il collegamento" : "Complete device setup")
                  : text.registerBrowser}
            </Button>
          </div>
        )}

        {installPromptAvailable && !pushEnvironment.requiresHomeScreenInstall && (
          <div className="notification-push-install-option">
            <p>{locale === "it"
              ? "Facoltativo: installa Vivarqo per trovarlo più facilmente tra le app. Non è necessario per attivare le notifiche su questo browser."
              : "Optional: install Vivarqo to find it more easily among your apps. Installation is not required to enable notifications in this browser."}</p>
            <Button type="button" variant="secondary" onClick={() => void installVivarqo()} disabled={installBusy}>
              {installBusy
                ? (locale === "it" ? "Apertura…" : "Opening…")
                : (locale === "it" ? "Installa Vivarqo" : "Install Vivarqo")}
            </Button>
          </div>
        )}
      </Panel>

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
