import { useEffect, useState, type FormEvent } from "react";
import type { AnimalDto } from "@vivarqo/contracts/animals";
import { parseFeedingSessionsResponse } from "@vivarqo/contracts/care";
import type { FeedingEntryDto, FeedingSessionsResponseDto } from "@vivarqo/contracts/care";
import { api, ApiError } from "../lib/api";
import { dateTimeInputToUtc, formatDateTime, formatWeight, getString, gramsToWeight, localDateTimeValue, queryString, weightToGrams, weightUnitLabel } from "../lib/domain";
import type { Locale } from "../lib/domain";
import { translate } from "../lib/i18n";
import { suggestedInventoryQuantity } from "../lib/prey-inventory";
import { useResource } from "../hooks/useResource";
import { Alert, Badge, Button, DataTable, EmptyState, ErrorState, Field, Icon, IconButton, Input, LoadingState, Modal, PageHeader, WorkflowGuide, Pagination, Panel, PanelHeader, Select, Textarea, useToast } from "../components/ui";

type AnimalOption = AnimalDto;

export function CarePage({ locale, path, timezone }: { locale: Locale; path: string; timezone: string }) {
  const t = (key: string) => translate(locale, key);
  const queryParams = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?")) : "");
  const [q, setQ] = useState("");
  const [animalId, setAnimalId] = useState(queryParams.get("animalId") ?? "");
  const [outcome, setOutcome] = useState("");
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState(queryParams.get("create") === "1" || queryParams.get("bulk") === "1");
  const [bulk, setBulk] = useState(queryParams.get("bulk") === "1" || (queryParams.get("create") === "1" && !queryParams.get("animalId")));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [formDirty, setFormDirty] = useState(false);
  const [performedAt, setPerformedAt] = useState(localDateTimeValue(new Date(), timezone));
  const [sessionNotes, setSessionNotes] = useState("");
  const [animalSearch, setAnimalSearch] = useState("");
  const [animalSpecies, setAnimalSpecies] = useState("");
  const [animalLocation, setAnimalLocation] = useState("");
  const [animalPage, setAnimalPage] = useState(1);
  const [selected, setSelected] = useState<string[]>(queryParams.get("animalId") ? [queryParams.get("animalId")!] : []);
  const [selectedNames, setSelectedNames] = useState<Record<string, string>>({});
  const [selectedCategories, setSelectedCategories] = useState<Record<string, string>>({});
  const [entries, setEntries] = useState<Record<string, { outcome: string; foodType: string; foodSize: string; foodWeightG: string; preyState: string; inventoryItemId: string; inventoryQuantity: string; notes: string }>>({});
  const [editEntry, setEditEntry] = useState<FeedingEntryDto | null>(null);
  const [editData, setEditData] = useState({ outcome: "ate", foodType: "", foodSize: "", foodWeightG: "", preyState: "unknown", inventoryItemId: "", inventoryQuantity: "", notes: "" });
  const { toast, show } = useToast();

  const listUrl = "/feeding-sessions" + queryString({ page, pageSize: 25, animalId, outcome, q });
  const resource = useResource<FeedingSessionsResponseDto>(listUrl, parseFeedingSessionsResponse);
  const animalsResource = useResource<{ animals: AnimalOption[]; pagination: { total: number; page: number; totalPages: number } }>(
    modal ? "/animals" + queryString({ page: animalPage, pageSize: 25, q: animalSearch, species: animalSpecies, location: animalLocation, status: "active", sort: "name" }) : null
  );
  const selectedHasReptiles = selected.some((id) => selectedCategories[id] === "reptiles");
  const editingReptileEntry = getString(editEntry?.animal, "category") === "reptiles";
  const preyInventory = useResource<{ items: Array<{ id: string; name: string; unit: string; quantityOnHand: string | number }> }>(
    (modal && selectedHasReptiles) || (Boolean(editEntry) && editingReptileEntry) ? "/inventory/items?page=1&pageSize=100&category=food" : null
  );

  useEffect(() => { if (animalSearch) setAnimalPage(1); }, [animalSearch]);

  useEffect(() => {
    if (queryParams.get("create") === "1" || queryParams.get("bulk") === "1") {
      setBulk(queryParams.get("bulk") === "1" || (queryParams.get("create") === "1" && !queryParams.get("animalId")));
      setSelected(queryParams.get("animalId") ? [queryParams.get("animalId")!] : []);
      setSelectedCategories({});
      setPerformedAt(localDateTimeValue(new Date(), timezone));
      setModal(true);
    }
  }, [path, timezone]);

  function openNew(isBulk: boolean) {
    setBulk(isBulk); setModal(true); setError(""); setFormDirty(false); setSelected(animalId ? [animalId] : []);
    setEntries({}); setSelectedNames({}); setSelectedCategories({}); setPerformedAt(localDateTimeValue(new Date(), timezone)); setSessionNotes(""); setAnimalSearch(""); setAnimalSpecies(""); setAnimalLocation(""); setAnimalPage(1);
  }

  function toggleAnimal(id: string) {
    setFormDirty(true);
    setError("");
    const animal = animalResults.find((item) => item.id === id);
    if (selected.includes(id)) {
      setSelected((current) => current.filter((value) => value !== id));
      setSelectedCategories((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      return;
    }
    if (animal) {
      setSelectedNames((current) => ({ ...current, [id]: animal.name }));
      setSelectedCategories((current) => ({ ...current, [id]: animal.category }));
    }
    setSelected((current) => current.includes(id) ? current : [...current, id]);
  }

  function updateEntry(id: string, field: string, value: string) {
    setFormDirty(true);
    setEntries((current) => ({
      ...current,
      [id]: { ...(current[id] ?? { outcome: "ate", foodType: "", foodSize: "", foodWeightG: "", preyState: "unknown", inventoryItemId: "", inventoryQuantity: "", notes: "" }), [field]: value }
    }));
  }

  async function saveSession(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (selected.length === 0) {
      setError(t("selectAnimals"));
      return;
    }
    setBusy(true);
    try {
      const payload = {
        performedAt: dateTimeInputToUtc(performedAt, timezone),
        notes: sessionNotes || null,
        entries: selected.map((id) => {
          const entry = entries[id] ?? { outcome: "ate", foodType: "", foodSize: "", foodWeightG: "", preyState: "unknown", inventoryItemId: "", inventoryQuantity: "", notes: "" };
          return {
            animalId: id,
            outcome: entry.outcome,
            foodType: entry.foodType || null,
            foodSize: entry.foodSize || null,
            foodWeightG: entry.foodWeightG ? weightToGrams(entry.foodWeightG) : null,
            ...(selectedCategories[id] === "reptiles" ? {
              preyState: entry.preyState || "unknown",
              inventoryItemId: entry.inventoryItemId || null,
              inventoryQuantity: entry.inventoryItemId && entry.inventoryQuantity ? Number(entry.inventoryQuantity) : null,
            } : {}),
            notes: entry.notes || null
          };
        })
      };
      await api.post("/feeding-sessions", payload);
      setModal(false);
      setFormDirty(false);
      resource.reload();
      show(t("feedingCreated"));
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : reason instanceof RangeError ? reason.message : t("operationFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function saveEntry(event: FormEvent) {
    event.preventDefault(); if (!editEntry || busy) return; setBusy(true); setError("");
    const payload = {
      outcome: editData.outcome, foodType: editData.foodType || null, foodSize: editData.foodSize || null,
      foodWeightG: editData.foodWeightG ? weightToGrams(editData.foodWeightG) : null,
      ...(editingReptileEntry ? {
        preyState: editData.preyState,
        inventoryItemId: editData.inventoryItemId || null,
        inventoryQuantity: editData.inventoryItemId && editData.inventoryQuantity ? Number(editData.inventoryQuantity) : null,
      } : {}),
      notes: editData.notes || null
    };
    try { await api.patch(`/feeding-entries/${getString(editEntry, "id")}`, payload); setEditEntry(null); resource.reload(); show(t("saveSuccess")); }
    catch (reason) { setError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }

  async function deleteEntry(entry: FeedingEntryDto) {
    if (!window.confirm(t("confirmDelete"))) return;
    try { await api.delete(`/feeding-entries/${getString(entry, "id")}`); resource.reload(); show(t("delete")); }
    catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
  }

  const animalResults = animalsResource.data?.animals ?? [];
  const totalPagesAnimals = animalsResource.data?.pagination?.totalPages ?? 1;
  const selectedKey = selected.join("|");
  useEffect(() => {
    if (!modal || !selectedKey) return;
    let active = true;
    const missingIds = selectedKey.split("|").filter(Boolean).filter((id) => !selectedCategories[id]);
    if (missingIds.length === 0) return;
    void Promise.all(missingIds.map(async (id) => {
      try {
        const result = await api.get<{ animal: AnimalOption }>(`/animals/${encodeURIComponent(id)}`);
        return result.animal;
      } catch {
        return null;
      }
    })).then((resolved) => {
      if (!active) return;
      const found = resolved.filter((animal): animal is AnimalOption => Boolean(animal));
      if (found.length) setSelectedCategories((current) => ({
        ...current,
        ...Object.fromEntries(found.map((animal) => [animal.id, animal.category])),
      }));
    });
    return () => { active = false; };
  }, [modal, selectedKey, path, selectedCategories]);
  const sessions = resource.data?.sessions ?? [];
  const pager = resource.data?.pagination;

  return <div className="page-stack">
    <PageHeader eyebrow={t("navAnimals")} title={t("feedingsTitle")} description={t("feedingsSubtitle")} action={<div className="inline-actions"><Button variant="secondary" onClick={() => openNew(false)}><Icon name="plus" size={15} />{t("registerFeeding")}</Button><Button onClick={() => openNew(true)}><Icon name="feed" size={15} />{t("bulkFeeding")}</Button></div>} />
    <WorkflowGuide
      label={locale === "it" ? "COME FUNZIONA" : "HOW IT WORKS"}
      title={locale === "it" ? "Registra un pasto in tre passaggi" : "Record a feeding in three steps"}
      description={locale === "it" ? "Puoi registrare un singolo animale oppure una sessione multipla: i dati finiscono nello storico delle schede." : "Record one animal or create a bulk session. Each entry is connected to the animal’s history."}
      steps={locale === "it" ? [{ title: "Seleziona gli animali", description: "Scegli un animale o usa la registrazione multipla per una selezione." }, { title: "Inserisci i dettagli", description: "Imposta data, alimento, esito e note quando servono." }, { title: "Controlla lo storico", description: "Rivedi la sessione e le informazioni aggiornate nelle schede." }] : [{ title: "Choose the animals", description: "Select one animal or use bulk registration for a group." }, { title: "Enter the details", description: "Set the date, food, outcome and any useful notes." }, { title: "Review the history", description: "Check the session and the updated information in each profile." }]}
    />
    <Panel className="filters-panel"><div className="filter-row">
      <label className="search-control"><Icon name="search" /><input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder={t("search")} /></label>
      <Select aria-label={t("outcome")} value={outcome} onChange={(e) => { setOutcome(e.target.value); setPage(1); }}><option value="">{t("outcome")} · {t("all")}</option><option value="ate">{t("ate")}</option><option value="refused">{t("refused")}</option><option value="not_offered">{t("not_offered")}</option><option value="unknown">{t("feedingUnknown")}</option></Select>
      <Input placeholder={t("animalDetail")} value={animalId} onChange={(e) => { setAnimalId(e.target.value); setPage(1); }} />
    </div></Panel>
    <Panel>
      <div className="list-meta"><span>{pager?.total ?? 0} {t("rows")}</span><Button variant="ghost" size="sm" onClick={resource.reload}><Icon name="refresh" size={15} />{t("refresh")}</Button></div>
      {resource.loading && !resource.data ? <LoadingState /> : resource.error ? <ErrorState message={resource.error.message} retry={resource.reload} /> : sessions.length ? <div className="session-list">
        {sessions.map((session) => {
          const sessionEntries = session.entries;
          return <article className="session-card" key={getString(session, "id")}>
            <div className="session-date"><span>{formatDateTime(getString(session, "performedAt"), locale, timezone)}</span><Badge>{sessionEntries.length} {t("feedingEntries")}</Badge></div>
            <div className="session-animals">{sessionEntries.map((entry) => {
              const animal = entry.animal ?? undefined;
              const outcomeValue = getString(entry, "outcome");
              return <div className="feeding-entry" key={getString(entry, "id")}>
                <div className="animal-mini"><span className="animal-avatar"><Icon name="snake" size={14} /></span><span><strong>{getString(animal, "name") || t("noRecords")}</strong><small>{getString(animal, "species")}</small></span></div>
                <div className="feeding-detail"><Badge tone={outcomeValue === "ate" ? "success" : outcomeValue === "refused" ? "warning" : "neutral"}>{t(outcomeValue === "unknown" ? "feedingUnknown" : outcomeValue)}</Badge><span>{getString(entry, "foodType") || "—"} · {getString(entry, "foodSize") || "—"}</span>{entry.foodWeightG ? <small>{formatWeight(String(entry.foodWeightG), locale)}</small> : null}{getString(animal, "category") === "reptiles" && <><small>{({ unknown: locale === "it" ? "Stato non specificato" : "Condition unspecified", frozen: locale === "it" ? "Congelata" : "Frozen", thawed: locale === "it" ? "Scongelata" : "Thawed", live: locale === "it" ? "Viva" : "Live" } as Record<string, string>)[getString(entry, "preyState", "unknown")]}</small>{Boolean(entry.inventoryItemId) && <small>{Boolean(entry.inventoryDeducted) ? (locale === "it" ? "Scaricata dal magazzino" : "Deducted from inventory") : (locale === "it" ? "Collegata al magazzino" : "Linked to inventory")}</small>}</>}</div>
                <div className="row-actions"><IconButton label={t("edit")} onClick={() => {
                  setError("");
                  const foodWeightValue = getString(entry, "foodWeightG");
                  setEditData({
                    outcome: outcomeValue,
                    foodType: getString(entry, "foodType"),
                    foodSize: getString(entry, "foodSize"),
                    foodWeightG: foodWeightValue ? String(gramsToWeight(foodWeightValue)) : "",
                    preyState: getString(entry, "preyState", "unknown"),
                    inventoryItemId: getString(entry, "inventoryItemId"),
                    inventoryQuantity: getString(entry, "inventoryQuantity"),
                    notes: getString(entry, "notes"),
                  });
                  setEditEntry(entry);
                }}><Icon name="edit" size={15} /></IconButton><IconButton label={t("delete")} onClick={() => void deleteEntry(entry)}><Icon name="trash" size={15} /></IconButton></div>
              </div>;
            })}</div>
            {getString(session, "notes") && <p className="muted-note">{getString(session, "notes")}</p>}
          </article>;
        })}
      </div> : <EmptyState title={t("noFeedings")} description={t("emptyHint")} action={<Button onClick={() => openNew(true)}>{t("bulkFeeding")}</Button>} />}
      {pager && <Pagination page={pager.page} totalPages={pager.totalPages} onChange={setPage} label={t("page")} />}
    </Panel>

    {modal && <Modal title={bulk ? t("bulkFeeding") : t("registerFeeding")} onClose={() => { setModal(false); setFormDirty(false); }} hasUnsavedChanges={formDirty} discardMessage={locale === "en" ? "Discard this feeding session? The selected animals and entries will be lost." : "Scartare questa registrazione? Gli animali selezionati e i dati inseriti andranno persi."} wide>
      <form className="form-stack" onSubmit={saveSession}>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="form-grid">
          <Field label={t("feedingDate")} required><Input type="datetime-local" required value={performedAt} onChange={(e) => { setPerformedAt(e.target.value); setFormDirty(true); }} /></Field>
          <Field label={t("notes")}><Input value={sessionNotes} onChange={(e) => { setSessionNotes(e.target.value); setFormDirty(true); }} /></Field>
        </div>
        <div className="selector-header"><div><strong>{t("selectAnimals")} <span className="field-required" aria-hidden="true">*</span></strong><small>{selected.length} {t("selected")}</small></div><label className="search-control"><Icon name="search" /><input value={animalSearch} onChange={(e) => setAnimalSearch(e.target.value)} placeholder={t("search")} /></label></div>
        {bulk && <div className="feeding-group-filters">
          <label>{locale === "it" ? "Specie" : "Species"}<Input value={animalSpecies} onChange={(event) => { setAnimalSpecies(event.target.value); setAnimalPage(1); }} placeholder={locale === "it" ? "Filtra per specie" : "Filter by species"} /></label>
          <label>{locale === "it" ? "Rack / collocazione" : "Rack / location"}<Input value={animalLocation} onChange={(event) => { setAnimalLocation(event.target.value); setAnimalPage(1); }} placeholder={locale === "it" ? "Es. rack 4" : "e.g. rack 4"} /></label>
          <Button type="button" size="sm" variant="secondary" disabled={!animalResults.length} onClick={() => {
            setSelected((current) => [...new Set([...current, ...animalResults.map((animal) => animal.id)])]);
            setSelectedNames((current) => ({ ...current, ...Object.fromEntries(animalResults.map((animal) => [animal.id, animal.name])) }));
            setSelectedCategories((current) => ({ ...current, ...Object.fromEntries(animalResults.map((animal) => [animal.id, animal.category])) }));
            setFormDirty(true);
          }}>{locale === "it" ? "Seleziona pagina" : "Select page"}</Button>
        </div>}
        {selected.length > 0 && <div className="feeding-selected-animals" aria-label={locale === "en" ? "Selected animals" : "Animali selezionati"}>{selected.map((id) => <span className="feeding-selected-chip" key={id}>{selectedNames[id] || animalResults.find((item) => item.id === id)?.name || id}<button type="button" aria-label={(locale === "en" ? "Remove " : "Rimuovi ") + (selectedNames[id] || id)} onClick={() => toggleAnimal(id)}><Icon name="close" size={12} /></button></span>)}</div>}
        {animalsResource.loading && !animalsResource.data ? <LoadingState /> : <div className="animal-picker">
          {animalResults.map((animal) => <label className={`animal-option ${selected.includes(animal.id) ? "selected" : ""}`} key={animal.id}><input type="checkbox" checked={selected.includes(animal.id)} onChange={() => toggleAnimal(animal.id)} /><span className="animal-avatar"><Icon name="snake" size={14} /></span><span><strong>{animal.name}</strong><small>{animal.identifier || animal.species}</small></span><i>{selected.includes(animal.id) ? <Icon name="check" size={16} /> : null}</i></label>)}
          {!animalResults.length && <p className="muted-note">{t("noAnimals")}</p>}
        </div>}
        {totalPagesAnimals > 1 && <div className="pagination"><span>{t("page")} {animalPage} / {totalPagesAnimals}</span><div><Button size="sm" variant="secondary" disabled={animalPage <= 1} onClick={() => setAnimalPage((p) => p - 1)} type="button">←</Button><Button size="sm" variant="secondary" disabled={animalPage >= totalPagesAnimals} onClick={() => setAnimalPage((p) => p + 1)} type="button">→</Button></div></div>}
        {selected.length > 0 && <div className="feeding-per-animal"><div className="subsection-heading"><h3>{t("feedingEntries")}</h3><span>{selected.length}</span></div>
          {selected.map((id) => {
            const animal = animalResults.find((item) => item.id === id);
            const entry = entries[id] ?? { outcome: "ate", foodType: "", foodSize: "", foodWeightG: "", notes: "" };
            return <div className="feeding-animal-form" key={id}><div className="animal-mini"><span className="animal-avatar"><Icon name="snake" size={14} /></span><strong>{animal?.name || selectedNames[id] || id}</strong></div>
              <div className="form-grid form-grid-small">
                <Field label={t("outcome")}><Select value={entry.outcome} onChange={(e) => updateEntry(id, "outcome", e.target.value)}><option value="ate">{t("ate")}</option><option value="refused">{t("refused")}</option><option value="not_offered">{t("not_offered")}</option><option value="unknown">{t("feedingUnknown")}</option></Select></Field>
                <Field label={t("foodType")}><Input value={entry.foodType} onChange={(e) => updateEntry(id, "foodType", e.target.value)} /></Field>
                <Field label={t("foodSize")}><Input value={entry.foodSize} onChange={(e) => updateEntry(id, "foodSize", e.target.value)} /></Field>
                <Field label={`${t("foodWeight")} (${weightUnitLabel()})`}><Input type="number" min="0.01" step="0.01" value={entry.foodWeightG} onChange={(e) => updateEntry(id, "foodWeightG", e.target.value)} /></Field>
                {selectedCategories[id] === "reptiles" && <>
                  <Field label={locale === "it" ? "Stato della preda" : "Prey condition"}><Select value={entry.preyState} onChange={(e) => updateEntry(id, "preyState", e.target.value)}><option value="unknown">{locale === "it" ? "Non specificato" : "Unspecified"}</option><option value="frozen">{locale === "it" ? "Congelata" : "Frozen"}</option><option value="thawed">{locale === "it" ? "Scongelata" : "Thawed"}</option><option value="live">{locale === "it" ? "Viva" : "Live"}</option></Select></Field>
                  <Field label={locale === "it" ? "Collega preda all'inventario" : "Link prey to inventory"} hint={locale === "it" ? "La giacenza viene scaricata se la preda è offerta (mangiata o rifiutata). Per kg e g la quantità suggerita deriva dal peso della preda." : "Stock is deducted when prey is offered (eaten or refused). For kg and g, the suggested quantity is derived from prey weight."}><Select value={entry.inventoryItemId} onChange={(e) => { const selectedItem = preyInventory.data?.items.find((item) => item.id === e.target.value); updateEntry(id, "inventoryItemId", e.target.value); updateEntry(id, "inventoryQuantity", selectedItem ? suggestedInventoryQuantity(selectedItem.unit, entry.foodWeightG ? weightToGrams(entry.foodWeightG) : null) : ""); if (selectedItem && !entry.foodType) updateEntry(id, "foodType", selectedItem.name); }}><option value="">{locale === "it" ? "Nessun collegamento" : "No inventory link"}</option>{(preyInventory.data?.items ?? []).map((item) => <option key={item.id} value={item.id}>{item.name} · {item.quantityOnHand} {item.unit}</option>)}</Select></Field>
                  {entry.inventoryItemId && <Field label={locale === "it" ? "Quantità da scaricare" : "Quantity to deduct"}><Input type="number" min="0.001" step="0.001" value={entry.inventoryQuantity} onChange={(e) => updateEntry(id, "inventoryQuantity", e.target.value)} /></Field>}
                </>}
              </div>
            </div>;
          })}
        </div>}
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={() => { if (!formDirty || window.confirm(locale === "en" ? "Discard this feeding session? The selected animals and entries will be lost." : "Scartare questa registrazione? Gli animali selezionati e i dati inseriti andranno persi.")) { setModal(false); setFormDirty(false); } }}>{t("cancel")}</Button><Button type="submit" disabled={busy || selected.length === 0}>{busy ? t("loading") : t("registerFeeding")}</Button></div>
      </form>
    </Modal>}

    {editEntry && <Modal title={t("edit")} onClose={() => setEditEntry(null)}>
      <form className="form-stack" onSubmit={saveEntry}>{error && <Alert tone="danger">{error}</Alert>}
        <Field label={t("outcome")}><Select value={editData.outcome} onChange={(e) => setEditData({ ...editData, outcome: e.target.value })}><option value="ate">{t("ate")}</option><option value="refused">{t("refused")}</option><option value="not_offered">{t("not_offered")}</option><option value="unknown">{t("feedingUnknown")}</option></Select></Field>
        <Field label={t("foodType")}><Input value={editData.foodType} onChange={(e) => setEditData({ ...editData, foodType: e.target.value })} /></Field>
        <Field label={t("foodSize")}><Input value={editData.foodSize} onChange={(e) => setEditData({ ...editData, foodSize: e.target.value })} /></Field>
        <Field label={`${t("foodWeight")} (${weightUnitLabel()})`}><Input type="number" min="0.01" step="0.01" value={editData.foodWeightG} onChange={(e) => setEditData({ ...editData, foodWeightG: e.target.value })} /></Field>
        {editingReptileEntry && <>
          <Field label={locale === "it" ? "Stato della preda" : "Prey condition"}><Select value={editData.preyState} onChange={(e) => setEditData({ ...editData, preyState: e.target.value })}><option value="unknown">{locale === "it" ? "Non specificato" : "Unspecified"}</option><option value="frozen">{locale === "it" ? "Congelata" : "Frozen"}</option><option value="thawed">{locale === "it" ? "Scongelata" : "Thawed"}</option><option value="live">{locale === "it" ? "Viva" : "Live"}</option></Select></Field>
          <Field label={locale === "it" ? "Collega preda all'inventario" : "Link prey to inventory"}><Select value={editData.inventoryItemId} onChange={(e) => setEditData({ ...editData, inventoryItemId: e.target.value, inventoryQuantity: e.target.value ? (editData.inventoryQuantity || "1") : "" })}><option value="">{locale === "it" ? "Nessun collegamento" : "No inventory link"}</option>{(preyInventory.data?.items ?? []).map((item) => <option key={item.id} value={item.id}>{item.name} · {item.quantityOnHand} {item.unit}</option>)}</Select></Field>
          {editData.inventoryItemId && <Field label={locale === "it" ? "Quantità da scaricare" : "Quantity to deduct"}><Input type="number" min="0.001" step="0.001" value={editData.inventoryQuantity} onChange={(e) => setEditData({ ...editData, inventoryQuantity: e.target.value })} /></Field>}
        </>}
        <Field label={t("notes")}><Textarea rows={3} value={editData.notes} onChange={(e) => setEditData({ ...editData, notes: e.target.value })} /></Field>
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={() => setEditEntry(null)}>{t("cancel")}</Button><Button type="submit" disabled={busy}>{t("save")}</Button></div>
      </form>
    </Modal>}
    {toast}
  </div>;
}