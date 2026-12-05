import { useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import type { Locale } from "../lib/domain";
import { useResource } from "../hooks/useResource";
import {
  Alert, Badge, Button, EmptyState, ErrorState, Field, Input,
  LoadingState, Panel, PanelHeader, Select, Textarea, useToast,
} from "../components/ui";
import { requestConfirmation } from "../components/GlobalDialogHost";

type PuppyWeight = {
  id: string;
  measuredAt: string;
  weightG: string | number;
  notes: string | null;
};

type PuppyEvent = {
  id: string;
  occurredAt: string;
  kind: string;
  title: string;
  provider: string | null;
  details: string | null;
  notes: string | null;
};

type LitterPuppy = {
  id: string;
  ordinal: number;
  name: string;
  sex: string;
  coat: string | null;
  stage: string;
  status: string;
  birthWeightG: string | number | null;
  notes: string | null;
  animalId: string | null;
  animal: { id: string; name: string; species: string; status: string } | null;
  weights: PuppyWeight[];
  events: PuppyEvent[];
};

type Litter = {
  id: string;
  bornAt: string;
  totalBorn: number;
  liveBorn: number;
  stillborn: number;
  reproduction: {
    id: string;
    female: { id: string; name: string; species: string };
    male: { id: string; name: string; species: string };
  };
  puppies: LitterPuppy[];
};

const todayLocalDateTime = () => {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};

const dateLabel = (value: string, locale: Locale) =>
  new Date(value).toLocaleDateString(locale === "it" ? "it-IT" : "en-GB");
const dateTimeLabel = (value: string, locale: Locale) =>
  new Date(value).toLocaleString(locale === "it" ? "it-IT" : "en-GB");
const stageLabel = (stage: string, it: boolean) => ({
  neonatal: it ? "Neonatale" : "Neonatal",
  transitional: it ? "Transizione" : "Transitional",
  socialization: it ? "Socializzazione" : "Socialization",
  weaning: it ? "Svezzamento" : "Weaning",
  juvenile: it ? "Giovanile" : "Juvenile",
  ready: it ? "Pronto per l'affido" : "Ready for placement",
}[stage] ?? stage);
const eventLabel = (kind: string, it: boolean) => ({
  feeding: it ? "Alimentazione" : "Feeding",
  weaning: it ? "Svezzamento" : "Weaning",
  vet_visit: it ? "Visita veterinaria" : "Vet visit",
  vaccination: it ? "Vaccinazione" : "Vaccination",
  deworming: it ? "Sverminazione" : "Deworming",
  socialization: it ? "Socializzazione" : "Socialization",
  behavior: it ? "Comportamento" : "Behavior",
  milestone: it ? "Tappa di crescita" : "Milestone",
  other: it ? "Altro" : "Other",
}[kind] ?? kind);

function textValue(data: FormData, key: string): string {
  const value = data.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export function CompanionLittersPanel({ locale }: { locale: Locale }) {
  const it = locale === "it";
  const { toast, show } = useToast();
  const [selectedLitterId, setSelectedLitterId] = useState<string | null>(null);
  const [savingPuppyId, setSavingPuppyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const litters = useResource<{ litters: Litter[] }>("/companion-litters");
  const detail = useResource<{ litter: Litter }>(
    selectedLitterId ? "/companion-litters/" + encodeURIComponent(selectedLitterId) : null,
  );

  async function refresh() {
    await Promise.all([litters.reload(), detail.reload()]);
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>, puppy: LitterPuppy) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const birthWeight = textValue(data, "birthWeightG");
    setSavingPuppyId(puppy.id);
    setError("");
    try {
      await api.patch("/companion-litter-puppies/" + encodeURIComponent(puppy.id), {
        name: textValue(data, "name"),
        sex: textValue(data, "sex"),
        coat: textValue(data, "coat") || null,
        stage: textValue(data, "stage"),
        status: textValue(data, "status"),
        birthWeightG: birthWeight === "" ? null : Number(birthWeight),
        notes: textValue(data, "notes") || null,
      });
      await refresh();
      show(it ? "Scheda del piccolo aggiornata." : "Puppy profile updated.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Salvataggio non riuscito." : "Could not save puppy profile."));
    } finally {
      setSavingPuppyId(null);
    }
  }

  async function addWeight(event: FormEvent<HTMLFormElement>, puppy: LitterPuppy) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const measuredAt = textValue(data, "measuredAt");
    const weightG = Number(textValue(data, "weightG"));
    if (!measuredAt || !Number.isFinite(weightG) || weightG <= 0) return;
    setSavingPuppyId(puppy.id);
    setError("");
    try {
      await api.post("/companion-litter-puppies/" + encodeURIComponent(puppy.id) + "/weights", {
        measuredAt: new Date(measuredAt).toISOString(),
        weightG,
        notes: textValue(data, "notes") || null,
      });
      form.reset();
      await refresh();
      show(it ? "Pesata registrata." : "Weight recorded.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Impossibile registrare la pesata." : "Could not record weight."));
    } finally {
      setSavingPuppyId(null);
    }
  }

  async function addEvent(event: FormEvent<HTMLFormElement>, puppy: LitterPuppy) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const occurredAt = textValue(data, "occurredAt");
    const title = textValue(data, "title");
    if (!occurredAt || !title) return;
    setSavingPuppyId(puppy.id);
    setError("");
    try {
      await api.post("/companion-litter-puppies/" + encodeURIComponent(puppy.id) + "/events", {
        occurredAt: new Date(occurredAt).toISOString(),
        kind: textValue(data, "kind"),
        title,
        provider: textValue(data, "provider") || null,
        details: textValue(data, "details") || null,
        notes: textValue(data, "notes") || null,
      });
      form.reset();
      await refresh();
      show(it ? "Evento aggiunto allo storico." : "Event added to history.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Impossibile registrare l'evento." : "Could not record event."));
    } finally {
      setSavingPuppyId(null);
    }
  }

  async function convertPuppy(puppy: LitterPuppy) {
    const confirmed = await requestConfirmation({
      title: it ? "Crea scheda animale" : "Create animal profile",
      description: it
        ? <>Creare una scheda animale individuale per <strong>{puppy.name}</strong>? La genealogia e lo storico di crescita verranno trasferiti.</>
        : <>Create an individual animal profile for <strong>{puppy.name}</strong>? Pedigree and development history will be transferred.</>,
      confirmLabel: it ? "Crea scheda" : "Create profile",
      cancelLabel: it ? "Annulla" : "Cancel",
    });
    if (!confirmed) return;
    setSavingPuppyId(puppy.id);
    setError("");
    try {
      await api.post("/companion-litter-puppies/" + encodeURIComponent(puppy.id) + "/convert", {});
      await refresh();
      show(it ? "Scheda animale creata e collegata alla cucciolata." : "Animal profile created and linked to the litter.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Conversione non riuscita." : "Could not convert puppy."));
    } finally {
      setSavingPuppyId(null);
    }
  }

  return <Panel className="companion-litters-panel">
    <PanelHeader
      title={it ? "Cucciolate e singoli piccoli" : "Litters and individual puppies"}
      description={it
        ? "Ogni nato vivo ha una propria scheda, pesate, tappe di sviluppo e storico di cura. Puoi creare la scheda animale completa quando è il momento."
        : "Each live-born puppy has an individual profile, weights, development milestones and care history. Create the full animal record when ready."}
    />
    {error && <Alert tone="danger">{error}</Alert>}
    {litters.loading && !litters.data ? <LoadingState /> : litters.error ? <ErrorState message={litters.error.message} retry={litters.reload} /> :
      litters.data?.litters.length ? <div className="companion-litter-list">
        {litters.data.litters.map((litter) => {
          const selected = selectedLitterId === litter.id;
          const converted = litter.puppies.filter((puppy) => puppy.animalId).length;
          return <article className={"companion-litter-summary" + (selected ? " is-selected" : "")} key={litter.id}>
            <div className="companion-litter-summary-heading">
              <div>
                <strong>{litter.reproduction.female.name} × {litter.reproduction.male.name}</strong>
                <span>{litter.reproduction.female.species} · {dateLabel(litter.bornAt, locale)}</span>
              </div>
              <Badge tone="success">{it ? "Parto registrato" : "Delivered"}</Badge>
            </div>
            <div className="companion-litter-counts">
              <div><span>{it ? "Nati" : "Born"}</span><strong>{litter.totalBorn}</strong></div>
              <div><span>{it ? "Vivi" : "Live"}</span><strong>{litter.liveBorn}</strong></div>
              <div><span>{it ? "Nati morti" : "Stillborn"}</span><strong>{litter.stillborn}</strong></div>
              <div><span>{it ? "Schede complete" : "Individual profiles"}</span><strong>{converted}/{litter.liveBorn}</strong></div>
            </div>
            <div className="companion-litter-puppy-chips">
              {litter.puppies.map((puppy) => <span key={puppy.id}>{puppy.name}{puppy.animalId ? " ✓" : ""}</span>)}
            </div>
            <Button size="sm" variant={selected ? "secondary" : "primary"} onClick={() => setSelectedLitterId(selected ? null : litter.id)}>
              {selected ? (it ? "Chiudi gestione" : "Close litter") : (it ? "Gestisci cuccioli" : "Manage puppies")}
            </Button>
          </article>;
        })}
      </div> : <EmptyState
        title={it ? "Nessuna cucciolata registrata" : "No litters recorded"}
        description={it
          ? "Quando una riproduzione viene salvata come parto completato con nati vivi e data del parto, qui compariranno automaticamente le schede dei piccoli."
          : "When a reproduction is saved as delivered with live-born counts and a delivery date, individual puppy profiles will appear here automatically."}
      />}

    {selectedLitterId && <>
      {detail.loading && !detail.data ? <LoadingState /> : detail.error ? <ErrorState message={detail.error.message} retry={detail.reload} /> :
        detail.data && <div className="companion-litter-detail">
          <div className="companion-litter-detail-heading">
            <div>
              <h3>{it ? "Schede individuali" : "Individual profiles"}</h3>
              <p>{detail.data.litter.reproduction.female.name} × {detail.data.litter.reproduction.male.name} · {dateLabel(detail.data.litter.bornAt, locale)}</p>
            </div>
            <Badge>{detail.data.litter.puppies.length} / {detail.data.litter.liveBorn}</Badge>
          </div>
          <div className="companion-litter-puppy-grid">
            {detail.data.litter.puppies.map((puppy) => {
              const latestWeight = puppy.weights[0];
              return <article className="companion-litter-puppy-card" key={puppy.id}>
                <header>
                  <div>
                    <strong>#{String(puppy.ordinal).padStart(2, "0")} · {puppy.name}</strong>
                    <span>{puppy.sex === "female" ? (it ? "Femmina" : "Female") : puppy.sex === "male" ? (it ? "Maschio" : "Male") : (it ? "Sesso da definire" : "Sex not recorded")}{puppy.coat ? " · " + puppy.coat : ""}</span>
                  </div>
                  <Badge tone={puppy.status === "active" ? "info" : puppy.status === "placed" ? "success" : "warning"}>
                    {puppy.status === "active" ? (it ? "Attivo" : "Active") : puppy.status === "placed" ? (it ? "Affidato" : "Placed") : (it ? "Deceduto" : "Deceased")}
                  </Badge>
                </header>
                <div className="companion-litter-puppy-meta">
                  <div><span>{it ? "Sviluppo" : "Development"}</span><strong>{stageLabel(puppy.stage, it)}</strong></div>
                  <div><span>{it ? "Peso alla nascita" : "Birth weight"}</span><strong>{puppy.birthWeightG == null ? "—" : puppy.birthWeightG + " g"}</strong></div>
                  <div><span>{it ? "Ultima pesata" : "Latest weight"}</span><strong>{latestWeight ? latestWeight.weightG + " g" : "—"}</strong></div>
                  <div><span>{it ? "Scheda animale" : "Animal record"}</span><strong>{puppy.animal ? puppy.animal.name : (it ? "Non ancora creata" : "Not created")}</strong></div>
                </div>

                <details className="companion-litter-form-disclosure">
                  <summary>{it ? "Modifica profilo" : "Edit profile"}</summary>
                  <form className="form-stack" onSubmit={(event) => void saveProfile(event, puppy)}>
                    <div className="form-grid">
                      <Field label={it ? "Nome" : "Name"}><Input name="name" required maxLength={120} defaultValue={puppy.name} /></Field>
                      <Field label={it ? "Sesso" : "Sex"}>
                        <Select name="sex" defaultValue={puppy.sex}>
                          <option value="unknown">{it ? "Da definire" : "Unknown"}</option>
                          <option value="female">{it ? "Femmina" : "Female"}</option>
                          <option value="male">{it ? "Maschio" : "Male"}</option>
                        </Select>
                      </Field>
                      <Field label={it ? "Mantello" : "Coat"}><Input name="coat" maxLength={120} defaultValue={puppy.coat ?? ""} /></Field>
                      <Field label={it ? "Fase di sviluppo" : "Development stage"}>
                        <Select name="stage" defaultValue={puppy.stage}>
                          <option value="neonatal">{it ? "Neonatale" : "Neonatal"}</option>
                          <option value="transitional">{it ? "Transizione" : "Transitional"}</option>
                          <option value="socialization">{it ? "Socializzazione" : "Socialization"}</option>
                          <option value="weaning">{it ? "Svezzamento" : "Weaning"}</option>
                          <option value="juvenile">{it ? "Giovanile" : "Juvenile"}</option>
                          <option value="ready">{it ? "Pronto per l'affido" : "Ready for placement"}</option>
                        </Select>
                      </Field>
                      <Field label={it ? "Stato" : "Status"}>
                        <Select name="status" defaultValue={puppy.status}>
                          <option value="active">{it ? "Attivo" : "Active"}</option>
                          <option value="placed">{it ? "Affidato" : "Placed"}</option>
                          <option value="deceased">{it ? "Deceduto" : "Deceased"}</option>
                        </Select>
                      </Field>
                      <Field label={it ? "Peso alla nascita (g)" : "Birth weight (g)"}><Input name="birthWeightG" type="number" min="0.01" step="any" defaultValue={puppy.birthWeightG ?? ""} /></Field>
                    </div>
                    <Field label={it ? "Note" : "Notes"}><Textarea name="notes" rows={2} maxLength={10000} defaultValue={puppy.notes ?? ""} /></Field>
                    <Button type="submit" size="sm" disabled={savingPuppyId === puppy.id}>{it ? "Salva profilo" : "Save profile"}</Button>
                  </form>
                </details>

                <details className="companion-litter-form-disclosure">
                  <summary>{it ? "Aggiungi pesata" : "Add weight"}</summary>
                  <form className="form-stack" onSubmit={(event) => void addWeight(event, puppy)}>
                    <div className="form-grid">
                      <Field label={it ? "Data e ora" : "Date and time"}><Input name="measuredAt" type="datetime-local" required defaultValue={todayLocalDateTime()} /></Field>
                      <Field label={it ? "Peso (g)" : "Weight (g)"}><Input name="weightG" type="number" min="0.01" step="any" required /></Field>
                    </div>
                    <Field label={it ? "Note" : "Notes"}><Input name="notes" maxLength={5000} /></Field>
                    <Button type="submit" size="sm" disabled={savingPuppyId === puppy.id}>{it ? "Registra pesata" : "Save weight"}</Button>
                  </form>
                </details>

                <details className="companion-litter-form-disclosure">
                  <summary>{it ? "Aggiungi evento allo storico" : "Add history event"}</summary>
                  <form className="form-stack" onSubmit={(event) => void addEvent(event, puppy)}>
                    <div className="form-grid">
                      <Field label={it ? "Data e ora" : "Date and time"}><Input name="occurredAt" type="datetime-local" required defaultValue={todayLocalDateTime()} /></Field>
                      <Field label={it ? "Tipo evento" : "Event type"}>
                        <Select name="kind" defaultValue="vet_visit">
                          <option value="feeding">{it ? "Alimentazione" : "Feeding"}</option>
                          <option value="weaning">{it ? "Svezzamento" : "Weaning"}</option>
                          <option value="vet_visit">{it ? "Visita veterinaria" : "Vet visit"}</option>
                          <option value="vaccination">{it ? "Vaccinazione" : "Vaccination"}</option>
                          <option value="deworming">{it ? "Sverminazione" : "Deworming"}</option>
                          <option value="socialization">{it ? "Socializzazione" : "Socialization"}</option>
                          <option value="behavior">{it ? "Comportamento" : "Behavior"}</option>
                          <option value="milestone">{it ? "Tappa di crescita" : "Milestone"}</option>
                          <option value="other">{it ? "Altro" : "Other"}</option>
                        </Select>
                      </Field>
                    </div>
                    <Field label={it ? "Titolo" : "Title"}><Input name="title" required maxLength={160} /></Field>
                    <div className="form-grid">
                      <Field label={it ? "Veterinario / professionista" : "Veterinarian / provider"}><Input name="provider" maxLength={160} /></Field>
                      <Field label={it ? "Dettagli" : "Details"}><Input name="details" maxLength={5000} /></Field>
                    </div>
                    <Field label={it ? "Note" : "Notes"}><Textarea name="notes" rows={2} maxLength={5000} /></Field>
                    <Button type="submit" size="sm" disabled={savingPuppyId === puppy.id}>{it ? "Registra evento" : "Save event"}</Button>
                  </form>
                </details>

                {(puppy.weights.length > 0 || puppy.events.length > 0) && <div className="companion-litter-history">
                  <h4>{it ? "Storico" : "History"}</h4>
                  {puppy.weights.map((weight) => <div className="companion-litter-history-row" key={weight.id}>
                    <span><strong>{weight.weightG} g</strong> · {it ? "Peso" : "Weight"}</span>
                    <time>{dateLabel(weight.measuredAt, locale)}</time>
                    {weight.notes && <small>{weight.notes}</small>}
                  </div>)}
                  {puppy.events.map((record) => <div className="companion-litter-history-row" key={record.id}>
                    <span><strong>{record.title}</strong> · {eventLabel(record.kind, it)}</span>
                    <time>{dateTimeLabel(record.occurredAt, locale)}</time>
                    {record.provider && <small>{record.provider}</small>}
                    {record.details && <small>{record.details}</small>}
                    {record.notes && <small>{record.notes}</small>}
                  </div>)}
                </div>}

                {puppy.animal ? <div className="companion-litter-converted">
                  <Badge tone="success">{it ? "Scheda animale collegata" : "Animal profile linked"}</Badge>
                  <span>{puppy.animal.name} · {puppy.animal.id}</span>
                </div> : <Button size="sm" variant="primary" disabled={savingPuppyId === puppy.id || puppy.status !== "active"} onClick={() => void convertPuppy(puppy)}>
                  {it ? "Crea scheda animale individuale" : "Create individual animal profile"}
                </Button>}
              </article>;
            })}
          </div>
        </div>}
    </>}
    {toast}
  </Panel>;
}
