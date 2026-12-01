import { useState, type FormEvent } from "react";
import type { ClutchDetailDto, OffspringBatchDto } from "@vivarqo/contracts/reproduction";
import type { Locale } from "../../lib/domain";
import { formatDate } from "../../lib/domain";
import { translate } from "../../lib/i18n";
import { useResource } from "../../hooks/useResource";
import { Alert, Button, Field, FormStepper, Icon, Input, Modal, Select, Textarea } from "../../components/ui";

export interface OffspringAnimalDraft {
  name: string;
  species: string;
  sex: "male" | "female" | "unknown";
  morph: string;
  identifier: string;
  geneticsNotes: string;
  birthDate: string;
  birthDateEstimated: boolean;
  acquiredDate: string;
  originDescription: string;
  locationLabel: string;
  notes: string;
  photo: File | null;
  eggId: string;
  initialWeightG: string;
}
const emptyAnimal = (): OffspringAnimalDraft => ({
  name: "", species: "", sex: "unknown", morph: "", identifier: "",
  geneticsNotes: "", birthDate: "", birthDateEstimated: false, acquiredDate: "", originDescription: "",
  locationLabel: "", notes: "", photo: null, eggId: "", initialWeightG: "",
});

export function OffspringConversionModal({ batch, locale, busy, onClose, onSubmit }: {
  batch: OffspringBatchDto;
  locale: Locale;
  busy: boolean;
  onClose: () => void;
  onSubmit: (animals: OffspringAnimalDraft[]) => Promise<void>;
}) {
  const t = (key: string) => translate(locale, key);
  const batchBornOn = batch.bornOn.slice(0, 10);
  const declaredCount = Number(batch.count ?? 0);
  const registeredCount = Number(batch._count?.originAnimals ?? 0);
  const maximum = Math.min(500, Math.max(0, declaredCount - registeredCount));
  const [animals, setAnimals] = useState<OffspringAnimalDraft[]>([emptyAnimal()]);
  const [step, setStep] = useState(0);
  const clutchResource = useResource<{ clutch: ClutchDetailDto }>(batch.clutchId ? `/clutches/${encodeURIComponent(batch.clutchId)}` : null);
  const availableEggs = (clutchResource.data?.clutch.eggs ?? []).filter((egg) => !egg.offspringAnimalId);
  const [error, setError] = useState("");
  const update = (index: number, patch: Partial<OffspringAnimalDraft>) =>
    setAnimals((current) => current.map((animal, i) => i === index ? { ...animal, ...patch } : animal));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (registeredCount > 0) {
      setError(locale === "it" ? "Questo gruppo ha già schede animali collegate e non può essere convertito una seconda volta." : "This group already has linked animal profiles and cannot be converted again.");
      return;
    }
    if (!Number.isInteger(declaredCount) || declaredCount < 1 || declaredCount > 500) {
      setError(locale === "it" ? "La conversione singola supporta gruppi da 1 a 500 esemplari." : "A single conversion supports groups from 1 to 500 offspring.");
      return;
    }
    if (animals.length !== declaredCount) {
      setError(locale === "it" ? `Prepara tutte le ${declaredCount} schede dichiarate prima di procedere.` : `Prepare all ${declaredCount} declared profiles before continuing.`);
      return;
    }
    const clean = animals.map((animal) => ({ ...animal, name: animal.name.trim(), species: animal.species.trim(), birthDate: animal.birthDate || batchBornOn }));
    if (clean.some((animal) => !animal.name || !animal.species)) {
      setError(locale === "it" ? "Nome e specie sono obbligatori per ogni piccolo." : "Name and species are required for every offspring.");
      return;
    }
    const identifiers = clean.map((animal) => animal.identifier.trim().toLocaleLowerCase()).filter(Boolean);
    if (new Set(identifiers).size !== identifiers.length) {
      setError(locale === "it" ? "Gli identificativi devono essere univoci." : "Identifiers must be unique.");
      return;
    }
    setError("");
    if (step === 0) {
      setStep(1);
      return;
    }
    await onSubmit(clean);
  }

  return <Modal className="offspring-conversion-modal" title={t("convertToAnimals")} onClose={onClose} wide>
    <form className="form-stack" onSubmit={(event) => void submit(event)}>
      <FormStepper steps={locale === "it" ? ["Dati individuali", "Riepilogo"] : ["Individual details", "Review"]} activeStep={step} />
      <div className="offspring-conversion-overview" aria-live="polite">
        <div><strong>{animals.length} / {declaredCount}</strong><span>{locale === "it" ? "schede da preparare" : "profiles prepared"}</span></div>
        <p>{locale === "it"
          ? "La conversione è un'operazione unica per gruppo: dopo il salvataggio non potrai aggiungere altre schede a questo gruppo. Prepara tutti gli esemplari prima di confermare."
          : "Conversion runs once per group: after saving, you cannot add more profiles to this group. Prepare every offspring before confirming."}</p>
      </div>
      {declaredCount > 500 && <Alert tone="warning">{locale === "it" ? "Questo gruppo supera il limite di 500 schede per una singola conversione. Riduci il gruppo prima di procedere." : "This group exceeds the 500-profile limit for a single conversion. Reduce the group before continuing."}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      {step === 0 && <>
        <div className="subsection-heading">
          <h3>{locale === "it" ? "Schede individuali" : "Individual profiles"}</h3>
          <span>{animals.length} / {maximum}</span>
        </div>
        <p className="muted-note">{locale === "it"
          ? "Una scheda viene creata per ogni piccolo dichiarato. Madre, padre e covata vengono collegati automaticamente; puoi indicare un uovo e registrare il peso iniziale."
          : "One profile is created for every declared offspring. Parents and clutch are linked automatically; you can select an egg and record the initial weight."}</p>
        {animals.map((animal, index) => <section className="animal-editor-section" key={index}>
          <div className="subsection-heading"><h3>{locale === "it" ? "Piccolo" : "Offspring"} {index + 1}</h3>
            <Button type="button" variant="ghost" disabled={animals.length <= 1} onClick={() => setAnimals((current) => current.filter((_, i) => i !== index))}>{locale === "it" ? "Rimuovi" : "Remove"}</Button>
          </div>
          <div className="form-grid">
            <Field label={t("name")}><Input required maxLength={120} value={animal.name} onChange={(e) => update(index, { name: e.target.value })} /></Field>
            <Field label={t("identifier")}><Input maxLength={120} value={animal.identifier} onChange={(e) => update(index, { identifier: e.target.value })} /></Field>
            <Field label={t("species")}><Input required maxLength={160} value={animal.species} onChange={(e) => update(index, { species: e.target.value })} /></Field>
            <Field label={t("sex")}><Select value={animal.sex} onChange={(e) => update(index, { sex: e.target.value as OffspringAnimalDraft["sex"] })}>
              <option value="unknown">{t("unknown")}</option><option value="male">{t("male")}</option><option value="female">{t("female")}</option>
            </Select></Field>
            <Field label={t("morph")}><Input maxLength={200} value={animal.morph} onChange={(e) => update(index, { morph: e.target.value })} /></Field>
            <Field label={locale === "it" ? "Peso iniziale (g)" : "Initial weight (g)"}><Input type="number" min="0.01" max="100000" step="0.01" value={animal.initialWeightG} onChange={(e) => update(index, { initialWeightG: e.target.value })} /></Field>
            <Field label={t("birthDate")}><Input type="date" value={animal.birthDate || batchBornOn} onChange={(e) => update(index, { birthDate: e.target.value })} /></Field>
            <Field label={t("location")}><Input maxLength={160} value={animal.locationLabel} onChange={(e) => update(index, { locationLabel: e.target.value })} /></Field>
            <Field label={locale === "it" ? "Data acquisizione" : "Acquired date"}><Input type="date" value={animal.acquiredDate} onChange={(e) => update(index, { acquiredDate: e.target.value })} /></Field>
            <Field label={locale === "it" ? "Uovo di origine" : "Source egg"}><Select value={animal.eggId} disabled={!batch.clutchId || clutchResource.loading} onChange={(e) => update(index, { eggId: e.target.value })}>
              <option value="">{locale === "it" ? "Non collegare un uovo" : "Do not link an egg"}</option>
              {availableEggs.map((egg) => <option key={egg.id} value={egg.id}>{egg.code || egg.id.slice(0, 8)} · {egg.status}</option>)}
            </Select></Field>
            <Field label={locale === "it" ? "Foto (JPG, PNG, WebP · max 5 MB)" : "Photo (JPG, PNG, WebP · max 5 MB)"}>
              <Input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                if (file && (file.size > 5 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(file.type))) {
                  setError(t("photoValidation")); e.target.value = ""; return;
                }
                setError(""); update(index, { photo: file });
              }} />
            </Field>
          </div>
          <Field label={locale === "it" ? "Provenienza" : "Origin"}><Input maxLength={20000} value={animal.originDescription} onChange={(e) => update(index, { originDescription: e.target.value })} /></Field>
          <label className="checkbox-field"><input type="checkbox" checked={animal.birthDateEstimated} onChange={(e) => update(index, { birthDateEstimated: e.target.checked })} />{locale === "it" ? "Data di nascita stimata" : "Estimated birth date"}</label>
          <Field label={t("geneticsNotes")}><Textarea rows={2} value={animal.geneticsNotes} onChange={(e) => update(index, { geneticsNotes: e.target.value })} /></Field>
          <Field label={t("notes")}><Textarea rows={2} value={animal.notes} onChange={(e) => update(index, { notes: e.target.value })} /></Field>
        </section>)}
        <Button type="button" variant="secondary" disabled={animals.length >= maximum || declaredCount > 500} onClick={() => setAnimals((current) => [...current, { ...emptyAnimal(), species: current[0]?.species ?? "" }])}>
          <Icon name="plus" />{locale === "it" ? "Aggiungi piccolo" : "Add offspring"}
        </Button>
      </>}
      {step === 1 && <section className="offspring-conversion-review">
        <div className="subsection-heading"><h3>{locale === "it" ? "Controlla le schede da creare" : "Review profiles to create"}</h3><strong>{animals.length} {locale === "it" ? "schede" : "profiles"}</strong></div>
        <p className="muted-note">{locale === "it" ? "Controlla nomi, specie e informazioni essenziali. Puoi tornare indietro per correggere qualsiasi dato." : "Review names, species and key details. Go back to edit any information."}</p>
        <div className="offspring-review-list">{animals.map((animal, index) => <article key={index}>
          <div><span>{locale === "it" ? "Piccolo" : "Offspring"} {index + 1}</span><strong>{animal.name}</strong></div>
          <p>{animal.species} · {animal.sex === "male" ? t("male") : animal.sex === "female" ? t("female") : t("unknown")}</p>
          <small>{[
            animal.identifier ? `${t("identifier")}: ${animal.identifier}` : null,
            animal.morph ? `${t("morph")}: ${animal.morph}` : null,
            `${t("birthDate")}: ${formatDate(animal.birthDate || batchBornOn, locale)}`,
            animal.initialWeightG ? `${locale === "it" ? "Peso iniziale" : "Initial weight"}: ${animal.initialWeightG} g` : null,
            animal.eggId ? (locale === "it" ? "Uovo collegato" : "Egg linked") : null,
            animal.photo ? (locale === "it" ? "Foto allegata" : "Photo attached") : null,
          ].filter(Boolean).join(" · ")}</small>
          {(animal.geneticsNotes || animal.notes || animal.originDescription) && <small>{[animal.geneticsNotes, animal.notes, animal.originDescription].filter(Boolean).join(" · ")}</small>}
        </article>)}</div>
        {animals.length !== declaredCount && <Alert tone="warning">{locale === "it" ? "Il numero di schede deve corrispondere al numero di esemplari dichiarato." : "The number of profiles must match the declared offspring count."}</Alert>}
      </section>}
      <div className="modal-actions">
        <Button type="button" variant="secondary" onClick={() => step === 0 ? onClose() : setStep(0)}>{step === 0 ? t("cancel") : (locale === "it" ? "Indietro e modifica" : "Back and edit")}</Button>
        <Button type="submit" disabled={busy || declaredCount < 1 || declaredCount > 500 || animals.length !== declaredCount}>
          {busy ? t("loading") : step === 0
            ? (locale === "it" ? `Rivedi ${animals.length} schede` : `Review ${animals.length} profiles`)
            : (locale === "it" ? `Crea ${animals.length} schede animali` : `Create ${animals.length} animal profiles`)}
        </Button>
      </div>
    </form>
  </Modal>;
}
