import { useState, type FormEvent } from "react";
import { parseInventoryItemsResponse, parseInventoryMovementsResponse } from "@vivarqo/contracts/inventory";
import type { InventoryItemDto, InventoryItemsResponseDto, InventoryMovementsResponseDto } from "@vivarqo/contracts/inventory";
import { api, ApiError } from "../../lib/api";
import { dateTimeInputToUtc, formatDate, formatNumber, getString, localDateTimeValue, queryString, todayDate } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import { translate } from "../../lib/i18n";
import { useResource } from "../../hooks/useResource";
import {
  Alert, Badge, Button, DataTable, EmptyState, ErrorState, Field, FormSection,
  Icon, IconButton, Input, ListToolbar, LoadingState, Modal, PageHeader, Pagination,
  Panel, PanelHeader, Select, Textarea, ViewSwitcher, useToast
} from "../../components/ui";

type InventorySummaryDto = {
  periodDays: number;
  lowStock: Array<{ id: string; name: string; quantityOnHand: number | string; minimumQuantity: number | string; unit: string }>;
  expiredLots: Array<{ id: string; lotCode: string | null; quantityRemaining: number | string; expiresAt: string | null; item: { id?: string; name: string; unit: string } }>;
  expiringLots: Array<{ id: string; lotCode: string | null; quantityRemaining: number | string; expiresAt: string | null; item: { id?: string; name: string; unit: string } }>;
  consumption: Array<{ itemId: string; averageDailyConsumption: number; forecastDaysRemaining: number | null; unit: string | null }>;
};
type InventoryLot = {
  id: string;
  lotCode: string | null;
  quantityReceived: number | string;
  quantityRemaining: number | string;
  unitCostCents: number | null;
  purchasedAt: string;
  expiresAt: string | null;
  notes?: string | null;
  supplier: { id: string; name: string } | null;
};
type InventorySupplier = { id: string; name: string };
type MovementType = "in" | "out" | "adjustment";
type MovementForm = {
  movementType: MovementType;
  quantity: string;
  occurredAt: string;
  unitCost: string;
  reference: string;
  notes: string;
};

function parseInventorySummary(value: unknown): InventorySummaryDto {
  if (typeof value !== "object" || value === null) throw new Error("Invalid inventory summary");
  return value as InventorySummaryDto;
}

const inventoryCategories = ["food", "substrate", "material", "equipment", "other"] as const;
const maximumQuantity = 999_999_999.999;
const maximumUnitCost = 20_000_000;

function parseDecimalInput(value: string, maximumDecimals = 3): number | null {
  const normalized = value.trim().replace(",", ".");
  if (!normalized || !new RegExp("^\\d+(?:\\.\\d{1," + maximumDecimals + "})?$").test(normalized)) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function isDateOnly(value: string): boolean {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isLocalDateTime(value: string): boolean {
  if (!/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$/.test(value)) return false;
  return !Number.isNaN(new Date(value).getTime());
}

function dateOnly(value: string | null): string {
  return value ? value.slice(0, 10) : "";
}

export function InventoryPage({ locale, path }: { locale: Locale; path: string }) {
  const t = (key: string) => translate(locale, key);
  const it = locale === "it";
  const initialQuery = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?")) : "");
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [active, setActive] = useState("true");
  const [lowStock, setLowStock] = useState(initialQuery.get("lowStock") === "true");
  const [category, setCategory] = useState("");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [filterModal, setFilterModal] = useState(false);

  const [itemModal, setItemModal] = useState(false);
  const [editing, setEditing] = useState<InventoryItemDto | null>(null);
  const [form, setForm] = useState({ name: "", category: "food", unit: "unit", quantityOnHand: "0", minimumQuantity: "", notes: "" });

  const [lotItem, setLotItem] = useState<InventoryItemDto | null>(null);
  const [lots, setLots] = useState<InventoryLot[]>([]);
  const [lotsLoading, setLotsLoading] = useState(false);
  const [suppliers, setSuppliers] = useState<InventorySupplier[]>([]);
  const [supplierSearch, setSupplierSearch] = useState("");
  const [lotForm, setLotForm] = useState({ supplierId: "", lotCode: "", quantity: "", unitCost: "", purchasedAt: localDateTimeValue(), expiresAt: "", notes: "" });
  const [newSupplierName, setNewSupplierName] = useState("");

  const [movementItem, setMovementItem] = useState<InventoryItemDto | null>(null);
  const [movementForm, setMovementForm] = useState<MovementForm>({
    movementType: "in", quantity: "", occurredAt: localDateTimeValue(), unitCost: "", reference: "", notes: ""
  });
  const [foodOutConfirmed, setFoodOutConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { toast, show } = useToast();

  const url = "/inventory/items" + queryString({
    page, pageSize: 25, active, q, category, lowStock: lowStock ? "true" : null
  });
  const resource = useResource<InventoryItemsResponseDto>(url, parseInventoryItemsResponse);
  const itemCount = useResource<InventoryItemsResponseDto>("/inventory/items?page=1&pageSize=1&active=true", parseInventoryItemsResponse);
  const summary = useResource<InventorySummaryDto>("/inventory/summary?days=30", parseInventorySummary);
  const movements = useResource<InventoryMovementsResponseDto>(
    movementItem ? "/inventory/items/" + getString(movementItem, "id") + "/movements?page=1&pageSize=100" : null,
    parseInventoryMovementsResponse
  );

  const currentBalance = movementItem ? Number(movementItem.quantityOnHand) : 0;
  const requestedMovementQuantity = parseDecimalInput(movementForm.quantity, 3);
  const requestedUnitCost = movementForm.unitCost.trim() === "" ? null : parseDecimalInput(movementForm.unitCost, 2);
  const movementQuantityValid = requestedMovementQuantity !== null
    && requestedMovementQuantity <= maximumQuantity
    && (movementForm.movementType === "adjustment" || requestedMovementQuantity > 0);
  const movementCostValid = movementForm.unitCost.trim() === ""
    || (requestedUnitCost !== null && requestedUnitCost >= 0 && requestedUnitCost <= maximumUnitCost);
  const resultingBalance = !movementQuantityValid || !Number.isFinite(currentBalance)
    ? null
    : movementForm.movementType === "in"
      ? currentBalance + requestedMovementQuantity!
      : movementForm.movementType === "out"
        ? currentBalance - requestedMovementQuantity!
        : requestedMovementQuantity!;
  const resultingBalanceValid = resultingBalance !== null && resultingBalance >= 0 && resultingBalance <= maximumQuantity;
  const foodOutNeedsConfirmation = movementItem?.category === "food" && movementForm.movementType === "out";
  const movementCanSave = Boolean(movementItem)
    && movementQuantityValid
    && movementCostValid
    && isLocalDateTime(movementForm.occurredAt)
    && resultingBalanceValid
    && (!foodOutNeedsConfirmation || foodOutConfirmed);
  const expiredCount = summary.data?.expiredLots.length ?? 0;
  const expiringCount = summary.data?.expiringLots.length ?? 0;
  const lowStockCount = summary.data?.lowStock.length ?? 0;
  const supplierQuery = supplierSearch.trim().toLocaleLowerCase(it ? "it-IT" : "en-GB");
  const visibleSuppliers = suppliers.filter((supplier) =>
    supplier.name.toLocaleLowerCase(it ? "it-IT" : "en-GB").includes(supplierQuery));

  function openItem(item?: InventoryItemDto) {
    setEditing(item ?? null);
    setForm({
      name: getString(item, "name"),
      category: getString(item, "category", "food"),
      unit: getString(item, "unit", "unit"),
      quantityOnHand: getString(item, "quantityOnHand", "0"),
      minimumQuantity: getString(item, "minimumQuantity"),
      notes: getString(item, "notes")
    });
    setError("");
    setItemModal(true);
  }

  async function saveItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const quantity = parseDecimalInput(form.quantityOnHand, 3);
    const minimum = form.minimumQuantity.trim() === "" ? null : parseDecimalInput(form.minimumQuantity, 3);
    if (!form.name.trim() || form.name.trim().length > 160 || !form.unit.trim() || form.unit.trim().length > 24
      || (!editing && (quantity === null || quantity < 0 || quantity > maximumQuantity))
      || (form.minimumQuantity.trim() !== "" && (minimum === null || minimum < 0 || minimum > maximumQuantity))) {
      setError(it
        ? "Controlla nome, unità e quantità: usa valori validi, non negativi e con massimo 3 decimali."
        : "Check the name, unit and quantities: use valid non-negative values with at most 3 decimal places.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const shared = {
        name: form.name.trim(),
        category: form.category,
        unit: form.unit.trim(),
        minimumQuantity: minimum,
        notes: form.notes.trim() || null
      };
      if (editing) await api.patch("/inventory/items/" + getString(editing, "id"), shared);
      else await api.post("/inventory/items", { ...shared, quantityOnHand: quantity });
      setItemModal(false);
      await Promise.all([resource.reload(), itemCount.reload(), summary.reload()]);
      show(t("saveSuccess"));
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally {
      setBusy(false);
    }
  }

  function openMovement(item: InventoryItemDto) {
    setMovementItem(item);
    setMovementForm({
      movementType: "in", quantity: "", occurredAt: localDateTimeValue(), unitCost: "", reference: "", notes: ""
    });
    setFoodOutConfirmed(false);
    setError("");
  }

  async function openLots(item: InventoryItemDto) {
    setLotItem(item);
    setLots([]);
    setSuppliers([]);
    setSupplierSearch("");
    setLotForm({
      supplierId: "", lotCode: "", quantity: "", unitCost: "", purchasedAt: localDateTimeValue(), expiresAt: "", notes: ""
    });
    setError("");
    setLotsLoading(true);
    try {
      const responses = await Promise.all([
        api.get<{ lots: InventoryLot[] }>("/inventory/items/" + getString(item, "id") + "/lots"),
        api.get<{ suppliers: InventorySupplier[] }>("/inventory/suppliers"),
      ]);
      setLots(responses[0].lots);
      setSuppliers(responses[1].suppliers);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally {
      setLotsLoading(false);
    }
  }

  async function reloadLots() {
    if (!lotItem) return;
    const response = await api.get<{ lots: InventoryLot[] }>("/inventory/items/" + getString(lotItem, "id") + "/lots");
    setLots(response.lots);
  }

  async function saveLot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lotItem) return;
    const quantity = parseDecimalInput(lotForm.quantity, 3);
    const unitCost = lotForm.unitCost.trim() === "" ? null : parseDecimalInput(lotForm.unitCost, 2);
    if (quantity === null || quantity <= 0 || quantity > maximumQuantity
      || (lotForm.unitCost.trim() !== "" && (unitCost === null || unitCost < 0 || unitCost > maximumUnitCost))
      || !isLocalDateTime(lotForm.purchasedAt)
      || (lotForm.expiresAt !== "" && !isDateOnly(lotForm.expiresAt))
      || lotForm.lotCode.trim().length > 120) {
      setError(it
        ? "Controlla quantità, costo e date. La quantità deve essere positiva e può avere massimo 3 decimali."
        : "Check the quantity, cost and dates. Quantity must be positive and support at most 3 decimal places.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      await api.post("/inventory/items/" + getString(lotItem, "id") + "/lots", {
        supplierId: lotForm.supplierId || null,
        lotCode: lotForm.lotCode.trim() || null,
        quantity,
        unitCostCents: unitCost === null ? null : Math.round(unitCost * 100),
        purchasedAt: dateTimeInputToUtc(lotForm.purchasedAt),
        expiresAt: lotForm.expiresAt || null,
        notes: lotForm.notes.trim() || null,
      });
      await reloadLots();
      await Promise.all([resource.reload(), itemCount.reload(), summary.reload()]);
      show(it ? "Lotto registrato e giacenza aggiornata." : "Lot recorded and stock updated.");
      setLotForm((current) => ({ ...current, lotCode: "", quantity: "", unitCost: "", expiresAt: "", notes: "" }));
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function createSupplier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newSupplierName.trim()) return;
    setBusy(true);
    setError("");
    try {
      const response = await api.post<{ supplier: InventorySupplier }>("/inventory/suppliers", { name: newSupplierName.trim() });
      setSuppliers((current) => [...current, response.supplier].sort((a, b) => a.name.localeCompare(b.name)));
      setLotForm((current) => ({ ...current, supplierId: response.supplier.id }));
      setNewSupplierName("");
      show(it ? "Fornitore aggiunto." : "Supplier added.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function editSupplier(supplier: InventorySupplier) {
    const name = window.prompt(it ? "Nome fornitore" : "Supplier name", supplier.name);
    if (name === null || !name.trim()) return;
    try {
      await api.patch("/inventory/suppliers/" + supplier.id, { name: name.trim() });
      setSuppliers((current) => current.map((entry) => entry.id === supplier.id ? { ...entry, name: name.trim() } : entry));
      show(t("saveSuccess"));
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    }
  }

  async function deleteSupplier(supplier: InventorySupplier) {
    if (!window.confirm(it
      ? "Eliminare il fornitore " + supplier.name + "? I lotti esistenti resteranno senza fornitore."
      : "Delete supplier " + supplier.name + "? Existing lots will be kept without a supplier.")) return;
    try {
      await api.delete("/inventory/suppliers/" + supplier.id);
      setSuppliers((current) => current.filter((entry) => entry.id !== supplier.id));
      setLotForm((current) => ({ ...current, supplierId: current.supplierId === supplier.id ? "" : current.supplierId }));
      await reloadLots();
      show(t("saveSuccess"));
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    }
  }

  async function editLot(lot: InventoryLot) {
    const lotCode = window.prompt(it ? "Codice lotto" : "Lot code", lot.lotCode ?? "");
    if (lotCode === null) return;
    const expiry = window.prompt(
      it ? "Scadenza (AAAA-MM-GG, vuoto = nessuna)" : "Expiry (YYYY-MM-DD, blank = none)",
      dateOnly(lot.expiresAt)
    );
    if (expiry === null) return;
    if (expiry && !isDateOnly(expiry)) {
      show(it ? "Data di scadenza non valida." : "Invalid expiry date.", "error");
      return;
    }
    try {
      await api.patch("/inventory/items/" + getString(lotItem, "id") + "/lots/" + lot.id, {
        lotCode: lotCode.trim() || null,
        expiresAt: expiry || null
      });
      await reloadLots();
      await summary.reload();
      show(t("saveSuccess"));
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    }
  }

  async function countLot(lot: InventoryLot) {
    const counted = window.prompt(
      it ? "Quantità fisica rilevata (" + getString(lotItem, "unit") + ")" : "Counted physical quantity (" + getString(lotItem, "unit") + ")",
      String(lot.quantityRemaining)
    );
    if (counted === null) return;
    const value = parseDecimalInput(counted, 3);
    if (value === null || value < 0 || value > maximumQuantity) {
      show(it ? "Inserisci una quantità valida (max 3 decimali)." : "Enter a valid quantity (max 3 decimals).", "error");
      return;
    }
    try {
      await api.post("/inventory/items/" + getString(lotItem, "id") + "/lots/" + lot.id + "/count", {
        countedQuantity: value,
        occurredAt: new Date().toISOString(),
        notes: it ? "Rettifica da inventario fisico" : "Physical inventory count"
      });
      await reloadLots();
      await Promise.all([resource.reload(), itemCount.reload(), summary.reload()]);
      show(t("saveSuccess"));
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    }
  }

  async function deleteLot(lot: InventoryLot) {
    if (!window.confirm(it
      ? "Eliminare questo lotto? È possibile solo se non ha consumi o rettifiche."
      : "Delete this lot? Only unused lots without consumption or adjustments can be deleted.")) return;
    try {
      await api.delete("/inventory/items/" + getString(lotItem, "id") + "/lots/" + lot.id);
      await reloadLots();
      await Promise.all([resource.reload(), itemCount.reload(), summary.reload()]);
      show(t("saveSuccess"));
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    }
  }

  async function saveMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!movementItem || !movementCanSave || requestedMovementQuantity === null) {
      setError(it
        ? "Controlla quantità, data e saldo risultante prima di registrare il movimento."
        : "Check the quantity, date and resulting balance before recording the movement.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const response = await api.post<{ item: InventoryItemDto }>(
        "/inventory/items/" + getString(movementItem, "id") + "/movements",
        {
          movementType: movementForm.movementType,
          quantity: requestedMovementQuantity,
          occurredAt: dateTimeInputToUtc(movementForm.occurredAt),
          unitCostCents: requestedUnitCost === null ? null : Math.round(requestedUnitCost * 100),
          reference: movementForm.reference.trim() || null,
          notes: movementForm.notes.trim() || null
        }
      );
      setMovementItem(response.item);
      await Promise.all([resource.reload(), itemCount.reload(), summary.reload(), movements.reload()]);
      setMovementForm((current) => ({
        ...current,
        quantity: "",
        occurredAt: localDateTimeValue(),
        unitCost: "",
        reference: "",
        notes: ""
      }));
      setFoodOutConfirmed(false);
      show(it ? "Movimento registrato. Giacenza aggiornata." : "Movement recorded. Stock updated.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function archiveItem(item: InventoryItemDto) {
    if (!window.confirm(t("confirmArchive"))) return;
    try {
      await api.post("/inventory/items/" + getString(item, "id") + "/archive");
      await Promise.all([resource.reload(), itemCount.reload(), summary.reload()]);
      show(it ? "Articolo archiviato." : "Item archived.");
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    }
  }

  const rows = (resource.data?.items ?? []).map((item) => {
    const quantity = Number(item.quantityOnHand);
    const minimum = item.minimumQuantity === null ? null : Number(item.minimumQuantity);
    const isLow = Boolean(item.isActive) && minimum !== null && quantity <= minimum;
    return [
      <div className="item-name">
        <span className="item-symbol"><Icon name="box" size={17} /></span>
        <span><strong>{item.name}</strong><small>{t("item_" + item.category)} · {item.unit}</small></span>
      </div>,
      <strong className="number-cell">{formatNumber(String(item.quantityOnHand), locale, 3)} {item.unit}</strong>,
      minimum === null ? "—" : formatNumber(String(item.minimumQuantity), locale, 3) + " " + item.unit,
      isLow
        ? <Badge tone="warning">{it ? "Da riordinare" : "Reorder needed"}</Badge>
        : <Badge tone={item.isActive ? "success" : "neutral"}>{item.isActive ? t("active") : t("archived")}</Badge>,
      <div className="row-actions">
        <IconButton label={it ? "Lotti e scadenze" : "Lots and expiry"} onClick={() => void openLots(item)}><Icon name="layers" /></IconButton>
        <IconButton label={t("movements")} onClick={() => openMovement(item)}><Icon name="clock" /></IconButton>
        <IconButton label={t("edit")} onClick={() => openItem(item)}><Icon name="edit" /></IconButton>
        {Boolean(item.isActive) && <IconButton label={t("archive")} onClick={() => void archiveItem(item)}><Icon name="archive" /></IconButton>}
      </div>
    ];
  });

  const filterControls = <>
    <Select aria-label={t("active")} value={active} onChange={(event) => {
      setActive(event.target.value);
      setPage(1);
    }}>
      <option value="true">{t("active")}</option>
      <option value="all">{t("all")}</option>
      <option value="false">{t("archived")}</option>
    </Select>
    <Select aria-label={t("category")} value={category} onChange={(event) => {
      setCategory(event.target.value);
      setPage(1);
    }}>
      <option value="">{t("category")} · {t("all")}</option>
      {inventoryCategories.map((value) => <option value={value} key={value}>{t("item_" + value)}</option>)}
    </Select>
    <label className="checkbox-field low-stock-filter">
      <input type="checkbox" checked={lowStock} onChange={(event) => {
        setLowStock(event.target.checked);
        setPage(1);
      }} />
      {t("lowStock")}
    </label>
  </>;

  const filterCount = [q, active !== "true" ? active : "", category, lowStock ? "lowStock" : ""].filter(Boolean).length;

  return <div className="page-stack inventory-page">
    <PageHeader
      eyebrow={t("navResources")}
      title={t("inventoryTitle")}
      description={t("inventorySubtitle")}
      action={<Button onClick={() => openItem()}><Icon name="plus" />{t("addItem")}</Button>}
    />

    <section className="inventory-overview" aria-label={it ? "Riepilogo inventario" : "Inventory overview"}>
      <article className="inventory-overview-card">
        <span className="inventory-overview-icon"><Icon name="box" size={18} /></span>
        <div><small>{it ? "Articoli attivi" : "Active items"}</small><strong>{itemCount.data?.pagination.total ?? "—"}</strong><span>{it ? "Nel magazzino" : "In inventory"}</span></div>
      </article>
      <article className={"inventory-overview-card" + (lowStockCount > 0 ? " is-warning" : "")}>
        <span className="inventory-overview-icon"><Icon name="alert" size={18} /></span>
        <div><small>{it ? "Sotto scorta" : "Below minimum"}</small><strong>{summary.data ? lowStockCount : "—"}</strong><span>{it ? "Articoli da riordinare" : "Items to reorder"}</span></div>
      </article>
      <article className={"inventory-overview-card" + (expiredCount + expiringCount > 0 ? " is-warning" : "")}>
        <span className="inventory-overview-icon"><Icon name="calendar" size={18} /></span>
        <div>
          <small>{it ? "Lotti da controllare" : "Lots to review"}</small>
          <strong>{summary.data ? expiredCount + expiringCount : "—"}</strong>
          <span>{it ? expiredCount + " scaduti · " + expiringCount + " in scadenza" : expiredCount + " expired · " + expiringCount + " expiring"}</span>
        </div>
      </article>
    </section>

    <Panel className="inventory-list-panel">
      <PanelHeader
        title={it ? "Articoli in magazzino" : "Inventory items"}
        description={it ? "Giacenza corrente, unità di misura e soglia minima per ogni articolo." : "Current stock, unit of measure and minimum threshold for every item."}
        action={<ViewSwitcher value={viewMode} onChange={setViewMode} label={it ? "Modalità di visualizzazione" : "Display mode"} cardsLabel={it ? "Schede" : "Cards"} tableLabel={it ? "Tabella" : "Table"} />}
      />
      <ListToolbar
        searchValue={q}
        onSearchChange={(value) => { setQ(value); setPage(1); }}
        searchPlaceholder={t("search")}
        filters={filterControls}
        activeFilterCount={filterCount}
        onClearFilters={() => { setQ(""); setActive("true"); setCategory(""); setLowStock(false); setPage(1); }}
        resultCount={resource.data?.pagination.total}
        onRefresh={resource.reload}
        loading={resource.loading}
      />
      <div className="inventory-mobile-filter">
        <Button size="sm" variant="secondary" onClick={() => setFilterModal(true)}>
          <Icon name="search" size={15} />{it ? "Filtri" : "Filters"}
          {filterCount > 0 && <span className="inventory-filter-count">{filterCount}</span>}
        </Button>
        {filterCount > 0 && <span>{it ? filterCount + " filtri attivi" : filterCount + " active filters"}</span>}
      </div>

      {resource.loading && !resource.data ? <LoadingState /> : resource.error ? <ErrorState message={resource.error.message} retry={resource.reload} /> :
        rows.length === 0 && !q && !category && !lowStock && active === "true"
          ? <EmptyState
            title={it ? "Il magazzino è ancora vuoto" : "Your inventory is empty"}
            description={it
              ? "Aggiungi alimenti, substrati e attrezzature per monitorare quantità, scorte minime e movimenti."
              : "Add food, substrate and equipment to track stock, minimum levels and movements."}
            action={<Button onClick={() => openItem()}><Icon name="plus" size={15} />{t("addItem")}</Button>}
          />
          : rows.length === 0
            ? <EmptyState
              title={it ? "Nessun articolo trovato" : "No matching items"}
              description={it ? "Modifica la ricerca o rimuovi uno o più filtri." : "Change the search or remove one or more filters."}
            />
            : viewMode === "cards"
              ? <div className="inventory-card-grid">
                {(resource.data?.items ?? []).map((item) => {
                  const quantity = Number(item.quantityOnHand);
                  const minimum = item.minimumQuantity === null ? null : Number(item.minimumQuantity);
                  const isLow = Boolean(item.isActive) && minimum !== null && quantity <= minimum;
                  return <article className="inventory-item-card" data-low-stock={isLow ? "true" : "false"} key={item.id}>
                    <div className="inventory-item-card-top">
                      <span className="item-symbol"><Icon name="box" size={19} /></span>
                      <Badge tone={isLow ? "warning" : item.isActive ? "success" : "neutral"}>
                        {isLow ? (it ? "Da riordinare" : "Reorder needed") : item.isActive ? t("active") : t("archived")}
                      </Badge>
                    </div>
                    <div className="inventory-item-heading"><h3>{item.name}</h3><span>{t("item_" + item.category)}</span></div>
                    <div className="inventory-stock-values">
                      <div className="inventory-stock-current">
                        <small>{it ? "Giacenza attuale" : "Current stock"}</small>
                        <strong>{formatNumber(String(item.quantityOnHand), locale, 3)} <em>{item.unit}</em></strong>
                      </div>
                      <div className="inventory-stock-minimum">
                        <small>{t("minimumQuantity")}</small>
                        <strong>{minimum === null ? "—" : formatNumber(String(item.minimumQuantity), locale, 3) + " " + item.unit}</strong>
                      </div>
                    </div>
                    {isLow && <p className="inventory-low-stock-note"><Icon name="alert" size={14} />{it
                      ? "La giacenza ha raggiunto o è scesa sotto la soglia minima."
                      : "Current stock has reached or fallen below the minimum threshold."}</p>}
                    {getString(item, "notes") && <p className="inventory-item-notes">{getString(item, "notes")}</p>}
                    <div className="inventory-item-actions">
                      <IconButton label={it ? "Lotti e scadenze" : "Lots and expiry"} onClick={() => void openLots(item)}><Icon name="layers" /></IconButton>
                      <IconButton label={t("movements")} onClick={() => openMovement(item)}><Icon name="clock" /></IconButton>
                      <IconButton label={t("edit")} onClick={() => openItem(item)}><Icon name="edit" /></IconButton>
                      {Boolean(item.isActive) && <IconButton label={t("archive")} onClick={() => void archiveItem(item)}><Icon name="archive" /></IconButton>}
                    </div>
                  </article>;
                })}
              </div>
              : <DataTable
                headers={[t("itemName"), it ? "Giacenza" : "On hand", t("minimumQuantity"), t("status"), t("actions")]}
                rows={rows}
                empty={t("noInventory")}
                mobileLayout="cards"
              />}
      {resource.data?.pagination && <Pagination page={page} totalPages={resource.data.pagination.totalPages} onChange={setPage} label={t("page")} />}
    </Panel>

    <Panel className="inventory-insights-panel">
      <PanelHeader
        title={it ? "Scadenze e copertura" : "Expiry and stock coverage"}
        description={it ? "Dettagli operativi secondari, separati dall'elenco degli articoli." : "Secondary operational details, kept separate from the item list."}
      />
      {summary.loading && !summary.data ? <LoadingState /> : summary.error ? <ErrorState message={summary.error.message} retry={summary.reload} /> :
        <div className="inventory-insights-content">
          <details className="inventory-insight-disclosure" open={Boolean(summary.data && (summary.data.expiredLots.length || summary.data.expiringLots.length))}>
            <summary>{it ? "Lotti scaduti e in scadenza" : "Expired and expiring lots"} <span>{expiredCount + expiringCount}</span></summary>
            {summary.data && [...summary.data.expiredLots, ...summary.data.expiringLots].length > 0
              ? <div className="inventory-expiry-list">
                {[...summary.data.expiredLots, ...summary.data.expiringLots].map((lot, index) => {
                  const expired = summary.data!.expiredLots.some((entry) => entry.id === lot.id);
                  return <article className={"inventory-expiry-row" + (expired ? " is-expired" : "")} key={lot.id + "-" + index}>
                    <div><strong>{lot.item.name}</strong><small>{lot.lotCode || (it ? "Lotto senza codice" : "Uncoded lot")} · {formatNumber(String(lot.quantityRemaining), locale, 3)} {lot.item.unit}</small></div>
                    <div><span>{expired ? (it ? "Scaduto" : "Expired") : (it ? "In scadenza" : "Expiring")}</span><strong>{lot.expiresAt ? formatDate(lot.expiresAt, locale) : "—"}</strong></div>
                  </article>;
                })}
              </div>
              : <EmptyState title={it ? "Nessun lotto da controllare" : "No lots to review"} description={it ? "Non ci sono lotti scaduti o in scadenza con giacenza disponibile." : "There are no expired or expiring lots with remaining stock."} />}
          </details>
          <details className="inventory-insight-disclosure">
            <summary>{it ? "Articoli sotto scorta" : "Items below minimum"} <span>{lowStockCount}</span></summary>
            {summary.data?.lowStock.length
              ? <div className="inventory-low-stock-list">
                {summary.data.lowStock.map((item) => <div key={item.id}>
                  <strong>{item.name}</strong>
                  <span>{formatNumber(String(item.quantityOnHand), locale, 3)} {item.unit} <Icon name="arrow" size={12} /> {it ? "Minimo" : "Minimum"} {formatNumber(String(item.minimumQuantity), locale, 3)} {item.unit}</span>
                </div>)}
              </div>
              : <p className="inventory-quiet-note">{it ? "Nessun articolo sotto la soglia minima." : "No items are below the minimum threshold."}</p>}
          </details>
          <details className="inventory-insight-disclosure">
            <summary>{it ? "Consumo medio e autonomia" : "Average usage and coverage"}</summary>
            {summary.data?.consumption.length
              ? <div className="inventory-coverage-list">
                {summary.data.consumption.map((entry) => {
                  const item = resource.data?.items.find((candidate) => getString(candidate, "id") === entry.itemId);
                  return <div key={entry.itemId}>
                    <strong>{item ? getString(item, "name") : (it ? "Articolo" : "Item")}</strong>
                    <span>{formatNumber(String(entry.averageDailyConsumption), locale, 3)} {entry.unit ?? ""} / {it ? "giorno" : "day"}</span>
                    <Badge tone={entry.forecastDaysRemaining !== null && entry.forecastDaysRemaining <= 7 ? "warning" : "neutral"}>
                      {entry.forecastDaysRemaining === null ? "—" : (it ? Math.floor(entry.forecastDaysRemaining) + " giorni" : Math.floor(entry.forecastDaysRemaining) + " days")}
                    </Badge>
                  </div>;
                })}
              </div>
              : <p className="inventory-quiet-note">{it
                ? "Consumo medio non ancora disponibile: servono movimenti di scarico negli ultimi 30 giorni."
                : "Average use is not available yet; stock-out movements are needed in the last 30 days."}</p>}
          </details>
        </div>}
    </Panel>

    {itemModal && <Modal title={editing ? t("edit") : t("addItem")} onClose={() => setItemModal(false)}>
      <form className="form-stack guided-form inventory-item-form" onSubmit={(event) => void saveItem(event)}>
        {error && <Alert tone="danger">{error}</Alert>}
        <FormSection
          title={it ? "Identità dell'articolo" : "Item details"}
          description={it ? "Descrivi il materiale in modo da ritrovarlo rapidamente nel magazzino." : "Describe the item so you can find it quickly in inventory."}
        >
          <Field label={t("itemName")}>
            <Input required maxLength={160} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </Field>
          <div className="form-grid">
            <Field label={t("category")}>
              <Select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>
                {inventoryCategories.map((value) => <option key={value} value={value}>{t("item_" + value)}</option>)}
              </Select>
            </Field>
            <Field label={t("unit")} hint={it ? "Esempi: pezzi, kg, confezioni, litri." : "Examples: pieces, kg, packs, litres."}>
              <Input required maxLength={24} value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })} />
            </Field>
          </div>
        </FormSection>
        <FormSection
          title={it ? "Quantità e riordino" : "Stock and reorder"}
          description={it ? "La soglia minima genera un avviso quando la giacenza la raggiunge o scende sotto." : "The minimum threshold raises an alert when stock reaches or falls below it."}
        >
          {!editing && <Field label={t("quantity")} hint={it ? "Quantità iniziale presente (" + (form.unit || "unità") + ")." : "Opening stock on hand (" + (form.unit || "unit") + ")."}>
            <Input type="number" min="0" max={maximumQuantity} step="0.001" inputMode="decimal" value={form.quantityOnHand} onChange={(event) => setForm({ ...form, quantityOnHand: event.target.value })} />
          </Field>}
          <Field label={t("minimumQuantity")} hint={it ? "Lascia vuoto per non ricevere avvisi di scorta minima." : "Leave blank to disable minimum-stock alerts."}>
            <Input type="number" min="0" max={maximumQuantity} step="0.001" inputMode="decimal" value={form.minimumQuantity} onChange={(event) => setForm({ ...form, minimumQuantity: event.target.value })} />
          </Field>
        </FormSection>
        <details className="form-optional-details" open={Boolean(form.notes.trim())}>
          <summary>{it ? "Aggiungi note" : "Add notes"}</summary>
          <Field label={t("notes")}><Textarea rows={3} maxLength={10000} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></Field>
        </details>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={() => setItemModal(false)}>{t("cancel")}</Button>
          <Button type="submit" disabled={busy}>{t("save")}</Button>
        </div>
      </form>
    </Modal>}

    {lotItem && <Modal
      title={(it ? "Lotti e fornitori" : "Lots and suppliers") + " · " + getString(lotItem, "name")}
      onClose={() => setLotItem(null)}
      wide
      className="inventory-lots-modal"
    >
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="inventory-detail-stock">
        <div><span>{it ? "Giacenza corrente" : "Current stock"}</span><strong>{formatNumber(getString(lotItem, "quantityOnHand"), locale, 3)} {getString(lotItem, "unit")}</strong></div>
        <div><span>{it ? "Unità associata all'articolo" : "Item's unit of measure"}</span><strong>{getString(lotItem, "unit")}</strong></div>
      </div>

      <section className="inventory-secondary-section">
        <PanelHeader title={it ? "Lotti registrati" : "Registered lots"} description={it ? "Quantità residua, fornitore e scadenza di ogni acquisto." : "Remaining quantity, supplier and expiry date for each purchase."} />
        {lotsLoading ? <LoadingState /> : lots.length
          ? <div className="inventory-lot-list">
            {lots.map((lot) => {
              const expired = Boolean(lot.expiresAt && dateOnly(lot.expiresAt) < todayDate());
              return <article className="inventory-lot-card" key={lot.id}>
                <header>
                  <div><strong>{lot.lotCode || (it ? "Lotto senza codice" : "Uncoded lot")}</strong><small>{lot.supplier?.name || (it ? "Fornitore non indicato" : "No supplier recorded")}</small></div>
                  <Badge tone={expired ? "danger" : lot.expiresAt && dateOnly(lot.expiresAt) <= todayDate() ? "warning" : "neutral"}>
                    {expired ? (it ? "Scaduto" : "Expired") : lot.expiresAt ? formatDate(lot.expiresAt, locale) : (it ? "Senza scadenza" : "No expiry")}
                  </Badge>
                </header>
                <div className="inventory-lot-stock">
                  <div><span>{it ? "Residuo" : "Remaining"}</span><strong>{formatNumber(String(lot.quantityRemaining), locale, 3)} {getString(lotItem, "unit")}</strong></div>
                  <div><span>{it ? "Ricevuto" : "Received"}</span><strong>{formatNumber(String(lot.quantityReceived), locale, 3)} {getString(lotItem, "unit")}</strong></div>
                </div>
                <details className="inventory-lot-details">
                  <summary>{it ? "Dettagli acquisto e gestione" : "Purchase details and actions"}</summary>
                  <dl>
                    <div><dt>{it ? "Acquistato il" : "Purchased on"}</dt><dd>{formatDate(lot.purchasedAt, locale)}</dd></div>
                    <div><dt>{it ? "Costo unitario" : "Unit cost"}</dt><dd>{lot.unitCostCents === null ? "—" : (lot.unitCostCents / 100).toLocaleString(it ? "it-IT" : "en-GB", { style: "currency", currency: "EUR" })}</dd></div>
                    <div><dt>{it ? "Fornitore" : "Supplier"}</dt><dd>{lot.supplier?.name || "—"}</dd></div>
                    <div><dt>{it ? "Codice lotto" : "Lot code"}</dt><dd>{lot.lotCode || "—"}</dd></div>
                  </dl>
                  {lot.notes && <p>{lot.notes}</p>}
                  <div className="inventory-lot-actions">
                    <Button size="sm" variant="secondary" onClick={() => void editLot(lot)}><Icon name="edit" size={14} />{it ? "Modifica" : "Edit"}</Button>
                    <Button size="sm" variant="secondary" onClick={() => void countLot(lot)}><Icon name="check" size={14} />{it ? "Conteggio fisico" : "Physical count"}</Button>
                    <Button size="sm" variant="danger" onClick={() => void deleteLot(lot)}><Icon name="trash" size={14} />{t("delete")}</Button>
                  </div>
                </details>
              </article>;
            })}
          </div>
          : <EmptyState title={it ? "Nessun lotto registrato" : "No lots recorded"} description={it ? "Registra un acquisto per tracciare fornitore, costo e scadenza." : "Record a purchase to track its supplier, cost and expiry date."} />}
      </section>

      <details className="inventory-secondary-section inventory-secondary-disclosure">
        <summary>{it ? "Registra un acquisto / nuovo lotto" : "Record a purchase / new lot"}</summary>
        <form className="form-stack inventory-lot-form" onSubmit={(event) => void saveLot(event)}>
          <p className="inventory-form-context">{it
            ? "La quantità verrà caricata nella giacenza di " + getString(lotItem, "unit") + "."
            : "The quantity will be added to the " + getString(lotItem, "unit") + " stock balance."}</p>
          <div className="form-grid">
            <div className="inventory-supplier-picker">
              <Field label={it ? "Cerca fornitore" : "Search supplier"}>
                <Input type="search" value={supplierSearch} onChange={(event) => setSupplierSearch(event.target.value)} placeholder={it ? "Digita il nome…" : "Type a name…"} />
              </Field>
              <Field label={it ? "Fornitore" : "Supplier"}>
                <Select value={lotForm.supplierId} onChange={(event) => setLotForm({ ...lotForm, supplierId: event.target.value })}>
                  <option value="">{it ? "Nessun fornitore" : "No supplier"}</option>
                  {visibleSuppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
                </Select>
              </Field>
              {suppliers.length === 0 && <small className="field-hint">{it ? "Non hai ancora registrato fornitori." : "No suppliers have been added yet."}</small>}
            </div>
            <Field label={it ? "Codice lotto" : "Lot code"}>
              <Input maxLength={120} value={lotForm.lotCode} onChange={(event) => setLotForm({ ...lotForm, lotCode: event.target.value })} />
            </Field>
            <Field label={(it ? "Quantità acquistata" : "Purchased quantity") + " (" + getString(lotItem, "unit") + ")"}>
              <Input required type="number" min="0.001" max={maximumQuantity} step="0.001" inputMode="decimal" value={lotForm.quantity} onChange={(event) => setLotForm({ ...lotForm, quantity: event.target.value })} />
            </Field>
            <Field label={it ? "Costo unitario (€)" : "Unit cost (€)"}>
              <Input type="number" min="0" max={maximumUnitCost} step="0.01" inputMode="decimal" value={lotForm.unitCost} onChange={(event) => setLotForm({ ...lotForm, unitCost: event.target.value })} />
            </Field>
            <Field label={it ? "Acquistato il" : "Purchased at"}>
              <Input required type="datetime-local" value={lotForm.purchasedAt} onChange={(event) => setLotForm({ ...lotForm, purchasedAt: event.target.value })} />
            </Field>
            <Field label={it ? "Scadenza" : "Expiry date"}>
              <Input type="date" value={lotForm.expiresAt} onChange={(event) => setLotForm({ ...lotForm, expiresAt: event.target.value })} />
            </Field>
          </div>
          <Field label={t("notes")}><Textarea rows={2} maxLength={5000} value={lotForm.notes} onChange={(event) => setLotForm({ ...lotForm, notes: event.target.value })} /></Field>
          <div className="modal-actions"><Button type="submit" disabled={busy}>{it ? "Registra lotto e carico" : "Save lot and stock-in"}</Button></div>
        </form>
      </details>

      <details className="inventory-secondary-section inventory-secondary-disclosure">
        <summary>{it ? "Gestisci fornitori (" + suppliers.length + ")" : "Manage suppliers (" + suppliers.length + ")"}</summary>
        <div className="inventory-supplier-management">
          {suppliers.length
            ? <div className="inventory-supplier-list">
              {suppliers.map((supplier) => <div key={supplier.id}>
                <strong>{supplier.name}</strong>
                <div className="row-actions">
                  <IconButton label={it ? "Modifica fornitore" : "Edit supplier"} onClick={() => void editSupplier(supplier)}><Icon name="edit" /></IconButton>
                  <IconButton label={it ? "Elimina fornitore" : "Delete supplier"} onClick={() => void deleteSupplier(supplier)}><Icon name="trash" /></IconButton>
                </div>
              </div>)}
            </div>
            : <p className="inventory-quiet-note">{it ? "Nessun fornitore registrato." : "No suppliers recorded."}</p>}
          <form className="form-stack inventory-supplier-create" onSubmit={(event) => void createSupplier(event)}>
            <Field label={it ? "Nome nuovo fornitore" : "New supplier name"}>
              <Input required maxLength={160} value={newSupplierName} onChange={(event) => setNewSupplierName(event.target.value)} />
            </Field>
            <Button type="submit" variant="secondary" disabled={busy || !newSupplierName.trim()}>
              <Icon name="plus" size={14} />{it ? "Aggiungi fornitore" : "Add supplier"}
            </Button>
          </form>
        </div>
      </details>
    </Modal>}

    {movementItem && <Modal
      title={t("movements") + " · " + getString(movementItem, "name")}
      onClose={() => setMovementItem(null)}
      wide
      className="inventory-movements-modal"
    >
      <div className="inventory-movement-balance">
        <div><span>{it ? "Giacenza attuale" : "Current stock"}</span><strong>{formatNumber(String(currentBalance), locale, 3)} {getString(movementItem, "unit")}</strong></div>
        <div><span>{t("minimumQuantity")}</span><strong>{movementItem.minimumQuantity === null ? "—" : formatNumber(String(movementItem.minimumQuantity), locale, 3) + " " + getString(movementItem, "unit")}</strong></div>
      </div>

      <form className="form-stack inventory-movement-form" onSubmit={(event) => void saveMovement(event)}>
        {error && <Alert tone="danger">{error}</Alert>}
        <FormSection
          title={it ? "Registra un movimento" : "Record a movement"}
          description={it
            ? "Carico e scarico modificano la giacenza. La rettifica imposta un nuovo saldo fisico."
            : "Stock in and out change the balance. An adjustment sets a new counted stock balance."}
        >
          <div className="form-grid">
            <Field label={t("movementType")}>
              <Select value={movementForm.movementType} onChange={(event) => {
                setMovementForm({ ...movementForm, movementType: event.target.value as MovementType });
                setFoodOutConfirmed(false);
              }}>
                <option value="in">{t("in")}</option>
                <option value="out">{t("out")}</option>
                <option value="adjustment">{t("adjustment")}</option>
              </Select>
            </Field>
            <Field
              label={movementForm.movementType === "adjustment"
                ? (it ? "Nuova giacenza rilevata (" + getString(movementItem, "unit") + ")" : "New counted stock (" + getString(movementItem, "unit") + ")")
                : (it ? "Quantità del movimento (" + getString(movementItem, "unit") + ")" : "Movement quantity (" + getString(movementItem, "unit") + ")")}
              hint={movementForm.movementType === "adjustment" ? t("adjustmentHint") : undefined}
            >
              <Input
                required
                type="number"
                min={movementForm.movementType === "adjustment" ? "0" : "0.001"}
                max={maximumQuantity}
                step="0.001"
                inputMode="decimal"
                value={movementForm.quantity}
                onChange={(event) => setMovementForm({ ...movementForm, quantity: event.target.value })}
              />
            </Field>
            <Field label={t("date")}>
              <Input required type="datetime-local" value={movementForm.occurredAt} onChange={(event) => setMovementForm({ ...movementForm, occurredAt: event.target.value })} />
            </Field>
            <Field label={it ? "Costo unitario (€)" : "Unit cost (€)"}>
              <Input type="number" min="0" max={maximumUnitCost} step="0.01" inputMode="decimal" value={movementForm.unitCost} onChange={(event) => setMovementForm({ ...movementForm, unitCost: event.target.value })} />
            </Field>
          </div>

          <section className="inventory-movement-preview" aria-live="polite">
            <div><span>{it ? "Saldo prima" : "Balance before"}</span><strong>{formatNumber(String(currentBalance), locale, 3)} {getString(movementItem, "unit")}</strong></div>
            <Icon name="arrow" size={17} />
            <div>
              <span>{it ? "Saldo previsto" : "Expected balance"}</span>
              <strong
                data-testid="inventory-resulting-balance"
                data-result-balance={resultingBalance !== null && resultingBalanceValid ? resultingBalance.toFixed(3).replace(/\\.0+$/, "").replace(/(\\.\\d*?)0+$/, "$1") : ""}
                className={resultingBalanceValid ? "" : "is-invalid"}
              >
                {resultingBalanceValid
                  ? formatNumber(String(resultingBalance), locale, 3) + " " + getString(movementItem, "unit")
                  : (it ? "Saldo non valido" : "Invalid balance")}
              </strong>
            </div>
          </section>
          {movementForm.movementType === "adjustment" && <Alert tone="info">{it
            ? "La rettifica sostituisce la giacenza corrente con il conteggio fisico inserito: non registra un consumo."
            : "An adjustment replaces the current balance with the physical count entered; it does not record consumption."}</Alert>}
          {movementQuantityValid && resultingBalance !== null && resultingBalance < 0 && <Alert tone="danger">{it
            ? "Giacenza insufficiente: sono disponibili " + formatNumber(String(currentBalance), locale, 3) + " " + getString(movementItem, "unit") + "."
            : "Insufficient stock: only " + formatNumber(String(currentBalance), locale, 3) + " " + getString(movementItem, "unit") + " are available."}</Alert>}
          {movementQuantityValid && resultingBalance !== null && resultingBalance > maximumQuantity && <Alert tone="danger">{it
            ? "Il saldo risultante supera il limite consentito."
            : "The resulting balance exceeds the supported limit."}</Alert>}

          {foodOutNeedsConfirmation && <div className="inventory-feeding-warning">
            <Alert tone="warning">{it
              ? "Una sessione di alimentazione collegata a questo articolo scarica già la quantità automaticamente. Per evitare un doppio consumo, registra il pasto in Alimentazione e usa qui solo gli scarichi manuali non collegati."
              : "A feeding session linked to this item already deducts stock automatically. To avoid a duplicate, record meals in Feeding and use this screen only for unlinked manual stock-outs."}</Alert>
            <label className="checkbox-field inventory-feeding-confirmation">
              <input type="checkbox" checked={foodOutConfirmed} onChange={(event) => setFoodOutConfirmed(event.target.checked)} />
              {it
                ? "Confermo che questo scarico non è già registrato in una sessione di alimentazione."
                : "I confirm this stock-out is not already recorded in a feeding session."}
            </label>
          </div>}

          <Field label={t("reference")}><Input maxLength={160} value={movementForm.reference} onChange={(event) => setMovementForm({ ...movementForm, reference: event.target.value })} /></Field>
          <Field label={t("notes")}><Textarea rows={2} maxLength={10000} value={movementForm.notes} onChange={(event) => setMovementForm({ ...movementForm, notes: event.target.value })} /></Field>
          <div className="modal-actions">
            <Button type="submit" disabled={busy || !movementCanSave}>{busy ? t("loading") : t("addMovement")}</Button>
          </div>
        </FormSection>
      </form>

      <details className="inventory-movement-history">
        <summary>{it ? "Cronologia movimenti" : "Movement history"} <span>{movements.data?.pagination.total ?? "—"}</span></summary>
        {movements.loading && !movements.data ? <LoadingState /> : movements.error ? <ErrorState message={movements.error.message} retry={movements.reload} /> :
          movements.data?.movements.length
            ? <div className="inventory-movement-list">
              {movements.data.movements.map((movement) => {
                const type = movement.movementType as MovementType;
                const quantity = formatNumber(getString(movement, "quantity"), locale, 3);
                const label = type === "in" ? t("in") : type === "out" ? t("out") : t("adjustment");
                const signed = type === "in" ? "+" + quantity : type === "out" ? "−" + quantity : "= " + quantity;
                return <article className={"inventory-movement-row is-" + type} key={movement.id}>
                  <span className="inventory-movement-sign" aria-hidden="true">{type === "in" ? "+" : type === "out" ? "−" : "="}</span>
                  <div className="inventory-movement-copy">
                    <strong>{label}</strong>
                    <small>{formatDate(getString(movement, "occurredAt"), locale) + (getString(movement, "reference") ? " · " + getString(movement, "reference") : "")}</small>
                    {getString(movement, "notes") && <p>{getString(movement, "notes")}</p>}
                  </div>
                  <strong className="inventory-movement-amount">{signed} {getString(movementItem, "unit")}</strong>
                </article>;
              })}
            </div>
            : <EmptyState title={it ? "Nessun movimento registrato" : "No movements recorded"} description={it ? "Carichi, scarichi e rettifiche appariranno qui." : "Stock in, stock out and adjustments will appear here."} />}
      </details>
    </Modal>}

    {filterModal && <Modal title={it ? "Filtri inventario" : "Inventory filters"} onClose={() => setFilterModal(false)} className="inventory-filter-modal">
      <div className="form-stack">
        {filterControls}
        <div className="modal-actions">
          <Button size="sm" variant="secondary" onClick={() => {
            setQ("");
            setActive("true");
            setCategory("");
            setLowStock(false);
            setPage(1);
          }}>{it ? "Azzera filtri" : "Clear filters"}</Button>
          <Button onClick={() => setFilterModal(false)}>{it ? "Mostra risultati" : "Show results"}</Button>
        </div>
      </div>
    </Modal>}
    {toast}
  </div>;
}
