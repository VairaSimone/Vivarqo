import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import type { Locale } from "../lib/domain";
import { Alert, Badge, Button, Field, Input, LoadingState, PageHeader, Panel, Select, Textarea } from "../components/ui";
import { requestConfirmation } from "../components/GlobalDialogHost";
import { CompanionCareExtras } from "./CompanionCareExtras";

type CompanionAnimal = { id: string; name: string; species: string };
type CompanionProfile = {
  microchip?: string | null;
  veterinarianName?: string | null;
  veterinaryClinic?: string | null;
  veterinaryPhone?: string | null;
  veterinaryEmail?: string | null;
  veterinaryAddress?: string | null;
  allergies?: string | null;
  chronicConditions?: string | null;
};
type CompanionIdentifier = { identifierType: string; value: string; note: string | null };
type Weight = { id: string; measuredAt: string; weightG: string | number; notes: string | null };
type CompanionDocument = { id: string; originalFilename: string; category: string; sizeBytes: string; createdAt: string };
type CareRecord = {
  id: string; animalId: string; kind: string; title: string; occurredAt: string; nextDueAt: string | null;
  recurrenceIntervalDays?: number | null; completedAt?: string | null;
  dueStatus?: "none" | "overdue" | "imminent" | "future" | "upcoming" | "completed";
  task?: { id: string; status: string } | null;
  provider: string | null; clinic?: string | null; treatmentStartAt?: string | null; treatmentEndAt?: string | null;
  isOngoing?: boolean; dosage: string | null; frequency?: string | null; notes: string | null; animal: CompanionAnimal;
};
type CareKind = "vaccination" | "medication" | "vet_visit" | "parasite_prevention" | "surgery" | "grooming" | "other";
type Section = "events" | "therapies" | "weight" | "diary" | "documents";

const kinds: CareKind[] = ["vaccination", "medication", "vet_visit", "parasite_prevention", "surgery", "grooming", "other"];
const todayLocal = () => {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
};
const dateInputValue = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
};
const formatDate = (value: string, locale: Locale) => new Date(value).toLocaleDateString(locale === "it" ? "it-IT" : "en-GB");
const formatDateTime = (value: string, locale: Locale) => new Date(value).toLocaleString(locale === "it" ? "it-IT" : "en-GB");
const kindLabel = (kind: string, it: boolean) => ({
  vaccination: it ? "Vaccinazione" : "Vaccination",
  medication: it ? "Farmaco / terapia" : "Medication / therapy",
  vet_visit: it ? "Visita veterinaria" : "Vet visit",
  parasite_prevention: it ? "Antiparassitario" : "Parasite prevention",
  surgery: it ? "Intervento" : "Surgery",
  grooming: it ? "Toelettatura" : "Grooming",
  other: it ? "Altro" : "Other",
}[kind] ?? kind.replaceAll("_", " "));
const documentLabel = (category: string, it: boolean) => ({
  veterinary_report: it ? "Referto veterinario" : "Veterinary report",
  prescription: it ? "Ricetta" : "Prescription",
  certificate: it ? "Certificato" : "Certificate",
  invoice: it ? "Fattura" : "Invoice",
}[category] ?? category);
const dueStatus = (record: CareRecord): "none" | "overdue" | "imminent" | "future" | "completed" => {
  if (record.completedAt || record.dueStatus === "completed") return "completed";
  if (!record.nextDueAt) return "none";
  const due = new Date(record.nextDueAt);
  if (Number.isNaN(due.getTime())) return "none";
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(due);
  target.setHours(0, 0, 0, 0);
  const days = Math.round((target.getTime() - today.getTime()) / 86_400_000);
  return days < 0 ? "overdue" : days <= 7 ? "imminent" : "future";
};
const dueLabel = (status: ReturnType<typeof dueStatus>, it: boolean) => ({
  none: it ? "Senza scadenza" : "No due date",
  overdue: it ? "Scaduta" : "Overdue",
  imminent: it ? "Entro 7 giorni" : "Due within 7 days",
  future: it ? "Futura" : "Upcoming",
  completed: it ? "Completata" : "Completed",
}[status]);

export function CompanionCarePage({ locale, path, navigate }: { locale: Locale; path: string; navigate: (path: string) => void }) {
  const it = locale === "it";
  const [animals, setAnimals] = useState<CompanionAnimal[]>([]);
  const [records, setRecords] = useState<CareRecord[]>([]);
  const [profile, setProfile] = useState<CompanionProfile>({});
  const [identifiers, setIdentifiers] = useState<CompanionIdentifier[]>([]);
  const [weights, setWeights] = useState<Weight[]>([]);
  const [documents, setDocuments] = useState<CompanionDocument[]>([]);
  const [animalId, setAnimalId] = useState("");
  const [section, setSection] = useState<Section>("events");
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [eventFormOpen, setEventFormOpen] = useState(false);
  const [kind, setKind] = useState<CareKind>("vaccination");
  const [title, setTitle] = useState("");
  const [occurredAt, setOccurredAt] = useState(todayLocal);
  const [nextDueAt, setNextDueAt] = useState("");
  const [recurrenceIntervalDays, setRecurrenceIntervalDays] = useState("");
  const [provider, setProvider] = useState("");
  const [clinic, setClinic] = useState("");
  const [dosage, setDosage] = useState("");
  const [frequency, setFrequency] = useState("");
  const [therapyStartAt, setTherapyStartAt] = useState("");
  const [therapyEndAt, setTherapyEndAt] = useState("");
  const [isOngoing, setIsOngoing] = useState(false);
  const [notes, setNotes] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [weightDate, setWeightDate] = useState(todayLocal);
  const [weightNotes, setWeightNotes] = useState("");
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [documentCategory, setDocumentCategory] = useState("veterinary_report");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function reload() {
    const result = await api.get<{ records: CareRecord[] }>("/companion-care");
    setRecords(result.records);
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get<{ animals: CompanionAnimal[] }>("/animals?category=dogs_cats&status=all&page=1&pageSize=100"),
      api.get<{ records: CareRecord[] }>("/companion-care"),
    ]).then(([animalResult, recordResult]) => {
      if (!active) return;
      setAnimals(animalResult.animals);
      setAnimalId((current) => animalResult.animals.some((animal) => animal.id === current) ? current : animalResult.animals[0]?.id ?? "");
      setRecords(recordResult.records);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof ApiError ? reason.message : (it ? "Impossibile caricare i dati." : "Unable to load data."));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [it]);

  useEffect(() => {
    const query = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?")) : "");
    const requestedAnimalId = query.get("animalId");
    if (requestedAnimalId) {
      if (loading) return;
      if (animals.some((animal) => animal.id === requestedAnimalId)) setAnimalId(requestedAnimalId);
      navigate("/companion-care");
      return;
    }
    if (query.get("create") !== "1" || loading) return;
    if (!animalId) {
      navigate("/animals?create=1&category=dogs_cats");
      return;
    }
    setSection("events");
    resetEventForm();
    setEventFormOpen(true);
    navigate("/companion-care");
  }, [path, loading, animalId, animals, navigate]);

  useEffect(() => {
    if (!animalId) {
      setProfile({}); setIdentifiers([]); setWeights([]); setDocuments([]);
      return;
    }
    let active = true;
    setProfile({}); setIdentifiers([]); setWeights([]); setDocuments([]);
    Promise.all([
      api.get<{ animal: { domainProfile?: CompanionProfile | null; identifiers?: CompanionIdentifier[] } }>(`/animals/${encodeURIComponent(animalId)}`),
      api.get<{ weights: Weight[] }>(`/animals/${encodeURIComponent(animalId)}/weights?page=1&pageSize=50`),
      api.get<{ documents: CompanionDocument[] }>(`/documents?animalId=${encodeURIComponent(animalId)}&page=1&pageSize=50`),
    ]).then(([animalResult, weightResult, documentResult]) => {
      if (!active) return;
      const savedIdentifiers = animalResult.animal.identifiers ?? [];
      setIdentifiers(savedIdentifiers.filter((identifier) => identifier.identifierType !== "microchip" && identifier.identifierType !== "internal_code"));
      const savedMicrochip = savedIdentifiers.find((identifier) => identifier.identifierType === "microchip")?.value;
      setProfile({ ...(animalResult.animal.domainProfile ?? {}), microchip: savedMicrochip ?? animalResult.animal.domainProfile?.microchip ?? null });
      setWeights(weightResult.weights);
      setDocuments(documentResult.documents);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof ApiError ? reason.message : (it ? "Impossibile caricare la scheda sanitaria." : "Unable to load medical profile."));
    });
    return () => { active = false; };
  }, [animalId, it]);

  const animalRecords = useMemo(() => records.filter((record) => record.animalId === animalId), [records, animalId]);
  const eventHistory = useMemo(() => [...animalRecords].sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()), [animalRecords]);
  const activeTherapies = useMemo(() => animalRecords.filter((record) => record.kind === "medication" && record.isOngoing && !record.completedAt), [animalRecords]);
  const upcomingDue = useMemo(() => animalRecords
    .filter((record) => record.nextDueAt && dueStatus(record) !== "completed")
    .sort((a, b) => new Date(a.nextDueAt!).getTime() - new Date(b.nextDueAt!).getTime())
    .slice(0, 5), [animalRecords]);
  const veterinaryHistory = useMemo(() => animalRecords.filter((record) => record.provider || record.clinic), [animalRecords]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    try {
      const nextIdentifiers = [
        ...identifiers.map((identifier) => ({ type: identifier.identifierType, value: identifier.value, note: identifier.note })),
        ...(profile.microchip?.trim() ? [{ type: "microchip", value: profile.microchip.trim(), note: null }] : []),
      ];
      await api.patch(`/animals/${encodeURIComponent(animalId)}`, {
        identifiers: nextIdentifiers,
        domainProfile: {
          ...profile,
          microchip: null,
          veterinarianName: profile.veterinarianName || null,
          veterinaryClinic: profile.veterinaryClinic || null,
          veterinaryPhone: profile.veterinaryPhone || null,
          veterinaryEmail: profile.veterinaryEmail || null,
          veterinaryAddress: profile.veterinaryAddress || null,
          allergies: profile.allergies || null,
          chronicConditions: profile.chronicConditions || null,
        },
      });
      setIdentifiers(nextIdentifiers.filter((identifier) => identifier.type !== "microchip").map((identifier) => ({
        identifierType: identifier.type, value: identifier.value, note: identifier.note ?? null,
      })));
      setNotice(it ? "Scheda sanitaria aggiornata." : "Medical profile updated.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Salvataggio non riuscito." : "Unable to save profile."));
    } finally { setSaving(false); }
  }

  async function addWeight(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    try {
      await api.post(`/animals/${encodeURIComponent(animalId)}/weights`, {
        measuredAt: new Date(weightDate + "T12:00:00").toISOString(),
        weightG: Number(weightKg) * 1000,
        notes: weightNotes || null,
      });
      const result = await api.get<{ weights: Weight[] }>(`/animals/${encodeURIComponent(animalId)}/weights?page=1&pageSize=50`);
      setWeights(result.weights); setWeightKg(""); setWeightNotes("");
      setNotice(it ? "Peso registrato." : "Weight recorded.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Impossibile registrare il peso." : "Unable to record weight."));
    } finally { setSaving(false); }
  }

  async function uploadDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!documentFile) return;
    if (documentFile.size > 10 * 1024 * 1024) {
      setError(it ? "Il file supera il limite di 10 MB." : "The file exceeds the 10 MB limit.");
      return;
    }
    setSaving(true); setError(""); setNotice("");
    try {
      await api.upload("/documents", documentFile, { "X-Animal-Id": animalId, "X-Document-Category": documentCategory });
      const result = await api.get<{ documents: CompanionDocument[] }>(`/documents?animalId=${encodeURIComponent(animalId)}&page=1&pageSize=50`);
      setDocuments(result.documents); setDocumentFile(null);
      setNotice(it ? "Documento caricato." : "Document uploaded.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Caricamento non riuscito." : "Upload failed."));
    } finally { setSaving(false); }
  }

  async function deleteDocument(document: CompanionDocument) {
    const confirmed = await requestConfirmation({
      title: it ? "Elimina documento animale" : "Delete animal document",
      description: it
        ? <>Vuoi eliminare il documento <strong>{document.originalFilename}</strong>?</>
        : <>Delete <strong>{document.originalFilename}</strong>?</>,
      confirmLabel: it ? "Elimina documento" : "Delete document",
      cancelLabel: it ? "Annulla" : "Cancel"
    });
    if (!confirmed) return;
    setSaving(true); setError(""); setNotice("");
    try {
      await api.delete(`/documents/${encodeURIComponent(document.id)}`);
      setDocuments((current) => current.filter((item) => item.id !== document.id));
      setNotice(it ? "Documento eliminato." : "Document deleted.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Eliminazione non riuscita." : "Delete failed."));
    } finally { setSaving(false); }
  }

  function resetEventForm() {
    setEditingRecordId(null); setTitle(""); setKind("vaccination");
    setOccurredAt(todayLocal()); setNextDueAt(""); setRecurrenceIntervalDays("");
    setProvider(""); setClinic(""); setDosage(""); setFrequency("");
    setTherapyStartAt(""); setTherapyEndAt(""); setIsOngoing(false); setNotes("");
  }

  async function saveEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (kind === "medication" && therapyStartAt && therapyEndAt && therapyEndAt < therapyStartAt) {
      setError(it ? "La fine della terapia non può precedere l'inizio." : "Therapy end date cannot be before its start date.");
      return;
    }
    setSaving(true); setError(""); setNotice("");
    try {
      const medication = kind === "medication";
      const recurrence = kind === "vaccination" || kind === "parasite_prevention";
      const payload = {
        animalId, kind, title,
        occurredAt: new Date(occurredAt + "T12:00:00").toISOString(),
        nextDueAt: nextDueAt ? new Date(nextDueAt + "T12:00:00").toISOString() : null,
        recurrenceIntervalDays: recurrence && recurrenceIntervalDays ? Number(recurrenceIntervalDays) : null,
        provider: provider || null, clinic: clinic || null,
        dosage: medication ? dosage || null : null,
        frequency: medication ? frequency || null : null,
        notes: notes || null,
        treatmentStartAt: medication && therapyStartAt ? new Date(therapyStartAt + "T12:00:00").toISOString() : null,
        treatmentEndAt: medication && therapyEndAt ? new Date(therapyEndAt + "T12:00:00").toISOString() : null,
        isOngoing: medication && isOngoing,
      };
      if (editingRecordId) {
        await api.patch(`/companion-care/${encodeURIComponent(editingRecordId)}`, {
          kind, title, occurredAt: payload.occurredAt, nextDueAt: payload.nextDueAt,
          recurrenceIntervalDays: payload.recurrenceIntervalDays, provider: payload.provider, clinic: payload.clinic,
          dosage: payload.dosage, frequency: payload.frequency, notes: payload.notes,
          treatmentStartAt: payload.treatmentStartAt, treatmentEndAt: payload.treatmentEndAt, isOngoing: payload.isOngoing,
        });
      } else {
        await api.post("/companion-care", payload);
      }
      await reload();
      resetEventForm(); setEventFormOpen(false);
      setNotice(it ? "Evento sanitario salvato." : "Care event saved.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Salvataggio non riuscito." : "Unable to save record."));
    } finally { setSaving(false); }
  }

  function editRecord(record: CareRecord) {
    setSection("events"); setEditingRecordId(record.id); setEventFormOpen(true);
    setAnimalId(record.animalId);
    setKind(kinds.includes(record.kind as CareKind) ? record.kind as CareKind : "other");
    setTitle(record.title); setOccurredAt(dateInputValue(record.occurredAt));
    setNextDueAt(record.nextDueAt ? dateInputValue(record.nextDueAt) : "");
    setRecurrenceIntervalDays(record.recurrenceIntervalDays ? String(record.recurrenceIntervalDays) : "");
    setProvider(record.provider ?? ""); setClinic(record.clinic ?? "");
    setDosage(record.dosage ?? ""); setFrequency(record.frequency ?? "");
    setTherapyStartAt(record.treatmentStartAt ? dateInputValue(record.treatmentStartAt) : "");
    setTherapyEndAt(record.treatmentEndAt ? dateInputValue(record.treatmentEndAt) : "");
    setIsOngoing(Boolean(record.isOngoing)); setNotes(record.notes ?? "");
    setError(""); setNotice("");
  }

  async function deleteRecord(record: CareRecord) {
    const confirmed = await requestConfirmation({
      title: it ? "Elimina evento sanitario" : "Delete care event",
      description: it
        ? <>Vuoi eliminare l'evento <strong>{record.title}</strong>? Lo storico sanitario verrà aggiornato.</>
        : <>Delete the care event <strong>{record.title}</strong>? The health history will be updated.</>,
      confirmLabel: it ? "Elimina evento" : "Delete event",
      cancelLabel: it ? "Annulla" : "Cancel"
    });
    if (!confirmed) return;
    setSaving(true); setError(""); setNotice("");
    try {
      await api.delete(`/companion-care/${encodeURIComponent(record.id)}`);
      if (editingRecordId === record.id) { resetEventForm(); setEventFormOpen(false); }
      await reload();
      setNotice(it ? "Evento eliminato." : "Care event deleted.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Eliminazione non riuscita." : "Unable to delete record."));
    } finally { setSaving(false); }
  }

  async function finishTherapy(record: CareRecord) {
    const confirmed = await requestConfirmation({
      title: it ? "Concludi terapia" : "Finish treatment",
      description: it
        ? <>Segnare la terapia <strong>{record.title}</strong> come terminata?</>
        : <>Mark the treatment <strong>{record.title}</strong> as ended?</>,
      confirmLabel: it ? "Concludi terapia" : "Finish treatment",
      cancelLabel: it ? "Annulla" : "Cancel",
      danger: false
    });
    if (!confirmed) return;
    setSaving(true); setError(""); setNotice("");
    try {
      await api.patch(`/companion-care/${encodeURIComponent(record.id)}`, { isOngoing: false, treatmentEndAt: new Date().toISOString() });
      await reload();
      setNotice(it ? "Terapia terminata." : "Therapy ended.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Impossibile aggiornare la terapia." : "Unable to update therapy."));
    } finally { setSaving(false); }
  }

  async function completeReminder(record: CareRecord) {
    if (!record.task?.id) return;
    setSaving(true); setError(""); setNotice("");
    try {
      await api.post(`/tasks/${encodeURIComponent(record.task.id)}/complete`, {});
      await reload();
      setNotice(it ? "Promemoria segnato come completato." : "Reminder marked as complete.");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Impossibile completare il promemoria." : "Unable to complete reminder."));
    } finally { setSaving(false); }
  }

  const chronologicalWeights = [...weights].reverse();
  const weightNumbers = chronologicalWeights.map((item) => Number(item.weightG) / 1000).filter(Number.isFinite);
  const weightMin = weightNumbers.length ? Math.min(...weightNumbers) : 0;
  const weightMax = weightNumbers.length ? Math.max(...weightNumbers) : 0;
  const weightSpan = weightMax - weightMin || 1;
  const weightPoints = chronologicalWeights.map((item, index) => ({
    x: chronologicalWeights.length < 2 ? 300 : 12 + index * 576 / (chronologicalWeights.length - 1),
    y: 112 - ((Number(item.weightG) / 1000 - weightMin) / weightSpan) * 96,
  }));
  const weightPath = weightPoints.map((point, index) => (index ? "L" : "M") + point.x.toFixed(1) + " " + point.y.toFixed(1)).join(" ");
  const sectionOptions: Array<{ key: Section; label: string }> = [
    { key: "events", label: it ? "Eventi e visite" : "Events & visits" },
    { key: "therapies", label: it ? "Terapie attive" : "Active therapies" },
    { key: "weight", label: it ? "Peso" : "Weight" },
    { key: "diary", label: it ? "Diario quotidiano" : "Daily journal" },
    { key: "documents", label: it ? "Assicurazioni e documenti" : "Insurance & documents" },
  ];

  if (loading) return <LoadingState />;

  return <div className="page-stack companion-care-page">
    <PageHeader eyebrow={it ? "CANI E GATTI" : "DOGS & CATS"} title={it ? "Cura e salute" : "Health & care"}
      description={it ? "La situazione sanitaria, le terapie e le prossime scadenze del tuo animale." : "Medical profile, active therapies and upcoming due dates for your companion."} />
    {error && <Alert tone="danger">{error}</Alert>}
    {notice && <Alert tone="success">{notice}</Alert>}

    <Panel className="companion-overview-panel">
      <div className="companion-animal-selector">
        <Field label={it ? "Animale selezionato" : "Selected animal"}>
          <Select value={animalId} onChange={(event) => { setAnimalId(event.target.value); setSection("events"); resetEventForm(); setDocumentFile(null); setEventFormOpen(false); }}>
            {animals.length === 0 && <option value="">{it ? "Nessun cane o gatto disponibile" : "No dog or cat available"}</option>}
            {animals.map((animal) => <option key={animal.id} value={animal.id}>{animal.name} · {animal.species}</option>)}
          </Select>
        </Field>
        {animalId && <span className="companion-animal-selection-note">{it ? "Tutti i dati mostrati sotto appartengono a questo animale." : "All information below belongs to this animal."}</span>}
      </div>
      {!animalId ? <p className="ecosys-empty">{it ? "Crea prima una scheda cane o gatto nella sezione Animali." : "Create a dog or cat profile in Animals first."}</p> : <>
        <div className="companion-safety-grid">
          <section className="companion-safety-card" aria-label={it ? "Allergie" : "Allergies"}>
            <h3>{it ? "Allergie" : "Allergies"}</h3>
            <p>{profile.allergies?.trim() || (it ? "Non indicate nella scheda sanitaria." : "Not listed in the medical profile.")}</p>
          </section>
          <section className="companion-safety-card" aria-label={it ? "Patologie e condizioni croniche" : "Chronic conditions"}>
            <h3>{it ? "Patologie e condizioni croniche" : "Chronic conditions"}</h3>
            <p>{profile.chronicConditions?.trim() || (it ? "Non indicate nella scheda sanitaria." : "Not listed in the medical profile.")}</p>
          </section>
          <section className="companion-safety-card companion-safety-identifier">
            <h3>{it ? "Microchip" : "Microchip"}</h3>
            <p>{profile.microchip || (it ? "Non registrato" : "Not recorded")}</p>
          </section>
        </div>
        <div className="companion-active-therapy-preview">
          <div className="companion-subsection-heading"><h3>{it ? "Terapie continuative" : "Ongoing therapies"}</h3><span>{activeTherapies.length}</span></div>
          {activeTherapies.length === 0 ? <p className="companion-muted">{it ? "Nessuna terapia continuativa segnata come attiva." : "No therapy marked as ongoing."}</p> :
            <div className="companion-therapy-preview-list">{activeTherapies.map((therapy) => <article key={therapy.id}>
              <strong>{therapy.title}</strong>
              <span>{[therapy.dosage, therapy.frequency].filter(Boolean).join(" · ") || (it ? "Dosaggio non indicato" : "Dosage not specified")}</span>
              <small>{therapy.treatmentStartAt ? (it ? "Inizio: " : "Started: ") + formatDate(therapy.treatmentStartAt, locale) : (it ? "Data inizio non indicata" : "Start date not recorded")} · {therapy.treatmentEndAt ? (it ? "Fine: " : "End: ") + formatDate(therapy.treatmentEndAt, locale) : (it ? "Aperta, senza data fine" : "Open, no end date")}</small>
            </article>)}</div>}
        </div>
        <details className="companion-profile-disclosure">
          <summary>{it ? "Profilo sanitario e veterinario" : "Medical and veterinary profile"}</summary>
          <form className="form-stack companion-profile-form" onSubmit={(event) => void saveProfile(event)}>
            <div className="companion-form-section-heading"><h3>{it ? "Contatti veterinari" : "Veterinary contacts"}</h3></div>
            <div className="companion-form-grid">
              <Field label={it ? "Veterinario di riferimento" : "Primary veterinarian"}><Input maxLength={160} value={profile.veterinarianName ?? ""} onChange={(event) => setProfile((current) => ({ ...current, veterinarianName: event.target.value }))} /></Field>
              <Field label={it ? "Struttura veterinaria" : "Veterinary clinic"}><Input maxLength={160} value={profile.veterinaryClinic ?? ""} onChange={(event) => setProfile((current) => ({ ...current, veterinaryClinic: event.target.value }))} /></Field>
              <Field label={it ? "Telefono veterinario" : "Veterinary phone"}><Input maxLength={40} value={profile.veterinaryPhone ?? ""} onChange={(event) => setProfile((current) => ({ ...current, veterinaryPhone: event.target.value }))} /></Field>
              <Field label="Email"><Input type="email" maxLength={254} value={profile.veterinaryEmail ?? ""} onChange={(event) => setProfile((current) => ({ ...current, veterinaryEmail: event.target.value }))} /></Field>
              <Field label={it ? "Indirizzo struttura" : "Clinic address"}><Input maxLength={300} value={profile.veterinaryAddress ?? ""} onChange={(event) => setProfile((current) => ({ ...current, veterinaryAddress: event.target.value }))} /></Field>
              <Field label={it ? "Numero microchip" : "Microchip number"}><Input maxLength={40} value={profile.microchip ?? ""} onChange={(event) => setProfile((current) => ({ ...current, microchip: event.target.value }))} /></Field>
            </div>
            <div className="companion-form-section-heading"><h3>{it ? "Informazioni sanitarie persistenti" : "Persistent medical information"}</h3><p>{it ? "Queste informazioni restano nella scheda e non sono eventi con una data." : "These details stay on the profile; they are not dated care events."}</p></div>
            <Field label={it ? "Allergie note" : "Known allergies"}><Textarea rows={2} maxLength={5000} value={profile.allergies ?? ""} onChange={(event) => setProfile((current) => ({ ...current, allergies: event.target.value }))} /></Field>
            <Field label={it ? "Patologie e condizioni croniche" : "Chronic conditions"}><Textarea rows={3} maxLength={5000} value={profile.chronicConditions ?? ""} onChange={(event) => setProfile((current) => ({ ...current, chronicConditions: event.target.value }))} /></Field>
            <div className="companion-form-actions"><Button type="submit" disabled={saving}>{it ? "Salva profilo sanitario" : "Save medical profile"}</Button></div>
          </form>
        </details>
      </>}
    </Panel>

    {animalId && <>
      <Panel className="companion-due-overview">
        <div className="companion-subsection-heading"><div><h2>{it ? "Prossime scadenze sanitarie" : "Upcoming health due dates"}</h2><p>{it ? "Le date sono collegate ai promemoria quando il record ne ha uno." : "Dates are linked to reminders when a record has one."}</p></div><Badge tone={upcomingDue.some((record) => dueStatus(record) === "overdue") ? "warning" : "neutral"}>{upcomingDue.length}</Badge></div>
        {upcomingDue.length === 0 ? <p className="companion-muted">{it ? "Nessuna scadenza registrata per questo animale." : "No due dates recorded for this animal."}</p> :
          <div className="companion-due-list">{upcomingDue.map((record) => <article className="companion-due-card" key={record.id}>
            <div><strong>{record.title}</strong><span>{kindLabel(record.kind, it)} · {record.nextDueAt ? formatDate(record.nextDueAt, locale) : "—"}</span></div>
            <div className="companion-due-card-meta"><Badge tone={dueStatus(record) === "overdue" ? "warning" : dueStatus(record) === "completed" ? "success" : "neutral"}>{dueLabel(dueStatus(record), it)}</Badge>
              {record.task && <small>{it ? "Promemoria collegato" : "Reminder linked"} · {record.task.status === "open" ? (it ? "da completare" : "open") : record.task.status}</small>}
            </div>
            <div className="inline-actions">
              {record.task?.status === "open" && <Button size="sm" variant="secondary" disabled={saving} onClick={() => void completeReminder(record)}>{it ? "Completa promemoria" : "Complete reminder"}</Button>}
              <Button size="sm" variant="secondary" onClick={() => editRecord(record)}>{it ? "Apri evento" : "Open event"}</Button>
            </div>
          </article>)}</div>}
      </Panel>

      <nav className="companion-section-tabs" role="tablist" aria-label={it ? "Sezioni cura e salute" : "Care and health sections"}>
        {sectionOptions.map((option) => <Button key={option.key} size="sm" variant={section === option.key ? "primary" : "secondary"} role="tab" aria-selected={section === option.key} onClick={() => setSection(option.key)}>{option.label}</Button>)}
      </nav>

      {section === "events" && <Panel className="companion-section-panel">
        <div className="companion-section-header"><div><h2>{it ? "Eventi e visite" : "Events & visits"}</h2><p>{it ? "Vaccinazioni, visite, antiparassitari, interventi, toelettatura e altri eventi sanitari." : "Vaccinations, visits, parasite prevention, surgery, grooming and other care events."}</p></div></div>
        <details className="companion-form-disclosure" open={eventFormOpen || Boolean(editingRecordId)}>
          <summary onClick={(event) => { event.preventDefault(); setEventFormOpen((open) => !open); }}>{editingRecordId ? (it ? "Modifica evento" : "Edit event") : (it ? "Registra evento o visita" : "Record an event or visit")}</summary>
          <form className="form-stack companion-event-form" onSubmit={(event) => void saveEvent(event)}>
            <div className="companion-event-common">
              <Field label={it ? "Tipo evento" : "Event type"}><Select value={kind} onChange={(event) => {
                const next = event.target.value as CareKind;
                setKind(next);
                if (next !== "medication") { setDosage(""); setFrequency(""); setTherapyStartAt(""); setTherapyEndAt(""); setIsOngoing(false); }
                if (next !== "vaccination" && next !== "parasite_prevention") setRecurrenceIntervalDays("");
              }}>{kinds.map((value) => <option key={value} value={value}>{kindLabel(value, it)}</option>)}</Select></Field>
              <Field label={it ? "Descrizione" : "Title"} required><Input required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
              <Field label={it ? "Data evento" : "Event date"} required><Input type="date" required value={occurredAt} onChange={(event) => setOccurredAt(event.target.value)} /></Field>
              <Field label={it ? "Prossima scadenza" : "Next due date"}><Input type="date" value={nextDueAt} onChange={(event) => setNextDueAt(event.target.value)} /><small>{it ? "È distinta dalla data in cui l'evento è avvenuto." : "This is separate from the date the event happened."}</small></Field>
              <Field label={it ? "Veterinario" : "Veterinarian"}><Input maxLength={160} value={provider} onChange={(event) => setProvider(event.target.value)} /></Field>
              <Field label={it ? "Struttura veterinaria" : "Veterinary clinic"}><Input maxLength={160} value={clinic} onChange={(event) => setClinic(event.target.value)} /></Field>
            </div>
            {(kind === "vaccination" || kind === "parasite_prevention") && <section className="companion-event-specific">
              <h3>{it ? "Richiamo e ricorrenza" : "Reminder and recurrence"}</h3>
              <Field label={it ? "Ripeti ogni (giorni)" : "Repeat every (days)"}><Input type="number" min={1} max={3650} placeholder={it ? "Vuoto per un richiamo singolo" : "Empty for a one-time reminder"} value={recurrenceIntervalDays} onChange={(event) => setRecurrenceIntervalDays(event.target.value)} /><small>{it ? "La prossima scadenza viene creata quando completi il promemoria." : "The next due date is created when you complete the reminder."}</small></Field>
            </section>}
            {kind === "medication" && <section className="companion-event-specific">
              <h3>{it ? "Dettagli della terapia" : "Therapy details"}</h3>
              <div className="companion-event-common">
                <Field label={it ? "Dosaggio" : "Dosage"}><Input maxLength={120} value={dosage} onChange={(event) => setDosage(event.target.value)} /></Field>
                <Field label={it ? "Frequenza" : "Frequency"}><Input maxLength={120} placeholder={it ? "es. 1 volta al giorno" : "e.g. once daily"} value={frequency} onChange={(event) => setFrequency(event.target.value)} /></Field>
                <Field label={it ? "Inizio terapia" : "Therapy start"}><Input type="date" value={therapyStartAt} onChange={(event) => setTherapyStartAt(event.target.value)} /></Field>
                <Field label={it ? "Fine terapia" : "Therapy end"}><Input type="date" value={therapyEndAt} onChange={(event) => setTherapyEndAt(event.target.value)} /><small>{it ? "Lascia vuoto per una terapia senza data fine." : "Leave empty for a therapy without an end date."}</small></Field>
              </div>
              <label className="companion-checkbox-field"><input type="checkbox" checked={isOngoing} onChange={(event) => setIsOngoing(event.target.checked)} /><span><strong>{it ? "Terapia continuativa attiva" : "Ongoing therapy"}</strong><small>{it ? "Resta nel riepilogo delle terapie finché non viene terminata." : "Remains in the active therapy summary until ended."}</small></span></label>
            </section>}
            <Field label={it ? "Note" : "Notes"}><Textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} /></Field>
            <div className="companion-form-actions">
              <Button type="submit" disabled={saving || !animalId}>{saving ? (it ? "Salvataggio…" : "Saving…") : editingRecordId ? (it ? "Salva modifiche" : "Save changes") : (it ? "Registra evento" : "Save event")}</Button>
              {editingRecordId && <Button type="button" variant="secondary" disabled={saving} onClick={() => { resetEventForm(); setEventFormOpen(false); }}>{it ? "Annulla modifica" : "Cancel edit"}</Button>}
            </div>
          </form>
        </details>

        <div className="companion-timeline-heading"><h3>{it ? "Timeline sanitaria" : "Medical timeline"}</h3><span>{eventHistory.length}</span></div>
        {eventHistory.length === 0 ? <p className="companion-muted">{it ? "Nessun evento sanitario registrato." : "No care events recorded."}</p> :
          <div className="companion-event-timeline">{eventHistory.map((record) => <article className="companion-event-card" key={record.id}>
            <div className="companion-event-card-heading"><div><Badge tone="neutral">{kindLabel(record.kind, it)}</Badge><strong>{record.title}</strong></div><time dateTime={record.occurredAt}>{formatDate(record.occurredAt, locale)}</time></div>
            <div className="companion-event-card-meta">
              {record.nextDueAt && <span>{it ? "Prossima scadenza: " : "Next due: "}{formatDate(record.nextDueAt, locale)}</span>}
              {(record.provider || record.clinic) && <span>{[record.provider, record.clinic].filter(Boolean).join(" · ")}</span>}
              {record.kind === "medication" && record.dosage && <span>{it ? "Dosaggio: " : "Dosage: "}{record.dosage}</span>}
              {record.kind === "medication" && record.frequency && <span>{it ? "Frequenza: " : "Frequency: "}{record.frequency}</span>}
              {record.kind === "medication" && record.isOngoing && <span>{it ? "Terapia continuativa attiva" : "Ongoing therapy"}</span>}
              {record.notes && <p>{record.notes}</p>}
              {record.task && <small>{it ? "Promemoria collegato" : "Reminder linked"} · {record.task.status}</small>}
            </div>
            <div className="inline-actions"><Button size="sm" variant="secondary" disabled={saving} onClick={() => editRecord(record)}>{it ? "Modifica" : "Edit"}</Button><Button size="sm" variant="danger" disabled={saving} onClick={() => void deleteRecord(record)}>{it ? "Elimina" : "Delete"}</Button></div>
          </article>)}</div>}

        {veterinaryHistory.length > 0 && <details className="companion-veterinary-history"><summary>{it ? "Storico veterinari e strutture" : "Veterinarian and clinic history"}</summary>
          <div className="companion-event-timeline">{veterinaryHistory.map((record) => <article className="companion-event-card" key={record.id}><strong>{record.provider || (it ? "Struttura veterinaria" : "Veterinary provider")}</strong><span>{record.clinic || (it ? "Struttura non indicata" : "Clinic not specified")} · {record.title}</span><time dateTime={record.occurredAt}>{formatDate(record.occurredAt, locale)}</time></article>)}</div>
        </details>}
      </Panel>}

      {section === "therapies" && <Panel className="companion-section-panel">
        <div className="companion-section-header"><div><h2>{it ? "Terapie attive" : "Active therapies"}</h2><p>{it ? "Sono mostrate le terapie segnate come continuative e non completate." : "Only therapies marked as ongoing and not completed are listed."}</p></div></div>
        {activeTherapies.length === 0 ? <p className="companion-muted">{it ? "Nessuna terapia continuativa attiva." : "No active ongoing therapies."}</p> :
          <div className="companion-therapy-list">{activeTherapies.map((therapy) => <article className="companion-therapy-card" key={therapy.id}>
            <div><Badge tone="success">{it ? "Continuativa" : "Ongoing"}</Badge><h3>{therapy.title}</h3></div>
            <dl><div><dt>{it ? "Dosaggio" : "Dosage"}</dt><dd>{therapy.dosage || "—"}</dd></div><div><dt>{it ? "Frequenza" : "Frequency"}</dt><dd>{therapy.frequency || "—"}</dd></div><div><dt>{it ? "Inizio" : "Start"}</dt><dd>{therapy.treatmentStartAt ? formatDate(therapy.treatmentStartAt, locale) : "—"}</dd></div><div><dt>{it ? "Fine" : "End"}</dt><dd>{therapy.treatmentEndAt ? formatDate(therapy.treatmentEndAt, locale) : (it ? "Aperta" : "Open")}</dd></div></dl>
            {(therapy.provider || therapy.clinic) && <p>{[therapy.provider, therapy.clinic].filter(Boolean).join(" · ")}</p>}
            {therapy.notes && <p>{therapy.notes}</p>}
            <div className="inline-actions"><Button size="sm" variant="secondary" onClick={() => editRecord(therapy)}>{it ? "Modifica terapia" : "Edit therapy"}</Button><Button size="sm" variant="secondary" disabled={saving} onClick={() => void finishTherapy(therapy)}>{it ? "Termina terapia" : "End therapy"}</Button></div>
          </article>)}</div>}
      </Panel>}

      {section === "weight" && <Panel className="companion-section-panel">
        <div className="companion-section-header"><div><h2>{it ? "Peso" : "Weight"}</h2><p>{it ? "Le pesate vengono archiviate in grammi dal servizio, ma mostrate qui in chilogrammi (kg)." : "Measurements are stored in grams by the service and displayed here in kilograms (kg)."}</p></div></div>
        <details className="companion-form-disclosure"><summary>{it ? "Registra una pesata" : "Record weight"}</summary>
          <form className="form-stack companion-weight-form" onSubmit={(event) => void addWeight(event)}>
            <Field label={it ? "Peso (kg)" : "Weight (kg)"} required><Input type="number" min="0.001" max="250" step="0.001" required value={weightKg} onChange={(event) => setWeightKg(event.target.value)} /></Field>
            <Field label={it ? "Data misurazione" : "Measurement date"} required><Input type="date" required value={weightDate} onChange={(event) => setWeightDate(event.target.value)} /></Field>
            <Field label={it ? "Note" : "Notes"}><Textarea rows={2} maxLength={5000} value={weightNotes} onChange={(event) => setWeightNotes(event.target.value)} /></Field>
            <Button type="submit" disabled={saving}>{it ? "Registra peso" : "Save weight"}</Button>
          </form>
        </details>
        {weights.length > 0 ? <>
          <div className="companion-weight-summary"><div><span>{it ? "Ultima pesata" : "Latest weight"}</span><strong>{(Number(weights[0]!.weightG) / 1000).toFixed(3)} kg</strong><small>{formatDate(weights[0]!.measuredAt, locale)}</small></div><div><span>{it ? "Minimo registrato" : "Recorded minimum"}</span><strong>{weightMin.toFixed(3)} kg</strong></div><div><span>{it ? "Massimo registrato" : "Recorded maximum"}</span><strong>{weightMax.toFixed(3)} kg</strong></div></div>
          <div className="ecosys-trend companion-weight-chart"><svg viewBox="0 0 600 132" role="img" aria-label={it ? "Andamento del peso in chilogrammi" : "Weight trend in kilograms"}><path d="M8 16H592 M8 64H592 M8 112H592" stroke="currentColor" opacity=".15" fill="none" /><path d={weightPath} stroke="currentColor" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />{weightPoints.map((point, index) => <circle key={index} cx={point.x} cy={point.y} r="3" fill="currentColor" />)}</svg></div>
          <div className="companion-weight-history">{[...weights].sort((a, b) => new Date(b.measuredAt).getTime() - new Date(a.measuredAt).getTime()).map((weight) => <article key={weight.id}><strong>{(Number(weight.weightG) / 1000).toFixed(3)} kg</strong><time dateTime={weight.measuredAt}>{formatDate(weight.measuredAt, locale)}</time>{weight.notes && <p>{weight.notes}</p>}</article>)}</div>
        </> : <p className="companion-muted">{it ? "Nessuna pesata registrata." : "No weight measurements yet."}</p>}
      </Panel>}

      {section === "diary" && <CompanionCareExtras animalId={animalId} locale={locale} section="diary" />}
      {section === "documents" && <Panel className="companion-section-panel">
        <div className="companion-section-header"><div><h2>{it ? "Assicurazioni e documenti" : "Insurance & documents"}</h2><p>{it ? "Documenti sanitari caricati e scadenze assicurative o documentali." : "Uploaded medical records and insurance or document expiry dates."}</p></div></div>
        <details className="companion-form-disclosure"><summary>{it ? "Carica documento sanitario" : "Upload a medical document"}</summary>
          <form className="form-stack companion-document-form" onSubmit={(event) => void uploadDocument(event)}>
            <Field label={it ? "Tipo documento" : "Document type"}><Select value={documentCategory} onChange={(event) => setDocumentCategory(event.target.value)}><option value="veterinary_report">{it ? "Referto" : "Veterinary report"}</option><option value="prescription">{it ? "Ricetta" : "Prescription"}</option><option value="certificate">{it ? "Certificato" : "Certificate"}</option><option value="invoice">{it ? "Fattura" : "Invoice"}</option></Select></Field>
            <Field label={it ? "File (PDF/JPG/PNG/WebP, massimo 10 MB)" : "File (PDF/JPG/PNG/WebP, maximum 10 MB)"}>
              <input className="companion-file-input" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => setDocumentFile(event.target.files?.[0] ?? null)} />
              <small>{it ? "Dimensione massima: 10 MB. Formati accettati: PDF, JPG, PNG e WebP." : "Maximum size: 10 MB. Accepted formats: PDF, JPG, PNG and WebP."}</small>
              {documentFile && <span className="companion-selected-file">{documentFile.name} · {(documentFile.size / 1024 / 1024).toFixed(2)} MB</span>}
            </Field>
            <Button type="submit" disabled={saving || !documentFile}>{it ? "Carica documento" : "Upload document"}</Button>
          </form>
        </details>
        {documents.length === 0 ? <p className="companion-muted">{it ? "Nessun documento sanitario caricato." : "No medical documents uploaded."}</p> :
          <div className="companion-document-list">{documents.map((document) => <article className="companion-document-card" key={document.id}>
            <div><strong>{document.originalFilename}</strong><span>{documentLabel(document.category, it)}</span></div>
            <div className="companion-document-meta"><span>{it ? "Caricato il " : "Uploaded "}{formatDate(document.createdAt, locale)}</span><span>{(Number(document.sizeBytes) / 1024).toFixed(0)} KB</span></div>
            <div className="inline-actions"><Button size="sm" onClick={() => void api.download(`/documents/${encodeURIComponent(document.id)}/download`, document.originalFilename)}>{it ? "Scarica" : "Download"}</Button><Button size="sm" variant="danger" disabled={saving} onClick={() => void deleteDocument(document)}>{it ? "Elimina" : "Delete"}</Button></div>
          </article>)}</div>}
        <CompanionCareExtras animalId={animalId} locale={locale} section="policies" />
      </Panel>}
    </>}
  </div>;
}
