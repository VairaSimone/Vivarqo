import { useState, type FormEvent } from "react";
import type { FinanceEntriesResponseDto, FinanceEntryDto, FinanceSummaryDto } from "@vivarqo/contracts/finance";
import { parseFinanceEntriesResponse, parseFinanceSummaryResponse } from "@vivarqo/contracts/finance";
import { api, ApiError } from "../lib/api";
import { formatDate, formatMoneyCents, formatNumber, getString, queryString, todayDate } from "../lib/domain";
import type { Locale } from "../lib/domain";
import { translate } from "../lib/i18n";
import { useResource } from "../hooks/useResource";
import { RemoteSelect } from "../components/RemoteSelect";
import {
  Alert, Badge, Button, EmptyState, ErrorState, Field, FormSection, Icon,
  IconButton, Input, LoadingState, Modal, PageHeader, Pagination, Panel,
  PanelHeader, Select, Textarea, useToast
} from "../components/ui";
import { requestConfirmation } from "../components/GlobalDialogHost";

type FinanceTab = "movements" | "budgets" | "recurrences" | "profitability";
type PeriodPreset = "month" | "year" | "last30" | "all" | "custom";
type FinanceCurrency = "EUR" | "USD" | "GBP" | "CHF" | "CAD" | "AUD" | "JPY";
type RecurrenceDto = Record<string, unknown> & { id: string; isActive?: boolean };
type BudgetDto = Record<string, unknown> & { id: string };
type EntryForm = {
  entryType: "income" | "expense";
  occurredOn: string;
  amount: string;
  currency: FinanceCurrency;
  category: string;
  description: string;
  animalId: string;
  documentId: string;
  reproductionCycleId: string;
  clutchId: string;
  offspringBatchId: string;
};
type RecurrenceForm = {
  entryType: "income" | "expense";
  amount: string;
  currency: FinanceCurrency;
  category: string;
  description: string;
  frequency: "monthly" | "yearly";
  nextOccurrenceOn: string;
  endOn: string;
  animalId: string;
  documentId: string;
};

const currencies: FinanceCurrency[] = ["EUR", "USD", "GBP", "CHF", "CAD", "AUD", "JPY"];

function dateAtMonthStart(value: string): string {
  return value.slice(0, 7) + "-01";
}

function dateAtYearStart(value: string): string {
  return value.slice(0, 4) + "-01-01";
}

function shiftDate(value: string, days: number): string {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function isDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function parseLocalizedCents(value: string): number | null {
  let input = value.trim().replace(/[\s\u00a0]/g, "");
  if (!input || !/^[0-9.,]+$/.test(input)) return null;

  const dot = input.lastIndexOf(".");
  const comma = input.lastIndexOf(",");
  let integer = input;
  let fraction = "";

  if (dot >= 0 && comma >= 0) {
    const decimalIndex = Math.max(dot, comma);
    const decimalSeparator = input[decimalIndex];
    const groupingSeparator = decimalSeparator === "." ? "," : ".";
    const rawInteger = input.slice(0, decimalIndex);
    fraction = input.slice(decimalIndex + 1);
    if (!/^\d{1,3}(?:[.,]\d{3})*$/.test(rawInteger) || rawInteger.includes(decimalSeparator)
      || rawInteger.split(groupingSeparator).slice(1).some((part) => part.length !== 3)
      || !/^\d{1,2}$/.test(fraction)) return null;
    integer = rawInteger.replace(/[.,]/g, "");
  } else if (dot >= 0 || comma >= 0) {
    const separator = dot >= 0 ? "." : ",";
    const occurrences = input.split(separator);
    if (occurrences.length > 2) {
      if (!/^\d{1,3}(?:[.,]\d{3})+$/.test(input)) return null;
      integer = input.replace(/[.,]/g, "");
    } else {
      const [whole = "", decimal = ""] = occurrences;
      if (!/^\d+$/.test(whole)) return null;
      if (/^\d{1,2}$/.test(decimal)) {
        integer = whole;
        fraction = decimal;
      } else if (/^\d{3}$/.test(decimal) && whole.length <= 3) {
        integer = whole + decimal;
      } else {
        return null;
      }
    }
  }

  if (!/^\d+$/.test(integer) || (fraction && !/^\d{1,2}$/.test(fraction))) return null;
  const cents = Number(integer) * 100 + Number((fraction + "00").slice(0, 2));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

function centsToInput(value: unknown): string {
  const cents = Number(value);
  return Number.isFinite(cents) && cents >= 0 ? (cents / 100).toFixed(2) : "";
}

function currencyIsSupported(value: string): value is FinanceCurrency {
  return currencies.includes(value as FinanceCurrency);
}

function recurrenceFormFrom(item?: RecurrenceDto, currency: FinanceCurrency = "EUR"): RecurrenceForm {
  return {
    entryType: getString(item, "entryType", "expense") === "income" ? "income" : "expense",
    amount: item ? centsToInput(item.amountCents) : "",
    currency: currencyIsSupported(getString(item, "currency", currency)) ? getString(item, "currency", currency) as FinanceCurrency : currency,
    category: getString(item, "category"),
    description: getString(item, "description"),
    frequency: getString(item, "frequency", "monthly") === "yearly" ? "yearly" : "monthly",
    nextOccurrenceOn: getString(item, "nextOccurrenceOn").slice(0, 10) || todayDate(),
    endOn: getString(item, "endOn").slice(0, 10),
    animalId: getString(item, "animalId"),
    documentId: getString(item, "documentId")
  };
}

export function FinancePage({ locale, path }: { locale: Locale; path: string }) {
  const t = (key: string) => translate(locale, key);
  const it = locale === "it";
  const today = todayDate();
  const initialParams = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?")) : "");
  const [tab, setTab] = useState<FinanceTab>("movements");
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("month");
  const [from, setFrom] = useState(dateAtMonthStart(today));
  const [to, setTo] = useState(today);
  const [currency, setCurrency] = useState<FinanceCurrency>("EUR");
  const [page, setPage] = useState(1);
  const [entryType, setEntryType] = useState("");
  const [category, setCategory] = useState("");
  const [q, setQ] = useState(initialParams.get("q") ?? "");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");

  const [entryModal, setEntryModal] = useState(false);
  const [editing, setEditing] = useState<FinanceEntryDto | null>(null);
  const [form, setForm] = useState<EntryForm>({
    entryType: "expense", occurredOn: today, amount: "", currency: "EUR", category: "", description: "",
    animalId: "", documentId: "", reproductionCycleId: "", clutchId: "", offspringBatchId: ""
  });
  const [formDirty, setFormDirty] = useState(false);

  const currentDate = new Date();
  const [budgetPeriod, setBudgetPeriod] = useState<"month" | "year">("month");
  const [budgetYear, setBudgetYear] = useState(Number(today.slice(0, 4)));
  const [budgetMonth, setBudgetMonth] = useState(Number(today.slice(5, 7)));
  const [budgetCategory, setBudgetCategory] = useState("all");
  const [budgetAmount, setBudgetAmount] = useState("");
  const [editingBudget, setEditingBudget] = useState<BudgetDto | null>(null);

  const [recurrenceModal, setRecurrenceModal] = useState(false);
  const [editingRecurrence, setEditingRecurrence] = useState<RecurrenceDto | null>(null);
  const [recurrenceForm, setRecurrenceForm] = useState<RecurrenceForm>(recurrenceFormFrom(undefined, currency));
  const [recurrenceBusy, setRecurrenceBusy] = useState(false);
  const [recurrenceError, setRecurrenceError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { toast, show } = useToast();

  const dateRangeValid = (!from || isDateOnly(from)) && (!to || isDateOnly(to)) && (!from || !to || from <= to);
  const rangeQuery = { from: dateRangeValid ? from : null, to: dateRangeValid ? to : null, currency };
  const entryUrl = "/finance/entries" + queryString({
    page, pageSize: 25, entryType, category, q, sort: sortOrder, ...rangeQuery
  });
  const resource = useResource<FinanceEntriesResponseDto>(dateRangeValid ? entryUrl : null, parseFinanceEntriesResponse);
  const summary = useResource<FinanceSummaryDto>(
    dateRangeValid ? "/finance/summary" + queryString(rangeQuery) : null,
    parseFinanceSummaryResponse
  );
  const budgetUrl = "/finance/budgets" + queryString({
    period: budgetPeriod, year: budgetYear, month: budgetMonth, currency
  });
  const budgets = useResource<{ budgets: BudgetDto[]; from?: string; to?: string }>(budgetUrl);
  const recurrences = useResource<{ recurrences: RecurrenceDto[] }>("/finance/recurrences");
  const profitability = useResource<Record<string, unknown>>(
    dateRangeValid ? "/finance/profitability" + queryString(rangeQuery) : null
  );

  const incomeCents = summary.data?.incomeCents ?? "0";
  const expenseCents = summary.data?.expenseCents ?? "0";
  const balanceCents = summary.data?.balanceCents ?? "0";
  const categories = summary.data?.categories ?? [];
  const maxCategory = Math.max(1, ...categories.map((item) => Number(getString(item, "amountCents")) || 0));
  const entries = resource.data?.entries ?? [];
  const recurrenceItems = recurrences.data?.recurrences ?? [];
  const budgetItems = budgets.data?.budgets ?? [];
  const activeRecurrences = recurrenceItems.filter((item) => Boolean(item.isActive));
  const pausedRecurrences = recurrenceItems.length - activeRecurrences.length;
  const rangeLabel = from && to
    ? formatDate(from, locale) + " – " + formatDate(to, locale)
    : from ? (it ? "Dal " : "From ") + formatDate(from, locale)
      : to ? (it ? "Fino al " : "Through ") + formatDate(to, locale)
        : (it ? "Tutto lo storico" : "All time");
  const currentBudgetPeriodLabel = budgetPeriod === "month"
    ? new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(new Date(Date.UTC(budgetYear, budgetMonth - 1, 15)))
    : String(budgetYear);

  function applyPeriod(preset: PeriodPreset) {
    const current = todayDate();
    setPeriodPreset(preset);
    if (preset === "month") {
      setFrom(dateAtMonthStart(current));
      setTo(current);
    } else if (preset === "year") {
      setFrom(dateAtYearStart(current));
      setTo(current);
    } else if (preset === "last30") {
      setFrom(shiftDate(current, -29));
      setTo(current);
    } else if (preset === "all") {
      setFrom("");
      setTo("");
    }
    setPage(1);
  }

  function updateFrom(value: string) {
    setFrom(value);
    setPeriodPreset("custom");
    setPage(1);
  }

  function updateTo(value: string) {
    setTo(value);
    setPeriodPreset("custom");
    setPage(1);
  }

  function openEntryForm(entry?: FinanceEntryDto) {
    setEditing(entry ?? null);
    setForm({
      entryType: getString(entry, "entryType", "expense") === "income" ? "income" : "expense",
      occurredOn: getString(entry, "occurredOn").slice(0, 10) || todayDate(),
      amount: entry ? centsToInput(entry.amountCents) : "",
      currency: currencyIsSupported(getString(entry, "currency", currency)) ? getString(entry, "currency", currency) as FinanceCurrency : currency,
      category: getString(entry, "category"),
      description: getString(entry, "description"),
      animalId: getString(entry, "animalId"),
      documentId: getString(entry, "documentId"),
      reproductionCycleId: getString(entry, "reproductionCycleId"),
      clutchId: getString(entry, "clutchId"),
      offspringBatchId: getString(entry, "offspringBatchId")
    });
    setError("");
    setFormDirty(false);
    setEntryModal(true);
  }

  async function saveEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const cents = parseLocalizedCents(form.amount);
    if (!cents || !currencyIsSupported(form.currency) || !isDateOnly(form.occurredOn)
      || !form.category.trim() || !form.description.trim()) {
      setError(it
        ? "Controlla importo, valuta, data, categoria e descrizione."
        : "Check the amount, currency, date, category and description.");
      return;
    }
    if (editing) {
      const confirmed = await requestConfirmation({
        title: it ? "Conferma modifica registrazione" : "Confirm entry update",
        description: it
          ? <>Vuoi salvare le modifiche alla registrazione <strong>{getString(editing, "description")}</strong>?</>
          : <>Save changes to <strong>{getString(editing, "description")}</strong>?</>,
        confirmLabel: it ? "Salva modifiche" : "Save changes",
        cancelLabel: t("cancel"),
        danger: false
      });
      if (!confirmed) return;
    }

    setBusy(true);
    setError("");
    try {
      const body = {
        entryType: form.entryType,
        occurredOn: form.occurredOn,
        amountCents: cents,
        currency: form.currency,
        category: form.category.trim(),
        description: form.description.trim(),
        animalId: form.animalId || null,
        documentId: form.documentId || null,
        reproductionCycleId: form.reproductionCycleId || null,
        clutchId: form.clutchId || null,
        offspringBatchId: form.offspringBatchId || null
      };
      if (editing) await api.patch("/finance/entries/" + getString(editing, "id"), body);
      else await api.post("/finance/entries", body);
      setEntryModal(false);
      setFormDirty(false);
      await Promise.all([resource.reload(), summary.reload(), profitability.reload()]);
      show(t("saveSuccess"));
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : reason instanceof Error ? reason.message : t("operationFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function removeEntry(entry: FinanceEntryDto) {
    const confirmed = await requestConfirmation({
      title: it ? "Elimina registrazione finanziaria" : "Delete finance entry",
      description: it
        ? <>Vuoi eliminare la registrazione <strong>{getString(entry, "description")}</strong> del {formatDate(getString(entry, "occurredOn"), locale)}? L'operazione non può essere annullata.</>
        : <>Delete the entry <strong>{getString(entry, "description")}</strong> dated {formatDate(getString(entry, "occurredOn"), locale)}? This cannot be undone.</>,
      confirmLabel: it ? "Elimina registrazione" : "Delete entry",
      cancelLabel: t("cancel")
    });
    if (!confirmed) return;
    try {
      await api.delete("/finance/entries/" + getString(entry, "id"));
      await Promise.all([resource.reload(), summary.reload(), profitability.reload(), budgets.reload()]);
      show(it ? "Registrazione eliminata." : "Entry deleted.");
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    }
  }

  const budgetPeriodStart = budgetPeriod === "month"
    ? budgetYear + "-" + String(budgetMonth).padStart(2, "0") + "-01"
    : budgetYear + "-01-01";

  function openBudgetEdit(budget: BudgetDto) {
    setEditingBudget(budget);
    setBudgetCategory(getString(budget, "category", "all"));
    setBudgetAmount(centsToInput(budget.amountCents));
  }

  async function saveBudget() {
    const cents = parseLocalizedCents(budgetAmount);
    if (!cents || !currencyIsSupported(currency) || !budgetCategory.trim()) {
      show(it ? "Inserisci un importo e una categoria validi." : "Enter a valid amount and category.", "error");
      return;
    }
    if (editingBudget) {
      const confirmed = await requestConfirmation({
        title: it ? "Conferma modifica budget" : "Confirm budget update",
        description: it
          ? <>Vuoi aggiornare il budget <strong>{getString(editingBudget, "category", "Tutte le categorie")}</strong>?</>
          : <>Update the <strong>{getString(editingBudget, "category", "All categories")}</strong> budget?</>,
        confirmLabel: it ? "Salva budget" : "Save budget",
        cancelLabel: t("cancel"),
        danger: false
      });
      if (!confirmed) return;
    }
    try {
      await api.post("/finance/budgets", {
        period: budgetPeriod,
        periodStart: budgetPeriodStart,
        category: budgetCategory.trim() || "all",
        amountCents: cents,
        currency
      });
      setBudgetAmount("");
      setEditingBudget(null);
      await Promise.all([budgets.reload(), summary.reload()]);
      show(it ? "Budget salvato." : "Budget saved.");
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    }
  }

  async function deleteBudget(id: string) {
    const budget = budgets.data?.budgets?.find((item) => item.id === id);
    const confirmed = await requestConfirmation({
      title: it ? "Elimina budget" : "Delete budget",
      description: it
        ? <>Vuoi eliminare il budget <strong>{getString(budget, "category", "Tutte le categorie")}</strong>? Le registrazioni già presenti nel registro non verranno modificate.</>
        : <>Delete the <strong>{getString(budget, "category", "All categories")}</strong> budget? Existing ledger entries will not be changed.</>,
      confirmLabel: it ? "Elimina budget" : "Delete budget",
      cancelLabel: t("cancel")
    });
    if (!confirmed) return;
    try {
      await api.delete("/finance/budgets/" + id);
      await budgets.reload();
      show(it ? "Budget eliminato." : "Budget deleted.");
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    }
  }

  function openRecurrenceForm(item?: RecurrenceDto) {
    setEditingRecurrence(item ?? null);
    setRecurrenceForm(recurrenceFormFrom(item, currency));
    setRecurrenceError("");
    setRecurrenceModal(true);
  }

  async function saveRecurrence(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (recurrenceBusy) return;
    const cents = parseLocalizedCents(recurrenceForm.amount);
    if (!cents || !currencyIsSupported(recurrenceForm.currency)
      || !recurrenceForm.category.trim() || !recurrenceForm.description.trim()
      || !isDateOnly(recurrenceForm.nextOccurrenceOn)
      || (recurrenceForm.endOn && (!isDateOnly(recurrenceForm.endOn) || recurrenceForm.endOn < recurrenceForm.nextOccurrenceOn))) {
      setRecurrenceError(it
        ? "Controlla importo, valuta, categoria, descrizione e intervallo delle date."
        : "Check the amount, currency, category, description and date range.");
      return;
    }
    if (editingRecurrence) {
      const confirmed = await requestConfirmation({
        title: it ? "Conferma modifica ricorrenza" : "Confirm recurring rule update",
        description: it
          ? <>Vuoi aggiornare la regola <strong>{getString(editingRecurrence, "description")}</strong>?</>
          : <>Update the rule <strong>{getString(editingRecurrence, "description")}</strong>?</>,
        confirmLabel: it ? "Salva regola" : "Save rule",
        cancelLabel: t("cancel"),
        danger: false
      });
      if (!confirmed) return;
    }

    setRecurrenceBusy(true);
    setRecurrenceError("");
    try {
      if (editingRecurrence) {
        await api.patch("/finance/recurrences/" + getString(editingRecurrence, "id"), {
          amountCents: cents,
          category: recurrenceForm.category.trim(),
          description: recurrenceForm.description.trim(),
          frequency: recurrenceForm.frequency,
          nextOccurrenceOn: recurrenceForm.nextOccurrenceOn,
          endOn: recurrenceForm.endOn || null
        });
      } else {
        await api.post("/finance/recurrences", {
          entryType: recurrenceForm.entryType,
          amountCents: cents,
          currency: recurrenceForm.currency,
          category: recurrenceForm.category.trim(),
          description: recurrenceForm.description.trim(),
          frequency: recurrenceForm.frequency,
          nextOccurrenceOn: recurrenceForm.nextOccurrenceOn,
          endOn: recurrenceForm.endOn || null,
          animalId: recurrenceForm.animalId || null,
          documentId: recurrenceForm.documentId || null
        });
      }
      setRecurrenceModal(false);
      await recurrences.reload();
      show(editingRecurrence
        ? (it ? "Ricorrenza aggiornata." : "Recurring rule updated.")
        : (it ? "Ricorrenza creata. Nessun movimento è stato contabilizzato." : "Recurring rule created. No ledger entry has been posted."));
    } catch (reason) {
      setRecurrenceError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally {
      setRecurrenceBusy(false);
    }
  }

  async function generateRecurrence(id: string) {
    const rule = recurrences.data?.recurrences?.find((item) => getString(item, "id") === id);
    const confirmed = await requestConfirmation({
      title: it ? "Contabilizza occorrenze scadute" : "Post overdue occurrences",
      description: it
        ? <>Vuoi contabilizzare nel registro tutte le occorrenze scadute della regola <strong>{getString(rule, "description")}</strong>? Verranno create registrazioni finanziarie.</>
        : <>Post all overdue occurrences from <strong>{getString(rule, "description")}</strong> to the ledger? This will create finance entries.</>,
      confirmLabel: it ? "Contabilizza occorrenze" : "Post occurrences",
      cancelLabel: t("cancel")
    });
    if (!confirmed) return;
    try {
      const result = await api.post<{ generated: number; nextOccurrenceOn: string; isActive: boolean }>(
        "/finance/recurrences/" + id + "/generate", {}
      );
      await Promise.all([resource.reload(), summary.reload(), profitability.reload(), recurrences.reload(), budgets.reload()]);
      show(it
        ? "Contabilizzate " + result.generated + " occorrenze. Prossima: " + formatDate(result.nextOccurrenceOn, locale) + "."
        : result.generated + " occurrences posted. Next: " + formatDate(result.nextOccurrenceOn, locale) + ".");
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    }
  }

  async function toggleRecurrence(item: RecurrenceDto) {
    const active = Boolean(item.isActive);
    const confirmed = await requestConfirmation({
      title: it ? (active ? "Sospendi ricorrenza" : "Riattiva ricorrenza") : (active ? "Pause recurring rule" : "Resume recurring rule"),
      description: it
        ? <>{active ? "Sospendere" : "Riattivare"} la regola <strong>{getString(item, "description")}</strong>?</>
        : <>{active ? "Pause" : "Resume"} the rule <strong>{getString(item, "description")}</strong>?</>,
      confirmLabel: it ? (active ? "Sospendi" : "Riattiva") : (active ? "Pause" : "Resume"),
      cancelLabel: t("cancel"),
      danger: false
    });
    if (!confirmed) return;
    try {
      await api.patch("/finance/recurrences/" + getString(item, "id"), { isActive: !active });
      await recurrences.reload();
      show(it ? "Stato della ricorrenza aggiornato." : "Recurring rule status updated.");
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    }
  }

  async function deleteRecurrence(item: RecurrenceDto) {
    const confirmed = await requestConfirmation({
      title: it ? "Elimina regola ricorrente" : "Delete recurring rule",
      description: it
        ? <>Vuoi eliminare la regola <strong>{getString(item, "description")}</strong>? Le registrazioni già contabilizzate resteranno nel registro.</>
        : <>Delete the <strong>{getString(item, "description")}</strong> rule? Entries already posted will remain in the ledger.</>,
      confirmLabel: it ? "Elimina regola" : "Delete rule",
      cancelLabel: t("cancel")
    });
    if (!confirmed) return;
    try {
      await api.delete("/finance/recurrences/" + getString(item, "id"));
      await recurrences.reload();
      show(it ? "Regola ricorrente eliminata." : "Recurring rule deleted.");
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"), "error");
    }
  }

  const tabItems: Array<{ id: FinanceTab; label: string; icon: string }> = [
    { id: "movements", label: it ? "Movimenti" : "Movements", icon: "arrow-left-right" },
    { id: "budgets", label: it ? "Budget" : "Budgets", icon: "target" },
    { id: "recurrences", label: it ? "Ricorrenze" : "Recurring", icon: "repeat" },
    { id: "profitability", label: it ? "Redditività" : "Profitability", icon: "chart-no-axes-combined" }
  ];

  const categoryRows = categories.map((item, index) => {
    const amount = Number(getString(item, "amountCents")) || 0;
    const isIncome = getString(item, "entryType") === "income";
    return {
      key: getString(item, "entryType") + "-" + getString(item, "category") + "-" + index,
      category: getString(item, "category"),
      amount,
      count: getString(item, "count", "0"),
      isIncome,
      pct: Math.max(3, amount / maxCategory * 100)
    };
  });

  const entryCards = entries.map((entry) => {
    const isIncome = getString(entry, "entryType") === "income";
    const amount = formatMoneyCents(getString(entry, "amountCents"), locale, getString(entry, "currency", currency));
    return <article className={"finance-entry-card is-" + (isIncome ? "income" : "expense")} key={getString(entry, "id")}>
      <div className="finance-entry-card-date">
        <time>{formatDate(getString(entry, "occurredOn"), locale)}</time>
        <Badge tone={isIncome ? "success" : "warning"}>{isIncome ? (it ? "Entrata" : "Income") : (it ? "Uscita" : "Expense")}</Badge>
      </div>
      <div className="finance-entry-card-main">
        <strong>{getString(entry, "description")}</strong>
        <span>{getString(entry, "category")}</span>
      </div>
      <strong className={"finance-entry-amount " + (isIncome ? "is-income" : "is-expense")}>
        {isIncome ? "+" : "−"}{amount}
      </strong>
      <div className="finance-entry-card-actions">
        <IconButton label={t("edit")} onClick={() => openEntryForm(entry)}><Icon name="edit" /></IconButton>
        <IconButton label={t("delete")} onClick={() => void removeEntry(entry)}><Icon name="trash" /></IconButton>
      </div>
    </article>;
  });

  const exportUrl = "/api/v1/finance/export.csv" + queryString(rangeQuery);

  return <div className="page-stack finance-page">
    <PageHeader
      eyebrow={t("navAdmin")}
      title={t("financeTitle")}
      description={it
        ? "Registro gestionale di entrate e uscite. I valori mostrati derivano dalle registrazioni presenti."
        : "Management ledger for income and expenses. Values shown are based on recorded entries."}
      action={<Button onClick={() => openEntryForm()}><Icon name="plus" />{t("newEntry")}</Button>}
    />

    <Panel className="finance-period-panel">
      <div className="finance-period-heading">
        <div><strong>{it ? "Periodo di analisi" : "Analysis period"}</strong><small>{rangeLabel} · {currency}</small></div>
        <Badge tone="neutral">{it ? "Filtro globale" : "Global filter"}</Badge>
      </div>
      <div className="finance-period-presets" role="group" aria-label={it ? "Intervallo temporale" : "Date range"}>
        {([
          ["month", it ? "Questo mese" : "This month"],
          ["year", it ? "Quest'anno" : "This year"],
          ["last30", it ? "Ultimi 30 giorni" : "Last 30 days"],
          ["all", it ? "Tutto" : "All time"],
          ["custom", it ? "Personalizzato" : "Custom"]
        ] as Array<[PeriodPreset, string]>).map(([value, label]) => <Button
          key={value}
          size="sm"
          variant={periodPreset === value ? "secondary" : "ghost"}
          aria-pressed={periodPreset === value}
          onClick={() => value === "custom" ? setPeriodPreset("custom") : applyPeriod(value)}
        >{label}</Button>)}
      </div>
      <div className="finance-period-controls">
        <Field label={t("from")}><Input aria-label={it ? "Data iniziale" : "Start date"} type="date" value={from} max={to || undefined} onChange={(event) => updateFrom(event.target.value)} /></Field>
        <Field label={t("to")}><Input aria-label={it ? "Data finale" : "End date"} type="date" value={to} min={from || undefined} onChange={(event) => updateTo(event.target.value)} /></Field>
        <Field label={it ? "Valuta di analisi" : "Analysis currency"}>
          <Select aria-label={it ? "Valuta di analisi" : "Analysis currency"} value={currency} onChange={(event) => { setCurrency(event.target.value as FinanceCurrency); setPage(1); }}>
            {currencies.map((code) => <option value={code} key={code}>{code}</option>)}
          </Select>
        </Field>
      </div>
      {!dateRangeValid && <Alert tone="danger">{it ? "Intervallo non valido: controlla le date." : "Invalid date range: check the selected dates."}</Alert>}
      <p className="finance-period-note">{it
        ? "Il periodo selezionato aggiorna insieme KPI, movimenti, categorie, analisi ed esportazione CSV."
        : "The selected period updates KPIs, entries, category breakdown, analysis and CSV export together."}</p>
    </Panel>

    <section className="finance-kpi-grid" aria-label={it ? "Riepilogo del periodo" : "Period summary"}>
      <FinanceMetric label={it ? "Entrate registrate" : "Recorded income"} value={incomeCents} locale={locale} currency={currency} tone="income" loading={summary.loading && !summary.data} />
      <FinanceMetric label={it ? "Uscite registrate" : "Recorded expenses"} value={expenseCents} locale={locale} currency={currency} tone="expense" loading={summary.loading && !summary.data} />
      <FinanceMetric label={it ? "Saldo netto" : "Net balance"} value={balanceCents} locale={locale} currency={currency} tone="balance" loading={summary.loading && !summary.data} />
    </section>

    <nav className="finance-tabs" aria-label={it ? "Sezioni finanze" : "Finance sections"}>
      {tabItems.map((item) => <button
        type="button"
        key={item.id}
        className={tab === item.id ? "is-active" : ""}
        aria-current={tab === item.id ? "page" : undefined}
        onClick={() => setTab(item.id)}
      ><Icon name={item.icon} size={16} /><span>{item.label}</span>
        {item.id === "recurrences" && recurrenceItems.length > 0 && <small>{recurrenceItems.length}</small>}
      </button>)}
    </nav>

    {tab === "movements" && <>
      <div className="finance-movement-layout">
        <Panel className="finance-movements-panel">
          <PanelHeader
            title={it ? "Registro movimenti" : "Transaction ledger"}
            description={it ? "Ogni importo è espresso nella valuta selezionata e ordinato per data." : "Each amount uses the selected currency and is ordered by date."}
            action={<Button size="sm" variant="secondary" onClick={() => { window.location.href = exportUrl; }} disabled={!dateRangeValid}><Icon name="download" size={14} />CSV</Button>}
          />
          <div className="finance-movement-filters">
            <label className="search-control"><Icon name="search" size={16} /><input type="search" aria-label={t("search")} value={q} onChange={(event) => { setQ(event.target.value); setPage(1); }} placeholder={t("search")} /></label>
            <Field label={t("type")}>
              <Select aria-label={it ? "Tipo movimento" : "Movement type"} value={entryType} onChange={(event) => { setEntryType(event.target.value); setPage(1); }}>
                <option value="">{t("all")}</option><option value="income">{it ? "Entrate" : "Income"}</option><option value="expense">{it ? "Uscite" : "Expenses"}</option>
              </Select>
            </Field>
            <Field label={t("category")}><Input aria-label={it ? "Filtra categoria" : "Filter category"} value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }} placeholder={it ? "Tutte le categorie" : "All categories"} /></Field>
            <Field label={it ? "Ordina per data" : "Sort by date"}>
              <Select value={sortOrder} onChange={(event) => setSortOrder(event.target.value as "desc" | "asc")}>
                <option value="desc">{it ? "Più recenti prima" : "Newest first"}</option>
                <option value="asc">{it ? "Più vecchi prima" : "Oldest first"}</option>
              </Select>
            </Field>
          </div>
          {resource.loading && !resource.data ? <LoadingState /> : resource.error ? <ErrorState message={resource.error.message} retry={resource.reload} /> :
            entryCards.length ? <div className="finance-entry-list">{entryCards}</div> :
              <EmptyState title={t("noFinance")} description={it ? "Prova a cambiare periodo o rimuovere i filtri." : "Try changing the date range or removing filters."} />}
          {resource.data?.pagination && <Pagination page={page} totalPages={resource.data.pagination.totalPages} onChange={setPage} label={t("page")} />}
        </Panel>

        <Panel className="finance-category-panel">
          <PanelHeader title={it ? "Categorie del periodo" : "Categories in this period"} description={it
            ? "Le barre mostrano il peso relativo di ogni categoria rispetto alla categoria con importo maggiore."
            : "Bars show each category relative to the largest category amount."} />
          {summary.loading && !summary.data ? <LoadingState /> : categoryRows.length
            ? <div className="finance-category-list">
              {categoryRows.map((item) => <article key={item.key} className="finance-category-row">
                <div className="finance-category-row-top">
                  <div><strong>{item.category}</strong><small>{item.isIncome ? (it ? "Entrate" : "Income") : (it ? "Uscite" : "Expenses")} · {item.count} {it ? "movimenti" : "entries"}</small></div>
                  <strong className={item.isIncome ? "is-income" : "is-expense"}>{formatMoneyCents(String(item.amount), locale, currency)}</strong>
                </div>
                <div className="finance-category-track"><span className={item.isIncome ? "is-income" : "is-expense"} style={{ width: item.pct + "%" }} /></div>
              </article>)}
            </div>
            : <EmptyState title={t("noRecords")} description={it ? "Le categorie appariranno dopo la registrazione dei primi movimenti." : "Categories will appear after the first entries are recorded."} />}
          <div className="finance-category-legend">
            <span><i className="is-income" />{it ? "Entrate" : "Income"}</span>
            <span><i className="is-expense" />{it ? "Uscite" : "Expenses"}</span>
          </div>
        </Panel>
      </div>
    </>}

    {tab === "budgets" && <Panel className="finance-budget-panel">
      <PanelHeader
        title={it ? "Budget e spesa effettiva" : "Budgets and actual spending"}
        description={it
          ? "I budget sono definiti per mese o anno. La spesa effettiva è calcolata sui movimenti di uscita registrati in quel periodo."
          : "Budgets are defined monthly or yearly. Actual spending includes expense entries recorded in that budget period."}
      />
      <div className="finance-budget-scope">
        <Field label={it ? "Periodicità budget" : "Budget frequency"}>
          <Select value={budgetPeriod} onChange={(event) => setBudgetPeriod(event.target.value as "month" | "year")}>
            <option value="month">{it ? "Mensile" : "Monthly"}</option><option value="year">{it ? "Annuale" : "Yearly"}</option>
          </Select>
        </Field>
        <Field label={it ? "Anno" : "Year"}><Input type="number" min="2000" max="2200" value={budgetYear} onChange={(event) => setBudgetYear(Number(event.target.value) || currentDate.getFullYear())} /></Field>
        {budgetPeriod === "month" && <Field label={it ? "Mese" : "Month"}>
          <Select value={String(budgetMonth)} onChange={(event) => setBudgetMonth(Number(event.target.value))}>
            {Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={index + 1}>{new Intl.DateTimeFormat(locale, { month: "long" }).format(new Date(Date.UTC(2026, index, 15)))}</option>)}
          </Select>
        </Field>}
        <Badge tone="neutral">{currentBudgetPeriodLabel}</Badge>
      </div>

      <div className="finance-budget-editor">
        <div className="finance-budget-editor-heading">
          <strong>{editingBudget ? (it ? "Modifica budget" : "Edit budget") : (it ? "Crea un budget" : "Create a budget")}</strong>
          {editingBudget && <Button size="sm" variant="ghost" onClick={() => { setEditingBudget(null); setBudgetAmount(""); }}>{t("cancel")}</Button>}
        </div>
        <div className="finance-budget-form-grid">
          <Field label={it ? "Categoria (usa 'all' per tutte)" : "Category ('all' for all categories)"}>
            <Input value={budgetCategory} maxLength={80} onChange={(event) => setBudgetCategory(event.target.value)} />
          </Field>
          <Field label={it ? "Importo massimo (" + currency + ")" : "Budget limit (" + currency + ")"}>
            <Input inputMode="decimal" value={budgetAmount} onChange={(event) => setBudgetAmount(event.target.value)} placeholder="0,00" />
          </Field>
          <Button onClick={() => void saveBudget()} disabled={!budgetAmount.trim()}>{editingBudget ? (it ? "Aggiorna budget" : "Update budget") : (it ? "Salva budget" : "Save budget")}</Button>
        </div>
      </div>

      {budgets.loading && !budgets.data ? <LoadingState /> : budgets.error ? <ErrorState message={budgets.error.message} retry={budgets.reload} /> :
        budgetItems.length ? <div className="finance-budget-list">
          {budgetItems.map((budget) => {
            const spent = Number(getString(budget, "spentCents")) || 0;
            const limit = Number(getString(budget, "amountCents")) || 0;
            const rawPercent = limit > 0 ? spent / limit * 100 : 0;
            const remaining = limit - spent;
            return <article className={"finance-budget-card" + (rawPercent >= 100 ? " is-over" : "")} key={getString(budget, "id")}>
              <div className="finance-budget-card-heading">
                <div><strong>{getString(budget, "category") === "all" ? (it ? "Tutte le categorie" : "All categories") : getString(budget, "category")}</strong><small>{formatMoneyCents(String(spent), locale, currency)} / {formatMoneyCents(String(limit), locale, currency)}</small></div>
                <Badge tone={rawPercent >= 100 ? "danger" : rawPercent >= 80 ? "warning" : "success"}>{formatNumber(rawPercent, locale, 0)}%</Badge>
              </div>
              <div className="finance-budget-progress" role="progressbar" aria-valuenow={Math.min(100, rawPercent)} aria-valuemin={0} aria-valuemax={100} aria-label={it ? "Spesa rispetto al budget" : "Spending against budget"}><span style={{ width: Math.min(100, rawPercent) + "%" }} /></div>
              <div className="finance-budget-card-footer">
                <span className={remaining < 0 ? "is-over" : ""}>{remaining >= 0
                  ? (it ? "Residuo: " : "Remaining: ") + formatMoneyCents(String(remaining), locale, currency)
                  : (it ? "Oltre budget di " : "Over budget by ") + formatMoneyCents(String(Math.abs(remaining)), locale, currency)}</span>
                <div className="row-actions">
                  <IconButton label={it ? "Modifica budget" : "Edit budget"} onClick={() => openBudgetEdit(budget)}><Icon name="edit" /></IconButton>
                  <IconButton label={t("delete")} onClick={() => void deleteBudget(getString(budget, "id"))}><Icon name="trash" /></IconButton>
                </div>
              </div>
            </article>;
          })}
        </div> : <EmptyState title={it ? "Nessun budget per questo periodo" : "No budgets for this period"} description={it
          ? "Definisci un limite mensile o annuale e confrontalo con le uscite registrate."
          : "Set a monthly or yearly limit and compare it with recorded expenses."} />}
    </Panel>}

    {tab === "recurrences" && <Panel className="finance-recurrence-panel">
      <PanelHeader
        title={it ? "Regole di ricorrenza" : "Recurring rules"}
        description={it
          ? "Una regola non è un movimento contabilizzato. Le occorrenze entrano nel registro solo quando le generi."
          : "A rule is not a posted transaction. Occurrences enter the ledger only when you generate them."}
        action={<Button onClick={() => openRecurrenceForm()}><Icon name="plus" />{it ? "Nuova regola" : "New rule"}</Button>}
      />
      <div className="finance-recurrence-overview">
        <div><small>{it ? "Regole attive" : "Active rules"}</small><strong>{activeRecurrences.length}</strong></div>
        <div><small>{it ? "Sospese" : "Paused"}</small><strong>{pausedRecurrences}</strong></div>
        <div><small>{it ? "Regole totali" : "Total rules"}</small><strong>{recurrenceItems.length}</strong></div>
      </div>
      {recurrences.loading && !recurrences.data ? <LoadingState /> : recurrences.error ? <ErrorState message={recurrences.error.message} retry={recurrences.reload} /> :
        recurrenceItems.length ? <div className="finance-recurrence-list">
          {recurrenceItems.map((item) => {
            const active = Boolean(item.isActive);
            const isIncome = getString(item, "entryType") === "income";
            const endOn = getString(item, "endOn");
            return <article className="finance-recurrence-card" key={getString(item, "id")}>
              <div className="finance-recurrence-heading">
                <div><strong>{getString(item, "description")}</strong><small>{getString(item, "category")} · {getString(item, "frequency") === "monthly" ? (it ? "Mensile" : "Monthly") : (it ? "Annuale" : "Yearly")}</small></div>
                <Badge tone={active ? "success" : "neutral"}>{active ? (it ? "Attiva" : "Active") : (it ? "Sospesa" : "Paused")}</Badge>
              </div>
              <div className="finance-recurrence-meta">
                <div><small>{it ? "Importo previsto" : "Expected amount"}</small><strong className={isIncome ? "is-income" : "is-expense"}>{isIncome ? "+" : "−"}{formatMoneyCents(getString(item, "amountCents"), locale, getString(item, "currency", currency))}</strong></div>
                <div><small>{it ? "Prossima occorrenza" : "Next occurrence"}</small><strong>{formatDate(getString(item, "nextOccurrenceOn"), locale)}</strong></div>
                <div><small>{it ? "Fine" : "End date"}</small><strong>{endOn ? formatDate(endOn, locale) : (it ? "Senza termine" : "No end date")}</strong></div>
              </div>
              <p className="finance-recurrence-unposted"><Icon name="info" size={14} />{it
                ? "Non contabilizzata: genera le occorrenze per creare i movimenti effettivi."
                : "Not posted: generate occurrences to create actual ledger entries."}</p>
              <div className="finance-recurrence-actions">
                <Button size="sm" variant="secondary" onClick={() => openRecurrenceForm(item)}>{t("edit")}</Button>
                <Button size="sm" variant="secondary" onClick={() => void generateRecurrence(getString(item, "id"))}>{it ? "Registra scadenze" : "Post due entries"}</Button>
                <Button size="sm" variant="ghost" onClick={() => void toggleRecurrence(item)}>{active ? (it ? "Sospendi" : "Pause") : (it ? "Riattiva" : "Resume")}</Button>
                <IconButton label={t("delete")} onClick={() => void deleteRecurrence(item)}><Icon name="trash" /></IconButton>
              </div>
            </article>;
          })}
        </div> : <EmptyState title={it ? "Nessuna ricorrenza" : "No recurring rules"} description={it
          ? "Crea una regola per entrate o uscite mensili e annuali."
          : "Create a rule for monthly or yearly income and expenses."} />}
    </Panel>}

    {tab === "profitability" && <Panel className="finance-analysis-panel">
      <PanelHeader
        title={it ? "Analisi dei movimenti registrati" : "Recorded transaction analysis"}
        description={it
          ? "Il risultato è calcolato solo sulle entrate e uscite inserite in Vivarqo. Non include costi o ricavi non registrati."
          : "Results use only income and expenses entered in Vivarqo. Unrecorded costs and revenue are not included."}
        action={<Button size="sm" variant="secondary" onClick={() => { window.location.href = exportUrl; }} disabled={!dateRangeValid}><Icon name="download" size={14} />CSV</Button>}
      />
      {profitability.loading && !profitability.data ? <LoadingState /> : profitability.error ? <ErrorState message={profitability.error.message} retry={profitability.reload} /> : <div className="finance-analysis-content">
        <div className="finance-analysis-kpis">
          <FinanceMetric label={it ? "Entrate registrate" : "Recorded income"} value={getString(profitability.data, "incomeCents", "0")} locale={locale} currency={currency} tone="income" />
          <FinanceMetric label={it ? "Uscite registrate" : "Recorded expenses"} value={getString(profitability.data, "expenseCents", "0")} locale={locale} currency={currency} tone="expense" />
          <FinanceMetric label={it ? "Saldo registrato" : "Recorded balance"} value={getString(profitability.data, "marginCents", "0")} locale={locale} currency={currency} tone="balance" />
        </div>
        <Alert tone="info">{it
          ? "Questi valori non sono una previsione né una redditività completa: rappresentano esclusivamente i movimenti registrati nel periodo selezionato."
          : "These values are not a forecast or complete profitability measure: they represent only entries recorded in the selected period."}</Alert>
        <div className="finance-analysis-grid">
          <section>
            <h3>{it ? "Andamento mensile" : "Monthly trend"}</h3>
            {Array.isArray(profitability.data?.monthlyTrend) && (profitability.data.monthlyTrend as Array<Record<string, unknown>>).length
              ? <div className="finance-trend-list">{(profitability.data.monthlyTrend as Array<Record<string, unknown>>).map((item) => <article key={getString(item, "month")}>
                <strong>{getString(item, "month")}</strong>
                <div><span className="is-income">{it ? "Entrate" : "Income"}: {formatMoneyCents(getString(item, "incomeCents"), locale, currency)}</span><span className="is-expense">{it ? "Uscite" : "Expenses"}: {formatMoneyCents(getString(item, "expenseCents"), locale, currency)}</span></div>
                <strong>{formatMoneyCents(getString(item, "marginCents"), locale, currency)}</strong>
              </article>)}</div>
              : <p className="finance-quiet-note">{it ? "Nessun movimento nel periodo." : "No entries in this period."}</p>}
          </section>
          <section>
            <h3>{it ? "Confronto annuale" : "Annual comparison"}</h3>
            {Array.isArray(profitability.data?.annualComparison) && (profitability.data.annualComparison as Array<Record<string, unknown>>).length
              ? <div className="finance-trend-list">{(profitability.data.annualComparison as Array<Record<string, unknown>>).map((item) => <article key={getString(item, "year")}>
                <strong>{getString(item, "year")}</strong>
                <div><span className="is-income">{it ? "Entrate" : "Income"}: {formatMoneyCents(getString(item, "incomeCents"), locale, currency)}</span><span className="is-expense">{it ? "Uscite" : "Expenses"}: {formatMoneyCents(getString(item, "expenseCents"), locale, currency)}</span></div>
                <strong>{formatMoneyCents(getString(item, "marginCents"), locale, currency)}</strong>
              </article>)}</div>
              : <p className="finance-quiet-note">{it ? "Nessun confronto disponibile." : "No comparison available."}</p>}
          </section>
        </div>
        <section className="finance-overhead-section">
          <h3>{it ? "Costi indiretti registrati" : "Recorded overhead costs"}</h3>
          <div className="finance-overhead-values">
            <div><small>{it ? "Totale non collegato" : "Unlinked total"}</small><strong>{formatMoneyCents(getString(profitability.data, "overheadExpenseCents", "0"), locale, currency)}</strong></div>
            <div><small>{it ? "Allocato agli animali" : "Allocated to animals"}</small><strong>{formatMoneyCents(getString(profitability.data, "allocatedOverheadCents", "0"), locale, currency)}</strong></div>
            <div><small>{it ? "Non allocato" : "Unallocated"}</small><strong>{formatMoneyCents(getString(profitability.data, "unallocatedOverheadCents", "0"), locale, currency)}</strong></div>
          </div>
          <p className="finance-quiet-note">{it
            ? "L'allocazione degli indiretti è una ripartizione gestionale sui movimenti registrati, non una misura fiscale."
            : "Overhead allocation is a management distribution of recorded entries, not a tax accounting measure."}</p>
        </section>
        <div className="finance-profit-columns">
          {(["animals", "reproductionCycles", "clutches", "offspringBatches"] as const).map((key) => {
            const values = Array.isArray(profitability.data?.[key]) ? profitability.data[key] as Array<Record<string, unknown>> : [];
            const title = key === "animals" ? (it ? "Per animale" : "By animal")
              : key === "reproductionCycles" ? (it ? "Per ciclo" : "By cycle")
                : key === "clutches" ? (it ? "Per covata" : "By clutch")
                  : (it ? "Per gruppo di piccoli" : "By offspring batch");
            return <section key={key}>
              <h3>{title}</h3>
              {values.length ? values.map((item) => {
                const label = key === "animals"
                  ? [getString(item, "name"), getString(item, "identifier")].filter(Boolean).join(" · ")
                  : key === "reproductionCycles"
                    ? getString(item, "name") || (it ? "Ciclo " : "Cycle ") + formatDate(getString(item, "startedOn"), locale)
                    : key === "clutches"
                      ? (it ? "Covata " : "Clutch ") + formatDate(getString(item, "laidOn"), locale)
                      : (it ? "Nascita " : "Offspring ") + formatDate(getString(item, "bornOn"), locale) + " · " + getString(item, "count");
                const margin = key === "animals" ? getString(item, "marginAfterOverheadCents", getString(item, "marginCents")) : getString(item, "marginCents");
                return <div className="finance-analysis-entity-row" key={getString(item, "id")}><span>{label || getString(item, "id").slice(0, 8)}</span><strong>{formatMoneyCents(margin, locale, currency)}</strong></div>;
              }) : <p className="finance-quiet-note">{it ? "Nessun movimento collegato." : "No linked entries."}</p>}
            </section>;
          })}
        </div>
      </div>}
    </Panel>}

    {entryModal && <Modal
      title={editing ? t("edit") : t("newEntry")}
      onClose={() => { setEntryModal(false); setFormDirty(false); }}
      wide
      className="finance-entry-modal"
      hasUnsavedChanges={formDirty}
      discardMessage={it ? "Scartare le modifiche non salvate?" : "Discard unsaved changes?"}
    >
      <form className="form-stack finance-entry-form" onSubmit={(event) => void saveEntry(event)}>
        {error && <Alert tone="danger">{error}</Alert>}
        <FormSection title={it ? "Movimento" : "Transaction"} description={it ? "Indica il tipo, la data e l'importo nella valuta scelta." : "Choose the type, date and amount in the selected currency."}>
          <div className="finance-entry-primary-grid">
            <Field label={t("type")}><Select value={form.entryType} onChange={(event) => { setForm({ ...form, entryType: event.target.value as "income" | "expense" }); setFormDirty(true); }}>
              <option value="income">{it ? "Entrata" : "Income"}</option><option value="expense">{it ? "Uscita" : "Expense"}</option>
            </Select></Field>
            <Field label={t("date")}><Input required type="date" value={form.occurredOn} onChange={(event) => { setForm({ ...form, occurredOn: event.target.value }); setFormDirty(true); }} /></Field>
            <Field label={it ? "Importo" : "Amount"} hint={it ? "Sono accettati punto o virgola come separatore decimale." : "A dot or comma is accepted as the decimal separator."}>
              <Input required inputMode="decimal" placeholder="0,00" value={form.amount} onChange={(event) => { setForm({ ...form, amount: event.target.value }); setFormDirty(true); }} />
            </Field>
            <Field label={t("currency")}><Select value={form.currency} onChange={(event) => { setForm({ ...form, currency: event.target.value as FinanceCurrency }); setFormDirty(true); }}>
              {currencies.map((code) => <option value={code} key={code}>{code}</option>)}
            </Select></Field>
          </div>
        </FormSection>
        <FormSection title={it ? "Classificazione e collegamenti" : "Classification and links"} description={it ? "Categoria e descrizione sono obbligatorie. I collegamenti sono facoltativi." : "Category and description are required. Links are optional."}>
          <div className="finance-entry-secondary-grid">
            <Field label={t("category")}><Input aria-label={t("category")} required maxLength={80} value={form.category} onChange={(event) => { setForm({ ...form, category: event.target.value }); setFormDirty(true); }} /></Field>
            <Field label={t("descriptionFinance")}><Input required maxLength={240} value={form.description} onChange={(event) => { setForm({ ...form, description: event.target.value }); setFormDirty(true); }} /></Field>
          </div>
          <div className="finance-entry-links-grid">
            <RemoteSelect label={t("animalDetail")} value={form.animalId} onChange={(animalId) => { setForm({ ...form, animalId }); setFormDirty(true); }} endpoint="/animals" responseKey="animals" filters={{ status: "all", sort: "name" }} detailEndpoint={(id) => "/animals/" + encodeURIComponent(id)} detailKey="animal" locale={locale} />
            <RemoteSelect label={t("documentsTab")} value={form.documentId} onChange={(documentId) => { setForm({ ...form, documentId }); setFormDirty(true); }} endpoint="/documents" responseKey="documents" labelKey="originalFilename" locale={locale} />
            <RemoteSelect label={it ? "Ciclo riproduttivo" : "Reproduction cycle"} value={form.reproductionCycleId} onChange={(reproductionCycleId) => { setForm({ ...form, reproductionCycleId, clutchId: "", offspringBatchId: "" }); setFormDirty(true); }} endpoint="/reproduction-cycles" responseKey="cycles" locale={locale} filters={{ status: "all" }} />
            {form.reproductionCycleId && <RemoteSelect label={it ? "Covata" : "Clutch"} value={form.clutchId} onChange={(clutchId) => { setForm({ ...form, clutchId, offspringBatchId: "" }); setFormDirty(true); }} endpoint={"/reproduction-cycles/" + encodeURIComponent(form.reproductionCycleId) + "/clutches"} responseKey="clutches" locale={locale} detailEndpoint={(id) => "/clutches/" + encodeURIComponent(id)} detailKey="clutch" />}
            {form.reproductionCycleId && <RemoteSelect label={it ? "Gruppo di piccoli" : "Offspring batch"} value={form.offspringBatchId} onChange={(offspringBatchId) => { setForm({ ...form, offspringBatchId }); setFormDirty(true); }} endpoint="/offspring-batches" responseKey="offspringBatches" locale={locale} filters={{ cycleId: form.reproductionCycleId }} />}
          </div>
        </FormSection>
        <p className="finance-form-footnote">{it
          ? "Gli importi sono salvati come centesimi interi. Questo registro è gestionale e non sostituisce la contabilità fiscale."
          : "Amounts are stored as integer cents. This management ledger is not a substitute for tax accounting."}</p>
        <div className="modal-actions finance-entry-actions">
          <Button variant="secondary" type="button" onClick={async () => { if (!formDirty || await requestConfirmation({
              title: it ? "Scarta registrazione" : "Discard entry",
              description: it ? "Le modifiche non salvate alla registrazione andranno perse." : "Unsaved changes to this entry will be lost.",
              confirmLabel: it ? "Scarta modifiche" : "Discard changes",
              cancelLabel: it ? "Continua a modificare" : "Keep editing"
            })) { setEntryModal(false); setFormDirty(false); } }}>{t("cancel")}</Button>
          <Button type="submit" disabled={busy}>{busy ? t("loading") : t("save")}</Button>
        </div>
      </form>
    </Modal>}

    {recurrenceModal && <Modal
      title={editingRecurrence ? (it ? "Modifica ricorrenza" : "Edit recurring rule") : (it ? "Nuova ricorrenza" : "New recurring rule")}
      onClose={() => setRecurrenceModal(false)}
      wide
      className="finance-recurrence-modal"
    >
      <form className="form-stack finance-recurrence-form" onSubmit={(event) => void saveRecurrence(event)}>
        {recurrenceError && <Alert tone="danger">{recurrenceError}</Alert>}
        <FormSection title={it ? "Importo e periodicità" : "Amount and schedule"}>
          <div className="finance-entry-primary-grid">
            {!editingRecurrence && <Field label={t("type")}><Select value={recurrenceForm.entryType} onChange={(event) => setRecurrenceForm({ ...recurrenceForm, entryType: event.target.value as "income" | "expense" })}><option value="income">{it ? "Entrata" : "Income"}</option><option value="expense">{it ? "Uscita" : "Expense"}</option></Select></Field>}
            <Field label={t("amount")}><Input required inputMode="decimal" value={recurrenceForm.amount} onChange={(event) => setRecurrenceForm({ ...recurrenceForm, amount: event.target.value })} /></Field>
            {!editingRecurrence && <Field label={t("currency")}><Select value={recurrenceForm.currency} onChange={(event) => setRecurrenceForm({ ...recurrenceForm, currency: event.target.value as FinanceCurrency })}>{currencies.map((code) => <option key={code} value={code}>{code}</option>)}</Select></Field>}
            <Field label={it ? "Frequenza" : "Frequency"}><Select value={recurrenceForm.frequency} onChange={(event) => setRecurrenceForm({ ...recurrenceForm, frequency: event.target.value as "monthly" | "yearly" })}><option value="monthly">{it ? "Mensile" : "Monthly"}</option><option value="yearly">{it ? "Annuale" : "Yearly"}</option></Select></Field>
            <Field label={it ? "Prossima occorrenza" : "Next occurrence"}><Input required type="date" value={recurrenceForm.nextOccurrenceOn} onChange={(event) => setRecurrenceForm({ ...recurrenceForm, nextOccurrenceOn: event.target.value })} /></Field>
            <Field label={it ? "Fine (facoltativa)" : "End date (optional)"}><Input type="date" min={recurrenceForm.nextOccurrenceOn} value={recurrenceForm.endOn} onChange={(event) => setRecurrenceForm({ ...recurrenceForm, endOn: event.target.value })} /></Field>
          </div>
        </FormSection>
        <FormSection title={it ? "Classificazione e collegamenti" : "Classification and links"}>
          <Field label={t("category")}><Input required maxLength={80} value={recurrenceForm.category} onChange={(event) => setRecurrenceForm({ ...recurrenceForm, category: event.target.value })} /></Field>
          <Field label={t("descriptionFinance")}><Input required maxLength={240} value={recurrenceForm.description} onChange={(event) => setRecurrenceForm({ ...recurrenceForm, description: event.target.value })} /></Field>
          {!editingRecurrence && <div className="finance-entry-links-grid">
            <RemoteSelect label={t("animalDetail")} value={recurrenceForm.animalId} onChange={(animalId) => setRecurrenceForm({ ...recurrenceForm, animalId })} endpoint="/animals" responseKey="animals" filters={{ status: "all", sort: "name" }} detailEndpoint={(id) => "/animals/" + encodeURIComponent(id)} detailKey="animal" locale={locale} />
            <RemoteSelect label={t("documentsTab")} value={recurrenceForm.documentId} onChange={(documentId) => setRecurrenceForm({ ...recurrenceForm, documentId })} endpoint="/documents" responseKey="documents" labelKey="originalFilename" locale={locale} />
          </div>}
        </FormSection>
        <p className="finance-form-footnote">{it
          ? "La regola non crea subito una transazione. Solo «Registra scadenze» contabilizza le occorrenze già dovute."
          : "The rule does not create a transaction immediately. Only “Post due entries” records occurrences that are already due."}</p>
        <div className="modal-actions finance-entry-actions">
          <Button variant="secondary" type="button" onClick={() => setRecurrenceModal(false)}>{t("cancel")}</Button>
          <Button type="submit" disabled={recurrenceBusy}>{recurrenceBusy ? t("loading") : (editingRecurrence ? (it ? "Salva modifiche" : "Save changes") : (it ? "Crea regola" : "Create rule"))}</Button>
        </div>
      </form>
    </Modal>}

    {toast}
  </div>;
}

function FinanceMetric({ label, value, locale, currency, tone, loading = false }: {
  label: string;
  value: string;
  locale: Locale;
  currency: string;
  tone: "income" | "expense" | "balance";
  loading?: boolean;
}) {
  const signTone = tone === "income" ? "is-income" : tone === "expense" ? "is-expense" : "is-balance";
  return <article className={"finance-kpi-card " + signTone}>
    <span className="finance-kpi-icon"><Icon name={tone === "income" ? "arrow-down-left" : tone === "expense" ? "arrow-up-right" : "wallet"} size={18} /></span>
    <div><small>{label}</small><strong>{loading ? "—" : formatMoneyCents(value, locale, currency)}</strong></div>
    <Badge tone={tone === "income" ? "success" : tone === "expense" ? "warning" : "neutral"}>{currency}</Badge>
  </article>;
}
