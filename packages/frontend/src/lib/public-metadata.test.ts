import { describe, expect, it } from "vitest";
import { localeFromPathname, publicMetadataForLocale } from "./public-metadata";

describe("localised public metadata", () => {
  it("provides Italian landing metadata with a canonical URL and software structured data", () => {
    const values = publicMetadataForLocale("it");
    expect(values.title.toLowerCase()).toContain("gestionale");
    expect(values.description).toContain("allevatori");
    expect(values.manifestUrl).toBe("/manifest.webmanifest");
    expect(values.socialLocale).toBe("it_IT");
    expect(values.canonicalUrl).toBe("https://vivarqo.it/");
    expect(values.englishAlternateUrl).toBe("https://vivarqo.it/en/");
    expect(values.robots).toContain("index");
    expect(values.structuredData?.["@type"]).toBe("SoftwareApplication");
  });

  it("provides an independent English landing URL and metadata", () => {
    const values = publicMetadataForLocale("en", "/en/");
    expect(values.title).toContain("Animal");
    expect(values.description).toContain("Manage reptiles");
    expect(values.manifestUrl).toBe("/manifest.en.webmanifest");
    expect(values.socialLocale).toBe("en_GB");
    expect(values.canonicalUrl).toBe("https://vivarqo.it/en/");
    expect(values.italianAlternateUrl).toBe("https://vivarqo.it/");
  });

  it("detects an explicit language prefix without guessing for unprefixed paths", () => {
    expect(localeFromPathname("/en/help/")).toBe("en");
    expect(localeFromPathname("/it/help/")).toBe("it");
    expect(localeFromPathname("/help/")).toBeNull();
    expect(localeFromPathname("/en/login?next=%2Ftoday")).toBe("en");
  });

  it("generates canonical and reciprocal alternates for localized legal pages", () => {
    const italian = publicMetadataForLocale("it", "/legal/privacy/");
    const english = publicMetadataForLocale("en", "/en/legal/privacy/");
    expect(italian.canonicalUrl).toBe("https://vivarqo.it/legal/privacy/");
    expect(italian.englishAlternateUrl).toBe("https://vivarqo.it/en/legal/privacy/");
    expect(english.canonicalUrl).toBe("https://vivarqo.it/en/legal/privacy/");
    expect(english.italianAlternateUrl).toBe("https://vivarqo.it/legal/privacy/");
    expect(italian.indexable).toBe(true);
  });

  it("marks private application and shared animal URLs as non-indexable", () => {
    expect(publicMetadataForLocale("it", "/today").robots).toBe("noindex,nofollow");
    expect(publicMetadataForLocale("it", "/public/animals/share-token").indexable).toBe(false);
    expect(publicMetadataForLocale("it", "/public/animals/share-token").canonicalUrl).toBeNull();
    expect(publicMetadataForLocale("it", "/", true).indexable).toBe(false);
    expect(publicMetadataForLocale("it", "/help", true).indexable).toBe(true);
  });

  it("uses the Italian root URL as the x-default locale target", () => {
    expect(publicMetadataForLocale("en").italianAlternateUrl).toBe("https://vivarqo.it/");
  });
});
