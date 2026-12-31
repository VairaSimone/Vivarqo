import { useState } from "react";
import type { Locale } from "../../lib/domain";
import { Badge, Button, Field, Icon, Input, Modal, Select, ViewSwitcher } from "../../components/ui";

export type AnimalFilterDraft = {
  category: string;
  species: string;
  sex: string;
  location: string;
  morph: string;
  parent: string;
  completeness: string;
  tagId: string;
  status: string;
  sort: string;
};

type AnimalFilterChip = { key: string; label: string; clear: () => void };
type SavedAnimalFilter = { id: string; name: string; filters: Record<string, unknown> };
type AnimalTag = { id: string; name: string; color: string };

export function AnimalListControls({
  locale, t, search, onSearchChange, viewMode, onViewModeChange, filters, onFilterChange,
  enabledCategories, tags, counts, filterChips, onClearAllFilters, savedFilters,
  selectedSavedFilterId, onSavedFilterIdChange, onApplySavedFilter, onSaveCurrentFilter,
  onDeleteSavedFilter, onBulkCreate, canBulkCreate, selectedAnimalCount, onBulkCare, onBulkFeeding,
  onBulkMove, onBulkTags, canBulkTags, onClearSelection,
  bulkQrKind, onBulkQrKindChange, onBulkQrPrint, bulkQrBusy,
}: {
  locale: Locale;
  t: (key: string) => string;
  search: string;
  onSearchChange: (value: string) => void;
  viewMode: "cards" | "table";
  onViewModeChange: (value: "cards" | "table") => void;
  filters: AnimalFilterDraft;
  onFilterChange: (key: keyof AnimalFilterDraft, value: string) => void;
  enabledCategories: string[];
  tags: AnimalTag[];
  counts: { total: number; active: number; archived: number };
  filterChips: AnimalFilterChip[];
  onClearAllFilters: () => void;
  savedFilters: SavedAnimalFilter[];
  selectedSavedFilterId: string;
  onSavedFilterIdChange: (value: string) => void;
  onApplySavedFilter: () => void;
  onSaveCurrentFilter: () => void;
  onDeleteSavedFilter: (id: string) => void;
  onBulkCreate: () => void;
  canBulkCreate: boolean;
  selectedAnimalCount: number;
  onBulkCare: () => void;
  onBulkFeeding: () => void;
  onBulkMove: () => void;
  onBulkTags: () => void;
  canBulkTags: boolean;
  onClearSelection: () => void;
  bulkQrKind: "internal" | "public";
  onBulkQrKindChange: (value: "internal" | "public") => void;
  onBulkQrPrint: () => void;
  bulkQrBusy: boolean;
}) {
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [mobileFilterDraft, setMobileFilterDraft] = useState<AnimalFilterDraft | null>(null);
  const activeFilterCount = filterChips.length;

  function openMobileFilters() {
    setMobileFilterDraft({ ...filters });
    setMobileFiltersOpen(true);
  }

  function updateMobileDraft(key: keyof AnimalFilterDraft, value: string) {
    setMobileFilterDraft((draft) => draft ? { ...draft, [key]: value } : draft);
  }

  function clearMobileFilterDraft() {
    setMobileFilterDraft({ category: "", species: "", sex: "", location: "", morph: "", parent: "", completeness: "", tagId: "", status: "active", sort: "updatedAt" });
  }

  function applyMobileFilterDraft() {
    if (!mobileFilterDraft) return;
    (Object.keys(mobileFilterDraft) as Array<keyof AnimalFilterDraft>).forEach((key) => onFilterChange(key, mobileFilterDraft[key]));
    setMobileFiltersOpen(false);
  }

  const mobileDraftFilterCount = mobileFilterDraft
    ? [mobileFilterDraft.category, mobileFilterDraft.species, mobileFilterDraft.sex, mobileFilterDraft.location, mobileFilterDraft.morph, mobileFilterDraft.parent, mobileFilterDraft.completeness, mobileFilterDraft.tagId, mobileFilterDraft.status !== "active" ? mobileFilterDraft.status : ""].filter(Boolean).length
    : activeFilterCount;

  return <>
    <section className="animal-list-controls" aria-label={locale === "it" ? "Ricerca e filtri animali" : "Animal search and filters"}>
      <div className="animal-list-search-row">
        <label className="animal-list-search">
          <Icon name="search" size={18} />
          <input type="search" aria-label={locale === "it" ? "Cerca per nome o codice" : "Search by name or identifier"} placeholder={locale === "it" ? "Cerca per nome, codice o identificativo…" : "Search by name, code or identifier…"} value={search} onChange={(event) => onSearchChange(event.target.value)} />
          {search && <button type="button" className="animal-search-clear" aria-label={locale === "it" ? "Cancella ricerca" : "Clear search"} onClick={() => onSearchChange("")}><Icon name="close" size={15} /></button>}
        </label>
        <div className="animal-view-switch"><ViewSwitcher value={viewMode} onChange={onViewModeChange} label={locale === "it" ? "Modalità di visualizzazione" : "Display mode"} cardsLabel={locale === "it" ? "Schede" : "Cards"} tableLabel={locale === "it" ? "Tabella" : "Table"} /></div>
        <button type="button" className="animal-mobile-filter-trigger" onClick={openMobileFilters}><Icon name="sliders-horizontal" size={16} />{locale === "it" ? "Filtri" : "Filters"} <Badge tone="neutral">{activeFilterCount}</Badge></button>
        <Button type="button" variant="secondary" onClick={onBulkCreate} disabled={!canBulkCreate}><Icon name="plus" size={15} />{locale === "it" ? "Inserimento multiplo" : "Bulk add"}</Button>
      </div>

      <div className="animal-status-tabs" role="group" aria-label={locale === "it" ? "Filtra per stato" : "Filter by status"}>
        <button type="button" className={filters.status === "active" ? "is-selected" : ""} aria-pressed={filters.status === "active"} onClick={() => onFilterChange("status", "active")}><span>{t("active")}</span><strong>{counts.active}</strong></button>
        <button type="button" className={filters.status === "all" ? "is-selected" : ""} aria-pressed={filters.status === "all"} onClick={() => onFilterChange("status", "all")}><span>{locale === "it" ? "Tutti" : "All"}</span><strong>{counts.total}</strong></button>
        <button type="button" className={filters.status === "archived" ? "is-selected" : ""} aria-pressed={filters.status === "archived"} onClick={() => onFilterChange("status", "archived")}><span>{t("archived")}</span><strong>{counts.archived}</strong></button>
      </div>

      <div className="animal-common-filters">
        <Field label={locale === "it" ? "Categoria" : "Category"}>
          <Select aria-label={locale === "it" ? "Categoria" : "Category"} value={filters.category} onChange={(event) => onFilterChange("category", event.target.value)}>
            <option value="">{locale === "it" ? "Tutte le categorie" : "All categories"}</option>
            {enabledCategories.map((value) => <option key={value} value={value}>{value === "dogs_cats" ? (locale === "it" ? "Cani e gatti" : "Dogs and cats") : value === "reptiles" ? (locale === "it" ? "Rettili" : "Reptiles") : value === "fish" ? (locale === "it" ? "Pesci" : "Fish") : (locale === "it" ? "Uccelli" : "Birds")}</option>)}
          </Select>
        </Field>
        <Field label={t("species")}><Input aria-label={t("species")} placeholder={locale === "it" ? "Specie" : "Species"} value={filters.species} onChange={(event) => onFilterChange("species", event.target.value)} /></Field>
        <Field label={t("sex")}><Select aria-label={t("sex")} value={filters.sex} onChange={(event) => onFilterChange("sex", event.target.value)}><option value="">{t("allSexes")}</option><option value="male">{t("male")}</option><option value="female">{t("female")}</option><option value="unknown">{t("unknown")}</option></Select></Field>
        <Field label={t("location")}><Input aria-label={t("location")} placeholder={locale === "it" ? "Posizione" : "Location"} value={filters.location} onChange={(event) => onFilterChange("location", event.target.value)} /></Field>
      </div>

      <div className="animal-advanced-filter">
        <button type="button" className="animal-advanced-trigger" aria-expanded={advancedFiltersOpen} aria-controls="animal-advanced-filter-fields" onClick={() => setAdvancedFiltersOpen((open) => !open)}>
          <Icon name="sliders-horizontal" size={16} /><span>{locale === "it" ? "Altri filtri" : "More filters"}</span>
          <small>{[filters.morph, filters.parent, filters.completeness, filters.tagId, !["active", "all", "archived"].includes(filters.status) ? filters.status : ""].filter(Boolean).length || (locale === "it" ? "Facoltativi" : "Optional")}</small><Icon name="chevron" size={15} />
        </button>
        {advancedFiltersOpen && <div className="animal-advanced-filter-fields" id="animal-advanced-filter-fields">
          {(!filters.category || filters.category === "reptiles") && <Field label={t("morph")}><Input aria-label={t("morph")} placeholder={t("morph")} value={filters.morph} onChange={(event) => onFilterChange("morph", event.target.value)} /></Field>}
          <Field label={locale === "it" ? "Genitori" : "Parents"}><Input aria-label={locale === "it" ? "Genitori" : "Parents"} placeholder={locale === "it" ? "Nome di madre o padre" : "Mother or father name"} value={filters.parent} onChange={(event) => onFilterChange("parent", event.target.value)} /></Field>
          <Field label={locale === "it" ? "Completezza scheda" : "Profile completeness"}><Select aria-label={locale === "it" ? "Completezza scheda" : "Profile completeness"} value={filters.completeness} onChange={(event) => onFilterChange("completeness", event.target.value)}><option value="">{locale === "it" ? "Qualsiasi" : "Any"}</option><option value="complete">{locale === "it" ? "Completa" : "Complete"}</option><option value="incomplete">{locale === "it" ? "Da completare" : "Incomplete"}</option></Select></Field>
          <Field label={locale === "it" ? "Etichetta" : "Tag"}><Select aria-label={locale === "it" ? "Etichetta" : "Tag"} value={filters.tagId} onChange={(event) => onFilterChange("tagId", event.target.value)}><option value="">{locale === "it" ? "Tutte le etichette" : "All tags"}</option>{tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}</Select></Field>
          <Field label={locale === "it" ? "Stato specifico" : "Specific status"}><Select aria-label={locale === "it" ? "Stato specifico" : "Specific status"} value={filters.status} onChange={(event) => onFilterChange("status", event.target.value)}><option value="active">{t("active")}</option><option value="all">{locale === "it" ? "Tutti" : "All"}</option><option value="archived">{t("archived")}</option><option value="sold">{t("animalStatus_sold")}</option><option value="transferred">{t("animalStatus_transferred")}</option><option value="deceased">{t("animalStatus_deceased")}</option></Select></Field>
          <Field label={t("sort")}><Select aria-label={t("sort")} value={filters.sort} onChange={(event) => onFilterChange("sort", event.target.value)}><option value="updatedAt">{t("recentlyUpdated")}</option><option value="createdAt">{t("recentlyCreated")}</option><option value="name">{t("name")}</option></Select></Field>
        </div>}
      </div>

      <div className="animal-saved-filter-tools">
        <div className="animal-saved-filter-apply">
          <Field label={locale === "it" ? "Filtri salvati" : "Saved filters"}>
            <Select aria-label={locale === "it" ? "Scegli un filtro salvato" : "Choose a saved filter"} value={selectedSavedFilterId} onChange={(event) => onSavedFilterIdChange(event.target.value)}>
              <option value="">{locale === "it" ? "Scegli filtro…" : "Choose filter…"}</option>
              {savedFilters.map((filter) => <option key={filter.id} value={filter.id}>{filter.name}</option>)}
            </Select>
          </Field>
          <Button size="sm" variant="secondary" disabled={!selectedSavedFilterId} onClick={onApplySavedFilter}>{locale === "it" ? "Applica" : "Apply"}</Button>
        </div>
        <Button size="sm" variant="ghost" onClick={onSaveCurrentFilter}>{locale === "it" ? "Salva filtro corrente" : "Save current filter"}</Button>
        <details className="animal-saved-filter-management">
          <summary>{locale === "it" ? "Gestisci filtri salvati" : "Manage saved filters"}</summary>
          <div className="animal-saved-filter-list">
            {savedFilters.length === 0 ? <p>{locale === "it" ? "Non hai ancora salvato filtri." : "No saved filters yet."}</p> : savedFilters.map((filter) => <div key={filter.id}><span>{filter.name}</span><Button size="sm" variant="ghost" onClick={() => onDeleteSavedFilter(filter.id)}>{locale === "it" ? "Elimina" : "Delete"}</Button></div>)}
          </div>
        </details>
      </div>

      {filterChips.length > 0 && <div className="animal-active-filter-row">
        <div className="animal-active-filter-chips" aria-label={locale === "it" ? "Filtri attivi" : "Active filters"}>
          {filterChips.map((filter) => <button key={filter.key} type="button" className="animal-filter-chip" onClick={filter.clear}><span>{filter.label}</span><Icon name="close" size={13} /></button>)}
        </div>
        <Button size="sm" variant="ghost" onClick={onClearAllFilters}>{locale === "it" ? "Azzera filtri" : "Clear filters"}</Button>
      </div>}
    </section>

    {selectedAnimalCount > 0 && <div className="animal-selection-toolbar" role="region" aria-label={locale === "it" ? "Azioni sugli animali selezionati" : "Selected animal actions"}>
      <div className="animal-selection-summary"><strong>{selectedAnimalCount}</strong><span>{locale === "it" ? "animali selezionati" : "animals selected"}</span></div>
      <div className="animal-selection-actions">
        <Button size="sm" variant="secondary" onClick={onBulkCare}>{locale === "it" ? "Registra peso/muta (" + selectedAnimalCount + ")" : "Record weight/shed (" + selectedAnimalCount + ")"}</Button>
        <Button size="sm" variant="secondary" onClick={onBulkFeeding}><Icon name="feed" size={14} />{locale === "it" ? "Registra alimentazioni" : "Record feedings"}</Button>
        <Button size="sm" variant="secondary" onClick={onBulkMove}><Icon name="map-pin" size={14} />{locale === "it" ? "Sposta animali" : "Move animals"}</Button>
        <Button size="sm" variant="secondary" disabled={!canBulkTags} onClick={onBulkTags}>{locale === "it" ? "Assegna etichette (" + selectedAnimalCount + ")" : "Assign tags (" + selectedAnimalCount + ")"}</Button>
        <label className="animal-bulk-qr-kind">
          <span>{locale === "it" ? "QR da stampare" : "QR type"}</span>
          <Select value={bulkQrKind} onChange={(event) => onBulkQrKindChange(event.target.value as "internal" | "public")}>
            <option value="internal">{locale === "it" ? "Interni · richiedono accesso" : "Internal · sign-in required"}</option>
            <option value="public">{locale === "it" ? "Pubblici · schede condivise" : "Public · shared profiles"}</option>
          </Select>
        </label>
        <Button size="sm" variant="secondary" onClick={onBulkQrPrint} loading={bulkQrBusy} disabled={bulkQrBusy || selectedAnimalCount > 500}>
          <Icon name="printer" size={14} />{locale === "it" ? `Stampa etichette QR (${selectedAnimalCount})` : `Print QR labels (${selectedAnimalCount})`}
        </Button>
        <Button size="sm" variant="ghost" onClick={onClearSelection}>{locale === "it" ? "Deseleziona" : "Clear selection"}</Button>
      </div>
    </div>}

    {mobileFiltersOpen && mobileFilterDraft && <Modal title={locale === "it" ? "Filtri animali" : "Animal filters"} onClose={() => setMobileFiltersOpen(false)} wide className="animal-filter-sheet" backdropClassName="animal-filter-backdrop">
      <div className="animal-filter-sheet-content">
        <p>{locale === "it" ? mobileDraftFilterCount + " filtri attivi nella selezione" : mobileDraftFilterCount + " filters active in this selection"}</p>
        <div className="animal-filter-sheet-grid">
          <Field label={locale === "it" ? "Stato" : "Status"}><Select value={mobileFilterDraft.status} onChange={(event) => updateMobileDraft("status", event.target.value)}><option value="active">{t("active")}</option><option value="all">{locale === "it" ? "Tutti" : "All"}</option><option value="archived">{t("archived")}</option><option value="sold">{t("animalStatus_sold")}</option><option value="transferred">{t("animalStatus_transferred")}</option><option value="deceased">{t("animalStatus_deceased")}</option></Select></Field>
          <Field label={locale === "it" ? "Categoria" : "Category"}><Select value={mobileFilterDraft.category} onChange={(event) => updateMobileDraft("category", event.target.value)}><option value="">{locale === "it" ? "Tutte le categorie" : "All categories"}</option>{enabledCategories.map((value) => <option key={value} value={value}>{value === "dogs_cats" ? (locale === "it" ? "Cani e gatti" : "Dogs and cats") : value === "reptiles" ? (locale === "it" ? "Rettili" : "Reptiles") : value === "fish" ? (locale === "it" ? "Pesci" : "Fish") : (locale === "it" ? "Uccelli" : "Birds")}</option>)}</Select></Field>
          <Field label={t("species")}><Input value={mobileFilterDraft.species} onChange={(event) => updateMobileDraft("species", event.target.value)} /></Field>
          <Field label={t("sex")}><Select value={mobileFilterDraft.sex} onChange={(event) => updateMobileDraft("sex", event.target.value)}><option value="">{t("allSexes")}</option><option value="male">{t("male")}</option><option value="female">{t("female")}</option><option value="unknown">{t("unknown")}</option></Select></Field>
          <Field label={t("location")}><Input value={mobileFilterDraft.location} onChange={(event) => updateMobileDraft("location", event.target.value)} /></Field>
          <Field label={t("morph")}><Input value={mobileFilterDraft.morph} onChange={(event) => updateMobileDraft("morph", event.target.value)} /></Field>
          <Field label={locale === "it" ? "Genitori" : "Parents"}><Input value={mobileFilterDraft.parent} onChange={(event) => updateMobileDraft("parent", event.target.value)} /></Field>
          <Field label={locale === "it" ? "Completezza scheda" : "Profile completeness"}><Select value={mobileFilterDraft.completeness} onChange={(event) => updateMobileDraft("completeness", event.target.value)}><option value="">{locale === "it" ? "Qualsiasi" : "Any"}</option><option value="complete">{locale === "it" ? "Completa" : "Complete"}</option><option value="incomplete">{locale === "it" ? "Da completare" : "Incomplete"}</option></Select></Field>
          <Field label={locale === "it" ? "Etichetta" : "Tag"}><Select value={mobileFilterDraft.tagId} onChange={(event) => updateMobileDraft("tagId", event.target.value)}><option value="">{locale === "it" ? "Tutte le etichette" : "All tags"}</option>{tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}</Select></Field>
          <Field label={t("sort")}><Select value={mobileFilterDraft.sort} onChange={(event) => updateMobileDraft("sort", event.target.value)}><option value="updatedAt">{t("recentlyUpdated")}</option><option value="createdAt">{t("recentlyCreated")}</option><option value="name">{t("name")}</option></Select></Field>
        </div>
        <div className="modal-actions animal-filter-sheet-actions">
          <Button type="button" variant="ghost" onClick={clearMobileFilterDraft}>{locale === "it" ? "Azzera" : "Clear"}</Button>
          <Button type="button" variant="secondary" onClick={() => setMobileFiltersOpen(false)}>{t("cancel")}</Button>
          <Button type="button" onClick={applyMobileFilterDraft}>{locale === "it" ? "Applica filtri" : "Apply filters"} · {mobileDraftFilterCount}</Button>
        </div>
      </div>
    </Modal>}
  </>;
}
