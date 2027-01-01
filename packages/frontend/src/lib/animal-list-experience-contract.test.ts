import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readGlobalStyles } from "./readGlobalStyles";

const read = (path: string) => path === "src/styles.css" ? readGlobalStyles() : readFileSync(resolve(process.cwd(), path), "utf8");

describe("animal list experience contract", () => {
  const page = read("src/features/animals/AnimalListPage.tsx");
  const controls = read("src/features/animals/AnimalListControls.tsx");
  const card = read("src/features/animals/AnimalListCard.tsx");
  const ui = read("src/components/ui.tsx");
  const styles = read("src/styles.css");
  const routes = read("../../backend/api/src/modules/animals/animals.routes.ts");
  const tasksRoutes = read("../../backend/api/src/modules/operations/tasks.routes.ts");
  const tasksPage = read("src/features/operations/TasksPage.tsx");

  it("keeps the page header focused on collection counts and one primary create action", () => {
    const header = page.indexOf('<PageHeader');
    const controlsStart = page.indexOf("<AnimalListControls");
    expect(page.slice(header, controlsStart)).toContain("totalAnimalCount");
    expect(page.slice(header, controlsStart)).toContain("activeAnimalCount");
    expect(page.slice(header, controlsStart)).toContain("onClick={openCreate}");
    expect(page.slice(header, controlsStart)).not.toContain("deleteSavedFilter");
    expect(controls).toContain('className="animal-list-search-row"');
    expect(controls).toContain("<ViewSwitcher");
  });

  it("keeps the three main states and common filters distinct from advanced filters", () => {
    expect(controls).toContain('aria-pressed={filters.status === "active"}');
    expect(controls).toContain('aria-pressed={filters.status === "all"}');
    expect(controls).toContain('aria-pressed={filters.status === "archived"}');
    const common = controls.indexOf('className="animal-common-filters"');
    const advanced = controls.indexOf('className="animal-advanced-filter-fields"');
    expect(common).toBeGreaterThan(-1);
    expect(advanced).toBeGreaterThan(common);
    expect(controls).toContain('value={filters.parent}');
    expect(controls).toContain('value={filters.completeness}');
    expect(controls).toContain('value={filters.tagId}');
  });

  it("debounces searchable identifiers, exposes clear and counts removable filter chips", () => {
    expect(page).toContain("}, 300);");
    expect(controls).toContain('aria-label={locale === "it" ? "Cancella ricerca"');
    expect(controls).toContain("filterChips.map");
    expect(page).toContain('clear: () => { setCategory(""); setPage(1); }');
    expect(page).toContain('clear: () => { setStatus("active"); setPage(1); }');
    expect(controls).toContain("onClearAllFilters");
  });

  it("saves and reapplies category and tag filters, with apply and management separated", () => {
    expect(page).toContain("filters: { q, category, species, morph, location, parent: parentFilter, completeness, sex, tagId: tagFilter, status, sort }");
    expect(page).toContain('setCategory(String(value.category ?? ""))');
    expect(page).toContain('setTagFilter(String(value.tagId ?? ""))');
    expect(controls).toContain('locale === "it" ? "Applica" : "Apply"');
    expect(controls).toContain("className=\"animal-saved-filter-management\"");
    expect(controls).toContain("onDeleteSavedFilter(filter.id)");
    expect(page).toContain('onDeleteSavedFilter={(id) => void deleteSavedFilter(id)}');
  });

  it("only exposes bulk actions for a non-empty selection and previews the target animals", () => {
    expect(controls).toContain("selectedAnimalCount > 0");
    expect(controls).toContain("Registra peso/muta (");
    expect(controls).toContain("Assegna etichette (");
    expect(page).toContain("selectedAnimalNames[id] ?? id");
  });

  it("explains exact animal-deletion blockers and how to remove their links", () => {
    expect(page).toContain("ANIMAL_HAS_HISTORY");
    expect(page).toContain("animalDeletionGuidance");
    expect(page).toContain("deletionIssue.blockers.map");
    expect(page).toContain("Rimuovi o scollega ogni elemento indicato");
    expect(routes).toContain('"ANIMAL_HAS_HISTORY"');
    expect(routes).toContain('key: "reminderRules"');
    expect(routes).toContain('key: "transfers"');
    expect(routes).toContain("tx.publicShare.deleteMany");
    expect(routes).not.toContain("animal.originClutchId ? 1");
  });

  it("lets users remove reminder rules to release animal links while preserving their task history", () => {
    expect(tasksPage).toContain("async function removeReminder");
    expect(tasksPage).toContain('api.delete(`/tasks/reminder-rules/${getString(rule, "id")}`)');
    expect(tasksPage).toContain("Rimuovi");
    expect(tasksRoutes).toContain("data: { isEnabled: false, animalId: null }");
  });

  it("provides a full-screen mobile filter sheet and keeps batch-entry columns explicitly scrollable", () => {
    expect(controls).toContain('className="animal-filter-sheet"');
    expect(controls).toContain('backdropClassName="animal-filter-backdrop"');
    expect(page).toContain("animal-bulk-scroll-hint");
    expect(styles).toContain(".animal-filter-sheet.modal-wide");
    expect(styles).toContain("height: 100dvh");
    expect(styles).toContain("bottom: calc(72px + env(safe-area-inset-bottom))");
    expect(styles).toContain(".animal-bulk-table-scroll .data-table { min-width: 940px; }");
  });

  it("keeps animal-card identification and CRUD actions in a compact overflow menu", () => {
    expect(card).toContain("animal-card-domain-details");
    expect(card).toContain("animal-card-menu-items");
    expect(card).toContain('onStatusAction("archive")');
    expect(card).toContain('onStatusAction("delete")');
    expect(page).toContain("<AnimalListCard");
  });

  it("keeps filter changes resetting pagination and clearing saved-filter selection", () => {
    expect(page).toContain("function updateAnimalFilter");
    expect(page).toContain('setSelectedSavedFilterId("")');
    expect(page).toContain("setPage(1)");
  });

  it("allows modal-specific styling without changing the existing modal focus and dismissal contract", () => {
    expect(ui).toContain("backdropClassName?: string");
    expect(ui).toContain("className?: string");
    expect(ui).toContain("focusableSelector");
    expect(ui).toContain('event.key === "Escape"');
  });
});
