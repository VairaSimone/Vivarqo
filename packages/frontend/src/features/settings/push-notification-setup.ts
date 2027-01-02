export type PushPlatform = "ios" | "android" | "desktop" | "other";
export type PushBrowser = "safari" | "firefox" | "edge" | "chrome" | "other";

export interface PushEnvironmentInput {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  displayModeStandalone: boolean;
  legacyStandalone: boolean;
  secureContext: boolean;
  notificationApi: boolean;
  serviceWorkerApi: boolean;
  pushManagerApi: boolean;
}

export interface PushEnvironment {
  platform: PushPlatform;
  browser: PushBrowser;
  installed: boolean;
  requiresHomeScreenInstall: boolean;
  supported: boolean;
}

export function detectPushEnvironment(input: PushEnvironmentInput): PushEnvironment {
  const ios = /iPhone|iPad|iPod/i.test(input.userAgent)
    || (input.platform === "MacIntel" && input.maxTouchPoints > 1);
  const android = /Android/i.test(input.userAgent);
  const platform: PushPlatform = ios ? "ios" : android ? "android"
    : /Windows|Macintosh|Mac OS X|Linux|CrOS/i.test(input.userAgent) ? "desktop" : "other";
  const browser: PushBrowser = /Edg\//i.test(input.userAgent) ? "edge"
    : /Firefox|FxiOS/i.test(input.userAgent) ? "firefox"
    : /Chrome|CriOS|Chromium/i.test(input.userAgent) ? "chrome"
    : /Safari/i.test(input.userAgent) ? "safari" : "other";
  const installed = input.displayModeStandalone || input.legacyStandalone;
  const requiresHomeScreenInstall = platform === "ios" && !installed;
  const supported = !requiresHomeScreenInstall
    && input.secureContext
    && input.notificationApi
    && input.serviceWorkerApi
    && input.pushManagerApi;

  return { platform, browser, installed, requiresHomeScreenInstall, supported };
}

export function getPushPermissionSteps(
  locale: "it" | "en",
  platform: PushPlatform,
  browser: PushBrowser,
): string[] {
  if (locale === "it") {
    if (platform === "ios") {
      return [
        "Apri Impostazioni di iPhone o iPad e vai in Notifiche > Vivarqo.",
        "Attiva Consenti notifiche e scegli come mostrarle.",
        "Torna a Vivarqo e premi di nuovo Attiva notifiche."
      ];
    }
    if (browser === "safari") {
      return [
        "Apri Safari > Impostazioni > Siti web > Notifiche.",
        "Trova Vivarqo e imposta Consenti.",
        "Torna a Vivarqo e ricarica la pagina."
      ];
    }
    if (browser === "firefox") {
      return [
        "Apri le informazioni del sito dall'icona accanto all'indirizzo.",
        "Nelle autorizzazioni del sito, imposta Notifiche su Consenti.",
        "Ricarica Vivarqo."
      ];
    }
    return [
      "Apri le impostazioni del sito dall'icona a sinistra dell'indirizzo.",
      "Apri Autorizzazioni o Impostazioni sito e imposta Notifiche su Consenti.",
      "Ricarica Vivarqo e riprova."
    ];
  }

  if (platform === "ios") {
    return [
      "Open iPhone or iPad Settings and go to Notifications > Vivarqo.",
      "Turn on Allow Notifications and choose how alerts are displayed.",
      "Return to Vivarqo and tap Enable notifications again."
    ];
  }
  if (browser === "safari") {
    return [
      "Open Safari > Settings > Websites > Notifications.",
      "Find Vivarqo and set it to Allow.",
      "Return to Vivarqo and reload the page."
    ];
  }
  if (browser === "firefox") {
    return [
      "Open site information from the icon next to the address.",
      "In site permissions, set Notifications to Allow.",
      "Reload Vivarqo."
    ];
  }
  return [
    "Open site settings from the icon to the left of the address.",
    "Open Site permissions or Site settings and set Notifications to Allow.",
    "Reload Vivarqo and try again."
  ];
}
