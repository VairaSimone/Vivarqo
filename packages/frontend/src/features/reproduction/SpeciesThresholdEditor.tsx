import { useState, type FormEvent } from "react";
import type { Locale } from "../../lib/domain";
import { translate } from "../../lib/i18n";
import { Alert, Button, Field, Input, Modal } from "../../components/ui";

export interface SpeciesThresholdValues {
  femaleMinAgeMonths: string;
  maleMinAgeMonths: string;
  femaleMinWeightG: string;
  maleMinWeightG: string;
}

interface Props {
  locale: Locale;
  initialValues: SpeciesThresholdValues;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (values: SpeciesThresholdValues) => void;
}

export function SpeciesThresholdEditor({ locale, initialValues, busy, error, onClose, onSubmit }: Props) {
  const t = (key: string) => translate(locale, key);
  const [values, setValues] = useState(initialValues);
  const invalidAge = [values.femaleMinAgeMonths, values.maleMinAgeMonths].some((value) =>
    value.trim() !== "" && (!Number.isInteger(Number(value)) || Number(value) < 0 || Number(value) > 1200)
  );
  const invalidWeight = [values.femaleMinWeightG, values.maleMinWeightG].some((value) =>
    value.trim() !== "" && (!Number.isFinite(Number(value)) || Number(value) <= 0 || Number(value) > 10000000)
  );
  const valid = !invalidAge && !invalidWeight;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (valid) onSubmit(values);
  }

  return <Modal className="cycle-threshold-editor" title={locale === "it" ? "Soglie di riproduzione della specie" : "Species breeding thresholds"} onClose={onClose} wide>
    <form className="form-stack" onSubmit={submit}>
      <p className="muted-note">{locale === "it"
        ? "Le soglie sono riferimenti gestionali per la specie del ciclo. Lascia vuoto un campo per non applicare quella soglia: non vengono inventati valori predefiniti."
        : "These are management references for the cycle species. Leave a field blank to disable that threshold; no defaults are fabricated."}</p>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="form-grid">
        <Field label={locale === "it" ? "Età minima femmina (mesi)" : "Minimum female age (months)"} hint={locale === "it" ? "Numero intero tra 0 e 1.200 mesi." : "Whole number from 0 to 1,200 months."} error={invalidAge ? (locale === "it" ? "Inserisci un'età intera tra 0 e 1.200 mesi." : "Enter a whole age between 0 and 1,200 months.") : undefined}>
          <Input type="number" min="0" max="1200" step="1" value={values.femaleMinAgeMonths} aria-invalid={invalidAge} onChange={(event) => setValues((current) => ({ ...current, femaleMinAgeMonths: event.target.value }))} />
        </Field>
        <Field label={locale === "it" ? "Età minima maschio (mesi)" : "Minimum male age (months)"} error={invalidAge ? (locale === "it" ? "Controlla il valore: deve essere un intero tra 0 e 1.200." : "Check the value: it must be a whole number from 0 to 1,200.") : undefined}>
          <Input type="number" min="0" max="1200" step="1" value={values.maleMinAgeMonths} aria-invalid={invalidAge} onChange={(event) => setValues((current) => ({ ...current, maleMinAgeMonths: event.target.value }))} />
        </Field>
        <Field label={locale === "it" ? "Peso minimo femmina (g)" : "Minimum female weight (g)"} hint={locale === "it" ? "Valore maggiore di zero, espresso in grammi." : "Positive value, expressed in grams."} error={invalidWeight ? (locale === "it" ? "Inserisci un peso maggiore di 0 e non superiore a 10.000.000 g." : "Enter a weight above 0 and no greater than 10,000,000 g.") : undefined}>
          <Input type="number" min="0.1" max="10000000" step="0.1" value={values.femaleMinWeightG} aria-invalid={invalidWeight} onChange={(event) => setValues((current) => ({ ...current, femaleMinWeightG: event.target.value }))} />
        </Field>
        <Field label={locale === "it" ? "Peso minimo maschio (g)" : "Minimum male weight (g)"} error={invalidWeight ? (locale === "it" ? "Controlla il peso: deve essere maggiore di 0 g." : "Check the weight: it must be greater than 0 g.") : undefined}>
          <Input type="number" min="0.1" max="10000000" step="0.1" value={values.maleMinWeightG} aria-invalid={invalidWeight} onChange={(event) => setValues((current) => ({ ...current, maleMinWeightG: event.target.value }))} />
        </Field>
      </div>
      <div className="modal-actions">
        <Button type="button" variant="secondary" onClick={onClose}>{t("cancel")}</Button>
        <Button type="submit" disabled={busy || !valid}>{busy ? t("loading") : t("save")}</Button>
      </div>
    </form>
  </Modal>;
}
