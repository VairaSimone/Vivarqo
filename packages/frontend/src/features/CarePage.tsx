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
import { requestConfirmation } from "../components/GlobalDialogHost";

type AnimalOption = AnimalDto;
type FeedingFormState = {
  outcome: string;
  foodType: string;
  foodSize: string;
  foodWeightG: string;
  preyState: string;
  inventoryItemId: string;
  inventoryQuantity: string;
  notes: string;
};
const emptyFeedingForm: FeedingFormState = {
  outcome: "ate", foodType: "", foodSize: "", foodWeightG: "",
  preyState: "unknown", inventoryItemId: "", inventoryQuantity: "", notes: ""
};

export function CarePage({ locale, path, timezone }: { locale: Locale; path: string; timezone: string }) {
  const t = (key: string) => translate(locale, key);
  const queryParams = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?")) : "");
  const queryAnimalIds = [...new Set((queryParams.get("animalIds") ?? "").split(",").map((value) => value.trim()).filter(Boolean))];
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
  const [selected, setSelected] = useState<string[]>(queryAnimalIds.length ? queryAnimalIds : queryParams.get("animalId") ? [queryParams.get("animalId")!] : []);
  const [selectedNames, setSelectedNames] = useState<Record<string, string>>({});
  const [selectedCategories, setSelectedCategories] = useState<Record<string, string>>({});
  const [wizardStep, setWizardStep] = useState(1);
  const [commonEntry, setCommonEntry] = useState<FeedingFormState>({ ...emptyFeedingForm });
  const [entries, setEntries] = useState<Record<string, Partial<FeedingFormState>>>({});
  const [expandedEntries, setExpandedEntries] = useState<string[]>([]);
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
      setSelected(queryAnimalIds.length ? queryAnimalIds : queryParams.get("animalId") ? [queryParams.get("animalId")!] : []);
      setSelectedCategories({});
      setCommonEntry({ ...emptyFeedingForm });
      setEntries({});
      setExpandedEntries([]);
      setWizardStep(1);
      setPerformedAt(localDateTimeValue(new Date(), timezone));
      setModal(true);
    }
  }, [path, timezone]);

  function openNew(isBulk: boolean) {
    setBulk(isBulk);
    setModal(true);
    setWizardStep(1);
    setError("");
    setFormDirty(false);
    setSelected(animalId ? [animalId] : []);
    setEntries({});
    setExpandedEntries([]);
    setCommonEntry({ ...emptyFeedingForm });
    setSelectedNames({});
    setSelectedCategories({});
    setPerformedAt(localDateTimeValue(new Date(), timezone));
    setSessionNotes("");
    setAnimalSearch("");
    setAnimalSpecies("");
    setAnimalLocation("");
    setAnimalPage(1);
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
    setSelected((current) => bulk
      ? (current.includes(id) ? current : [...current, id])
      : [id]);
  }

  function entryFor(id: string): FeedingFormState {
    return { ...commonEntry, ...entries[id] };
  }

  function updateCommon(field: keyof FeedingFormState, value: string) {
    setFormDirty(true);
    setCommonEntry((current) => ({ ...current, [field]: value }));
  }

  function updateEntry(id: string, field: keyof FeedingFormState, value: string) {
    setFormDirty(true);
    setEntries((current) => ({
      ...current,
      [id]: { ...current[id], [field]: value }
    }));
  }

  function validateFeedingDate(): boolean {
    if (!performedAt || Number.isNaN(new Date(performedAt).getTime())) {
      setError(locale === "it" ? "Inserisci una data e un orario validi." : "Enter a valid date and time.");
      return false;
    }
    return true;
  }

  function validateEntryValues(): boolean {
    for (const id of selected) {
      const entry = entryFor(id);
      const animalName = selectedNames[id] || animalResults.find((item) => item.id === id)?.name || id;
      if (entry.foodWeightG.trim() && (!Number.isFinite(Number(entry.foodWeightG)) || Number(entry.foodWeightG) <= 0)) {
        setError(locale === "it"
          ? `Inserisci un peso valido e maggiore di zero per ${animalName}.`
          : `Enter a valid weight greater than zero for ${animalName}.`);
        return false;
      }
      if (selectedCategories[id] === "reptiles" && entry.inventoryItemId
        && (!Number.isFinite(Number(entry.inventoryQuantity)) || Number(entry.inventoryQuantity) <= 0)) {
        setError(locale === "it"
          ? `Inserisci una quantità valida da scaricare per ${animalName}.`
          : `Enter a valid deduction quantity for ${animalName}.`);
        return false;
      }
    }
    setError("");
    return true;
  }

  function advanceToSummary() {
    if (!validateFeedingDate()) return;
    if (!selected.length) {
      setError(t("selectAnimals"));
      return;
    }
    if (selected.some((id) => !selectedCategories[id])) {
      setError(locale === "it" ? "Sto caricando i dati degli animali selezionati. Riprova tra un momento." : "Loading selected animals. Try again in a moment.");
      return;
    }
    if (!validateEntryValues()) return;
    setWizardStep(3);
  }

  function handleFormSubmit(event: FormEvent) {
    if (bulk && wizardStep !== 3) {
      event.preventDefault();
      if (wizardStep === 1) {
        if (!validateFeedingDate()) return;
        if (!selected.length) {
          setError(t("selectAnimals"));
          return;
        }
        if (selected.some((id) => !selectedCategories[id])) {
          setError(locale === "it" ? "Sto caricando i dati degli animali selezionati. Riprova tra un momento." : "Loading selected animals. Try again in a moment.");
          return;
        }
        setError("");
        setWizardStep(2);
      } else {
        advanceToSummary();
      }
      return;
    }
    void saveSession(event);
  }

  async function saveSession(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (!validateFeedingDate()) return;
    if (selected.length === 0) {
      setError(t("selectAnimals"));
      return;
    }
    if (!validateEntryValues()) {
      if (bulk) setWizardStep(2);
      return;
    }
    setBusy(true);
    try {
      const payload = {
        performedAt: dateTimeInputToUtc(performedAt, timezone),
        notes: sessionNotes || null,
        entries: selected.map((id) => {
          const entry = entryFor(id);
          return {
            animalId: id,
            outcome: entry.outcome,
            foodType: entry.foodType || null,
            foodSize: entry.foodSize || null,
            foodWeightG: entry.foodWeightG.trim() ? weightToGrams(entry.foodWeightG) : null,
            ...(selectedCategories[id] === "reptiles" ? {
              preyState: entry.preyState || "unknown",
              inventoryItemId: entry.inventoryItemId || null,
              inventoryQuantity: entry.inventoryItemId ? Number(entry.inventoryQuantity) : null,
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
    const confirmed = await requestConfirmation({
      title: locale === "it" ? "Elimina registrazione alimentazione" : "Delete feeding record",
      description: locale === "it"
        ? <>Vuoi eliminare la registrazione <strong>{getString(entry, "animalName", "questo animale")}</strong>? La cronologia alimentare verrà aggiornata.</>
        : <>Delete this feeding record for <strong>{getString(entry, "animalName", "this animal")}</strong>? The feeding history will be updated.</>,
      confirmLabel: locale === "it" ? "Elimina registrazione" : "Delete record",
      cancelLabel: t("cancel")
    });
    if (!confirmed) return;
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
        return { id, animal: result.animal };
      } catch {
        return { id, animal: null };
      }
    })).then((resolved) => {
      if (!active) return;
      setSelectedCategories((current) => ({
        ...current,
        ...Object.fromEntries(resolved.map(({ id, animal }) => [id, animal?.category ?? "unknown"]))
      }));
      const found = resolved.filter((item): item is { id: string; animal: AnimalOption } => Boolean(item.animal));
      if (found.length) setSelectedNames((current) => ({
        ...current,
        ...Object.fromEntries(found.map(({ id, animal }) => [id, animal.name]))
      }));
    });
    return () => { active = false; };
  }, [modal, selectedKey, path, selectedCategories]);
  const sessions = resource.data?.sessions ?? [];
  const pager = resource.data?.pagination;
  const selectedCategoryPending = selected.some((id) => !selectedCategories[id]);
  const inventoryItems = preyInventory.data?.items ?? [];
  const selectedAnimalName = (id: string) =>
    selectedNames[id] || animalResults.find((item) => item.id === id)?.name || id;
  const outcomeLabel = (value: string) => ({
    ate: locale === "it" ? "Mangiato" : "Eaten",
    refused: locale === "it" ? "Rifiutato" : "Refused",
    not_offered: locale === "it" ? "Non offerto" : "Not offered",
    unknown: locale === "it" ? "Sconosciuto" : "Unknown"
  } as Record<string, string>)[value] ?? value;
  const outcomeIcon = (value: string) =>
    value === "ate" ? "checkCircle" : value === "refused" ? "alert" : value === "not_offered" ? "clock" : "help";
  const inventoryPreview = (() => {
    const grouped = new Map<string, { name: string; unit: string; available: number | null; deduction: number; entries: number }>();
    for (const id of selected) {
      if (selectedCategories[id] !== "reptiles") continue;
      const entry = entryFor(id);
      if (!entry.inventoryItemId) continue;
      const item = inventoryItems.find((candidate) => candidate.id === entry.inventoryItemId);
      const current = item ? Number(item.quantityOnHand) : null;
      const offered = entry.outcome === "ate" || entry.outcome === "refused";
      const amount = offered ? Number(entry.inventoryQuantity || 0) : 0;
      const existing = grouped.get(entry.inventoryItemId) ?? {
        name: item?.name ?? entry.inventoryItemId,
        unit: item?.unit ?? "",
        available: current !== null && Number.isFinite(current) ? current : null,
        deduction: 0,
        entries: 0
      };
      existing.deduction += Number.isFinite(amount) && amount > 0 ? amount : 0;
      if (offered && amount > 0) existing.entries += 1;
      grouped.set(entry.inventoryItemId, existing);
    }
    return Array.from(grouped.values()).map((item) => ({
      ...item,
      estimated: item.available === null ? null : item.available - item.deduction
    }));
  })();
  const effectiveEntries = selected.map((id) => ({ id, name: selectedAnimalName(id), category: selectedCategories[id] ?? "", entry: entryFor(id) }));
  const outcomeCounts = {
    ate: effectiveEntries.filter(({ entry }) => entry.outcome === "ate").length,
    refused: effectiveEntries.filter(({ entry }) => entry.outcome === "refused").length,
    notOffered: effectiveEntries.filter(({ entry }) => entry.outcome === "not_offered").length,
    unknown: effectiveEntries.filter(({ entry }) => entry.outcome === "unknown").length
  };
  const preyCount = effectiveEntries.filter(({ entry }) => Boolean(entry.foodType.trim() || entry.foodSize.trim() || entry.inventoryItemId)).length;
  const deductionCount = effectiveEntries.filter(({ category, entry }) =>
    category === "reptiles" && Boolean(entry.inventoryItemId) && (entry.outcome === "ate" || entry.outcome === "refused")
  ).length;

  function renderFeedingFields(
    entry: FeedingFormState,
    onChange: (field: keyof FeedingFormState, value: string) => void,
    isReptile: boolean,
    includeNotes = false
  ) {
    return <>
      <Field label={t("outcome")} required>
        <Select value={entry.outcome} onChange={(event) => onChange("outcome", event.target.value)}>
          <option value="ate">{t("ate")}</option>
          <option value="refused">{t("refused")}</option>
          <option value="not_offered">{t("not_offered")}</option>
          <option value="unknown">{t("feedingUnknown")}</option>
        </Select>
      </Field>
      <Field label={t("foodType")}><Input value={entry.foodType} onChange={(event) => onChange("foodType", event.target.value)} /></Field>
      <Field label={t("foodSize")}><Input value={entry.foodSize} onChange={(event) => onChange("foodSize", event.target.value)} /></Field>
      <Field label={`${t("foodWeight")} (${weightUnitLabel()})`}>
        <Input type="number" min="0.01" step="0.01" value={entry.foodWeightG} onChange={(event) => onChange("foodWeightG", event.target.value)} />
      </Field>
      {isReptile && <>
        <Field label={locale === "it" ? "Stato della preda" : "Prey condition"}>
          <Select value={entry.preyState} onChange={(event) => onChange("preyState", event.target.value)}>
            <option value="unknown">{locale === "it" ? "Non specificato" : "Unspecified"}</option>
            <option value="frozen">{locale === "it" ? "Congelata" : "Frozen"}</option>
            <option value="thawed">{locale === "it" ? "Scongelata" : "Thawed"}</option>
            <option value="live">{locale === "it" ? "Viva" : "Live"}</option>
          </Select>
        </Field>
        <Field
          label={locale === "it" ? "Collega la preda all'inventario" : "Link prey to inventory"}
          hint={locale === "it"
            ? "Lo scarico avviene quando la preda è offerta: sia se viene mangiata sia se viene rifiutata. Non viene scaricata se non è offerta."
            : "Stock is deducted when prey is offered: both when eaten and when refused. It is not deducted when prey is not offered."}
        >
          <Select value={entry.inventoryItemId} onChange={(event) => {
            const value = event.target.value;
            const item = inventoryItems.find((candidate) => candidate.id === value);
            const weightValue = Number(entry.foodWeightG);
            const preyWeight = entry.foodWeightG && Number.isFinite(weightValue) && weightValue > 0 ? weightToGrams(entry.foodWeightG) : null;
            onChange("inventoryItemId", value);
            onChange("inventoryQuantity", item ? suggestedInventoryQuantity(item.unit, preyWeight) : "");
            if (item && !entry.foodType) onChange("foodType", item.name);
          }}>
            <option value="">{locale === "it" ? "Nessun collegamento" : "No inventory link"}</option>
            {inventoryItems.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.quantityOnHand} {item.unit}</option>)}
          </Select>
        </Field>
        {entry.inventoryItemId && <Field
          label={locale === "it" ? "Quantità da scaricare per animale" : "Deduction quantity per animal"}
          hint={locale === "it" ? "La quantità viene applicata a ogni animale collegato a questa voce." : "This quantity is applied once for each animal linked to this item."}
        >
          <Input type="number" min="0.001" step="0.001" value={entry.inventoryQuantity} onChange={(event) => onChange("inventoryQuantity", event.target.value)} />
        </Field>}
      </>}
      {includeNotes && <Field label={locale === "it" ? "Nota specifica per questo animale" : "Notes for this animal"}><Textarea rows={2} value={entry.notes} onChange={(event) => onChange("notes", event.target.value)} /></Field>}
    </>;
  }

  const inventoryPreviewPanel = inventoryPreview.length > 0 ? <section className="feeding-inventory-preview" aria-label={locale === "it" ? "Riepilogo inventario" : "Inventory summary"}>
    <div className="feeding-inventory-preview-heading">
      <span className="feeding-inventory-icon"><Icon name="box" size={17} /></span>
      <div>
        <strong>{locale === "it" ? "Scarichi inventario previsti" : "Expected inventory deductions"}</strong>
        <small>{locale === "it" ? "Il saldo tiene conto solo degli esiti mangiato e rifiutato." : "Balance includes only eaten and refused outcomes."}</small>
      </div>
    </div>
    {inventoryPreview.map((item) => <div className="feeding-inventory-line" key={item.name}>
      <span><strong>{item.name}</strong><small>{item.entries} {locale === "it" ? "scarichi" : "deductions"}</small></span>
      <span className="feeding-inventory-values">
        <small>{locale === "it" ? "Disponibile" : "Available"}: {item.available === null ? "—" : `${item.available} ${item.unit}`}</small>
        <small>{locale === "it" ? "Da scaricare" : "To deduct"}: {item.deduction.toLocaleString(locale, { maximumFractionDigits: 3 })} {item.unit}</small>
        <strong className={item.estimated !== null && item.estimated < 0 ? "is-insufficient" : ""}>
          {locale === "it" ? "Saldo stimato" : "Estimated balance"}: {item.estimated === null ? "—" : `${item.estimated.toLocaleString(locale, { maximumFractionDigits: 3 })} ${item.unit}`}
        </strong>
      </span>
    </div>)}
    {inventoryPreview.some((item) => item.estimated !== null && item.estimated < 0) && <p className="feeding-inventory-warning"><Icon name="alert" size={15} />{locale === "it" ? "La quantità supera la giacenza: il server bloccherà la registrazione finché non correggi gli scarichi." : "The requested quantity exceeds stock. The server will reject the session until deductions are corrected."}</p>}
  </section> : null;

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
                <div className="feeding-detail"><span className={`feeding-outcome-label feeding-outcome-${outcomeValue}`}><Icon name={outcomeIcon(outcomeValue)} size={13} />{outcomeLabel(outcomeValue)}</span><span>{getString(entry, "foodType") || "—"} · {getString(entry, "foodSize") || "—"}</span>{entry.foodWeightG ? <small>{formatWeight(String(entry.foodWeightG), locale)}</small> : null}{getString(animal, "category") === "reptiles" && <><small>{({ unknown: locale === "it" ? "Stato non specificato" : "Condition unspecified", frozen: locale === "it" ? "Congelata" : "Frozen", thawed: locale === "it" ? "Scongelata" : "Thawed", live: locale === "it" ? "Viva" : "Live" } as Record<string, string>)[getString(entry, "preyState", "unknown")]}</small>{Boolean(entry.inventoryItemId) && <small>{Boolean(entry.inventoryDeducted) ? (locale === "it" ? "Scaricata dal magazzino" : "Deducted from inventory") : (locale === "it" ? "Collegata al magazzino" : "Linked to inventory")}</small>}</>}</div>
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

    {modal && <Modal
      title={bulk ? (locale === "it" ? "Registrazione multipla" : "Bulk feeding") : (locale === "it" ? "Registrazione singola" : "Single feeding")}
      onClose={() => { setModal(false); setFormDirty(false); }}
      hasUnsavedChanges={formDirty}
      discardMessage={locale === "en" ? "Discard this feeding session? The selected animals and entries will be lost." : "Scartare questa registrazione? Gli animali selezionati e i dati inseriti andranno persi."}
      wide
      className="feeding-wizard-modal"
      backdropClassName="feeding-wizard-backdrop"
    >
      <form className="form-stack feeding-wizard-form" onSubmit={handleFormSubmit}>
        {error && <Alert tone="danger">{error}</Alert>}
        {bulk && <nav className="feeding-stepper" aria-label={locale === "it" ? "Passaggi della registrazione" : "Feeding registration steps"}>
          {[
            { number: 1, title: locale === "it" ? "Animali" : "Animals", description: locale === "it" ? "Data e selezione" : "Date and selection" },
            { number: 2, title: locale === "it" ? "Dettagli" : "Details", description: locale === "it" ? "Dati e eccezioni" : "Shared data and overrides" },
            { number: 3, title: locale === "it" ? "Riepilogo" : "Review", description: locale === "it" ? "Controllo finale" : "Final check" }
          ].map((step) => <div className={`feeding-stepper-item ${wizardStep === step.number ? "is-current" : wizardStep > step.number ? "is-complete" : ""}`} key={step.number} aria-current={wizardStep === step.number ? "step" : undefined}>
            <span className="feeding-stepper-number">{wizardStep > step.number ? <Icon name="check" size={14} /> : step.number}</span>
            <span><strong>{step.title}</strong><small>{step.description}</small></span>
          </div>)}
        </nav>}

        {(!bulk || wizardStep === 1) && <section className="feeding-step-panel">
          <div className="feeding-section-heading">
            <div>
              <span className="feeding-section-kicker">{bulk ? (locale === "it" ? "PASSAGGIO 1 DI 3" : "STEP 1 OF 3") : (locale === "it" ? "REGISTRAZIONE SINGOLA" : "SINGLE REGISTRATION")}</span>
              <h3>{bulk ? (locale === "it" ? "Quando e quali animali?" : "When and which animals?") : (locale === "it" ? "Registra il pasto di un animale" : "Record one animal's feeding")}</h3>
              <p>{bulk
                ? (locale === "it" ? "Scegli una data e seleziona tutti gli animali coinvolti. La selezione resta memorizzata anche quando cambi ricerca o pagina." : "Choose a date and select every animal involved. Your selection is kept when you change search or pagination.")
                : (locale === "it" ? "Seleziona un animale e inserisci i dettagli del pasto in un'unica schermata." : "Select one animal and enter its feeding details in one screen.")}</p>
            </div>
          </div>
          <div className="feeding-date-field">
            <Field label={t("feedingDate")} required>
              <Input type="datetime-local" required value={performedAt} onChange={(event) => { setPerformedAt(event.target.value); setFormDirty(true); }} />
            </Field>
          </div>
          <div className="feeding-animal-selector">
            <div className="selector-header feeding-animal-search-sticky">
              <div>
                <strong>{t("selectAnimals")} <span className="field-required" aria-hidden="true">*</span></strong>
                <small>{selected.length} {t("selected")}{!bulk ? (locale === "it" ? " · massimo 1" : " · 1 maximum") : ""}</small>
              </div>
              <label className="search-control">
                <Icon name="search" />
                <input value={animalSearch} onChange={(event) => setAnimalSearch(event.target.value)} placeholder={t("search")} />
              </label>
            </div>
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
            {selected.length > 0 && <div className="feeding-selected-animals" aria-label={locale === "en" ? "Selected animals" : "Animali selezionati"}>
              {selected.map((id) => <span className="feeding-selected-chip" key={id}>
                {selectedAnimalName(id)}
                <button type="button" aria-label={(locale === "en" ? "Remove " : "Rimuovi ") + selectedAnimalName(id)} onClick={() => toggleAnimal(id)}><Icon name="close" size={12} /></button>
              </span>)}
            </div>}
            {animalsResource.loading && !animalsResource.data ? <LoadingState /> : <div className="animal-picker feeding-animal-picker">
              {animalResults.map((animal) => <label className={`animal-option ${selected.includes(animal.id) ? "selected" : ""}`} key={animal.id}>
                <input type="checkbox" checked={selected.includes(animal.id)} onChange={() => toggleAnimal(animal.id)} />
                <span className="animal-avatar"><Icon name="snake" size={14} /></span>
                <span><strong>{animal.name}</strong><small>{animal.identifier || animal.species}</small></span>
                <i>{selected.includes(animal.id) ? <Icon name="check" size={16} /> : null}</i>
              </label>)}
              {!animalResults.length && <p className="muted-note">{t("noAnimals")}</p>}
            </div>}
            {totalPagesAnimals > 1 && <div className="pagination">
              <span>{t("page")} {animalPage} / {totalPagesAnimals}</span>
              <div>
                <Button size="sm" variant="secondary" disabled={animalPage <= 1} onClick={() => setAnimalPage((current) => current - 1)} type="button">←</Button>
                <Button size="sm" variant="secondary" disabled={animalPage >= totalPagesAnimals} onClick={() => setAnimalPage((current) => current + 1)} type="button">→</Button>
              </div>
            </div>}
            {selectedCategoryPending && <p className="muted-note" role="status">{locale === "it" ? "Caricamento dei dati degli animali selezionati…" : "Loading selected animal details…"}</p>}
          </div>
        </section>}

        {bulk && wizardStep === 2 && <section className="feeding-step-panel">
          <div className="feeding-section-heading">
            <div>
              <span className="feeding-section-kicker">{locale === "it" ? "PASSAGGIO 2 DI 3" : "STEP 2 OF 3"}</span>
              <h3>{locale === "it" ? "Dati comuni e eccezioni" : "Shared data and individual overrides"}</h3>
              <p>{locale === "it" ? "Compila i campi una sola volta: verranno applicati a tutti. Apri una scheda solo quando un animale ha dati diversi." : "Fill these fields once to apply them to everyone. Open an animal card only when its data differs."}</p>
            </div>
            <span className="feeding-selected-count"><Icon name="snake" size={15} />{selected.length} {locale === "it" ? "animali" : "animals"}</span>
          </div>
          <div className="feeding-common-panel">
            <div className="feeding-common-heading">
              <strong>{locale === "it" ? "Valori predefiniti per tutti" : "Defaults for all selected animals"}</strong>
              <small>{locale === "it" ? "Le eccezioni si impostano nelle singole schede qui sotto." : "Set exceptions in the individual cards below."}</small>
            </div>
            <div className="feeding-common-grid">
              {renderFeedingFields(commonEntry, updateCommon, selectedHasReptiles)}
            </div>
            <Field label={t("notes")}>
              <Textarea rows={2} value={sessionNotes} onChange={(event) => { setSessionNotes(event.target.value); setFormDirty(true); }} />
            </Field>
            {preyInventory.loading && selectedHasReptiles && <p className="muted-note" role="status">{locale === "it" ? "Caricamento inventario alimenti…" : "Loading food inventory…"}</p>}
            {inventoryPreviewPanel}
          </div>
          <div className="feeding-exceptions-section">
            <div className="subsection-heading">
              <h3>{locale === "it" ? "Animali selezionati" : "Selected animals"}</h3>
              <span>{selected.length}</span>
            </div>
            <p className="feeding-exceptions-hint">{locale === "it" ? "Per impostazione predefinita ogni animale usa i dati comuni. Personalizza solo quelli che fanno eccezione." : "By default, every animal uses the shared values. Customize only the animals that differ."}</p>
            <div className="feeding-exception-list">
              {selected.map((id) => {
                const entry = entryFor(id);
                const customized = Object.keys(entries[id] ?? {}).length > 0;
                const expanded = expandedEntries.includes(id);
                return <article className={`feeding-exception-card ${customized ? "is-customized" : ""}`} key={id}>
                  <div className="feeding-exception-head">
                    <div className="animal-mini">
                      <span className="animal-avatar"><Icon name="snake" size={14} /></span>
                      <span><strong>{selectedAnimalName(id)}</strong><small>{selectedCategories[id] === "reptiles" ? (locale === "it" ? "Rettili" : "Reptiles") : (animalResults.find((item) => item.id === id)?.species || "")}</small></span>
                    </div>
                    <div className="feeding-exception-actions">
                      <span className={customized ? "feeding-custom-state" : "feeding-default-state"}>{customized ? (locale === "it" ? "Personalizzato" : "Customized") : (locale === "it" ? "Dati comuni" : "Shared values")}</span>
                      <Button type="button" size="sm" variant="secondary" onClick={() => setExpandedEntries((current) => expanded ? current.filter((value) => value !== id) : [...current, id])}>
                        <Icon name={expanded ? "close" : "edit"} size={14} />{expanded ? (locale === "it" ? "Chiudi" : "Close") : (customized ? (locale === "it" ? "Modifica" : "Edit") : (locale === "it" ? "Personalizza" : "Customize"))}
                      </Button>
                      {customized && <Button type="button" size="sm" variant="ghost" onClick={() => setEntries((current) => {
                        const next = { ...current };
                        delete next[id];
                        return next;
                      })}>{locale === "it" ? "Ripristina" : "Reset"}</Button>}
                    </div>
                  </div>
                  <div className="feeding-exception-summary">
                    <span className={`feeding-outcome-label feeding-outcome-${entry.outcome}`}><Icon name={outcomeIcon(entry.outcome)} size={13} />{outcomeLabel(entry.outcome)}</span>
                    <span>{entry.foodType || (locale === "it" ? "Preda non specificata" : "No prey specified")}</span>
                    {entry.foodWeightG && <small>{entry.foodWeightG} {weightUnitLabel()}</small>}
                    {entry.inventoryItemId && <small>{locale === "it" ? "Inventario collegato" : "Inventory linked"}</small>}
                  </div>
                  {expanded && <div className="feeding-exception-fields">
                    {renderFeedingFields(entry, (field, value) => updateEntry(id, field, value), selectedCategories[id] === "reptiles", true)}
                  </div>}
                </article>;
              })}
            </div>
          </div>
        </section>}

        {bulk && wizardStep === 3 && <section className="feeding-step-panel">
          <div className="feeding-section-heading">
            <div>
              <span className="feeding-section-kicker">{locale === "it" ? "PASSAGGIO 3 DI 3" : "STEP 3 OF 3"}</span>
              <h3>{locale === "it" ? "Controlla prima di registrare" : "Review before saving"}</h3>
              <p>{locale === "it" ? "Verifica esiti, prede e scarichi. Nessuna modifica viene salvata finché non premi Registra." : "Review outcomes, prey and deductions. Nothing is saved until you choose Register."}</p>
            </div>
          </div>
          <div className="feeding-summary-stats">
            <div><strong>{selected.length}</strong><span>{locale === "it" ? "Animali" : "Animals"}</span></div>
            <div><strong>{preyCount}</strong><span>{locale === "it" ? "Prede indicate" : "Prey specified"}</span></div>
            <div><strong>{outcomeCounts.ate}</strong><span>{locale === "it" ? "Mangiato" : "Eaten"}</span></div>
            <div><strong>{outcomeCounts.refused}</strong><span>{locale === "it" ? "Rifiutato" : "Refused"}</span></div>
            <div><strong>{outcomeCounts.notOffered}</strong><span>{locale === "it" ? "Non offerto" : "Not offered"}</span></div>
            <div><strong>{outcomeCounts.unknown}</strong><span>{locale === "it" ? "Sconosciuto" : "Unknown"}</span></div>
            <div><strong>{deductionCount}</strong><span>{locale === "it" ? "Scarichi inventario" : "Inventory deductions"}</span></div>
          </div>
          <div className="feeding-summary-table-wrap">
            <table className="feeding-summary-table">
              <thead><tr>
                <th>{locale === "it" ? "Animale" : "Animal"}</th>
                <th>{t("outcome")}</th>
                <th>{locale === "it" ? "Preda" : "Prey"}</th>
                <th>{t("foodWeight")}</th>
                <th>{locale === "it" ? "Inventario" : "Inventory"}</th>
              </tr></thead>
              <tbody>{effectiveEntries.map(({ id, name, category, entry }) => {
                const item = inventoryItems.find((candidate) => candidate.id === entry.inventoryItemId);
                const offered = entry.outcome === "ate" || entry.outcome === "refused";
                return <tr key={id}>
                  <td><strong>{name}</strong></td>
                  <td><span className={`feeding-outcome-label feeding-outcome-${entry.outcome}`}><Icon name={outcomeIcon(entry.outcome)} size={13} />{outcomeLabel(entry.outcome)}</span></td>
                  <td>{entry.foodType || "—"}{entry.foodSize ? ` · ${entry.foodSize}` : ""}</td>
                  <td>{entry.foodWeightG ? `${entry.foodWeightG} ${weightUnitLabel()}` : "—"}</td>
                  <td>{category === "reptiles" && entry.inventoryItemId
                    ? <span>{item?.name ?? entry.inventoryItemId}<small>{offered
                      ? `− ${entry.inventoryQuantity} ${item?.unit ?? ""}`
                      : (locale === "it" ? "Collegato · nessuno scarico" : "Linked · no deduction")}</small></span>
                    : "—"}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>
          {inventoryPreviewPanel}
          <div className="feeding-session-notes-preview">
            <strong>{t("notes")}</strong>
            <p>{sessionNotes || (locale === "it" ? "Nessuna nota di sessione." : "No session notes.")}</p>
            <small>{formatDateTime(dateTimeInputToUtc(performedAt, timezone), locale, timezone)}</small>
          </div>
        </section>}

        {!bulk && selected.length > 0 && <section className="feeding-single-preview">
          <div className="feeding-single-summary">
            <strong>{selectedAnimalName(selected[0]!)}</strong>
            <span>{locale === "it" ? "Un solo animale selezionato" : "One animal selected"}</span>
          </div>
          <div className="feeding-common-panel">
            <div className="feeding-common-grid">
              {renderFeedingFields(commonEntry, updateCommon, selectedHasReptiles)}
            </div>
            <Field label={t("notes")}><Textarea rows={2} value={sessionNotes} onChange={(event) => { setSessionNotes(event.target.value); setFormDirty(true); }} /></Field>
            {preyInventory.loading && selectedHasReptiles && <p className="muted-note" role="status">{locale === "it" ? "Caricamento inventario alimenti…" : "Loading food inventory…"}</p>}
            {inventoryPreviewPanel}
          </div>
        </section>}

        <div className="modal-actions feeding-wizard-actions">
          {bulk ? <>
            <Button type="button" variant="secondary" disabled={wizardStep === 1 || busy} onClick={() => { setError(""); setWizardStep((step) => Math.max(1, step - 1)); }}>
              {locale === "it" ? "Indietro" : "Back"}
            </Button>
            {wizardStep < 3
              ? <Button key="feeding-step-continue" type="button" disabled={busy || (wizardStep === 1 && (!selected.length || selectedCategoryPending))} onClick={() => {
                  if (wizardStep === 1) {
                    if (!validateFeedingDate()) return;
                    setError("");
                    setWizardStep(2);
                  } else advanceToSummary();
                }}>{locale === "it" ? "Continua" : "Continue"}<Icon name="arrow" size={15} /></Button>
              : <Button key="feeding-step-submit" type="submit" disabled={busy || !selected.length}>{busy ? t("loading") : (locale === "it" ? "Registra sessione" : "Register session")}<Icon name="check" size={15} /></Button>}
          </> : <>
            <Button type="button" variant="secondary" disabled={busy} onClick={async () => {
              if (!formDirty || await requestConfirmation({
                title: locale === "it" ? "Scarta registrazione alimentazione" : "Discard feeding session",
                description: locale === "it" ? "Gli animali selezionati e i dati inseriti non verranno salvati." : "Selected animals and entered feeding details will not be saved.",
                confirmLabel: locale === "it" ? "Scarta modifiche" : "Discard changes",
                cancelLabel: locale === "it" ? "Continua a modificare" : "Keep editing"
              })) { setModal(false); setFormDirty(false); }
            }}>{t("cancel")}</Button>
            <Button type="submit" disabled={busy || selected.length !== 1 || selectedCategoryPending}>{busy ? t("loading") : t("registerFeeding")}<Icon name="check" size={15} /></Button>
          </>}
        </div>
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