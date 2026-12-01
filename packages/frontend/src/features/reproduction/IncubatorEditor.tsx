import { useState, type FormEvent } from "react";
import type { IncubatorDto } from "@vivarqo/contracts/reproduction";
import type { Locale } from "../../lib/domain";
import { translate } from "../../lib/i18n";
import { Alert, Button, Field, Input, Modal, Textarea } from "../../components/ui";

export interface IncubatorFormValues {
  name: string;
  identifier: string;
  capacity: string;
  maintenanceIntervalDays: string;
  notes: string;
}

interface Props {
  locale: Locale;
  incubator: IncubatorDto | null;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (values: IncubatorFormValues) => void;
}

export function IncubatorEditor({ locale, incubator, busy, error, onClose, onSubmit }: Props) {
  const t = (key: string) => translate(locale, key);
  const [values, setValues] = useState<IncubatorFormValues>({
    name: incubator?.name ?? "",
    identifier: incubator?.identifier ?? "",
    capacity: incubator?.capacity == null ? "" : String(incubator.capacity),
    maintenanceIntervalDays: incubator?.maintenanceIntervalDays == null ? "" : String(incubator.maintenanceIntervalDays),
    notes: incubator?.notes ?? "",
  });
  const capacityInvalid = values.capacity.trim() !== "" && (!Number.isInteger(Number(values.capacity)) || Number(values.capacity) < 1 || Number(values.capacity) > 100000);
  const intervalInvalid = values.maintenanceIntervalDays.trim() !== "" && (!Number.isInteger(Number(values.maintenanceIntervalDays)) || Number(values.maintenanceIntervalDays) < 1 || Number(values.maintenanceIntervalDays) > 3650);
  const nameInvalid = !values.name.trim() || values.name.trim().length > 120;
  const valid = !capacityInvalid && !intervalInvalid && !nameInvalid && values.identifier.trim().length <= 80 && values.notes.length <= 10000;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (valid) onSubmit(values);
  }

  return <Modal className="cycle-incubator-editor" title={incubator ? (locale === "it" ? "Modifica incubatrice" : "Edit incubator") : (locale === "it" ? "Aggiungi incubatrice" : "Add incubator")} onClose={onClose} wide>
    <form className="form-stack" onSubmit={submit}>
      {error && <Alert tone="danger">{error}</Alert>}
      <Field label={t("name")} required error={nameInvalid ? (locale === "it" ? "Il nome è obbligatorio (massimo 120 caratteri)." : "A name is required (maximum 120 characters).") : undefined}>
        <Input required maxLength={120} value={values.name} onChange={(event) => setValues((current) => ({ ...current, name: event.target.value }))} />
      </Field>
      <div className="form-grid">
        <Field label={locale === "it" ? "Codice / identificativo" : "Code / identifier"} hint={locale === "it" ? "Facoltativo, massimo 80 caratteri." : "Optional, up to 80 characters."}>
          <Input maxLength={80} value={values.identifier} onChange={(event) => setValues((current) => ({ ...current, identifier: event.target.value }))} />
        </Field>
        <Field label={locale === "it" ? "Capacità (uova)" : "Capacity (eggs)"} hint={locale === "it" ? "Lascia vuoto se non specificata." : "Leave blank when unspecified."} error={capacityInvalid ? (locale === "it" ? "Inserisci un intero tra 1 e 100.000." : "Enter a whole number between 1 and 100,000.") : undefined}>
          <Input type="number" min="1" max="100000" step="1" value={values.capacity} aria-invalid={capacityInvalid} onChange={(event) => setValues((current) => ({ ...current, capacity: event.target.value }))} />
        </Field>
        <Field label={locale === "it" ? "Intervallo manutenzione (giorni)" : "Maintenance interval (days)"} hint={locale === "it" ? "Vuoto = non programmato; massimo 3.650 giorni." : "Blank = not scheduled; maximum 3,650 days."} error={intervalInvalid ? (locale === "it" ? "Inserisci un intero tra 1 e 3.650 giorni." : "Enter a whole number between 1 and 3,650 days.") : undefined}>
          <Input type="number" min="1" max="3650" step="1" value={values.maintenanceIntervalDays} aria-invalid={intervalInvalid} onChange={(event) => setValues((current) => ({ ...current, maintenanceIntervalDays: event.target.value }))} />
        </Field>
      </div>
      <Field label={t("notes")} hint={locale === "it" ? "Facoltative, massimo 10.000 caratteri." : "Optional, up to 10,000 characters."}>
        <Textarea rows={3} maxLength={10000} value={values.notes} onChange={(event) => setValues((current) => ({ ...current, notes: event.target.value }))} />
      </Field>
      <div className="modal-actions">
        <Button type="button" variant="secondary" onClick={onClose}>{t("cancel")}</Button>
        <Button type="submit" disabled={busy || !valid}>{busy ? t("loading") : t("save")}</Button>
      </div>
    </form>
  </Modal>;
}
