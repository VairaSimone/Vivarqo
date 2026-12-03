import { useState, type FormEvent } from "react";
import type { Locale } from "../../lib/domain";
import { translate } from "../../lib/i18n";
import { RemoteSelect } from "../../components/RemoteSelect";
import { Alert, Button, Field, FormSection, FormStepper, Icon, Input, Modal, Select, Textarea } from "../../components/ui";
import { eventTypes } from "./types";
import { temperatureUnitLabel } from "../../lib/domain";

export interface ReproductiveEventForm {
  eventType: string;
  occurredAt: string;
  animalId: string;
  details: string;
  temperatureC: string;
  humidityPct: string;
}

interface Props {
  locale: Locale;
  isEditing: boolean;
  form: ReproductiveEventForm;
  onChange: (form: ReproductiveEventForm) => void;
  error: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function ReproductiveEventEditor({ locale, isEditing, form, onChange, error, busy, onClose, onSubmit }: Props) {
  const t = (key: string) => translate(locale, key);
  const [step, setStep] = useState(0);
  const [stepError, setStepError] = useState("");
  const eventLabels: Record<string, string> = {
    pairing: locale === "it" ? "Accoppiamento" : "Pairing",
    pairing_failed: locale === "it" ? "Accoppiamento non riuscito" : "Unsuccessful pairing",
    no_deposition: locale === "it" ? "Nessuna deposizione" : "No egg laying",
    infertile_clutch: locale === "it" ? "Covata non fertile" : "Infertile clutch",
    embryonic_loss: locale === "it" ? "Perdita embrionale" : "Embryonic loss",
    stillbirth: locale === "it" ? "Nascita senza piccoli vivi" : "Stillbirth",
    post_hatch_loss: locale === "it" ? "Perdita dopo la schiusa" : "Post-hatch loss"
  };
  const eventLabel = eventLabels[form.eventType] ?? t(`event_${form.eventType}`);
  const showEnvironment = ["observation", "incubation_start", "gravid"].includes(form.eventType)
    || Boolean(form.temperatureC || form.humidityPct);

  function continueStep() {
    if (step === 0 && !form.occurredAt) {
      setStepError(locale === "it" ? "Indica quando è avvenuto l'evento." : "Choose when the event occurred.");
      return;
    }
    setStepError("");
    setStep((current) => Math.min(2, current + 1));
  }

  return <Modal className="reproduction-cycle-editor" title={isEditing ? t("edit") : t("addEvent")} onClose={onClose} wide>
    <form className="form-stack guided-form" onSubmit={(event) => {
        if (step < 2) { event.preventDefault(); continueStep(); return; }
        onSubmit(event);
      }}>
      <FormStepper steps={locale === "it" ? ["Evento", "Dettagli", "Riepilogo"] : ["Event", "Details", "Review"]} activeStep={step} />
      {error && <Alert tone="danger">{error}</Alert>}
      {stepError && <p className="field-error" role="alert">{stepError}</p>}
      {step === 0 && <FormSection title={locale === "it" ? "Che cosa è successo?" : "What happened?"} description={locale === "it" ? "Scegli il tipo di evento e registra la data. Potrai aggiungere contesto nel passaggio successivo." : "Choose the event type and date. You can add context in the next step."}>
        <Field label={t("eventType")} hint={locale === "it" ? "La categoria aiuta a mantenere ordinato lo storico riproduttivo." : "The category keeps the breeding history organized."}>
          <Select value={form.eventType} onChange={(e) => { onChange({ ...form, eventType: e.target.value }); setStepError(""); }}>
            {eventTypes.map((value) => <option key={value} value={value}>{eventLabels[value] ?? t(`event_${value}`)}</option>)}
          </Select>
        </Field>
        <Field label={t("occurredAt")} error={!form.occurredAt ? (locale === "it" ? "La data è obbligatoria." : "A date is required.") : undefined}>
          <Input required type="datetime-local" value={form.occurredAt} aria-invalid={!form.occurredAt} onChange={(e) => { onChange({ ...form, occurredAt: e.target.value }); setStepError(""); }} />
        </Field>
      </FormSection>}
      {step === 1 && <FormSection title={locale === "it" ? "Collega e aggiungi contesto" : "Link and add context"} description={locale === "it" ? "Collega un animale se l'evento riguarda un singolo esemplare. Le misurazioni ambientali sono facoltative." : "Link an animal if the event concerns one individual. Environmental readings are optional."}>
        <RemoteSelect label={t("animalDetail")} value={form.animalId} onChange={(animalId) => onChange({ ...form, animalId })} endpoint="/animals" responseKey="animals" filters={{ status: "active", sort: "name" }} detailEndpoint={(animalId) => `/animals/${encodeURIComponent(animalId)}`} detailKey="animal" locale={locale} />
        {showEnvironment && <div className="form-subsection">
          <div className="form-subsection-heading">
            <strong>{locale === "it" ? "Misurazioni ambientali" : "Environmental readings"}</strong>
            <p>{locale === "it" ? "Compila soltanto i valori effettivamente rilevati." : "Enter only readings that were actually taken."}</p>
          </div>
          <div className="form-grid">
            <Field label={t("temperature").replace(/°C|°F/, temperatureUnitLabel())} hint={locale === "it" ? "Temperatura rilevata, in base all'unità preferita." : "Observed temperature, using your preferred unit."}>
              <Input type="number" min="-100" max="100" step="0.1" value={form.temperatureC} onChange={(e) => onChange({ ...form, temperatureC: e.target.value })} />
            </Field>
            <Field label={t("humidity")} hint={locale === "it" ? "Valore compreso tra 0 e 100%." : "Value between 0 and 100%."}>
              <Input type="number" min="0" max="100" step="0.1" value={form.humidityPct} onChange={(e) => onChange({ ...form, humidityPct: e.target.value })} />
            </Field>
          </div>
        </div>}
        <Field label={t("notes")} hint={locale === "it" ? "Aggiungi osservazioni utili, senza ripetere dati già registrati." : "Add useful observations without repeating information already recorded."}>
          <Textarea rows={3} maxLength={20000} value={form.details} onChange={(e) => onChange({ ...form, details: e.target.value })} />
        </Field>
      </FormSection>}
      {step === 2 && <FormSection title={locale === "it" ? "Riepilogo dell'evento" : "Event summary"} description={locale === "it" ? "Controlla i dati prima di aggiungere l'evento allo storico del ciclo." : "Review the details before adding this event to the cycle history."}>
        <div className="form-review-list">
          <div><span>{t("eventType")}</span><strong>{eventLabel}</strong></div>
          <div><span>{t("occurredAt")}</span><strong>{form.occurredAt ? new Date(form.occurredAt).toLocaleString(locale === "it" ? "it-IT" : "en-GB") : "—"}</strong></div>
          <div><span>{t("animalDetail")}</span><strong>{form.animalId ? (locale === "it" ? "Animale collegato" : "Animal linked") : (locale === "it" ? "Nessun animale specifico" : "No specific animal")}</strong></div>
          {showEnvironment && form.temperatureC && <div><span>{t("temperature").replace(/°C|°F/, temperatureUnitLabel())}</span><strong>{form.temperatureC}</strong></div>}
          {showEnvironment && form.humidityPct && <div><span>{t("humidity")}</span><strong>{form.humidityPct}%</strong></div>}
          {form.details.trim() && <div><span>{t("notes")}</span><strong>{form.details.trim()}</strong></div>}
        </div>
      </FormSection>}
      <div className="modal-actions wizard-actions">
        <Button type="button" variant="secondary" onClick={() => step === 0 ? onClose() : setStep((current) => Math.max(0, current - 1))}>{step === 0 ? t("cancel") : (locale === "it" ? "Indietro" : "Back")}</Button>
        {step < 2
          ? <Button key="continue" type="button" onClick={continueStep}>{locale === "it" ? "Continua" : "Continue"} <Icon name="arrow" size={15} /></Button>
          : <Button key="submit" type="submit" disabled={busy}>{busy ? t("loading") : (isEditing ? t("save") : (locale === "it" ? "Registra evento" : "Record event"))}</Button>}
      </div>
    </form>
  </Modal>;
}
