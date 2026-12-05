import { describe, expect, it } from "vitest";
import { AppError } from "../src/errors/app-error.js";
import { assertRolePermission, isWorkspaceRoute } from "../src/modules/auth/workspace-access.js";

function expectDeniedWithPermissions(role: string, method: string, path: string, permissions: string[], body?: unknown) {
  try {
    assertRolePermission(role, method, path, body, permissions);
    throw new Error("Expected workspace permission denial");
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ statusCode: 403, code: "WORKSPACE_PERMISSION_DENIED" });
  }
}

function expectDenied(role: string, method: string, path: string, body?: unknown) {
  try {
    assertRolePermission(role, method, path, body);
    throw new Error("Expected workspace permission denial");
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ statusCode: 403, code: "WORKSPACE_PERMISSION_DENIED" });
  }
}

describe("workspace role permissions", () => {
  it("keeps viewers read-only", () => {
    expect(() => assertRolePermission("viewer", "GET", "/animals")).not.toThrow();
    expect(() => assertRolePermission("viewer", "POST", "/genetics/calculate")).not.toThrow();
    expectDenied("unknown", "GET", "/animals");
    expectDenied("viewer", "POST", "/animals");
    expectDenied("viewer", "PATCH", "/tasks/123");
  });

  it("allows operators to manage husbandry but not genetics, reproduction or administration", () => {
    expect(() => assertRolePermission("operator", "POST", "/feeding-sessions")).not.toThrow();
    expect(() => assertRolePermission("operator", "POST", "/care-records/bulk")).not.toThrow();
    expect(() => assertRolePermission("operator", "PATCH", "/aquariums/00000000-0000-4000-8000-000000000001")).not.toThrow();
    expect(() => assertRolePermission("operator", "DELETE", "/aviaries/00000000-0000-4000-8000-000000000001")).not.toThrow();
    expect(() => assertRolePermission("operator", "POST", "/companion-care")).not.toThrow();
    expect(() => assertRolePermission("operator", "PATCH", "/birds/00000000-0000-4000-8000-000000000001/profile")).not.toThrow();
    expect(() => assertRolePermission("operator", "PATCH", "/aviary-maintenance/00000000-0000-4000-8000-000000000001")).not.toThrow();
    expect(() => assertRolePermission("operator", "PATCH", "/quarantines/00000000-0000-4000-8000-000000000001")).not.toThrow();
    expect(() => assertRolePermission("operator", "PATCH", "/aquarium-treatments/00000000-0000-4000-8000-000000000001")).not.toThrow();
    expectDenied("operator", "POST", "/bird-breeding-pairs");
    expectDenied("viewer", "PATCH", "/aquariums/00000000-0000-4000-8000-000000000001");
    expectDenied("breeding", "DELETE", "/aviaries/00000000-0000-4000-8000-000000000001");
    expect(() => assertRolePermission("operator", "PATCH", "/animals/123/weights")).not.toThrow();
    expect(() => assertRolePermission("operator", "POST", "/animals/locations")).not.toThrow();
    expect(() => assertRolePermission("operator", "PATCH", "/animals/123", { notes: "routine care" })).not.toThrow();
    expectDenied("operator", "PATCH", "/animals/123", { morph: "Albino", geneticsNotes: "carrier" });
    expectDenied("operator", "POST", "/animals", { motherAnimalId: "00000000-0000-4000-8000-000000000001" });
    expectDenied("operator", "POST", "/animals/bulk", { animals: [{ name: "A", morph: "Pastel" }] });
    expectDenied("operator", "POST", "/animals/123/genetic-traits");
    expectDenied("operator", "POST", "/reproduction-cycles");
    expectDenied("operator", "POST", "/documents");
    expectDenied("operator", "POST", "/animals/123/transfers");
  });

  it("limits breeding collaborators to reproduction and genetics changes", () => {
    expect(() => assertRolePermission("breeding", "POST", "/reproduction-cycles")).not.toThrow();
    expect(() => assertRolePermission("breeding", "POST", "/bird-breeding-pairs")).not.toThrow();
    expect(() => assertRolePermission("breeding", "POST", "/genetics/calculate")).not.toThrow();
    expect(() => assertRolePermission("breeding", "PATCH", "/animals/123/genetic-traits")).not.toThrow();
    expectDenied("breeding", "PATCH", "/animals/123");
    expectDenied("breeding", "POST", "/feeding-sessions");
  });

  it("routes companion reproduction and litter APIs through shared-workspace authorization", () => {
    const paths = [
      "/companion-reproductions",
      "/companion-reproductions/00000000-0000-4000-8000-000000000001",
      "/companion-litters",
      "/companion-litters/00000000-0000-4000-8000-000000000001",
      "/companion-litter-puppies/00000000-0000-4000-8000-000000000001",
      "/companion-litter-puppies/00000000-0000-4000-8000-000000000001/weights",
      "/companion-litter-puppies/00000000-0000-4000-8000-000000000001/events",
      "/companion-litter-puppies/00000000-0000-4000-8000-000000000001/convert",
    ];
    for (const path of paths) expect(isWorkspaceRoute(path), path).toBe(true);
    expect(isWorkspaceRoute("/billing/subscription")).toBe(false);
  });

  it("assigns companion reproduction and litter management to reproduction permissions", () => {
    const paths: Array<[string, string]> = [
      ["GET", "/companion-reproductions"],
      ["POST", "/companion-reproductions"],
      ["PATCH", "/companion-reproductions/00000000-0000-4000-8000-000000000001"],
      ["GET", "/companion-litters"],
      ["GET", "/companion-litters/00000000-0000-4000-8000-000000000001"],
      ["PATCH", "/companion-litter-puppies/00000000-0000-4000-8000-000000000001"],
      ["POST", "/companion-litter-puppies/00000000-0000-4000-8000-000000000001/weights"],
      ["POST", "/companion-litter-puppies/00000000-0000-4000-8000-000000000001/events"],
      ["POST", "/companion-litter-puppies/00000000-0000-4000-8000-000000000001/convert"],
    ];
    for (const [method, path] of paths) {
      expect(() => assertRolePermission("breeding", method, path)).not.toThrow();
    }
    expect(() => assertRolePermission("admin", "POST", "/companion-litter-puppies/00000000-0000-4000-8000-000000000001/events", undefined, ["reproduction:write"])).not.toThrow();
    expectDeniedWithPermissions("admin", "POST", "/companion-litter-puppies/00000000-0000-4000-8000-000000000001/events", ["companion:write"]);
    expectDenied("operator", "POST", "/companion-reproductions");
    expectDenied("operator", "PATCH", "/companion-litter-puppies/00000000-0000-4000-8000-000000000001");
  });

  it("allows administrators to manage operational data but never finance or full exports", () => {
    expect(() => assertRolePermission("admin", "POST", "/documents")).not.toThrow();
    expect(() => assertRolePermission("admin", "POST", "/inventory/items")).not.toThrow();
    expectDenied("admin", "GET", "/finance/entries");
    expectDenied("admin", "POST", "/exports");
  });

  it("enforces explicit per-area overrides and protects dossier access", () => {
    const permissions = ["animals:read", "tasks:read", "tasks:write", "genetics:read"];
    expect(() => assertRolePermission("viewer", "GET", "/animals", undefined, permissions)).not.toThrow();
    expectDeniedWithPermissions("admin", "POST", "/animals", permissions);
    expect(() => assertRolePermission("operator", "POST", "/tasks", undefined, permissions)).not.toThrow();
    expect(() => assertRolePermission("operator", "POST", "/care-records/bulk", undefined, ["care:write"])).not.toThrow();
    expectDeniedWithPermissions("admin", "GET", "/documents", permissions);
    expectDeniedWithPermissions("admin", "GET", "/animals/00000000-0000-4000-8000-000000000001/dossier", permissions);
    const dossierRead = ["animals:read", "care:read", "health:read", "reproduction:read", "genetics:read", "documents:read"];
    expect(() => assertRolePermission("viewer", "GET", "/animals/00000000-0000-4000-8000-000000000001/dossier", undefined, dossierRead)).not.toThrow();
    expectDeniedWithPermissions("admin", "POST", "/tasks", ["tasks:read"]);
    expectDeniedWithPermissions("admin", "PATCH", "/animals/00000000-0000-4000-8000-000000000001", ["animals:write"], { morph: "Pastel" });
    expect(() => assertRolePermission("admin", "GET", "/animals/00000000-0000-4000-8000-000000000001/health-records", undefined, ["health:read"])).not.toThrow();
    expectDeniedWithPermissions("admin", "GET", "/finance/entries", ["finance:read", "finance:write"]);
  });

  it("does not let any collaborator role access financial data", () => {
    for (const role of ["admin", "operator", "breeding", "viewer"]) {
      expectDenied(role, "GET", "/finance/summary");
      expectDenied(role, "POST", "/finance/entries");
    }
  });
});
