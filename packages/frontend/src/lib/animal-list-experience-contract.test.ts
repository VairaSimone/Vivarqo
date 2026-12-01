import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("animal list experience contract", () => {
  const page = read("src/features/animals/AnimalListPage.tsx");
  const ui = read("src/components/ui.tsx");
  const styles = read("src/styles.css");
  const routes = read("../../backend/api/src/modules/animals/animals.routes.ts");

  it("keeps the page header focused on collection counts and one primary create action", () => {
    const header = page.indexOf('<PageHeader');
    const status = page.indexOf('className="animal-status-tabs"');
    expect(page.slice(header, status)).toContain("totalAnimalCount");
    expect(page.slice(header, status)).toContain("activeAnimalCount");
    expect(page.slice(header, status)).toContain("onClick={openCreate}");
    expect(page.slice(header, status)).not.toContain("deleteSavedFilter");
    expect(page).toContain('className="animal-list-search-row"');
    expect(page).toContain("<ViewSwitcher");
  });

  it("keeps the three main states and common filters distinct from advanced filters", () => {
    expect(page).toContain('aria-pressed={status === "active"}');
    expect(page).toContain('aria-pressed={status === "all"}');
    expect(page).toContain('aria-pressed={status === "archived"}');
    const common = page.indexOf('className="animal-common-filters"');
    const advanced = page.indexOf('className="animal-advanced-filter-fields"');
    expect(common).toBeGreaterThan(-1);
    expect(advanced).toBeGreaterThan(common);
    expect(page).toContain("parentFilter");
    expect(page).toContain("completeness");
    expect(page).toContain("tagFilter");
  });

  it("debounces searchable identifiers, exposes clear and counts removable filter chips", () => {
    expect(page).toContain("}, 300);");
    expect(page).toContain('aria-label={locale === "it" ? "Cancella ricerca"');
    expect(page).toContain("activeFilterChips.map");
    expect(page).toContain('clear: () => { setCategory(""); setPage(1); }');
    expect(page).toContain('clear: () => { setStatus("active"); setPage(1); }');
    expect(page).toContain("clearAllFilters");
  });

  it("saves and reapplies category and tag filters, with apply and management separated", () => {
    expect(page).toContain("filters: { q, category, species, morph, location, parent: parentFilter, completeness, sex, tagId: tagFilter, status, sort }");
    expect(page).toContain('setCategory(String(value.category ?? ""))');
    expect(page).toContain('setTagFilter(String(value.tagId ?? ""))');
    expect(page).toContain('locale === "it" ? "Applica" : "Apply"');
    expect(page).toContain("className=\"animal-saved-filter-management\"");
    expect(page).toContain("deleteSavedFilter(filter.id)");
  });

  it("only exposes bulk actions for a non-empty selection and previews the target animals", () => {
    const toolbar = page.indexOf('className="animal-selection-toolbar"');
    expect(toolbar).toBeGreaterThan(-1);
    expect(page.slice(toolbar - 80, toolbar + 900)).toContain("selectedAnimalIds.length > 0");
    expect(page).toContain("selectedAnimalNames[id] ?? id");
    expect(page).toContain("Registra cura (");
    expect(page).toContain("Assegna etichette (");
  });

  it("explains the backend deletion restriction and keeps archive as the history-safe alternative", () => {
    expect(page).toContain("ANIMAL_HAS_HISTORY");
    expect(page).toContain("archivia l'animale");
    expect(routes).toContain('"ANIMAL_HAS_HISTORY"');
    expect(routes).toContain("Archive it instead of deleting it");
  });

  it("provides a full-screen mobile filter sheet and keeps batch-entry columns explicitly scrollable", () => {
    expect(page).toContain('className="animal-filter-sheet"');
    expect(page).toContain('backdropClassName="animal-filter-backdrop"');
    expect(page).toContain("animal-bulk-scroll-hint");
    expect(styles).toContain(".animal-filter-sheet.modal-wide");
    expect(styles).toContain("height: 100dvh");
    expect(styles).toContain("bottom: calc(72px + env(safe-area-inset-bottom))");
    expect(styles).toContain(".animal-bulk-table-scroll .data-table { min-width: 940px; }");
  });

  it("allows modal-specific styling without changing the existing modal focus and dismissal contract", () => {
    expect(ui).toContain("backdropClassName?: string");
    expect(ui).toContain("className?: string");
    expect(ui).toContain("focusableSelector");
    expect(ui).toContain('event.key === "Escape"');
  });
});
