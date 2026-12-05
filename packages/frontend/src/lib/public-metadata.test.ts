import { describe, expect, it } from "vitest";
import { publicMetadataForLocale } from "./public-metadata";

describe("localised public metadata", () => {
  it("provides Italian SEO and manifest metadata", () => {
    const values = publicMetadataForLocale("it");
    expect(values.title).toContain("gestionale");
    expect(values.description).toContain("allevatori");
    expect(values.manifestUrl).toBe("/manifest.webmanifest");
    expect(values.socialLocale).toBe("it_IT");
  });

  it("provides complete English SEO and manifest metadata", () => {
    const values = publicMetadataForLocale("en");
    expect(values.title).toContain("Animal");
    expect(values.description).toContain("Manage animal profiles");
    expect(values.manifestUrl).toBe("/manifest.en.webmanifest");
    expect(values.socialLocale).toBe("en_GB");
  });
});
