import { useState, type FormEvent } from "react";
import { parseInventoryItemsResponse, parseInventoryMovementsResponse } from "@vivarqo/contracts/inventory";
import type { InventoryItemDto, InventoryItemsResponseDto, InventoryMovementsResponseDto } from "@vivarqo/contracts/inventory";
import { api, ApiError } from "../../lib/api";
import { dateTimeInputToUtc, formatDate, formatNumber, getString, localDateTimeValue, queryString } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import { translate } from "../../lib/i18n";
import { useResource } from "../../hooks/useResource";
import { RemoteSelect } from "../../components/RemoteSelect";
import { Alert, Badge, Button, DataTable, EmptyState, ErrorState, Field, FormSection, Icon, IconButton, Input, ListToolbar, LoadingState, Modal, PageHeader, WorkflowGuide, Pagination, Panel, PanelHeader, Select, Textarea, ViewSwitcher, useToast } from "../../components/ui";
type InventorySummaryDto = {
  periodDays: number;
  lowStock: Array<{ id: string; name: string; quantityOnHand: number | string; minimumQuantity: number | string; unit: string }>;
  expiredLots: Array<{ id: string; lotCode: string | null; quantityRemaining: number | string; expiresAt: string | null; item: { name: string; unit: string } }>;
  expiringLots: Array<{ id: string; lotCode: string | null; quantityRemaining: number | string; expiresAt: string | null; item: { name: string; unit: string } }>;
  consumption: Array<{ itemId: string; averageDailyConsumption: number; forecastDaysRemaining: number | null; unit: string | null }>;
};
function parseInventorySummary(value: unknown): InventorySummaryDto {
  if (typeof value !== "object" || value === null) throw new Error("Invalid inventory summary");
  return value as InventorySummaryDto;
}
const inventoryCategories = ["food", "substrate", "material", "equipment", "other"] as const;

export function InventoryPage({ locale, path }: { locale: Locale; path: string }) {
  const t = (key: string) => translate(locale, key);
  const initialQuery = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?")) : "");
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [active, setActive] = useState("true");
  const [lowStock, setLowStock] = useState(initialQuery.get("lowStock") === "true");
  const [category, setCategory] = useState("");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [itemModal, setItemModal] = useState(false);
  const [editing, setEditing] = useState<InventoryItemDto | null>(null);
  const [form, setForm] = useState({ name: "", category: "food", unit: "unit", quantityOnHand: "0", minimumQuantity: "", notes: "" });
  const [lotItem, setLotItem] = useState<InventoryItemDto | null>(null);
  const [lots, setLots] = useState<Array<{ id: string; lotCode: string | null; quantityReceived: number | string; quantityRemaining: number | string; unitCostCents: number | null; purchasedAt: string; expiresAt: string | null; supplier: { id: string; name: string } | null }>>([]);
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [lotForm, setLotForm] = useState({ supplierId: "", lotCode: "", quantity: "", unitCost: "", purchasedAt: localDateTimeValue(), expiresAt: "", notes: "" });
  const [newSupplierName, setNewSupplierName] = useState("");
  const [movementItem, setMovementItem] = useState<InventoryItemDto | null>(null);
  const [movementForm, setMovementForm] = useState({ movementType: "in", quantity: "", occurredAt: localDateTimeValue(), unitCost: "", reference: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { toast, show } = useToast();
  const url = "/inventory/items" + queryString({ page, pageSize: 25, active, q, category, lowStock: lowStock ? "true" : null });
  const resource = useResource<InventoryItemsResponseDto>(url, parseInventoryItemsResponse);
  const summary = useResource<InventorySummaryDto>("/inventory/summary?days=30", parseInventorySummary);
  const movements = useResource<InventoryMovementsResponseDto>(movementItem ? `/inventory/items/${getString(movementItem, "id")}/movements?page=1&pageSize=100` : null, parseInventoryMovementsResponse);

  function openItem(item?: InventoryItemDto) {
    setEditing(item ?? null);
    setForm({
      name: getString(item, "name"), category: getString(item, "category", "food"), unit: getString(item, "unit", "unit"),
      quantityOnHand: getString(item, "quantityOnHand", "0"), minimumQuantity: getString(item, "minimumQuantity"),
      notes: getString(item, "notes")
    });
    setError(""); setItemModal(true);
  }
  async function saveItem(event: FormEvent) {
    event.preventDefault();
    const quantity = Number(form.quantityOnHand);
    const minimum = form.minimumQuantity === "" ? null : Number(form.minimumQuantity);
    if (!form.name.trim() || !form.unit.trim() || (!editing && (!Number.isFinite(quantity) || quantity < 0))
      || (minimum !== null && (!Number.isFinite(minimum) || minimum < 0))) {
      setError(locale === "it" ? "Controlla nome, unità di misura e quantità: devono essere valori validi e non negativi." : "Check the name, unit and quantities: values must be valid and non-negative.");
      return;
    }
    setBusy(true); setError("");
    try {
      const shared = {
        name: form.name.trim(), category: form.category, unit: form.unit.trim(),
        minimumQuantity: minimum,
        notes: form.notes || null
      };
      if (editing) await api.patch("/inventory/items/" + getString(editing, "id"), shared);
      else await api.post("/inventory/items", { ...shared, quantityOnHand: Number(form.quantityOnHand) });
      setItemModal(false); resource.reload(); show(t("saveSuccess"));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }
  function openMovement(item: InventoryItemDto) {
    setMovementItem(item);
    setMovementForm({ movementType: "in", quantity: "", occurredAt: localDateTimeValue(), unitCost: "", reference: "", notes: "" });
    setError("");
  }
  async function openLots(item: InventoryItemDto) {
    setLotItem(item);
    setError("");
    setLotForm({ supplierId: "", lotCode: "", quantity: "", unitCost: "", purchasedAt: localDateTimeValue(), expiresAt: "", notes: "" });
    try {
      const [lotResponse, supplierResponse] = await Promise.all([
        api.get<{ lots: typeof lots }>(`/inventory/items/${getString(item, "id")}/lots`),
        api.get<{ suppliers: typeof suppliers }>("/inventory/suppliers"),
      ]);
      setLots(lotResponse.lots);
      setSuppliers(supplierResponse.suppliers);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    }
  }
  async function saveLot(event: FormEvent) {
    event.preventDefault();
    if (!lotItem) return;
    setBusy(true); setError("");
    try {
      await api.post(`/inventory/items/${getString(lotItem, "id")}/lots`, {
        supplierId: lotForm.supplierId || null,
        lotCode: lotForm.lotCode || null,
        quantity: Number(lotForm.quantity),
        unitCostCents: lotForm.unitCost ? Math.round(Number(lotForm.unitCost.replace(",", ".")) * 100) : null,
        purchasedAt: dateTimeInputToUtc(lotForm.purchasedAt),
        expiresAt: lotForm.expiresAt || null,
        notes: lotForm.notes || null,
      });
      const response = await api.get<{ lots: typeof lots }>(`/inventory/items/${getString(lotItem, "id")}/lots`);
      setLots(response.lots); resource.reload(); show(t("saveSuccess"));
      setLotForm({ ...lotForm, lotCode: "", quantity: "", unitCost: "", expiresAt: "", notes: "" });
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally { setBusy(false); }
  }
  async function createSupplier(event: FormEvent) {
    event.preventDefault();
    if (!newSupplierName.trim()) return;
    setBusy(true); setError("");
    try {
      const response = await api.post<{ supplier: { id: string; name: string } }>("/inventory/suppliers", { name: newSupplierName.trim() });
      setSuppliers((current) => [...current, response.supplier].sort((a, b) => a.name.localeCompare(b.name)));
      setLotForm((current) => ({ ...current, supplierId: response.supplier.id }));
      setNewSupplierName("");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally { setBusy(false); }
  }


  async function editSupplier(supplier: { id: string; name: string }) {
    const name = window.prompt(locale === "it" ? "Nome fornitore" : "Supplier name", supplier.name);
    if (name === null || !name.trim()) return;
    try {
      await api.patch(`/inventory/suppliers/${supplier.id}`, { name: name.trim() });
      setSuppliers((current) => current.map((entry) => entry.id === supplier.id ? { ...entry, name: name.trim() } : entry));
      show(t("saveSuccess"));
    } catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
  }
  async function deleteSupplier(supplier: { id: string; name: string }) {
    if (!window.confirm(locale === "it" ? `Eliminare il fornitore "${supplier.name}"? I lotti resteranno senza fornitore.` : `Delete supplier "${supplier.name}"? Existing lots will be kept without a supplier.`)) return;
    try {
      await api.delete(`/inventory/suppliers/${supplier.id}`);
      setSuppliers((current) => current.filter((entry) => entry.id !== supplier.id));
      setLotForm((current) => ({ ...current, supplierId: current.supplierId === supplier.id ? "" : current.supplierId }));
      const response = await api.get<{ lots: typeof lots }>(`/inventory/items/${getString(lotItem, "id")}/lots`);
      setLots(response.lots); show(t("saveSuccess"));
    } catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
  }
  async function editLot(lot: (typeof lots)[number]) {
    const lotCode = window.prompt(locale === "it" ? "Codice lotto" : "Lot code", lot.lotCode ?? "");
    if (lotCode === null) return;
    const expiry = window.prompt(locale === "it" ? "Scadenza (AAAA-MM-GG, vuoto = nessuna)" : "Expiry (YYYY-MM-DD, blank = none)", lot.expiresAt?.slice(0, 10) ?? "");
    if (expiry === null) return;
    if (expiry && !/^\\d{4}-\\d{2}-\\d{2}$/.test(expiry)) { show(locale === "it" ? "Data di scadenza non valida." : "Invalid expiry date."); return; }
    try {
      await api.patch(`/inventory/items/${getString(lotItem, "id")}/lots/${lot.id}`, { lotCode: lotCode.trim() || null, expiresAt: expiry || null });
      const response = await api.get<{ lots: typeof lots }>(`/inventory/items/${getString(lotItem, "id")}/lots`);
      setLots(response.lots); summary.reload(); show(t("saveSuccess"));
    } catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
  }
  async function countLot(lot: (typeof lots)[number]) {
    const counted = window.prompt(locale === "it" ? "Quantità fisica rilevata" : "Counted physical quantity", String(lot.quantityRemaining));
    if (counted === null) return;
    const value = Number(counted.replace(",", "."));
    if (!Number.isFinite(value) || value < 0 || Math.round(value * 1000) !== value * 1000) { show(locale === "it" ? "Inserisci una quantità valida (max 3 decimali)." : "Enter a valid quantity (max 3 decimals)."); return; }
    try {
      await api.post(`/inventory/items/${getString(lotItem, "id")}/lots/${lot.id}/count`, { countedQuantity: value, occurredAt: new Date().toISOString(), notes: locale === "it" ? "Rettifica da inventario fisico" : "Physical inventory count" });
      const response = await api.get<{ lots: typeof lots }>(`/inventory/items/${getString(lotItem, "id")}/lots`);
      setLots(response.lots); resource.reload(); summary.reload(); show(t("saveSuccess"));
    } catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
  }
  async function deleteLot(lot: (typeof lots)[number]) {
    if (!window.confirm(locale === "it" ? "Eliminare questo lotto? È possibile solo se non ha consumi o rettifiche." : "Delete this lot? Only unused lots without adjustments can be deleted.")) return;
    try {
      await api.delete(`/inventory/items/${getString(lotItem, "id")}/lots/${lot.id}`);
      const response = await api.get<{ lots: typeof lots }>(`/inventory/items/${getString(lotItem, "id")}/lots`);
      setLots(response.lots); resource.reload(); summary.reload(); show(t("saveSuccess"));
    } catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
  }

  async function saveMovement(event: FormEvent) {
    event.preventDefault(); if (!movementItem) return; setBusy(true); setError("");
    try {
      const body = {
        movementType: movementForm.movementType, quantity: Number(movementForm.quantity),
        occurredAt: dateTimeInputToUtc(movementForm.occurredAt),
        unitCostCents: movementForm.unitCost ? Math.round(Number(movementForm.unitCost.replace(",", ".")) * 100) : null,
        reference: movementForm.reference || null, notes: movementForm.notes || null
      };
      await api.post(`/inventory/items/${getString(movementItem, "id")}/movements`, body);
      setMovementItem(null); resource.reload(); show(t("saveSuccess"));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }
  async function archiveItem(item: InventoryItemDto) {
    if (!window.confirm(t("confirmArchive"))) return;
    try { await api.post(`/inventory/items/${getString(item, "id")}/archive`); resource.reload(); show(t("archive")); }
    catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
  }

  const rows = (resource.data?.items ?? []).map((item) => [
    <div className="item-name"><span className="item-symbol"><Icon name="box" size={17} /></span><span><strong>{getString(item, "name")}</strong><small>{t(`item_${getString(item, "category")}`)} · {getString(item, "unit")}</small></span></div>,
    <strong className="number-cell">{formatNumber(getString(item, "quantityOnHand"), locale, 3)} {getString(item, "unit")}</strong>,
    getString(item, "minimumQuantity") ? formatNumber(getString(item, "minimumQuantity"), locale, 3) : "—",
    Boolean(item.isActive) && item.minimumQuantity !== null && Number(item.quantityOnHand) <= Number(item.minimumQuantity) ? <Badge tone="warning">{t("lowStock")}</Badge> : <Badge tone={Boolean(item.isActive) ? "success" : "neutral"}>{Boolean(item.isActive) ? t("active") : t("archived")}</Badge>,
    <div className="row-actions"><IconButton label={locale === "it" ? "Lotti e scadenze" : "Lots and expiry"} onClick={() => void openLots(item)}><Icon name="layers" /></IconButton><IconButton label={t("movements")} onClick={() => openMovement(item)}><Icon name="clock" /></IconButton><IconButton label={t("edit")} onClick={() => openItem(item)}><Icon name="edit" /></IconButton>{Boolean(item.isActive) && <IconButton label={t("archive")} onClick={() => void archiveItem(item)}><Icon name="archive" /></IconButton>}</div>
  ]);

  return <div className="page-stack">
    <PageHeader eyebrow={t("navResources")} title={t("inventoryTitle")} description={t("inventorySubtitle")} action={<Button onClick={() => openItem()}><Icon name="plus" />{t("addItem")}</Button>} />
    <WorkflowGuide
      label={locale === "it" ? "COME FUNZIONA" : "HOW IT WORKS"}
      title={locale === "it" ? "Dalla scorta al riordino" : "From stock tracking to reorder"}
      description={locale === "it" ? "Ogni articolo ha una quantità disponibile, una soglia minima e movimenti tracciati." : "Each item has an available quantity, a minimum threshold and a movement history."}
      steps={locale === "it" ? [{ title: "Crea un articolo", description: "Definisci nome, categoria, unità di misura e soglia minima." }, { title: "Registra i movimenti", description: "Aggiungi carichi, scarichi e lotti per tenere aggiornate le quantità." }, { title: "Controlla le scorte", description: "Individua gli articoli sotto soglia e i lotti in scadenza." }] : [{ title: "Create an item", description: "Set its name, category, unit of measure and minimum threshold." }, { title: "Record movements", description: "Add stock in, stock out and lots to keep quantities current." }, { title: "Review stock levels", description: "Spot items below threshold and lots approaching expiry." }]}
    />
    <Panel>
      <PanelHeader title={locale === "it" ? "Stato delle scorte" : "Stock overview"} />
      {summary.loading && !summary.data ? <LoadingState /> : summary.error ? <ErrorState message={summary.error.message} retry={summary.reload} /> : summary.data && <>
        {summary.data.expiredLots.length > 0 && <Alert tone="danger">{locale === "it" ? `${summary.data.expiredLots.length} lotti con scorte disponibili sono scaduti.` : `${summary.data.expiredLots.length} lots with remaining stock have expired.`}</Alert>}
        {summary.data.expiringLots.length > 0 && <Alert tone="warning">{locale === "it" ? `${summary.data.expiringLots.length} lotti scadono entro 30 giorni.` : `${summary.data.expiringLots.length} lots expire within 30 days.`}</Alert>}
        {summary.data.lowStock.length > 0 && <Alert tone="warning">{locale === "it" ? `${summary.data.lowStock.length} articoli sotto la soglia minima.` : `${summary.data.lowStock.length} items are at or below minimum stock.`}</Alert>}
        <DataTable headers={[t("itemName"), locale === "it" ? "Quantità" : "Quantity", locale === "it" ? "Avviso" : "Alert", locale === "it" ? "Scadenza" : "Expiry"]} rows={[
          ...summary.data.expiredLots.map((lot) => [lot.item.name, `${formatNumber(getString(lot, "quantityRemaining"), locale, 3)} ${lot.item.unit}`, locale === "it" ? "Scaduto" : "Expired", lot.expiresAt ? formatDate(lot.expiresAt, locale) : "—"]),
          ...summary.data.expiringLots.map((lot) => [lot.item.name, `${formatNumber(getString(lot, "quantityRemaining"), locale, 3)} ${lot.item.unit}`, locale === "it" ? "In scadenza" : "Expiring soon", lot.expiresAt ? formatDate(lot.expiresAt, locale) : "—"]),
          ...summary.data.lowStock.map((item) => [item.name, `${formatNumber(getString(item, "quantityOnHand"), locale, 3)} ${item.unit}`, locale === "it" ? "Scorta bassa" : "Low stock", "—"]),
        ]} empty={locale === "it" ? "Nessun avviso: scadenze e scorte sono sotto controllo." : "No alerts: expiry dates and stock levels are under control."} mobileLayout="scroll" />
        <DataTable headers={[locale === "it" ? "Consumo medio / giorno" : "Average daily use", locale === "it" ? "Autonomia stimata" : "Estimated coverage"]} rows={summary.data.consumption.map((entry) => {
          const item = resource.data?.items.find((candidate) => getString(candidate, "id") === entry.itemId);
          return [
            item ? `${getString(item, "name")} · ${formatNumber(entry.averageDailyConsumption, locale, 3)} ${entry.unit ?? ""}` : entry.itemId,
            entry.forecastDaysRemaining === null ? "—" : (locale === "it" ? `${Math.floor(entry.forecastDaysRemaining)} giorni` : `${Math.floor(entry.forecastDaysRemaining)} days`),
          ];
        })} empty={locale === "it" ? "Consumo medio non ancora disponibile: servono movimenti di scarico negli ultimi 30 giorni." : "Average use is not available yet; stock-out movements are needed in the last 30 days."} />
      </>}
    </Panel>
    <Panel>
      <PanelHeader
        title={locale === "it" ? "Articoli in magazzino" : "Inventory items"}
        action={<ViewSwitcher value={viewMode} onChange={setViewMode} label={locale === "it" ? "Modalità di visualizzazione" : "Display mode"} cardsLabel={locale === "it" ? "Schede" : "Cards"} tableLabel={locale === "it" ? "Tabella" : "Table"} />}
      />
      <ListToolbar searchValue={q} onSearchChange={(value) => { setQ(value); setPage(1); }} searchPlaceholder={t("search")}
        filters={<><Select aria-label={t("active")} value={active} onChange={(e) => { setActive(e.target.value); setPage(1); }}><option value="true">{t("active")}</option><option value="all">{t("all")}</option><option value="false">{t("archived")}</option></Select>
        <Select aria-label={t("category")} value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}><option value="">{t("category")} · {t("all")}</option>{inventoryCategories.map((value) => <option value={value} key={value}>{t("item_" + value)}</option>)}</Select>
        <label className="checkbox-field low-stock-filter"><input type="checkbox" checked={lowStock} onChange={(e) => { setLowStock(e.target.checked); setPage(1); }} />{t("lowStock")}</label></>}
        activeFilterCount={[q, active !== "true" ? active : "", category, lowStock ? "lowStock" : ""].filter(Boolean).length}
        onClearFilters={() => { setQ(""); setActive("true"); setCategory(""); setLowStock(false); setPage(1); }}
        resultCount={resource.data?.pagination.total} onRefresh={resource.reload} loading={resource.loading} />
      {resource.loading && !resource.data ? <LoadingState /> : resource.error ? <ErrorState message={resource.error.message} retry={resource.reload} /> : rows.length === 0 ? (!q && !category && !lowStock && active === "true" ? <EmptyState title={locale === "it" ? "Il magazzino è ancora vuoto" : "Your inventory is empty"} description={locale === "it" ? "Aggiungi alimenti, substrati e attrezzature per monitorare quantità, scorte minime e movimenti." : "Add food, substrate and equipment to track quantities, minimum stock and movements."} nextStep={locale === "it" ? "Crea un articolo indicando nome, unità e quantità disponibile. La soglia minima è facoltativa." : "Create an item with its name, unit and current quantity. The minimum threshold is optional."} action={<Button onClick={() => openItem()}><Icon name="plus" size={15} />{t("addItem")}</Button>} /> : <EmptyState title={locale === "it" ? "Nessun articolo corrisponde ai filtri" : "No items match these filters"} description={locale === "it" ? "Non ci sono risultati con la ricerca e i filtri attuali. Rimuovi i filtri per vedere di nuovo tutto il magazzino." : "Nothing matches the current search and filters. Clear them to see the full inventory."} action={<Button variant="secondary" onClick={() => { setQ(""); setActive("true"); setCategory(""); setLowStock(false); setPage(1); }}>{locale === "it" ? "Rimuovi filtri" : "Clear filters"}</Button>} />) : viewMode === "cards" ? <div className="inventory-card-grid">{(resource.data?.items ?? []).map((item) => {
        const quantity = Number(item.quantityOnHand);
        const minimum = item.minimumQuantity === null ? null : Number(item.minimumQuantity);
        const isLow = Boolean(item.isActive) && minimum !== null && quantity <= minimum;
        return <article className="inventory-item-card" data-low-stock={isLow ? "true" : "false"} key={item.id}>
          <div className="inventory-item-card-top">
            <span className="item-symbol"><Icon name="box" size={19} /></span>
            <Badge tone={isLow ? "warning" : item.isActive ? "success" : "neutral"}>{isLow ? t("lowStock") : item.isActive ? t("active") : t("archived")}</Badge>
          </div>
          <div className="inventory-item-heading"><h3>{item.name}</h3><span>{t(`item_${item.category}`)}</span></div>
          <div className="inventory-stock-values">
            <div><small>{t("available")}</small><strong>{formatNumber(getString(item, "quantityOnHand"), locale, 3)} <em>{item.unit}</em></strong></div>
            <div><small>{t("minimumQuantity")}</small><strong>{minimum === null ? "—" : `${formatNumber(getString(item, "minimumQuantity"), locale, 3)} ${item.unit}`}</strong></div>
          </div>
          {isLow && <p className="inventory-low-stock-note"><Icon name="alert" size={14} />{locale === "it" ? "Da riordinare: quantità pari o inferiore alla soglia." : "Reorder needed: stock is at or below its threshold."}</p>}
          {getString(item, "notes") && <p className="inventory-item-notes">{getString(item, "notes")}</p>}
          <div className="inventory-item-actions">
            <IconButton label={locale === "it" ? "Lotti e scadenze" : "Lots and expiry"} onClick={() => void openLots(item)}><Icon name="layers" /></IconButton>
            <IconButton label={t("movements")} onClick={() => openMovement(item)}><Icon name="clock" /></IconButton>
            <IconButton label={t("edit")} onClick={() => openItem(item)}><Icon name="edit" /></IconButton>
            {Boolean(item.isActive) && <IconButton label={t("archive")} onClick={() => void archiveItem(item)}><Icon name="archive" /></IconButton>}
          </div>
        </article>;
      })}</div> : <DataTable headers={[t("itemName"), t("quantity"), t("minimumQuantity"), t("status"), t("actions")]} rows={rows} empty={t("noInventory")} />}
      {resource.data?.pagination && <Pagination page={page} totalPages={resource.data.pagination.totalPages} onChange={setPage} label={t("page")} />}
    </Panel>
    {itemModal && <Modal title={editing ? t("edit") : t("addItem")} onClose={() => setItemModal(false)}>
      <form className="form-stack guided-form" onSubmit={saveItem}>{error && <Alert tone="danger">{error}</Alert>}
        <FormSection title={locale === "it" ? "Identità dell'articolo" : "Item details"} description={locale === "it" ? "Descrivi il materiale in modo da ritrovarlo rapidamente nel magazzino." : "Describe the item so you can find it quickly in inventory."}>
          <Field label={t("itemName")} hint={locale === "it" ? "Usa un nome specifico, ad esempio “Topi adulti congelati”." : "Use a specific name, such as “Frozen adult mice”."}>
            <Input required maxLength={160} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <div className="form-grid">
            <Field label={t("category")}><Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{inventoryCategories.map((value) => <option key={value} value={value}>{t(`item_${value}`)}</option>)}</Select></Field>
            <Field label={t("unit")} hint={locale === "it" ? "Esempi: pezzi, kg, confezioni, litri." : "Examples: pieces, kg, packs, litres."}><Input required maxLength={24} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} /></Field>
          </div>
        </FormSection>
        <FormSection title={locale === "it" ? "Quantità e riordino" : "Stock and reorder"} description={locale === "it" ? "La soglia minima genera un avviso quando la disponibilità la raggiunge o scende sotto." : "The minimum threshold raises an alert when stock reaches or falls below it."}>
          {!editing && <Field label={t("quantity")} hint={locale === "it" ? "Quantità attualmente presente. I movimenti futuri aggiorneranno questo valore." : "Current quantity on hand. Future movements update this value."}>
            <Input type="number" min="0" max="999999999.999" step="0.001" value={form.quantityOnHand} onChange={(e) => setForm({ ...form, quantityOnHand: e.target.value })} />
          </Field>}
          <Field label={t("minimumQuantity")} hint={locale === "it" ? "Lascia vuoto per non ricevere avvisi di scorta minima." : "Leave blank to disable minimum-stock alerts."}>
            <Input type="number" min="0" max="999999999.999" step="0.001" value={form.minimumQuantity} onChange={(e) => setForm({ ...form, minimumQuantity: e.target.value })} />
          </Field>
        </FormSection>
        <details className="form-optional-details" open={Boolean(form.notes.trim())}>
          <summary>{locale === "it" ? "Aggiungi note" : "Add notes"}</summary>
          <Field label={t("notes")}><Textarea rows={3} maxLength={20000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        </details>
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={() => setItemModal(false)}>{t("cancel")}</Button><Button type="submit" disabled={busy}>{t("save")}</Button></div>
      </form>
    </Modal>}
    {lotItem && <Modal title={`${locale === "it" ? "Lotti e fornitori" : "Lots and suppliers"} · ${getString(lotItem, "name")}`} onClose={() => setLotItem(null)} wide>
      {error && <Alert tone="danger">{error}</Alert>}
      <PanelHeader title={locale === "it" ? "Lotti registrati" : "Registered lots"} />
      <DataTable headers={[locale === "it" ? "Lotto" : "Lot", locale === "it" ? "Fornitore" : "Supplier", t("available"), locale === "it" ? "Costo unitario" : "Unit cost", locale === "it" ? "Scadenza" : "Expiry", locale === "it" ? "Azioni" : "Actions"]} rows={lots.map((lot) => [
        lot.lotCode || "—", lot.supplier?.name || "—",
        formatNumber(getString(lot, "quantityRemaining"), locale, 3),
        lot.unitCostCents === null ? "—" : (lot.unitCostCents / 100).toLocaleString(locale === "it" ? "it-IT" : "en-GB", { style: "currency", currency: "EUR" }),
        lot.expiresAt ? formatDate(lot.expiresAt, locale) : "—",
        <div className="row-actions"><IconButton label={locale === "it" ? "Modifica lotto" : "Edit lot"} onClick={() => void editLot(lot)}><Icon name="edit" /></IconButton><IconButton label={locale === "it" ? "Conteggio fisico" : "Physical count"} onClick={() => void countLot(lot)}><Icon name="clipboard-check" /></IconButton><IconButton label={locale === "it" ? "Elimina lotto" : "Delete lot"} onClick={() => void deleteLot(lot)}><Icon name="trash-2" /></IconButton></div>,
      ])} empty={locale === "it" ? "Nessun lotto registrato" : "No lots recorded"} mobileLayout="scroll" />
      <div className="panel-separator" />
      <PanelHeader title={locale === "it" ? "Registra un acquisto / nuovo lotto" : "Record a purchase / new lot"} />
      <form className="form-stack" onSubmit={saveLot}>
        <div className="form-grid">
          <Field label={locale === "it" ? "Fornitore" : "Supplier"}><Select value={lotForm.supplierId} onChange={(e) => setLotForm({ ...lotForm, supplierId: e.target.value })}><option value="">—</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</Select></Field>
          <Field label={locale === "it" ? "Codice lotto" : "Lot code"}><Input value={lotForm.lotCode} onChange={(e) => setLotForm({ ...lotForm, lotCode: e.target.value })} /></Field>
          <Field label={t("quantity")}><Input required type="number" min="0.001" step="0.001" value={lotForm.quantity} onChange={(e) => setLotForm({ ...lotForm, quantity: e.target.value })} /></Field>
          <Field label={locale === "it" ? "Costo unitario (€)" : "Unit cost (€)"}><Input type="number" min="0" step="0.01" value={lotForm.unitCost} onChange={(e) => setLotForm({ ...lotForm, unitCost: e.target.value })} /></Field>
          <Field label={locale === "it" ? "Acquistato il" : "Purchased at"}><Input required type="datetime-local" value={lotForm.purchasedAt} onChange={(e) => setLotForm({ ...lotForm, purchasedAt: e.target.value })} /></Field>
          <Field label={locale === "it" ? "Scadenza" : "Expiry date"}><Input type="date" value={lotForm.expiresAt} onChange={(e) => setLotForm({ ...lotForm, expiresAt: e.target.value })} /></Field>
        </div>
        <Field label={t("notes")}><Textarea rows={2} value={lotForm.notes} onChange={(e) => setLotForm({ ...lotForm, notes: e.target.value })} /></Field>
        <Button type="submit" disabled={busy}>{locale === "it" ? "Registra lotto e carico" : "Save lot and stock-in"}</Button>
      </form>
      <div className="panel-separator" />
      <PanelHeader title={locale === "it" ? "Fornitori" : "Suppliers"} />
      <DataTable headers={[locale === "it" ? "Nome" : "Name", locale === "it" ? "Azioni" : "Actions"]} rows={suppliers.map((supplier) => [supplier.name, <div className="row-actions"><IconButton label={locale === "it" ? "Modifica fornitore" : "Edit supplier"} onClick={() => void editSupplier(supplier)}><Icon name="edit" /></IconButton><IconButton label={locale === "it" ? "Elimina fornitore" : "Delete supplier"} onClick={() => void deleteSupplier(supplier)}><Icon name="trash-2" /></IconButton></div>])} empty={locale === "it" ? "Nessun fornitore" : "No suppliers"} mobileLayout="scroll" />
      <div className="panel-separator" />
      <PanelHeader title={locale === "it" ? "Aggiungi fornitore" : "Add supplier"} />
      <form className="form-grid" onSubmit={createSupplier}>
        <Field label={locale === "it" ? "Nome fornitore" : "Supplier name"}><Input required value={newSupplierName} onChange={(e) => setNewSupplierName(e.target.value)} /></Field>
        <div className="modal-actions"><Button type="submit" disabled={busy || !newSupplierName.trim()}>{locale === "it" ? "Aggiungi" : "Add supplier"}</Button></div>
      </form>
    </Modal>}
    {movementItem && <Modal title={`${t("movements")} · ${getString(movementItem, "name")}`} onClose={() => setMovementItem(null)} wide>
      <div className="movement-summary"><div><span>{t("available")}</span><strong>{formatNumber(getString(movementItem, "quantityOnHand"), locale, 3)} {getString(movementItem, "unit")}</strong></div><div><span>{t("minimumQuantity")}</span><strong>{getString(movementItem, "minimumQuantity") || "—"}</strong></div></div>
      <form className="form-stack" onSubmit={saveMovement}>{error && <Alert tone="danger">{error}</Alert>}
        <div className="form-grid"><Field label={t("movementType")}><Select value={movementForm.movementType} onChange={(e) => setMovementForm({ ...movementForm, movementType: e.target.value })}><option value="in">{t("in")}</option><option value="out">{t("out")}</option><option value="adjustment">{t("adjustment")}</option></Select></Field><Field label={t("quantity")} hint={movementForm.movementType === "adjustment" ? t("adjustmentHint") : undefined}><Input required type="number" min={movementForm.movementType === "adjustment" ? "0" : "0.001"} step="0.001" value={movementForm.quantity} onChange={(e) => setMovementForm({ ...movementForm, quantity: e.target.value })} /></Field><Field label={t("date")}><Input required type="datetime-local" value={movementForm.occurredAt} onChange={(e) => setMovementForm({ ...movementForm, occurredAt: e.target.value })} /></Field><Field label={locale === "it" ? "Costo unitario (€)" : "Unit cost (€)"}><Input type="number" min="0" step="0.01" value={movementForm.unitCost} onChange={(e) => setMovementForm({ ...movementForm, unitCost: e.target.value })} /></Field></div>
        <Field label={t("reference")}><Input value={movementForm.reference} onChange={(e) => setMovementForm({ ...movementForm, reference: e.target.value })} /></Field>
        <Field label={t("notes")}><Textarea rows={2} value={movementForm.notes} onChange={(e) => setMovementForm({ ...movementForm, notes: e.target.value })} /></Field>
        <Button type="submit" disabled={busy}>{t("addMovement")}</Button>
      </form>
      <div className="panel-separator" /><PanelHeader title={t("movements")} />
      {movements.loading ? <LoadingState /> : movements.error ? <ErrorState message={movements.error.message} retry={movements.reload} /> : <DataTable headers={[t("date"), t("movementType"), t("quantity"), t("notes")]} rows={(movements.data?.movements ?? []).map((movement) => [formatDate(getString(movement, "occurredAt"), locale), t(getString(movement, "movementType")), formatNumber(getString(movement, "quantity"), locale, 3), getString(movement, "notes") || "—"])} empty={t("noRecords")} mobileLayout="scroll" />}
    </Modal>}
    {toast}
  </div>;
}