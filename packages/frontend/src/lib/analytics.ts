import { hasOptionalCookieConsent } from "./cookieConsent";

const UMAMI_SERVICE_ID = "umami-analytics";
const TRACKER_SCRIPT_ID = "vivarqo-umami-tracker";
const TRACKER_SCRIPT_PATH = "/umami/script.js";
const TRACKER_HOST_PATH = "/umami";
const SAFE_PUBLIC_ROUTES = new Set([
  "/",
  "/help",
  "/login",
  "/register",
  "/legal/privacy",
  "/legal/cookies",
  "/legal/terms",
  "/legal/accessibility",
]);
const UTM_PARAMETERS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const;

type TrackerPayload = Record<string, unknown>;
type UmamiTracker = {
  track: (callback: (properties: TrackerPayload) => TrackerPayload) => void;
};

declare global {
  interface Window {
    umami?: UmamiTracker;
  }
}

let lastPageviewKey = "";

function safePageUrl(path: string): string | null {
  const [pathname, query = ""] = path.split("?", 2);
  if (!SAFE_PUBLIC_ROUTES.has(pathname)) return null;

  const incoming = new URLSearchParams(query);
  const safe = new URLSearchParams();
  for (const key of UTM_PARAMETERS) {
    const value = incoming.get(key);
    if (!value || value.length > 80 || /[@/:?#\\\\]/.test(value)) continue;
    // UTM labels are campaign identifiers, not free text. Reject email/URL-shaped values
    // and keep only compact labels; never forward arbitrary query parameters.
    const normalized = value.replace(/[^A-Za-z0-9._~-]/g, "").slice(0, 60);
    if (normalized) safe.set(key, normalized);
  }
  const suffix = safe.toString();
  return suffix ? pathname + "?" + suffix : pathname;
}

function safeReferrer(): string {
  if (!document.referrer) return "";
  try {
    const referrer = new URL(document.referrer);
    return referrer.origin === window.location.origin && SAFE_PUBLIC_ROUTES.has(referrer.pathname)
      ? referrer.origin + referrer.pathname
      : referrer.origin;
  } catch {
    return "";
  }
}

function removeTracker(): void {
  document.getElementById(TRACKER_SCRIPT_ID)?.remove();
  delete window.umami;
  lastPageviewKey = "";
}

function trackCurrentPageview(path: string): void {
  if (!hasOptionalCookieConsent(UMAMI_SERVICE_ID)) return;
  const url = safePageUrl(path);
  if (!url || !window.umami) return;

  const title = document.title.slice(0, 200);
  const key = url + "|" + title;
  if (key === lastPageviewKey) return;

  window.umami.track((properties) => ({
    ...properties,
    url,
    title,
    referrer: safeReferrer(),
  }));
  lastPageviewKey = key;
}

function loadTracker(path: string): void {
  if (!hasOptionalCookieConsent(UMAMI_SERVICE_ID)) {
    removeTracker();
    return;
  }

  if (window.umami) {
    trackCurrentPageview(path);
    return;
  }

  const existing = document.getElementById(TRACKER_SCRIPT_ID) as HTMLScriptElement | null;
  if (existing) return;

  const websiteId = import.meta.env.VITE_UMAMI_WEBSITE_ID?.trim();
  if (!websiteId) return;

  const script = document.createElement("script");
  script.id = TRACKER_SCRIPT_ID;
  script.defer = true;
  script.src = TRACKER_SCRIPT_PATH;
  script.dataset.websiteId = websiteId;
  script.dataset.hostUrl = window.location.origin + TRACKER_HOST_PATH;
  script.dataset.autoTrack = "false";
  script.dataset.domains = window.location.hostname;
  script.addEventListener("load", () => {
    // The tracker can finish loading after consent was revoked or the visitor navigated
    // to a route outside the public allowlist. Fail closed in both cases.
    const currentPath = window.location.pathname + window.location.search;
    if (hasOptionalCookieConsent(UMAMI_SERVICE_ID) && safePageUrl(currentPath)) {
      trackCurrentPageview(currentPath);
    } else {
      removeTracker();
    }
  }, { once: true });
  script.addEventListener("error", () => script.remove(), { once: true });
  document.head.appendChild(script);
}

/** Loads Umami only after opt-in and sends manual pageviews for allowlisted public routes. */
export function syncUmamiPageview(path: string): void {
  if (!hasOptionalCookieConsent(UMAMI_SERVICE_ID)) {
    removeTracker();
    return;
  }

  if (!safePageUrl(path)) {
    removeTracker();
    return;
  }

  loadTracker(path);
}

/** Sends a small custom event only when consent is active and the current route is public. */
export function trackUmamiEvent(name: string, data: Record<string, string | number | boolean> = {}): void {
  if (!hasOptionalCookieConsent(UMAMI_SERVICE_ID) || !window.umami) return;
  const url = safePageUrl(window.location.pathname + window.location.search);
  if (!url) return;

  // Allow only the two reviewed funnel events and the coarse plan label. This
  // prevents a future call site from accidentally sending arbitrary form/user data.
  if (name !== "signup_cta_clicked" && name !== "registration_submitted") return;
  const plan = data.plan;
  const safeData = plan === "free" || plan === "monthly" || plan === "annual" ? { plan } : {};

  const title = document.title.slice(0, 200);
  window.umami.track((properties) => ({
    ...properties,
    url,
    title,
    referrer: safeReferrer(),
    name,
    data: safeData,
  }));
}

/** Exposed for tests; it does not read or write browser storage. */
export function isUmamiTrackableRoute(path: string): boolean {
  return safePageUrl(path) !== null;
}
