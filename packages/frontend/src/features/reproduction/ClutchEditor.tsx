import { useState, type FormEvent } from "react";
import type { Locale } from "../../lib/domain";
import { translate } from "../../lib/i18n";
import type { IncubatorDto, ReproductiveEventDto } from "@vivarqo/contracts/reproduction";
import { Alert, Button, Field, FormSection, FormStepper, Icon, Input, Modal, Select, Textarea } from "../../components/ui";

export interface ClutchForm {
  laidOn: string;
  sourceEventId: string;
  eggCount: string;
  status: string;
  incubatorLabel: string;
  incubatorId: string;
  incubationStartedAt: string;
  targetTemperatureMinC: string;
  targetTemperatureMaxC: string;
  targetHumidityMinPct: string;
  targetHumidityMaxPct: string;
  checkIntervalHours: string;
  notes: string;
}

interface Props {
  locale: Locale;
  isEditing: boolean;
  form: ClutchForm;
  onChange: (form: ClutchForm) => void;
  error: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  incubators: IncubatorDto[];
  events: ReproductiveEventDto[];
  onAddIncubator: () => void;
}

export function ClutchEditor({ locale, isEditing, form, onChange, error, busy, onClose, onSubmit, incubators, events, onAddIncubator }: Props) {
  const t = (key: string) => translate(locale, key);
  const [step, setStep] = useState(0);
  const [showTargets, setShowTargets] = useState(Boolean(
    form.targetTemperatureMinC || form.targetTemperatureMaxC || form.targetHumidityMinPct
    || form.targetHumidityMaxPct || form.checkIntervalHours
  ));
  const temperatureRangeError = form.targetTemperatureMinC !== "" && form.targetTemperatureMaxC !== ""
    && Number(form.targetTemperatureMinC) > Number(form.targetTemperatureMaxC);
  const humidityRangeError = form.targetHumidityMinPct !== "" && form.targetHumidityMaxPct !== ""
    && Number(form.targetHumidityMinPct) > Number(form.targetHumidityMaxPct);
  const temperatureValueError = [form.targetTemperatureMinC, form.targetTemperatureMaxC]
    .some((value) => value !== "" && (!Number.isFinite(Number(value)) || Number(value) < -20 || Number(value) > 60));
  const humidityValueError = [form.targetHumidityMinPct, form.targetHumidityMaxPct]
    .some((value) => value !== "" && (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 100));
  const checkIntervalError = form.checkIntervalHours !== "" && (!Number.isInteger(Number(form.checkIntervalHours)) || Number(form.checkIntervalHours) < 1 || Number(form.checkIntervalHours) > 720);

  function continueStep() {
    if (step === 0) {
      const count = Number(form.eggCount);
      if (!form.laidOn || !form.eggCount.trim() || !Number.isInteger(count) || count < 0 || count > 10000 || !form.status.trim()) return;
    }
    if (step === 1 && (temperatureRangeError || humidityRangeError || temperatureValueError || humidityValueError || checkIntervalError)) return;
    setStep((current) => Math.min(2, current + 1));
  }

  return <Modal className="reproduction-cycle-editor" title={isEditing ? t("edit") : t("addClutch")} onClose={onClose} wide>
    <form className="form-stack guided-form" onSubmit={(event) => {
        if (step < 2) { event.preventDefault(); continueStep(); return; }
        onSubmit(event);
      }}>
      <FormStepper steps={locale === "it" ? ["Deposizione", "Incubazione", "Riepilogo"] : ["Clutch", "Incubation", "Review"]} activeStep={step} />
      {error && <Alert tone="danger">{error}</Alert>}
      {step === 0 && <FormSection title={locale === "it" ? "Registra la deposizione" : "Record the clutch"} description={locale === "it" ? "Inserisci i dati osservati. Puoi aggiungere incubatrice e parametri nel passaggio successivo." : "Enter the observed details. You can add incubator and target parameters in the next step."}>
        <div className="form-grid">
          <Field label={t("laidOn")} hint={locale === "it" ? "Data in cui è stata deposta la covata." : "Date the clutch was laid."}>
            <Input required type="date" value={form.laidOn} onChange={(e) => onChange({ ...form, laidOn: e.target.value })} />
          </Field>
          <Field label={locale === "it" ? "Evento di deposizione collegato" : "Linked laying event"} hint={locale === "it" ? "Collega la covata all'evento che l'ha generata; il collegamento è facoltativo." : "Link this clutch to the event that produced it; this is optional."}>
            <Select value={form.sourceEventId} onChange={(event) => onChange({ ...form, sourceEventId: event.target.value })}>
              <option value="">{locale === "it" ? "Nessun evento collegato" : "No event linked"}</option>
              {events.map((item) => <option key={item.id} value={item.id}>{t(`event_${item.eventType}`)} · {new Date(item.occurredAt).toLocaleString(locale === "it" ? "it-IT" : "en-GB")}</option>)}
            </Select>
          </Field>
          <Field label={t("eggCount")} hint={locale === "it" ? "Numero di uova dichiarate per questa covata." : "Number of eggs declared for this clutch."}>
            <Input required type="number" min="0" max="10000" step="1" value={form.eggCount} aria-invalid={!Number.isInteger(Number(form.eggCount)) || Number(form.eggCount) < 0 || Number(form.eggCount) > 10000} onChange={(e) => onChange({ ...form, eggCount: e.target.value })} />
          </Field>
        </div>
        <Field label={t("status")} hint={locale === "it" ? "Stato della covata. Puoi aggiornarlo durante l'incubazione." : "Clutch status. You can update it during incubation."}>
          <Input required maxLength={20} value={form.status} onChange={(e) => onChange({ ...form, status: e.target.value })} />
        </Field>
      </FormSection>}
      {step === 1 && <FormSection title={locale === "it" ? "Configura l'incubazione" : "Configure incubation"} description={locale === "it" ? "Queste informazioni sono facoltative: puoi registrare la covata anche senza un'incubatrice dedicata." : "These details are optional: you can record a clutch without a dedicated incubator."}>
        <div className="incubator-select-row">
          <Field label={locale === "it" ? "Incubatrice registrata" : "Managed incubator"} hint={locale === "it" ? "Seleziona un'incubatrice già censita." : "Select an incubator already in your workspace."}>
            <Select value={form.incubatorId} onChange={(e) => onChange({ ...form, incubatorId: e.target.value })}>
              <option value="">{locale === "it" ? "Nessuna selezionata" : "None selected"}</option>
              {incubators.map((incubator) => <option key={incubator.id} value={incubator.id}>{incubator.name}{incubator.identifier ? ` · ${incubator.identifier}` : ""}</option>)}
            </Select>
          </Field>
          <Button type="button" size="sm" variant="secondary" onClick={onAddIncubator}>{locale === "it" ? "Aggiungi incubatrice" : "Add incubator"}</Button>
        </div>
        <div className="form-grid">
          <Field label={locale === "it" ? "Etichetta / posizione" : "Label / location"}><Input maxLength={120} value={form.incubatorLabel} onChange={(e) => onChange({ ...form, incubatorLabel: e.target.value })} /></Field>
          <Field label={locale === "it" ? "Inizio incubazione" : "Incubation start"}><Input type="datetime-local" value={form.incubationStartedAt} onChange={(e) => onChange({ ...form, incubationStartedAt: e.target.value })} /></Field>
        </div>
        <button className="form-advanced-toggle" type="button" aria-expanded={showTargets} onClick={() => setShowTargets((current) => !current)}>
          <span>{locale === "it" ? "Parametri obiettivo e promemoria" : "Target ranges and reminders"}</span><span>{showTargets ? "−" : "+"}</span>
        </button>
        {showTargets && <div className="form-subsection">
          <p className="muted-note">{locale === "it" ? "Imposta questi valori solo se hai un intervallo di riferimento documentato per la specie." : "Set these values only when you have a documented reference range for the species."}</p>
          <div className="form-grid">
            <Field label={locale === "it" ? "Temperatura minima (°C)" : "Minimum temperature (°C)"}><Input type="number" min="-20" max="60" step="0.1" value={form.targetTemperatureMinC} aria-invalid={temperatureValueError || temperatureRangeError} onChange={(e) => onChange({ ...form, targetTemperatureMinC: e.target.value })} /></Field>
            <Field label={locale === "it" ? "Temperatura massima (°C)" : "Maximum temperature (°C)"} error={temperatureRangeError || temperatureValueError ? (locale === "it" ? "Controlla l'intervallo: da -20 a 60 °C e massimo non inferiore al minimo." : "Check the range: -20 to 60 °C and maximum must not be below minimum.") : undefined}><Input type="number" min="-20" max="60" step="0.1" value={form.targetTemperatureMaxC} aria-invalid={temperatureValueError || temperatureRangeError} onChange={(e) => onChange({ ...form, targetTemperatureMaxC: e.target.value })} /></Field>
            <Field label={locale === "it" ? "Umidità minima (%)" : "Minimum humidity (%)"}><Input type="number" min="0" max="100" step="0.1" value={form.targetHumidityMinPct} aria-invalid={humidityValueError || humidityRangeError} onChange={(e) => onChange({ ...form, targetHumidityMinPct: e.target.value })} /></Field>
            <Field label={locale === "it" ? "Umidità massima (%)" : "Maximum humidity (%)"} error={humidityRangeError || humidityValueError ? (locale === "it" ? "Controlla l'intervallo: da 0 a 100% e massimo non inferiore al minimo." : "Check the range: 0 to 100% and maximum must not be below minimum.") : undefined}><Input type="number" min="0" max="100" step="0.1" value={form.targetHumidityMaxPct} aria-invalid={humidityValueError || humidityRangeError} onChange={(e) => onChange({ ...form, targetHumidityMaxPct: e.target.value })} /></Field>
            <Field label={locale === "it" ? "Promemoria controllo (ore)" : "Check reminder (hours)"} hint={locale === "it" ? "Da 1 a 720 ore." : "Between 1 and 720 hours."} error={checkIntervalError ? (locale === "it" ? "Inserisci un numero intero tra 1 e 720." : "Enter a whole number between 1 and 720.") : undefined}><Input type="number" min="1" max="720" step="1" value={form.checkIntervalHours} aria-invalid={checkIntervalError} onChange={(e) => onChange({ ...form, checkIntervalHours: e.target.value })} /></Field>
          </div>
        </div>}
        <Field label={t("notes")} hint={locale === "it" ? "Osservazioni sulla covata o sull'allestimento." : "Notes about the clutch or incubation setup."}><Textarea rows={2} maxLength={20000} value={form.notes} onChange={(e) => onChange({ ...form, notes: e.target.value })} /></Field>
      </FormSection>}
      {step === 2 && <FormSection title={locale === "it" ? "Verifica i dati della covata" : "Review clutch details"} description={locale === "it" ? "Controlla deposizione e configurazione prima di salvare." : "Review the clutch and incubation setup before saving."}>
        <div className="form-review-list">
          <div><span>{t("laidOn")}</span><strong>{form.laidOn || "—"}</strong></div>
          <div><span>{locale === "it" ? "Evento collegato" : "Linked event"}</span><strong>{events.find((item) => item.id === form.sourceEventId) ? t(`event_${events.find((item) => item.id === form.sourceEventId)!.eventType}`) : (locale === "it" ? "Non collegato" : "Not linked")}</strong></div>
          <div><span>{t("eggCount")}</span><strong>{form.eggCount || "—"}</strong></div>
          <div><span>{t("status")}</span><strong>{form.status || "—"}</strong></div>
          <div><span>{locale === "it" ? "Incubatrice" : "Incubator"}</span><strong>{incubators.find((item) => item.id === form.incubatorId)?.name || form.incubatorLabel || (locale === "it" ? "Non impostata" : "Not set")}</strong></div>
          <div><span>{locale === "it" ? "Inizio incubazione" : "Incubation start"}</span><strong>{form.incubationStartedAt || "—"}</strong></div>
          {(form.targetTemperatureMinC || form.targetTemperatureMaxC) && <div><span>{locale === "it" ? "Temperatura obiettivo" : "Target temperature"}</span><strong>{form.targetTemperatureMinC || "—"} – {form.targetTemperatureMaxC || "—"} °C</strong></div>}
          {(form.targetHumidityMinPct || form.targetHumidityMaxPct) && <div><span>{locale === "it" ? "Umidità obiettivo" : "Target humidity"}</span><strong>{form.targetHumidityMinPct || "—"} – {form.targetHumidityMaxPct || "—"}%</strong></div>}
          {form.checkIntervalHours && <div><span>{locale === "it" ? "Promemoria" : "Reminder"}</span><strong>{form.checkIntervalHours} h</strong></div>}
          {form.notes.trim() && <div><span>{t("notes")}</span><strong>{form.notes.trim()}</strong></div>}
        </div>
        <p className="muted-note">{locale === "it" ? "Gli intervalli sono riferimenti configurabili: imposta valori adeguati alla specie e alle indicazioni veterinarie/allevatoriali." : "Target ranges are configurable references: use species-specific husbandry guidance."}</p>
      </FormSection>}
      <div className="modal-actions wizard-actions">
        <Button type="button" variant="secondary" onClick={() => step === 0 ? onClose() : setStep((current) => Math.max(0, current - 1))}>{step === 0 ? t("cancel") : (locale === "it" ? "Indietro" : "Back")}</Button>
        {step < 2
          ? <Button key="clutch-continue" type="button" onClick={continueStep} disabled={step === 0 && (!form.laidOn || !form.eggCount.trim() || !Number.isInteger(Number(form.eggCount)) || Number(form.eggCount) < 0 || Number(form.eggCount) > 10000 || !form.status.trim()) || step === 1 && (temperatureRangeError || humidityRangeError || temperatureValueError || humidityValueError || checkIntervalError)}>{locale === "it" ? "Continua" : "Continue"} <Icon name="arrow" size={15} /></Button>
          : <Button key="clutch-submit" type="submit" disabled={busy}>{busy ? t("loading") : (isEditing ? t("save") : (locale === "it" ? "Registra covata" : "Record clutch"))}</Button>}
      </div>
    </form>
  </Modal>;
}
