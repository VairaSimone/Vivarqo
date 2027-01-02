import { describe, expect, it } from "vitest";
import { detectPushEnvironment, getPushPermissionSteps } from "./push-notification-setup";

const base = {
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36",
  platform: "Win32",
  maxTouchPoints: 0,
  displayModeStandalone: false,
  legacyStandalone: false,
  secureContext: true,
  notificationApi: true,
  serviceWorkerApi: true,
  pushManagerApi: true,
};

describe("push setup environment", () => {
  it("requires an iPhone web app to be added to the Home Screen first", () => {
    const result = detectPushEnvironment({
      ...base,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1",
      platform: "iPhone",
    });
    expect(result).toMatchObject({
      platform: "ios",
      browser: "safari",
      installed: false,
      requiresHomeScreenInstall: true,
      supported: false,
    });
  });

  it("supports Web Push in an installed iOS web app", () => {
    const result = detectPushEnvironment({
      ...base,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1",
      platform: "iPhone",
      displayModeStandalone: true,
    });
    expect(result).toMatchObject({
      platform: "ios",
      installed: true,
      requiresHomeScreenInstall: false,
      supported: true,
    });
  });

  it("recognises iPadOS desktop-mode devices with touch input", () => {
    const result = detectPushEnvironment({
      ...base,
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15",
      platform: "MacIntel",
      maxTouchPoints: 5,
      displayModeStandalone: false,
    });
    expect(result.platform).toBe("ios");
    expect(result.requiresHomeScreenInstall).toBe(true);
  });

  it("does not require installation on Android or desktop browsers", () => {
    const android = detectPushEnvironment({
      ...base,
      userAgent: "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36",
      platform: "Linux armv8l",
    });
    const desktop = detectPushEnvironment(base);
    expect(android).toMatchObject({ platform: "android", supported: true, requiresHomeScreenInstall: false });
    expect(desktop).toMatchObject({ platform: "desktop", supported: true, requiresHomeScreenInstall: false });
  });

  it("fails closed when the page is not a secure context or lacks a required API", () => {
    expect(detectPushEnvironment({ ...base, secureContext: false }).supported).toBe(false);
    expect(detectPushEnvironment({ ...base, pushManagerApi: false }).supported).toBe(false);
  });
});

describe("push permission recovery instructions", () => {
  it("provides iPhone-specific steps instead of generic browser instructions", () => {
    expect(getPushPermissionSteps("it", "ios", "safari")).toEqual([
      "Apri Impostazioni di iPhone o iPad e vai in Notifiche > Vivarqo.",
      "Attiva Consenti notifiche e scegli come mostrarle.",
      "Torna a Vivarqo e premi di nuovo Attiva notifiche."
    ]);
  });

  it("provides browser-specific Safari instructions", () => {
    expect(getPushPermissionSteps("en", "desktop", "safari")[0]).toContain("Safari");
  });
});
