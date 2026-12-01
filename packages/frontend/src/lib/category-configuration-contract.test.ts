import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("account animal category configuration contract", () => {
  const page = read("src/features/AccountCategoriesPage.tsx");
  const styles = read("src/styles.css");
  const app = read("src/app/App.tsx");
  const shell = read("src/layouts/AppShell.tsx");
  const api = read("../../backend/api/src/modules/onboarding/onboarding.routes.ts");

  it("uses only the four categories supported by the API", () => {
    for (const id of ["reptiles", "fish", "birds", "dogs_cats"]) {
      expect(page).toContain('id: "' + id + '"');
    }
    expect(api).toContain('["reptiles", "fish", "birds", "dogs_cats"]');
  });

  it("uses checkbox cards and previews only the menu entries exposed by the sidebar", () => {
    expect(page).toContain('type="checkbox"');
    expect(page).toContain('aria-labelledby="category-options-title"');
    for (const label of ["Riproduzione", "Genetica", "Acquari", "Voliere", "Cura e salute"]) {
      expect(page).toContain(label);
    }
    expect(shell).toContain('path: "/genetics"');
    expect(shell).toContain('path: "/aquariums"');
    expect(shell).toContain('path: "/aviaries"');
    expect(shell).toContain('path: "/companion-care"');
  });

  it("explains the minimum selection and the verified data-retention behavior", () => {
    expect(api).toContain("animalCategories: parsed.data.categories");
    expect(api).not.toContain("deleteMany");
    expect(page).toContain("Devi selezionare almeno una categoria.");
    expect(page).toContain("Le schede degli animali e i registri restano memorizzati");
    expect(page).toContain("non modifica le schede degli animali o i registri già salvati");
  });

  it("separates onboarding continuation from settings save and refreshes the sidebar in place", () => {
    expect(page).toContain('isSetup ? (english ? "Continue" : "Continua")');
    expect(page).toContain('english ? "Save changes" : "Salva modifiche"');
    expect(page).toContain("onSaved?.()");
    expect(app).toContain("categoryNavigationRevision");
    expect(shell).toContain("[path, categoryNavigationRevision]");
  });

  it("keeps settings in the standard page hierarchy and avoids sticky mobile actions", () => {
    expect(page).toContain("<PageHeader");
    expect(page).toContain('<details className="category-menu-summary">');
    expect(styles).toContain("@media (max-width: 390px)");
    expect(styles).toContain(".category-option-grid { grid-template-columns: minmax(0, 1fr); }");
    expect(styles).not.toContain(".category-config-actions { position: sticky");
    expect(styles).toContain("env(safe-area-inset-bottom)");
  });
});
