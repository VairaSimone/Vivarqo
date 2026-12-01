import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./theme.css";
import "./styles.css";

type DeferredPwaPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }> };
const pwaWindow = window as Window & { __deferredPwaInstallPrompt?: DeferredPwaPrompt };
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  pwaWindow.__deferredPwaInstallPrompt = event as DeferredPwaPrompt;
  window.dispatchEvent(new Event("pwa-install-available"));
});
window.addEventListener("appinstalled", () => { delete pwaWindow.__deferredPwaInstallPrompt; });

const root = document.getElementById("root");
if (!root) throw new Error("Vivarqo root element was not found");
createRoot(root).render(<StrictMode><App /></StrictMode>);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js", { scope: "/" }).then((registration) => {
      console.info("[Vivarqo PWA] Service worker registered.", {
        scope: registration.scope,
        active: registration.active?.state ?? null,
        waiting: registration.waiting?.state ?? null,
        installing: registration.installing?.state ?? null,
      });
      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;
        installing?.addEventListener("statechange", () => console.info("[Vivarqo PWA] Service worker state:", installing.state));
      });
    }).catch((error: unknown) => {
      console.error("[Vivarqo PWA] Service worker registration failed.", error);
    });
  }, { once: true });
}
