import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readGlobalStyles } from "./readGlobalStyles";

const read = (path: string) => path === "src/styles.css" ? readGlobalStyles() : readFileSync(resolve(process.cwd(), path), "utf8");

describe("animal detail experience contract", () => {
  const page = read("src/features/animals/AnimalDetailPage.tsx");
  const growth = read("src/features/animals/WeightGrowthPanel.tsx");
  const styles = read("src/styles.css");

  it("keeps the hero focused on identity and one primary edit action", () => {
    const heroStart = page.indexOf('<section className="animal-hero">');
    const heroEnd = page.indexOf('<section className="animal-operational-context">', heroStart);
    const hero = page.slice(heroStart, heroEnd);
    expect(hero).toContain("<h1>{animalName}</h1>");
    expect(hero).toContain("Modifica scheda");
    expect(hero).toContain("Personalizza QR");
    expect(hero).toContain("animal-detail-more-actions");
    expect(hero).toContain("Personalizza e stampa QR interno");
    expect(hero).toContain("Esporta dossier PDF");
    expect(hero).toContain("Stampa scheda");
    expect(hero).toContain("Gestisci condivisione");
  });

  it("exposes exactly five primary sections and keeps sharing contextual", () => {
    const navStart = page.indexOf("const tabItems = [");
    const navEnd = page.indexOf("];", navStart);
    const nav = page.slice(navStart, navEnd);
    expect(nav.match(/\["(overview|health|feeding|reproduction|timeline)"/g)).toHaveLength(5);
    expect(nav).not.toContain('"share"');
    expect(page).toContain('{tab === "share" && <section className="animal-share-section">');
    expect(page).toContain('setTab("share")');
  });

  it("puts the current location and upcoming health checks before operational sections", () => {
    const context = page.indexOf('className="animal-operational-context"');
    const summaries = page.indexOf('className="animal-summary-grid"', context);
    const nav = page.indexOf('className="animal-section-tabs"', summaries);
    expect(context).toBeGreaterThan(-1);
    expect(summaries).toBeGreaterThan(context);
    expect(nav).toBeGreaterThan(summaries);
    expect(page).toContain('getString(animal, "locationLabel")');
    expect(page).toContain("upcomingHealthChecks");
    expect(page).toContain("nextDueAt");
    expect(page).toContain("30 * 86_400_000");
  });

  it("shows actual latest weight, meal and reptile shed, with distinct empty states", () => {
    expect(page).toContain("latestWeight");
    expect(page).toContain("latestFeedingSession");
    expect(page).toContain("latestShed");
    expect(page).toContain("Nessuna pesata registrata");
    expect(page).toContain("Nessun pasto registrato");
    expect(page).toContain("Nessuna muta registrata");
    expect(page).toContain('animal.category==="reptiles"');
  });

  it("does not render generic blanks for optional identity, genealogy or category details", () => {
    expect(page).toContain('{animal.birthDate && <>');
    expect(page).toContain('{animal.acquiredDate && <Detail');
    expect(page).toContain('{animal.originPlace && <Detail');
    expect(page).toContain(': <EmptyState title={locale === "it" ? "Genealogia non registrata"');
    expect(page).toContain('{getString(animal, "geneticsNotes").trim() && <Panel>');
    expect(page).toContain('{profileFields.length > 0 && <Panel>');
  });

  it("keeps care, feeding, reproduction, and timeline operations in their task-oriented sections", () => {
    const feedingStart = page.indexOf('{tab === "feeding"');
    const healthStart = page.indexOf('{tab === "health"');
    const timelineStart = page.indexOf('{tab === "timeline"');
    const reproductionStart = page.indexOf('{tab === "reproduction"');
    expect(page.slice(feedingStart, healthStart)).toContain("<AnimalFeedingInsights");
    expect(page.slice(healthStart, timelineStart)).toContain("<AnimalHealthPanel");
    expect(page.slice(healthStart, timelineStart)).toContain("<ReptileCarePanel");
    expect(page.slice(reproductionStart, page.indexOf('{tab === "share"', reproductionStart))).toContain("Genealogia");
    expect(page.slice(reproductionStart, page.indexOf('{tab === "share"', reproductionStart))).toContain("genetic-trait-row");
    expect(page.slice(timelineStart, reproductionStart)).toContain("<AnimalMovementHistory");
    expect(page.slice(timelineStart, reproductionStart)).toContain("notes.data?.notes");
    expect(page.slice(timelineStart, reproductionStart)).toContain("documents.data?.documents");
  });

  it("distinguishes loading, failed, empty, zero-count and not-recorded hatchling data", () => {
    expect(page).toContain("hatchlingCare.loading && !hatchlingCare.data");
    expect(page).toContain("hatchlingCare.error.message");
    expect(page).toContain("hatchlingCare.data.weights.length");
    expect(page).toContain("Non registrato");
    expect(page).toContain("Non registrata");
    expect(page).toContain("hatchlingCare.reload");
    expect(page).not.toContain("String(hatchlingCare.data?.weights.length ?? 0)");
  });

  it("keeps growth chart units, period controls and textual measurements", () => {
    expect(growth).toContain("Peso espresso in kg");
    expect(growth).toContain("Peso espresso in g");
    expect(growth).toContain("periodDays=${period}");
    expect(growth).toContain('value="30"');
    expect(growth).toContain('value="90"');
    expect(growth).toContain("weight-growth-chart");
    expect(growth).toContain("animal-measurement-history");
  });

  it("keeps mobile detail navigation scrollable and key actions comfortably tappable", () => {
    expect(styles).toContain(".animal-section-tabs {");
    expect(styles).toContain("overflow-x: auto");
    expect(styles).toContain(".animal-hero-actions > .btn, .animal-detail-more-actions > summary");
    expect(styles).toContain("min-height: 46px");
    expect(styles).toContain("@media (max-width: 760px)");
    expect(styles).toContain("@media (max-width: 390px)");
    expect(styles).toContain(".animal-detail-page .detail-fields {");
  });
});
