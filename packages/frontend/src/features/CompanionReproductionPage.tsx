import { useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import { formatDate, todayDate } from "../lib/domain";
import type { Locale } from "../lib/domain";
import { useResource } from "../hooks/useResource";
import {
  Alert, Badge, Button, EmptyState, ErrorState, Field, FormSection, Icon,
  Input, LoadingState, Modal, PageHeader, Panel, PanelHeader, Select, Textarea, useToast
} from "../components/ui";
import { requestConfirmation } from "../components/GlobalDialogHost";
import { CompanionLittersPanel } from "./CompanionLittersPanel";

type AnimalOption = { id: string; name: string; species: string; sex: string };
type ReproductionStatus = "mated" | "pregnant" | "delivered" | "unsuccessful" | "cancelled";
type ReproductionRecord = {
  id: string;
  femaleAnimalId: string;
  maleAnimalId: string;
  matedAt: string;
  pregnancyConfirmedAt: string | null;
  expectedDueAt: string | null;
  deliveredAt: string | null;
  status: ReproductionStatus;
  totalBorn: number | null;
  liveBorn: number | null;
  stillborn: number | null;
  notes: string | null;
  female: AnimalOption;
  male: AnimalOption;
};
type ReproductionForm = {
  femaleAnimalId: string;
  maleAnimalId: string;
  matedAt: string;
  pregnancyConfirmedAt: string;
  expectedDueAt: string;
  deliveredAt: string;
  status: ReproductionStatus;
  totalBorn: string;
  liveBorn: string;
  stillborn: string;
  notes: string;
};

const emptyForm = (): ReproductionForm => ({
  femaleAnimalId: "",
  maleAnimalId: "",
  matedAt: todayDate(),
  pregnancyConfirmedAt: "",
  expectedDueAt: "",
  deliveredAt: "",
  status: "mated",
  totalBorn: "",
  liveBorn: "",
  stillborn: "",
  notes: "",
});

const dateOnly = (value: string | null | undefined) => value?.slice(0, 10) ?? "";
const sameSpecies = (first: string, second: string) =>
  first.trim().toLocaleLowerCase("it-IT") === second.trim().toLocaleLowerCase("it-IT");

function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function readCount(value: string): number | null {
  return value.trim() === "" ? null : Number(value);
}

function validateForm(form: ReproductionForm, it: boolean): string {
  const messages: string[] = [];
  const countLabels = it
    ? { total: "Il numero totale dei cuccioli", live: "Il numero dei nati vivi", stillborn: "Il numero dei nati morti" }
    : { total: "The total offspring count", live: "The live-born count", stillborn: "The stillborn count" };

  if (!form.femaleAnimalId || !form.maleAnimalId) {
    messages.push(it ? "Seleziona entrambi i genitori." : "Select both parents.");
  } else if (form.femaleAnimalId === form.maleAnimalId) {
    messages.push(it ? "La femmina e il maschio devono essere animali diversi." : "The female and male must be different animals.");
  }
  if (!isValidDateOnly(form.matedAt)) {
    messages.push(it ? "Inserisci una data di accoppiamento valida." : "Enter a valid mating date.");
  }

  const pregnancyDate = form.pregnancyConfirmedAt;
  const dueDate = form.expectedDueAt;
  const deliveryDate = form.deliveredAt;
  if (form.status === "pregnant" && !pregnancyDate) {
    messages.push(it ? "Per confermare la gravidanza devi inserire la data di conferma." : "Enter the confirmation date before setting the status to pregnant.");
  }
  if (form.status === "delivered" && !deliveryDate) {
    messages.push(it ? "Per completare il registro devi inserire la data del parto." : "Enter the delivery date before completing the record.");
  }
  if (pregnancyDate && !isValidDateOnly(pregnancyDate)) {
    messages.push(it ? "La data di conferma della gravidanza non è valida." : "The pregnancy confirmation date is invalid.");
  } else if (pregnancyDate && form.matedAt && pregnancyDate < form.matedAt) {
    messages.push(it ? "La conferma della gravidanza non può precedere l'accoppiamento." : "Pregnancy confirmation cannot precede mating.");
  }
  if (dueDate && !isValidDateOnly(dueDate)) {
    messages.push(it ? "La data presunta del parto non è valida." : "The expected due date is invalid.");
  } else if (dueDate && (pregnancyDate || form.matedAt) && dueDate < (pregnancyDate || form.matedAt)) {
    messages.push(it ? "La data presunta del parto non può precedere l'accoppiamento o la conferma della gravidanza." : "The expected due date cannot precede mating or pregnancy confirmation.");
  }
  if (deliveryDate && !isValidDateOnly(deliveryDate)) {
    messages.push(it ? "La data del parto non è valida." : "The delivery date is invalid.");
  } else if (deliveryDate && form.matedAt && deliveryDate < form.matedAt) {
    messages.push(it ? "La data del parto non può precedere l'accoppiamento." : "The delivery date cannot precede mating.");
  }

  const total = readCount(form.totalBorn);
  const live = readCount(form.liveBorn);
  const stillborn = readCount(form.stillborn);
  const counts = [
    { value: total, label: countLabels.total },
    { value: live, label: countLabels.live },
    { value: stillborn, label: countLabels.stillborn },
  ];
  for (const count of counts) {
    if (count.value !== null && (!Number.isInteger(count.value) || count.value < 0 || count.value > 100)) {
      messages.push(it
        ? count.label + " deve essere un numero intero compreso tra 0 e 100."
        : count.label + " must be a whole number between 0 and 100.");
    }
  }
  if ((live !== null || stillborn !== null) && total === null) {
    messages.push(it
      ? "Inserisci il totale dei cuccioli quando specifichi nati vivi o nati morti."
      : "Enter the total offspring count when recording live-born or stillborn counts.");
  } else if (total !== null && (live ?? 0) + (stillborn ?? 0) > total) {
    messages.push(it
      ? "Nati vivi e nati morti non possono superare il numero totale dei cuccioli."
      : "Live-born and stillborn counts cannot exceed the total offspring count.");
  }

  return messages[0] ?? "";
}

function statusLabel(status: ReproductionStatus, it: boolean): string {
  return ({
    mated: it ? "Accoppiamento" : "Mated",
    pregnant: it ? "Gravidanza confermata" : "Pregnant",
    delivered: it ? "Parto completato" : "Delivered",
    unsuccessful: it ? "Esito negativo" : "Unsuccessful",
    cancelled: it ? "Annullato" : "Cancelled",
  })[status];
}

function dueDaysFromToday(value: string): number {
  const due = new Date(dateOnly(value) + "T00:00:00.000Z").getTime();
  const today = new Date(todayDate() + "T00:00:00.000Z").getTime();
  return Math.round((due - today) / 86_400_000);
}

function dueDescription(days: number, it: boolean): string {
  if (days < 0) return it ? "Scaduta da " + Math.abs(days) + (Math.abs(days) === 1 ? " giorno" : " giorni") : "Overdue by " + Math.abs(days) + (Math.abs(days) === 1 ? " day" : " days");
  if (days === 0) return it ? "Prevista oggi" : "Due today";
  if (days === 1) return it ? "Prevista domani" : "Due tomorrow";
  if (days <= 14) return it ? "Tra " + days + " giorni" : "In " + days + " days";
  return it ? "In programma" : "Scheduled";
}

export function CompanionReproductionPage({ locale }: { locale: Locale }) {
  const it = locale === "it";
  const [form, setForm] = useState<ReproductionForm>(emptyForm);
  const [editing, setEditing] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { toast, show } = useToast();

  const records = useResource<{ records: ReproductionRecord[] }>("/companion-reproductions");
  const females = useResource<{ animals: AnimalOption[] }>("/animals?category=dogs_cats&sex=female&status=active&page=1&pageSize=100");
  const males = useResource<{ animals: AnimalOption[] }>("/animals?category=dogs_cats&sex=male&status=active&page=1&pageSize=100");
  const selectedFemale = females.data?.animals.find((animal) => animal.id === form.femaleAnimalId);
  const selectedMale = males.data?.animals.find((animal) => animal.id === form.maleAnimalId);
  const editingRecord = records.data?.records.find((record) => record.id === editing);
  const femaleOptions = (females.data?.animals ?? []).filter((animal) =>
    !selectedMale || sameSpecies(animal.species, selectedMale.species));
  const maleOptions = (males.data?.animals ?? []).filter((animal) =>
    !selectedFemale || sameSpecies(animal.species, selectedFemale.species));
  const dueRecords = (records.data?.records ?? [])
    .filter((record) => record.status === "pregnant" && Boolean(record.expectedDueAt))
    .sort((first, second) => dateOnly(first.expectedDueAt).localeCompare(dateOnly(second.expectedDueAt)));

  function startCreate() {
    setEditing(null);
    setForm(emptyForm());
    setError("");
    setEditorOpen(true);
  }

  function editRecord(record: ReproductionRecord) {
    setEditing(record.id);
    setForm({
      femaleAnimalId: record.femaleAnimalId,
      maleAnimalId: record.maleAnimalId,
      matedAt: dateOnly(record.matedAt),
      pregnancyConfirmedAt: dateOnly(record.pregnancyConfirmedAt),
      expectedDueAt: dateOnly(record.expectedDueAt),
      deliveredAt: dateOnly(record.deliveredAt),
      status: record.status,
      totalBorn: record.totalBorn == null ? "" : String(record.totalBorn),
      liveBorn: record.liveBorn == null ? "" : String(record.liveBorn),
      stillborn: record.stillborn == null ? "" : String(record.stillborn),
      notes: record.notes ?? "",
    });
    setError("");
    setEditorOpen(true);
  }

  function closeEditor() {
    setEditorOpen(false);
    setEditing(null);
    setForm(emptyForm());
    setError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validationError = validateForm(form, it);
    if (validationError) {
      setError(validationError);
      return;
    }

    setSaving(true);
    setError("");
    const payload = {
      ...(editing ? {} : { femaleAnimalId: form.femaleAnimalId, maleAnimalId: form.maleAnimalId }),
      matedAt: form.matedAt,
      pregnancyConfirmedAt: form.pregnancyConfirmedAt || null,
      expectedDueAt: form.expectedDueAt || null,
      deliveredAt: form.deliveredAt || null,
      status: form.status,
      totalBorn: form.totalBorn === "" ? null : Number(form.totalBorn),
      liveBorn: form.liveBorn === "" ? null : Number(form.liveBorn),
      stillborn: form.stillborn === "" ? null : Number(form.stillborn),
      notes: form.notes.trim() || null,
    };

    try {
      if (editing) await api.patch("/companion-reproductions/" + encodeURIComponent(editing), payload);
      else await api.post("/companion-reproductions", payload);
      await records.reload();
      closeEditor();
      show(it ? "Registro riproduttivo salvato." : "Reproduction record saved.");
    } catch (reason) {
      setError(reason instanceof ApiError
        ? reason.message
        : (it ? "Salvataggio non riuscito." : "Could not save reproduction record."));
    } finally {
      setSaving(false);
    }
  }

  async function removeRecord(record: ReproductionRecord) {
    const confirmed = await requestConfirmation({
      title: it ? "Elimina registro riproduttivo" : "Delete reproduction record",
      description: it
        ? <>Vuoi eliminare il registro riproduttivo di <strong>{record.female.name} × {record.male.name}</strong>?</>
        : <>Delete the reproduction record for <strong>{record.female.name} × {record.male.name}</strong>?</>,
      confirmLabel: it ? "Elimina registro" : "Delete record",
      cancelLabel: it ? "Annulla" : "Cancel"
    });
    if (!confirmed) return;

    try {
      await api.delete("/companion-reproductions/" + encodeURIComponent(record.id));
      await records.reload();
      if (editing === record.id) closeEditor();
      show(it ? "Registro eliminato." : "Record deleted.");
    } catch (reason) {
      show(
        reason instanceof ApiError ? reason.message : (it ? "Eliminazione non riuscita." : "Could not delete record."),
        "error"
      );
    }
  }

  const formTitle = editing
    ? (it ? "Modifica riproduzione" : "Edit reproduction")
    : (it ? "Nuovo accoppiamento" : "New mating");

  return <div className="page-stack companion-reproduction-page">
    <PageHeader
      eyebrow={it ? "CANI E GATTI" : "DOGS & CATS"}
      title={it ? "Riproduzione" : "Reproduction"}
      description={it
        ? "Segui accoppiamenti, gravidanze e cucciolate senza perdere lo storico dei genitori."
        : "Track matings, pregnancies and litters while keeping each parent's history connected."}
      action={<Button onClick={startCreate}><Icon name="plus" size={16} />{it ? "Nuovo accoppiamento" : "New mating"}</Button>}
    />

    <Panel className="companion-reproduction-due-panel">
      <PanelHeader
        title={it ? "Prossime scadenze" : "Upcoming due dates"}
        description={it
          ? "Riepilogo delle date presunte inserite nei registri con gravidanza confermata. Non vengono stimate automaticamente."
          : "A summary of expected dates entered in confirmed-pregnancy records. Dates are never estimated automatically."}
      />
      {records.loading && !records.data ? <LoadingState /> : records.error ? <ErrorState message={records.error.message} retry={records.reload} /> :
        dueRecords.length ? <div className="companion-reproduction-due-grid">
          {dueRecords.map((record) => {
            const days = dueDaysFromToday(record.expectedDueAt!);
            return <article className={"companion-reproduction-due-card" + (days < 0 ? " is-overdue" : "")} key={record.id}>
              <div className="companion-reproduction-due-copy">
                <span>{it ? "Parto previsto" : "Expected delivery"}</span>
                <strong>{formatDate(dateOnly(record.expectedDueAt), locale)}</strong>
                <small>{record.female.name} × {record.male.name}</small>
              </div>
              <Badge tone={days < 0 ? "warning" : days <= 14 ? "info" : "neutral"}>{dueDescription(days, it)}</Badge>
            </article>;
          })}
        </div> : <EmptyState
          title={it ? "Nessuna scadenza da mostrare" : "No due dates to show"}
          description={it
            ? "Le date appariranno qui quando registrerai una gravidanza confermata con una data presunta del parto."
            : "Dates will appear here when a confirmed pregnancy has an expected delivery date."}
        />}
    </Panel>

    <Panel className="companion-reproduction-history-panel">
      <PanelHeader
        title={it ? "Storico delle riproduzioni" : "Reproduction history"}
        description={it ? "Ogni scheda conserva genitori, passaggi, date ed esito del parto." : "Each record keeps the parents, milestones, dates and litter outcome together."}
      />
      {records.loading && !records.data ? <LoadingState /> : records.error ? <ErrorState message={records.error.message} retry={records.reload} /> :
        records.data?.records.length ? <div className="companion-reproduction-record-grid">
          {records.data.records.map((record) => {
            const terminal = record.status === "unsuccessful" || record.status === "cancelled";
            const progress = record.status === "delivered" ? 2 : record.status === "pregnant" ? 1 : 0;
            const tone = record.status === "delivered" ? "success"
              : record.status === "pregnant" ? "info"
                : record.status === "unsuccessful" ? "warning" : "neutral";
            const hasCounts = record.status === "delivered" || record.totalBorn != null || record.liveBorn != null || record.stillborn != null;
            return <article className="companion-reproduction-record-card" key={record.id}>
              <header className="companion-reproduction-record-heading">
                <div className="companion-reproduction-record-title">
                  <strong>{record.female.name} <span aria-hidden="true">×</span> {record.male.name}</strong>
                  <small>{record.female.species}</small>
                </div>
                <div className="companion-reproduction-record-controls">
                  <Badge tone={tone}>{statusLabel(record.status, it)}</Badge>
                  <details className="animal-card-menu companion-reproduction-menu">
                    <summary aria-label={it ? "Azioni per " + record.female.name + " e " + record.male.name : "Actions for " + record.female.name + " and " + record.male.name}>
                      <Icon name="more-horizontal" size={19} />
                    </summary>
                    <div className="animal-card-menu-items">
                      <button type="button" onClick={(event) => {
                        event.currentTarget.closest("details")?.removeAttribute("open");
                        editRecord(record);
                      }}><Icon name="edit" size={15} />{it ? "Modifica" : "Edit"}</button>
                      <button type="button" className="is-danger" onClick={(event) => {
                        event.currentTarget.closest("details")?.removeAttribute("open");
                        void removeRecord(record);
                      }}><Icon name="trash" size={15} />{it ? "Elimina" : "Delete"}</button>
                    </div>
                  </details>
                </div>
              </header>

              <div className="companion-reproduction-record-body">
                <div className="companion-reproduction-record-main">
                  <ol className="companion-reproduction-timeline" aria-label={it ? "Avanzamento della riproduzione" : "Reproduction progress"}>
                    {(it ? ["Accoppiamento", "Gravidanza", "Parto"] : ["Mating", "Pregnancy", "Delivery"]).map((label, index) => {
                      const className = terminal
                        ? (index === 0 ? "is-complete" : "")
                        : index < progress ? "is-complete" : index === progress ? "is-current" : "";
                      return <li className={className} key={label}>
                        <span className="companion-reproduction-timeline-dot" aria-hidden="true">{className === "is-complete" ? <Icon name="check" size={11} /> : null}</span>
                        <span>{label}</span>
                      </li>;
                    })}
                  </ol>
                  {terminal && <div className="companion-reproduction-terminal">
                    <Icon name="alert" size={14} />
                    {statusLabel(record.status, it)}
                  </div>}
                  {hasCounts && <div className="companion-reproduction-counts" aria-label={it ? "Esito numerico del parto" : "Litter counts"}>
                    <div><span>{it ? "Totale" : "Total"}</span><strong>{record.totalBorn ?? "—"}</strong></div>
                    <div><span>{it ? "Nati vivi" : "Live-born"}</span><strong>{record.liveBorn ?? "—"}</strong></div>
                    <div><span>{it ? "Nati morti" : "Stillborn"}</span><strong>{record.stillborn ?? "—"}</strong></div>
                  </div>}
                </div>

                <dl className="companion-reproduction-dates">
                  <div><dt>{it ? "Data accoppiamento" : "Mating date"}</dt><dd>{formatDate(dateOnly(record.matedAt), locale)}</dd></div>
                  {record.pregnancyConfirmedAt && <div><dt>{it ? "Gravidanza confermata" : "Pregnancy confirmed"}</dt><dd>{formatDate(dateOnly(record.pregnancyConfirmedAt), locale)}</dd></div>}
                  {record.expectedDueAt && <div><dt>{it ? "Parto previsto" : "Expected delivery"}</dt><dd>{formatDate(dateOnly(record.expectedDueAt), locale)}</dd></div>}
                  {record.deliveredAt && <div><dt>{it ? "Data parto" : "Delivery date"}</dt><dd>{formatDate(dateOnly(record.deliveredAt), locale)}</dd></div>}
                </dl>
              </div>
              {record.notes && <p className="companion-reproduction-notes">{record.notes}</p>}
            </article>;
          })}
        </div> : <EmptyState
          title={it ? "Nessuna riproduzione registrata" : "No reproduction records"}
          description={it
            ? "Crea il primo accoppiamento per seguire le tappe della gravidanza e l'esito della cucciolata."
            : "Create the first mating record to follow pregnancy milestones and the litter outcome."}
          action={<Button size="sm" onClick={startCreate}><Icon name="plus" size={14} />{it ? "Registra un accoppiamento" : "Record a mating"}</Button>}
        />}
    </Panel>

    <CompanionLittersPanel locale={locale} />

    {editorOpen && <Modal
      className="companion-reproduction-modal"
      title={formTitle}
      onClose={closeEditor}
      wide
    >
      <form className="form-stack companion-reproduction-form" onSubmit={(event) => void save(event)}>
        {error && <Alert tone="danger">{error}</Alert>}
        {(females.error || males.error) && <Alert tone="danger">{it ? "Impossibile caricare l'elenco dei genitori." : "Could not load the parent list."}</Alert>}
        {(females.loading || males.loading) && !females.data && !males.data
          ? <LoadingState />
          : <>
            <FormSection
              title={it ? "1. Genitori e accoppiamento" : "1. Parents and mating"}
              description={it
                ? "Scegli due animali attivi della stessa specie e registra la data dell'accoppiamento."
                : "Choose two active animals of the same species and record the mating date."}
            >
              <div className="form-grid">
                <Field label={it ? "Femmina / madre" : "Female / mother"}>
                  <Select required disabled={Boolean(editing)} value={form.femaleAnimalId} onChange={(event) => {
                    const nextFemale = females.data?.animals.find((animal) => animal.id === event.target.value);
                    setForm((current) => ({
                      ...current,
                      femaleAnimalId: event.target.value,
                      maleAnimalId: current.maleAnimalId && nextFemale &&
                        !sameSpecies(males.data?.animals.find((animal) => animal.id === current.maleAnimalId)?.species ?? "", nextFemale.species)
                        ? "" : current.maleAnimalId,
                    }));
                  }}>
                    <option value="">{it ? "Seleziona femmina" : "Select female"}</option>
                    {editingRecord && !femaleOptions.some((animal) => animal.id === editingRecord.femaleAnimalId) &&
                      <option value={editingRecord.femaleAnimalId}>{editingRecord.female.name} · {editingRecord.female.species}</option>}
                    {femaleOptions.map((animal) => <option key={animal.id} value={animal.id}>{animal.name} · {animal.species}</option>)}
                  </Select>
                </Field>
                <Field label={it ? "Maschio / padre" : "Male / father"}>
                  <Select required disabled={Boolean(editing)} value={form.maleAnimalId} onChange={(event) => {
                    const nextMale = males.data?.animals.find((animal) => animal.id === event.target.value);
                    setForm((current) => ({
                      ...current,
                      maleAnimalId: event.target.value,
                      femaleAnimalId: current.femaleAnimalId && nextMale &&
                        !sameSpecies(females.data?.animals.find((animal) => animal.id === current.femaleAnimalId)?.species ?? "", nextMale.species)
                        ? "" : current.femaleAnimalId,
                    }));
                  }}>
                    <option value="">{it ? "Seleziona maschio" : "Select male"}</option>
                    {editingRecord && !maleOptions.some((animal) => animal.id === editingRecord.maleAnimalId) &&
                      <option value={editingRecord.maleAnimalId}>{editingRecord.male.name} · {editingRecord.male.species}</option>}
                    {maleOptions.map((animal) => <option key={animal.id} value={animal.id}>{animal.name} · {animal.species}</option>)}
                  </Select>
                </Field>
                <Field label={it ? "Data accoppiamento" : "Mating date"}>
                  <Input type="date" required value={form.matedAt} onChange={(event) => setForm((current) => ({ ...current, matedAt: event.target.value }))} />
                </Field>
                <Field label={it ? "Stato" : "Status"}>
                  <Select value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value as ReproductionStatus }))}>
                    <option value="mated">{it ? "Accoppiamento" : "Mated"}</option>
                    <option value="pregnant">{it ? "Gravidanza confermata" : "Pregnant"}</option>
                    <option value="delivered">{it ? "Parto completato" : "Delivered"}</option>
                    <option value="unsuccessful">{it ? "Esito negativo" : "Unsuccessful"}</option>
                    <option value="cancelled">{it ? "Annullato" : "Cancelled"}</option>
                  </Select>
                </Field>
              </div>
            </FormSection>

            {(form.status === "pregnant" || form.status === "delivered") && <FormSection
              title={it ? "2. Gravidanza e date" : "2. Pregnancy and dates"}
              description={it
                ? "Registra le date confermate o comunicate. La data presunta non viene calcolata automaticamente."
                : "Record confirmed or communicated dates. The expected date is not calculated automatically."}
            >
              <div className="form-grid">
                <Field label={it ? "Data conferma gravidanza" : "Pregnancy confirmation date"} required={form.status === "pregnant"}>
                  <Input
                    type="date"
                    required={form.status === "pregnant"}
                    value={form.pregnancyConfirmedAt}
                    onChange={(event) => setForm((current) => ({ ...current, pregnancyConfirmedAt: event.target.value }))}
                  />
                </Field>
                <Field label={it ? "Data presunta del parto" : "Expected delivery date"} hint={it ? "Inserisci la data indicata dal veterinario o dal professionista che segue la gravidanza." : "Enter the date provided by the veterinarian or professional following the pregnancy."}>
                  <Input type="date" value={form.expectedDueAt} onChange={(event) => setForm((current) => ({ ...current, expectedDueAt: event.target.value }))} />
                </Field>
              </div>
            </FormSection>}

            {form.status === "delivered" && <FormSection
              title={it ? "3. Esito del parto" : "3. Delivery outcome"}
              description={it
                ? "Inserisci la data del parto e, quando disponibili, i conteggi della cucciolata."
                : "Enter the delivery date and, when available, the litter counts."}
            >
              <div className="form-grid">
                <Field label={it ? "Data del parto" : "Delivery date"} required>
                  <Input type="date" required value={form.deliveredAt} onChange={(event) => setForm((current) => ({ ...current, deliveredAt: event.target.value }))} />
                </Field>
                <Field label={it ? "Cuccioli totali" : "Total offspring"} hint={it ? "Da 0 a 100. Obbligatorio se inserisci nati vivi o nati morti." : "From 0 to 100. Required when live-born or stillborn counts are entered."}>
                  <Input type="number" min="0" max="100" step="1" inputMode="numeric" value={form.totalBorn} onChange={(event) => setForm((current) => ({ ...current, totalBorn: event.target.value }))} />
                </Field>
                <Field label={it ? "Nati vivi" : "Live-born"}>
                  <Input type="number" min="0" max="100" step="1" inputMode="numeric" value={form.liveBorn} onChange={(event) => setForm((current) => ({ ...current, liveBorn: event.target.value }))} />
                </Field>
                <Field label={it ? "Nati morti" : "Stillborn"}>
                  <Input type="number" min="0" max="100" step="1" inputMode="numeric" value={form.stillborn} onChange={(event) => setForm((current) => ({ ...current, stillborn: event.target.value }))} />
                </Field>
              </div>
            </FormSection>}

            <details className="form-optional-details companion-reproduction-notes-disclosure" open={Boolean(form.notes.trim())}>
              <summary>{it ? "Note aggiuntive" : "Additional notes"}</summary>
              <Field label={it ? "Note" : "Notes"}>
                <Textarea rows={3} maxLength={10000} value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} />
              </Field>
            </details>
            <p className="companion-reproduction-form-note">
              <Icon name="info" size={15} />
              {it
                ? "Cambiare stato non cancella le date o i conteggi già inseriti: restano salvati nel registro anche quando la relativa sezione non è visibile."
                : "Changing the status does not clear dates or counts already entered: they remain saved in the record even when their section is hidden."}
            </p>
            {(!editing && ((females.data?.animals.length ?? 0) === 0 || (males.data?.animals.length ?? 0) === 0)) &&
              <Alert tone="warning">{it
                ? "Per registrare un accoppiamento servono una femmina e un maschio attivi della stessa specie."
                : "A mating requires an active female and male of the same species."}</Alert>}
            <div className="modal-actions">
              <Button type="button" variant="secondary" onClick={closeEditor}>{it ? "Annulla" : "Cancel"}</Button>
              <Button type="submit" disabled={saving || (!editing && (!form.femaleAnimalId || !form.maleAnimalId))}>
                {saving ? (it ? "Salvataggio…" : "Saving…") : (it ? "Salva registro" : "Save record")}
              </Button>
            </div>
          </>}
      </form>
    </Modal>}
    {toast}
  </div>;
}
