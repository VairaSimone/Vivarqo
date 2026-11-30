import { useEffect, useState, type FormEvent } from "react";
import type { Locale } from "../../lib/domain";
import type { ClutchDto, OffspringBatchDto } from "@vivarqo/contracts/reproduction";
import { formatDate } from "../../lib/domain";
import { translate } from "../../lib/i18n";
import { Alert, Badge, Button, EmptyState, Field, FormSection, FormStepper, Icon, IconButton, Input, Modal, Panel, PanelHeader, Select, Textarea } from "../../components/ui";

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
}

export function OffspringManagement({ locale, batches, clutches, editorOpen, isEditing, form, error, busy, onAdd, onConvert, onEdit, onDelete, onChange, onClose, onSubmit }: Props) {
  const t = (key: string) => translate(locale, key);
  const [step, setStep] = useState(0);
  useEffect(() => { if (editorOpen) setStep(0); }, [editorOpen]);
  const count = Number(form.count);
  const validCount = form.count.trim() !== "" && Number.isInteger(count) && count >= 0 && count <= 10000;

  function continueStep() {
    if (step === 0 && (!form.bornOn || !validCount)) return;
    setStep((current) => Math.min(2, current + 1));
  }

  return <>
    <Panel>
      <PanelHeader title={t("offspring")} action={<Button size="sm" onClick={onAdd}><Icon name="plus" />{t("addOffspring")}</Button>} />
      {batches.length ? <div className="record-list">{batches.map((batch) => <div className="record-row" key={batch.id}>
        <div><strong>{batch.count} {t("offspring")}</strong><small>{formatDate(batch.bornOn, locale)}</small><small>{locale === "it" ? "Schede animali registrate" : "Animal profiles registered"}: {batch._count?.originAnimals ?? 0} / {batch.count}</small><p>{batch.notes}</p></div>
        <div className="row-actions"><IconButton label={t("convertToAnimals")} onClick={() => onConvert(batch)}><Icon name="plus" /></IconButton><IconButton label={t("edit")} onClick={() => onEdit(batch)}><Icon name="edit" /></IconButton><IconButton label={t("delete")} onClick={() => onDelete(batch)}><Icon name="trash" /></IconButton></div>
      </div>)}</div> : <EmptyState title={t("noRecords")} />}
    </Panel>
    {editorOpen && <Modal title={isEditing ? t("edit") : t("addOffspring")} onClose={onClose} wide>
      <form className="form-stack guided-form" onSubmit={(event) => {
        if (step < 2) { event.preventDefault(); continueStep(); return; }
        onSubmit(event);
      }}>
        <FormStepper steps={locale === "it" ? ["Nascita", "Collegamenti", "Riepilogo"] : ["Birth", "Links", "Review"]} activeStep={step} />
        {error && <Alert tone="danger">{error}</Alert>}
        {step === 0 && <FormSection title={locale === "it" ? "Registra il gruppo di nuovi nati" : "Record the offspring batch"} description={locale === "it" ? "Indica la data di nascita e quanti piccoli sono nati." : "Enter the birth date and how many offspring were born."}>
          <div className="form-grid">
            <Field label={t("bornOn")}><Input required type="date" value={form.bornOn} onChange={(e) => onChange({ ...form, bornOn: e.target.value })} /></Field>
            <Field label={t("count")} hint={locale === "it" ? "Puoi creare le singole schede animali in un secondo momento." : "You can create individual animal profiles later."}>
              <Input required type="number" min="0" max="10000" step="1" value={form.count} aria-invalid={!validCount} onChange={(e) => onChange({ ...form, count: e.target.value })} />
            </Field>
          </div>
        </FormSection>}
        {step === 1 && <FormSection title={locale === "it" ? "Collega la covata" : "Link the clutch"} description={locale === "it" ? "Il collegamento è facoltativo, ma permette di mantenere la storia riproduttiva completa." : "Linking is optional, but keeps the breeding history connected."}>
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
        {step === 2 && <FormSection title={locale === "it" ? "Riepilogo dei nuovi nati" : "Offspring summary"} description={locale === "it" ? "Controlla le informazioni prima di salvare il gruppo." : "Review the details before saving this batch."}>
          <div className="form-review-list">
            <div><span>{t("bornOn")}</span><strong>{form.bornOn ? formatDate(form.bornOn, locale) : "—"}</strong></div>
            <div><span>{t("count")}</span><strong>{form.count || "—"}</strong></div>
            <div><span>{t("clutches")}</span><strong>{clutches.find((clutch) => clutch.id === form.clutchId) ? formatDate(clutches.find((clutch) => clutch.id === form.clutchId)!.laidOn, locale) : (locale === "it" ? "Non collegata" : "Not linked")}</strong></div>
            {form.notes.trim() && <div><span>{t("notes")}</span><strong>{form.notes.trim()}</strong></div>}
          </div>
        </FormSection>}
        <div className="modal-actions wizard-actions">
          <Button type="button" variant="secondary" onClick={() => step === 0 ? onClose() : setStep((current) => Math.max(0, current - 1))}>{step === 0 ? t("cancel") : (locale === "it" ? "Indietro" : "Back")}</Button>
          {step < 2
            ? <Button type="button" onClick={continueStep} disabled={step === 0 && (!form.bornOn || !validCount)}>{locale === "it" ? "Continua" : "Continue"} <Icon name="arrow" size={15} /></Button>
            : <Button type="submit" disabled={busy}>{busy ? t("loading") : (isEditing ? t("save") : (locale === "it" ? "Registra nascita" : "Record birth"))}</Button>}
        </div>
      </form>
    </Modal>}
  </>;
}
