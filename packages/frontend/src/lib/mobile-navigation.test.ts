import { describe, expect, it } from "vitest";
import { getMobileNavigationItems } from "./mobile-navigation";

const personal = { isPersonalWorkspace: true, role: null, permissions: null };

describe("contextual mobile navigation", () => {
  it("prioritises the enabled specialist module while keeping the main animal workflows", () => {
    expect(getMobileNavigationItems(["reptiles"], personal).map((item) => item.path))
      .toEqual(["/today", "/reproduction", "/animals", "/feeding"]);
    expect(getMobileNavigationItems(["fish"], personal).map((item) => item.path))
      .toEqual(["/today", "/aquariums", "/animals", "/feeding"]);
    expect(getMobileNavigationItems(["birds"], personal).map((item) => item.path))
      .toEqual(["/today", "/aviaries", "/animals", "/feeding"]);
    expect(getMobileNavigationItems(["dogs_cats"], personal).map((item) => item.path))
      .toEqual(["/today", "/companion-care", "/animals", "/feeding"]);
  });

  it("does not display destinations without effective workspace read access", () => {
    const restricted = { isPersonalWorkspace: false, role: "viewer", permissions: ["animals:read", "ecosystems:read"] };
    expect(getMobileNavigationItems(["fish", "reptiles"], restricted).map((item) => item.path))
      .toEqual(["/today", "/aquariums", "/animals"]);
  });

  it("fails closed before workspace access is known", () => {
    expect(getMobileNavigationItems(["reptiles"], null)).toEqual([]);
  });
});
