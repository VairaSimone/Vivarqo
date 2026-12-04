import { useEffect, useState, type FormEvent } from "react";
import type { Locale } from "../../lib/domain";
import type { ClutchDto, OffspringBatchDto, ReproductiveEventDto } from "@vivarqo/contracts/reproduction";
import { formatDate } from "../../lib/domain";
import { translate } from "../../lib/i18n";
import { Alert, Badge, Button, EmptyState, Field, FormSection, FormStepper, Icon, Input, Modal, Panel, PanelHeader, Select, Textarea } from "../../components/ui";

interface OffspringForm {
  clutchId: string;
  bornOn: string;
  count: string;
  notes: string;
}
interface Props {
  locale: Locale;
  batches: OffspringBatchDto[];
  clutches: ClutchDto[];
  events: ReproductiveEventDto[];
  editorOpen: boolean;
  isEditing: boolean;
  form: OffspringForm;
  error: string;
  busy: boolean;
  onAdd: () => void;
  onConvert: (batch: OffspringBatchDto) => void;
  onEdit: (batch?: OffspringBatchDto) => void;
  onDelete: (batch: OffspringBatchDto) => void;
  onChange: (form: OffspringForm) => void;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  navigate: (path: string) => void;
}

export function OffspringManagement({ locale, batches, clutches, events, editorOpen, isEditing, form, error, busy, onAdd, onConvert, onEdit, onDelete, onChange, onClose, onSubmit, navigate }: Props) {
  const t = (key: string) => translate(locale, key);
  const [step, setStep] = useState(0);
  useEffect(() => { if (editorOpen) setStep(0); }, [editorOpen]);
  const count = Number(form.count);
  const validCount = form.count.trim() !== "" && Number.isInteger(count) && count >= 1 && count <= 10000;

  function continueStep() {
    if (step === 0 && (!form.bornOn || !validCount)) return;
    setStep((current) => Math.min(2, current + 1));
  }

  return <>
    <Panel>
      <PanelHeader title={locale === "it" ? "Gruppi di nati" : "Offspring groups"} action={<Button size="sm" onClick={onAdd}><Icon name="plus" />{locale === "it" ? "Aggiungi gruppo" : "Add group"}</Button>} />
      {batches.length ? <div className="offspring-batch-list">{batches.map((batch) => {
        const declared = Number(batch.count ?? 0);
        const profilesCountKnown = batch._count?.originAnimals != null;
        const registered = Number(batch._count?.originAnimals ?? 0);
        const hasProfiles = registered > 0;
        const linkedClutch = clutches.find((clutch) => clutch.id === batch.clutchId);
        const sourceEvent = events.find((event) => event.id === linkedClutch?.sourceEventId);
        const canConvert = profilesCountKnown && !hasProfiles && declared > 0 && declared <= 500;
        return <article className="offspring-batch-card" key={batch.id}>
          <header className="offspring-batch-heading">
            <div>
              <span className="offspring-batch-eyebrow">{locale === "it" ? "Gruppo di nati" : "Offspring group"}</span>
              <strong className="offspring-batch-count">{declared} {locale === "it" ? (declared === 1 ? "esemplare" : "esemplari") : "offspring"}</strong>
              <span className="offspring-batch-date">{formatDate(batch.bornOn, locale)}</span>
            </div>
            <Badge tone={hasProfiles ? "success" : "neutral"}>{hasProfiles
              ? (locale === "it" ? `Schede create: ${registered}/${declared}` : `Profiles created: ${registered}/${declared}`)
              : (locale === "it" ? "Da convertire" : "Ready to convert")}</Badge>
          </header>
          <div className="offspring-batch-links">
            <div><span>{locale === "it" ? "Covata" : "Clutch"}</span>{batch.clutchId
              ? <button type="button" onClick={() => navigate(`/clutches/${batch.clutchId}`)}>{batch.clutch?.laidOn ? formatDate(batch.clutch.laidOn, locale) : (locale === "it" ? "Apri covata" : "Open clutch")}</button>
              : <strong>{locale === "it" ? "Non collegata" : "Not linked"}</strong>}</div>
            {sourceEvent && <div><span>{locale === "it" ? "Evento di origine" : "Source event"}</span><strong>{t("event_" + sourceEvent.eventType)} · {formatDate(sourceEvent.occurredAt, locale)}</strong></div>}
          </div>
          {batch.notes && <p className="offspring-batch-notes">{batch.notes}</p>}
          {declared > 500 && !hasProfiles && <p className="offspring-batch-limit">{locale === "it" ? "Il gruppo supera il limite di 500 schede previsto dalla conversione singola." : "This group exceeds the 500-profile limit for a single conversion."}</p>}
          <footer className="offspring-batch-actions">
            <Button size="sm" onClick={() => onConvert(batch)} disabled={!canConvert}>
              <Icon name="plus" />{locale === "it" ? "Crea schede animali" : "Create animal profiles"}
            </Button>
            <details className="offspring-overflow">
              <summary aria-label={locale === "it" ? "Altre azioni" : "More actions"}><Icon name="more" /></summary>
              <div className="offspring-overflow-menu">
                {batch.clutchId && <button type="button" onClick={() => navigate(`/clutches/${batch.clutchId}`)}>{locale === "it" ? "Apri covata" : "Open clutch"}</button>}
                <button type="button" onClick={() => onEdit(batch)}>{t("edit")}</button>
                {!hasProfiles && <button type="button" className="danger" onClick={() => onDelete(batch)}>{t("delete")}</button>}
              </div>
            </details>
          </footer>
        </article>;
      })}</div> : <EmptyState title={locale === "it" ? "Nessun gruppo di nati" : "No offspring groups"} description={locale === "it" ? "Registra una nascita per tenere insieme numero di piccoli, data e covata." : "Record a birth to keep the offspring count, date and clutch together."} action={<Button size="sm" onClick={onAdd}><Icon name="plus" size={14} />{locale === "it" ? "Aggiungi gruppo di nati" : "Add offspring group"}</Button>} />}
    </Panel>
    {editorOpen && <Modal className="offspring-group-editor" title={isEditing ? (locale === "it" ? "Modifica gruppo di nati" : "Edit offspring group") : (locale === "it" ? "Aggiungi gruppo di nati" : "Add offspring group")} onClose={onClose} wide>
      <form className="form-stack guided-form" onSubmit={(event) => {
        if (step < 2) { event.preventDefault(); continueStep(); return; }
        onSubmit(event);
      }}>
        <FormStepper steps={locale === "it" ? ["Nascita", "Collegamenti", "Riepilogo"] : ["Birth", "Links", "Review"]} activeStep={step} />
        {error && <Alert tone="danger">{error}</Alert>}
        {step === 0 && <FormSection title={locale === "it" ? "Registra il gruppo di nuovi nati" : "Record the offspring group"} description={locale === "it" ? "Indica quando sono nati e quanti esemplari compongono il gruppo." : "Enter when they were born and how many offspring are in this group."}>
          <div className="form-grid">
            <Field label={t("bornOn")}><Input required type="date" value={form.bornOn} onChange={(e) => onChange({ ...form, bornOn: e.target.value })} /></Field>
            <Field label={locale === "it" ? "Numero esemplari" : "Number of offspring"} hint={locale === "it" ? "Il numero dichiarato verrà usato per preparare le schede individuali." : "This count will be used when preparing individual profiles."}>
              <Input required type="number" min="1" max="10000" step="1" value={form.count} aria-invalid={!validCount} onChange={(e) => onChange({ ...form, count: e.target.value })} />
            </Field>
          </div>
        </FormSection>}
        {step === 1 && <FormSection title={locale === "it" ? "Collega la covata" : "Link the clutch"} description={locale === "it" ? "La covata è facoltativa, ma mantiene collegata la storia riproduttiva." : "The clutch link is optional, but keeps the breeding history connected."}>
          <Field label={t("clutches")}>
            <Select value={form.clutchId} onChange={(e) => onChange({ ...form, clutchId: e.target.value })}>
              <option value="">{locale === "it" ? "Nessuna covata collegata" : "No clutch linked"}</option>
              {clutches.map((clutch) => <option key={clutch.id} value={clutch.id}>{formatDate(clutch.laidOn, locale)} · {clutch.eggCount} {t("eggs")}</option>)}
            </Select>
          </Field>
          <details className="form-optional-details" open={Boolean(form.notes.trim())}>
            <summary>{locale === "it" ? "Aggiungi note" : "Add notes"}</summary>
            <Field label={t("notes")}><Textarea rows={3} maxLength={20000} value={form.notes} onChange={(e) => onChange({ ...form, notes: e.target.value })} /></Field>
          </details>
        </FormSection>}
        {step === 2 && <FormSection title={locale === "it" ? "Riepilogo dei nuovi nati" : "Offspring summary"} description={locale === "it" ? "Controlla le informazioni prima di salvare il gruppo." : "Review the details before saving this group."}>
          <div className="form-review-list">
            <div><span>{t("bornOn")}</span><strong>{form.bornOn ? formatDate(form.bornOn, locale) : "—"}</strong></div>
            <div><span>{locale === "it" ? "Numero esemplari" : "Number of offspring"}</span><strong>{form.count || "—"}</strong></div>
            <div><span>{t("clutches")}</span><strong>{clutches.find((clutch) => clutch.id === form.clutchId) ? formatDate(clutches.find((clutch) => clutch.id === form.clutchId)!.laidOn, locale) : (locale === "it" ? "Non collegata" : "Not linked")}</strong></div>
            {form.notes.trim() && <div><span>{t("notes")}</span><strong>{form.notes.trim()}</strong></div>}
          </div>
        </FormSection>}
        <div className="modal-actions wizard-actions">
          <Button type="button" variant="secondary" onClick={() => step === 0 ? onClose() : setStep((current) => Math.max(0, current - 1))}>{step === 0 ? t("cancel") : (locale === "it" ? "Indietro" : "Back")}</Button>
          {step < 2
            ? <Button key="offspring-continue" type="button" onClick={continueStep} disabled={step === 0 && (!form.bornOn || !validCount)}>{locale === "it" ? "Continua" : "Continue"} <Icon name="arrow" size={15} /></Button>
            : <Button key="offspring-submit" type="submit" disabled={busy}>{busy ? t("loading") : (isEditing ? t("save") : (locale === "it" ? "Registra gruppo" : "Save group"))}</Button>}
        </div>
      </form>
    </Modal>}
  </>;
}
