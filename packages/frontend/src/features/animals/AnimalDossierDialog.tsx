import { useEffect, useMemo, useState } from "react";
import { api, ApiError } from "../../lib/api";
import type { Locale } from "../../lib/domain";
import { qrMatrix } from "../../lib/qr";
import { Alert, Button, LoadingState, Modal } from "../../components/ui";
import "./AnimalDossierDialog.css";

type Parent = {
  id: string; name: string; species: string; sex: string; morph: string | null;
  birthDate: string | null; motherAnimalId: string | null; fatherAnimalId: string | null;
  originType: string | null; originPlace: string | null; previousBreeder: string | null; geneticsNotes: string | null;
};
type DossierAnimal = Parent & {
  identifier: string | null; category: string; birthDateEstimated: boolean; acquiredDate: string | null;
  collectionEntryDate: string | null; originDescription: string | null; previousOwner: string | null;
  photoUrl: string | null; motherDescription: string | null; fatherDescription: string | null;
  mother: Parent | null; father: Parent | null;
  identifiers: Array<{ identifierType: string; value: string }>;
};
type Feeding = {
  id: string; outcome: string; foodType: string | null; foodSize: string | null; foodWeightG: string | number | null;
  preyState: string; inventoryItem: { name: string } | null; notes: string | null; session: { performedAt: string };
};
type Weight = { id: string; measuredAt: string; weightG: string | number; notes: string | null };
type Shed = { id: string; occurredAt: string; outcome: string; notes: string | null };
type DocumentRecord = { id: string; originalFilename: string; mimeType: string; category: string; note: string | null; expiresAt: string | null; createdAt: string };
type HealthRecord = {
  id: string; recordType: string; status: string; occurredAt: string; title: string; symptoms: string | null;
  diagnosis: string | null; suspectedCondition: string | null; veterinarian: string | null; clinic: string | null;
  medication: string | null; dosage: string | null; frequency: string | null; treatmentStartAt: string | null;
  treatmentEndAt: string | null; nextDueAt: string | null; notes: string | null;
};
type GeneticTrait = {
  id: string; traitName: string; traitValue: string; genotype: string | null; observedPhenotype: string | null;
  confirmedGenotype: string | null; theoreticalGenotype: string | null; inheritanceMode: string | null;
  certainty: string; confidenceNote: string | null;
};
type DossierData = {
  animal: DossierAnimal;
  ancestors: Array<Parent & { generation: number }>;
  feedings: Feeding[]; weights: Weight[]; sheds: Shed[]; documents: DocumentRecord[];
  healthRecords: HealthRecord[]; geneticTraits: GeneticTrait[];
  publicShare: { url: string; visibleFields: unknown[] } | null;
  recordLimits: Record<string, number>;
};
type Selection = { feedings: string[]; weights: string[]; sheds: string[]; documents: string[]; health: string[]; genetics: string[] };

const emptySelection: Selection = { feedings: [], weights: [], sheds: [], documents: [], health: [], genetics: [] };
const dateLabel = (value: string | null | undefined, locale: Locale) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(locale === "it" ? "it-IT" : "en-GB");
};
const text = (value: unknown) => value === null || value === undefined || value === "" ? "" : String(value);
const escapeHtml = (value: unknown) => text(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] ?? char));
const numberLabel = (value: string | number, locale: Locale, suffix: string) => Number(value).toLocaleString(locale === "it" ? "it-IT" : "en-GB", { maximumFractionDigits: 2 }) + " " + suffix;

function qrSvg(url: string): string {
  const matrix = qrMatrix(url);
  const padding = 4;
  const size = matrix.length + padding * 2;
  const blocks = matrix.flatMap((row, y) => row.map((dark, x) => dark ? "M" + (x + padding) + " " + (y + padding) + "h1v1h-1z" : "")).join("");
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + " " + size + '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="' + blocks + '" fill="#183a34"/></svg>';
}
function section(title: string, body: string): string {
  return body ? '<section><h2>' + escapeHtml(title) + '</h2>' + body + '</section>' : "";
}
function field(label: string, value: unknown): string {
  const content = escapeHtml(value);
  return content ? '<div class="field"><span>' + escapeHtml(label) + '</span><strong>' + content + '</strong></div>' : "";
}
function table(headers: string[], rows: string[][]): string {
  if (!rows.length) return "";
  return '<table><thead><tr>' + headers.map((header) => '<th>' + escapeHtml(header) + '</th>').join("") + '</tr></thead><tbody>' +
    rows.map((row) => '<tr>' + row.map((cell) => '<td>' + escapeHtml(cell) + '</td>').join("") + '</tr>').join("") + '</tbody></table>';
}

export function AnimalDossierDialog({ animalId, animalName, locale, onClose, onManagePublicShare }: {
  animalId: string; animalName: string; locale: Locale; onClose: () => void; onManagePublicShare: () => void;
}) {
  const en = locale === "en";
  const [data, setData] = useState<DossierData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [includeProfile, setIncludeProfile] = useState(true);
  const [includePhoto, setIncludePhoto] = useState(true);
  const [includeOrigin, setIncludeOrigin] = useState(true);
  const [includeParents, setIncludeParents] = useState(true);
  const [includeGeneticNotes, setIncludeGeneticNotes] = useState(true);
  const [includeQr, setIncludeQr] = useState(false);
  const [records, setRecords] = useState<Selection>(emptySelection);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api.get<DossierData>("/animals/" + encodeURIComponent(animalId) + "/dossier")
      .then((result) => { if (active) setData(result); })
      .catch((reason) => { if (active) setError(reason instanceof ApiError ? reason.message : (en ? "The dossier data could not be loaded." : "Non è stato possibile caricare i dati del dossier.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [animalId, en]);

  const recordSources = useMemo(() => ({
    feedings: data?.feedings ?? [], weights: data?.weights ?? [], sheds: data?.sheds ?? [],
    documents: data?.documents ?? [], health: data?.healthRecords ?? [], genetics: data?.geneticTraits ?? [],
  }), [data]);

  function selectAll(kind: keyof Selection, checked: boolean) {
    setRecords((current) => ({ ...current, [kind]: checked ? recordSources[kind].map((item) => item.id) : [] }));
  }
  function toggleRecord(kind: keyof Selection, id: string, checked: boolean) {
    setRecords((current) => ({
      ...current,
      [kind]: checked ? [...current[kind], id] : current[kind].filter((value) => value !== id),
    }));
  }

  function buildDocument(): string {
    if (!data) return "";
    const animal = data.animal;
    const sections: string[] = [];
    if (includeProfile) {
      sections.push(section(en ? "Animal identification" : "Dati anagrafici", [
        field(en ? "Name" : "Nome", animal.name), field(en ? "Identifier" : "Codice identificativo", animal.identifier),
        field(en ? "Species" : "Specie", animal.species), field(en ? "Category" : "Categoria", animal.category),
        field(en ? "Sex" : "Sesso", animal.sex), ...animal.identifiers.map((item) => field(item.identifierType, item.value)),
      ].join("")));
    }
    if (includePhoto && animal.photoUrl) {
      const photoUrl = new URL(animal.photoUrl, window.location.origin).toString();
      sections.push(section(en ? "Photo" : "Foto", '<div class="photo-frame"><img src="' + escapeHtml(photoUrl) + '" alt="' + escapeHtml(animal.name) + '"></div>'));
    }
    if (includeOrigin) {
      sections.push(section(en ? "Birth and provenance" : "Nascita e provenienza", [
        field(en ? "Birth date" : "Data di nascita", dateLabel(animal.birthDate, locale) + (animal.birthDateEstimated ? (en ? " (estimated)" : " (stimata)") : "")),
        field(en ? "Acquired on" : "Data acquisizione", dateLabel(animal.acquiredDate, locale)),
        field(en ? "Entered the collection" : "Ingresso in allevamento", dateLabel(animal.collectionEntryDate, locale)),
        field(en ? "Origin type" : "Tipo provenienza", animal.originType), field(en ? "Origin place" : "Luogo provenienza", animal.originPlace),
        field(en ? "Previous owner" : "Proprietario precedente", animal.previousOwner),
        field(en ? "Previous breeder" : "Allevatore precedente", animal.previousBreeder),
        field(en ? "Origin notes" : "Note provenienza", animal.originDescription),
      ].join("")));
    }
    if (includeParents) {
      const direct = [["Mother", animal.mother, animal.motherDescription], ["Father", animal.father, animal.fatherDescription]].map(([label, parent, description]) => {
        const p = parent as Parent | null;
        return '<article class="parent"><strong>' + escapeHtml(en ? label : label === "Mother" ? "Madre" : "Padre") + '</strong><span>' +
          escapeHtml(p?.name ?? description ?? (en ? "Not recorded" : "Non registrato")) + '</span>' +
          (p ? '<small>' + escapeHtml([p.species, p.sex, p.morph].filter(Boolean).join(" · ")) + '</small>' : "") + '</article>';
      }).join("");
      const generations = Array.from({ length: 5 }, (_, index) => {
        const items = data.ancestors.filter((parent) => parent.generation === index + 2);
        return items.length ? '<li><strong>' + (en ? "Generation " : "Generazione ") + (index + 2) + '</strong><ul>' +
          items.map((parent) => '<li>' + escapeHtml(parent.name) + ' · ' + escapeHtml([parent.species, parent.sex, parent.morph].filter(Boolean).join(" / ")) + '</li>').join("") + '</ul></li>' : "";
      }).join("");
      sections.push(section(en ? "Parents and recorded ancestry" : "Genitori e genealogia registrata", '<div class="parents">' + direct + '</div>' +
        (generations ? '<ul class="ancestry">' + generations + '</ul>' : "") +
        '<p class="note">' + escapeHtml(en ? "Only parent links present in this Vivarqo account are shown; missing ancestors are not inferred." : "Sono mostrati solo i legami genealogici registrati in Vivarqo; gli antenati mancanti non vengono dedotti.") + '</p>'));
    }
    if (includeGeneticNotes) {
      sections.push(section(en ? "Declared morph and genetics" : "Morph e informazioni genetiche dichiarate", [
        field(en ? "Morph" : "Morph", animal.morph), field(en ? "Genetic notes" : "Note genetiche", animal.geneticsNotes),
      ].join("")));
    }
    const selectedTraits = data.geneticTraits.filter((item) => records.genetics.includes(item.id));
    if (selectedTraits.length) {
      sections.push(section(en ? "Recorded genetic traits" : "Tratti genetici registrati", table(
        [en ? "Trait" : "Carattere", en ? "Value / phenotype" : "Valore / fenotipo", en ? "Genotype" : "Genotipo", en ? "Inheritance" : "Ereditarietà", en ? "Evidence" : "Attendibilità"],
        selectedTraits.map((item) => [item.traitName, item.observedPhenotype || item.traitValue, item.confirmedGenotype || item.genotype || item.theoreticalGenotype || "—", item.inheritanceMode || "—", [item.certainty, item.confidenceNote].filter(Boolean).join(": ")]),
      ) + '<p class="note">' + escapeHtml(en ? "Genetic data are breeder declarations and are not an independent laboratory verification." : "I dati genetici sono dichiarazioni dell'allevatore e non costituiscono una verifica di laboratorio indipendente.") + '</p>'));
    }
    const feedings = data.feedings.filter((item) => records.feedings.includes(item.id));
    if (feedings.length) sections.push(section(en ? "Selected feeding history" : "Storico alimentare selezionato", table(
      [en ? "Date" : "Data", en ? "Outcome" : "Esito", en ? "Food" : "Alimento", en ? "Size / weight" : "Taglia / peso", en ? "Notes" : "Note"],
      feedings.map((item) => [dateLabel(item.session.performedAt, locale), item.outcome, item.foodType || item.inventoryItem?.name || "—",
        [item.foodSize, item.foodWeightG ? numberLabel(item.foodWeightG, locale, "g") : ""].filter(Boolean).join(" · "), item.notes || "—"]),
    )));
    const weights = data.weights.filter((item) => records.weights.includes(item.id));
    if (weights.length) sections.push(section(en ? "Weight history" : "Storico pesi", table(
      [en ? "Date" : "Data", en ? "Weight" : "Peso", en ? "Notes" : "Note"],
      weights.map((item) => [dateLabel(item.measuredAt, locale), numberLabel(item.weightG, locale, "g"), item.notes || "—"]),
    )));
    const sheds = data.sheds.filter((item) => records.sheds.includes(item.id));
    if (sheds.length) sections.push(section(en ? "Shedding history" : "Storico mute", table(
      [en ? "Date" : "Data", en ? "Outcome" : "Esito", en ? "Notes" : "Note"],
      sheds.map((item) => [dateLabel(item.occurredAt, locale), item.outcome, item.notes || "—"]),
    )));
    const health = data.healthRecords.filter((item) => records.health.includes(item.id));
    if (health.length) sections.push(section(en ? "Selected health information" : "Informazioni sanitarie selezionate", health.map((item) =>
      '<article class="record"><h3>' + escapeHtml(item.title) + '</h3><div class="record-meta">' +
      escapeHtml(dateLabel(item.occurredAt, locale) + " · " + item.recordType + " · " + item.status) + '</div><div class="fields">' +
      field(en ? "Symptoms" : "Sintomi", item.symptoms) + field(en ? "Diagnosis" : "Diagnosi", item.diagnosis) +
      field(en ? "Suspected condition" : "Sospetto", item.suspectedCondition) + field(en ? "Veterinarian" : "Veterinario", item.veterinarian) +
      field(en ? "Clinic" : "Clinica", item.clinic) + field(en ? "Medication" : "Farmaco", item.medication) +
      field(en ? "Dosage" : "Dosaggio", item.dosage) + field(en ? "Frequency" : "Frequenza", item.frequency) +
      field(en ? "Treatment period" : "Periodo trattamento", [dateLabel(item.treatmentStartAt, locale), dateLabel(item.treatmentEndAt, locale)].filter((value) => value !== "—").join(" – ")) +
      field(en ? "Next check" : "Prossimo controllo", dateLabel(item.nextDueAt, locale)) + field(en ? "Notes" : "Note", item.notes) + '</div></article>'
    ).join("")));
    const documents = data.documents.filter((item) => records.documents.includes(item.id));
    if (documents.length) sections.push(section(en ? "Document index" : "Indice documentale", table(
      [en ? "File" : "File", en ? "Category" : "Categoria", en ? "Uploaded" : "Caricato", en ? "Expires" : "Scadenza", en ? "Notes" : "Note"],
      documents.map((item) => [item.originalFilename, item.category, dateLabel(item.createdAt, locale), dateLabel(item.expiresAt, locale), item.note || "—"]),
    ) + '<p class="note">' + escapeHtml(en ? "This dossier contains document references and metadata, not copies of the original private files." : "Il dossier contiene riferimenti e metadati dei documenti, non copie dei file privati originali.") + '</p>'));
    if (includeQr && data.publicShare?.url) {
      const qr = btoa(qrSvg(data.publicShare.url));
      sections.push(section(en ? "Public profile QR" : "QR della scheda pubblica", '<div class="qr"><img src="data:image/svg+xml;base64,' + qr +
        '" alt="QR code"><div><strong>' + escapeHtml(en ? "Scan to open the public animal profile" : "Scansiona per aprire la scheda pubblica dell’animale") + '</strong><p>' +
        escapeHtml(en ? "The public page shows only fields enabled in the public-sharing settings. Private history and documents are not published." : "La pagina pubblica mostra soltanto i campi abilitati nelle impostazioni di condivisione. Storico privato e documenti non vengono pubblicati.") +
        '</p><a href="' + escapeHtml(data.publicShare.url) + '">' + escapeHtml(data.publicShare.url) + '</a></div></div>'));
    }
    const title = en ? "Animal dossier" : "Dossier animale";
    const generated = new Date().toLocaleString(en ? "en-GB" : "it-IT");
    const pageTitle = title + " — " + animal.name;
    return '<!doctype html><html lang="' + locale + '"><head><meta charset="utf-8"><title>' + escapeHtml(pageTitle) + '</title><style>' +
      '@page{size:A4;margin:16mm 14mm}*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#202b27;font-size:10pt;line-height:1.45;margin:0}header{border-bottom:3px solid #315d50;padding-bottom:12px;margin-bottom:18px}header .brand{font-size:9pt;letter-spacing:.18em;color:#52766b;font-weight:700}h1{font-size:25pt;margin:5px 0 0}header p{margin:4px 0 0;color:#62736d;font-size:9pt}section{margin:18px 0;break-inside:avoid}h2{font-size:15pt;color:#315d50;border-bottom:1px solid #cbd6d0;padding-bottom:5px;margin:0 0 10px}h3{font-size:11pt;margin:0 0 4px}.fields{display:grid;grid-template-columns:1fr 1fr;gap:8px}.field{display:grid;gap:2px;min-width:0}.field span,.record-meta{font-size:8pt;color:#64756e}.field strong{font-size:10pt;overflow-wrap:anywhere}.photo-frame{max-width:82mm;max-height:70mm;overflow:hidden}.photo-frame img{max-width:100%;max-height:70mm;object-fit:contain}.parents{display:grid;grid-template-columns:1fr 1fr;gap:10px}.parent{display:grid;gap:3px;padding:8px;border:1px solid #d5ded9;border-radius:6px}.parent small{color:#64756e}.ancestry{padding-left:20px}.ancestry ul{margin:3px 0 8px;padding-left:18px}table{width:100%;border-collapse:collapse;font-size:8.5pt}th,td{text-align:left;vertical-align:top;padding:6px 5px;border-bottom:1px solid #dce3df;overflow-wrap:anywhere}th{background:#edf2ef;color:#315d50}.record{padding:10px 0;border-bottom:1px solid #dce3df;break-inside:avoid}.record .fields{margin-top:7px}.note{font-size:8pt;color:#64756e}.qr{display:flex;gap:15px;align-items:center}.qr img{width:42mm;height:42mm}.qr p{font-size:9pt}.qr a{font-size:8pt;overflow-wrap:anywhere}footer{margin-top:25px;padding-top:8px;border-top:1px solid #cbd6d0;color:#65756f;font-size:8pt}button{display:none}' +
      '</style></head><body><header><div class="brand">VIVARQO</div><h1>' + escapeHtml(pageTitle) + '</h1><p>' + escapeHtml((en ? "Prepared on " : "Generato il ") + generated) + '</p></header>' +
      sections.join("") + '<footer>' + escapeHtml(en ? "Generated from information recorded by the account owner. This document is not a veterinary certificate or an independent verification of declared information." : "Generato dai dati registrati dal titolare dell’account. Il documento non è un certificato veterinario né una verifica indipendente delle informazioni dichiarate.") + '</footer>' +
      '</body></html>';
  }

  function exportPdf() {
    if (!data) return;
    if (!includeProfile && !(includePhoto && Boolean(data.animal.photoUrl)) && !includeOrigin && !includeParents && !includeGeneticNotes &&
      !includeQr && Object.values(records).every((values) => values.length === 0)) {
      setMessage(en ? "Select at least one section or record." : "Seleziona almeno una sezione o un record.");
      return;
    }
    const popup = window.open("", "_blank");
    if (!popup) {
      setMessage(en ? "The browser blocked the print window. Allow pop-ups and retry." : "Il browser ha bloccato la finestra di stampa. Consenti i popup e riprova.");
      return;
    }
    popup.document.open();
    popup.document.write(buildDocument());
    popup.document.close();
    const images = Array.from(popup.document.images);
    void Promise.all(images.map((image) => image.complete ? Promise.resolve() : new Promise<void>((resolve) => {
      image.addEventListener("load", () => resolve(), { once: true });
      image.addEventListener("error", () => resolve(), { once: true });
    }))).then(() => {
      if (popup.closed) return;
      popup.focus();
      popup.print();
    });
    setMessage(en ? "In the print dialog, choose Save as PDF." : "Nella finestra di stampa scegli Salva come PDF.");
  }

  const recordGroups: Array<{ key: keyof Selection; title: string; items: Array<{ id: string; label: string; date: string }> }> = [
    { key: "feedings", title: en ? "Feeding history" : "Storico alimentare", items: recordSources.feedings.map((item) => ({ id: item.id, date: dateLabel(item.session.performedAt, locale), label: [item.outcome, item.foodType || item.inventoryItem?.name || ""].filter(Boolean).join(" · ") })) },
    { key: "weights", title: en ? "Weight measurements" : "Pesate", items: recordSources.weights.map((item) => ({ id: item.id, date: dateLabel(item.measuredAt, locale), label: numberLabel(item.weightG, locale, "g") })) },
    { key: "sheds", title: en ? "Shed records" : "Mute", items: recordSources.sheds.map((item) => ({ id: item.id, date: dateLabel(item.occurredAt, locale), label: item.outcome })) },
    { key: "health", title: en ? "Health information" : "Informazioni sanitarie", items: recordSources.health.map((item) => ({ id: item.id, date: dateLabel(item.occurredAt, locale), label: item.title + " · " + item.status })) },
    { key: "documents", title: en ? "Documents" : "Documenti", items: recordSources.documents.map((item) => ({ id: item.id, date: dateLabel(item.createdAt, locale), label: item.originalFilename + " · " + item.category })) },
    { key: "genetics", title: en ? "Genetic traits" : "Tratti genetici", items: recordSources.genetics.map((item) => ({ id: item.id, date: "", label: item.traitName + ": " + item.traitValue + " · " + item.certainty })) },
  ];

  return <Modal title={(en ? "Export animal dossier — " : "Dossier PDF — ") + animalName} onClose={onClose} className="animal-dossier-modal">
    {loading ? <LoadingState /> : error ? <Alert tone="danger">{error}</Alert> : !data ? <Alert tone="warning">{en ? "No dossier data available." : "Nessun dato disponibile per il dossier."}</Alert> : (
      <div className="animal-dossier-content">
        <p className="animal-dossier-intro">{en ? "Choose exactly which details to include. Nothing is published automatically: the PDF is generated privately in this browser." : "Scegli esattamente quali informazioni includere. Non viene pubblicato nulla in automatico: il PDF viene generato privatamente in questo browser."}</p>
        <p className="animal-dossier-limit-note">{en ? "The selection lists up to the latest 100 records per section." : "Per ogni sezione sono selezionabili fino agli ultimi 100 record registrati."}</p>
        {message && <Alert tone="info">{message}</Alert>}
        <fieldset className="dossier-section-options">
          <legend>{en ? "Profile information" : "Informazioni della scheda"}</legend>
          <label><input type="checkbox" checked={includeProfile} onChange={(event) => setIncludeProfile(event.target.checked)} />{en ? "Identification data (name, code, species, sex)" : "Dati anagrafici (nome, codice, specie, sesso)"}</label>
          <label><input type="checkbox" checked={includePhoto && Boolean(data.animal.photoUrl)} disabled={!data.animal.photoUrl} onChange={(event) => setIncludePhoto(event.target.checked)} />{en ? "Animal photo" : "Foto dell’animale"}</label>
          <label><input type="checkbox" checked={includeOrigin} onChange={(event) => setIncludeOrigin(event.target.checked)} />{en ? "Birth date and provenance" : "Data di nascita e provenienza"}</label>
          <label><input type="checkbox" checked={includeParents} onChange={(event) => setIncludeParents(event.target.checked)} />{en ? "Parents and recorded ancestry (up to 6 generations)" : "Genitori e genealogia registrata (fino a 6 generazioni)"}</label>
          <label><input type="checkbox" checked={includeGeneticNotes} onChange={(event) => setIncludeGeneticNotes(event.target.checked)} />{en ? "Morph and declared genetics notes" : "Morph e note genetiche dichiarate"}</label>
          {data.publicShare?.url ? (
            <label><input type="checkbox" checked={includeQr} onChange={(event) => setIncludeQr(event.target.checked)} />{en ? "QR code to the existing public profile" : "QR code della scheda pubblica esistente"}</label>
          ) : (
            <div className="dossier-public-notice"><p>{en ? "No active public profile exists. The dossier will not create one or expose private data." : "Non esiste una scheda pubblica attiva. Il dossier non la crea e non espone dati privati."}</p>
              <Button size="sm" variant="secondary" onClick={onManagePublicShare}>{en ? "Configure public profile" : "Configura scheda pubblica"}</Button>
            </div>
          )}
        </fieldset>
        <div className="dossier-record-groups">
          {recordGroups.map((group) => (
            <fieldset className="dossier-record-group" key={group.key}>
              <legend>{group.title} <span>({records[group.key].length}/{group.items.length})</span></legend>
              {group.items.length === 0 ? <p>{en ? "No records available." : "Nessun record disponibile."}</p> : (
                <>
                  <div className="dossier-selection-actions">
                    <button type="button" onClick={() => selectAll(group.key, true)}>{en ? "Select all" : "Seleziona tutti"}</button>
                    <button type="button" onClick={() => selectAll(group.key, false)}>{en ? "Clear" : "Deseleziona"}</button>
                  </div>
                  <div className="dossier-record-options">
                    {group.items.map((item) => (
                      <label key={item.id}>
                        <input type="checkbox" checked={records[group.key].includes(item.id)} onChange={(event) => toggleRecord(group.key, item.id, event.target.checked)} />
                        <span><strong>{item.label}</strong>{item.date && <small>{item.date}</small>}</span>
                      </label>
                    ))}
                  </div>
                </>
              )}
            </fieldset>
          ))}
        </div>
        <p className="animal-dossier-disclaimer">{en ? "Document files are listed by name and metadata; the original private files are not embedded. Medical and genetic information is included only when you select its records. A public QR opens the existing public page, whose allowlist remains separate from this PDF." : "I documenti sono riportati come elenco con nome e metadati; i file privati originali non vengono incorporati. Le informazioni sanitarie e genetiche sono incluse solo quando selezioni i relativi record. Il QR pubblico apre la pagina pubblica esistente, la cui allowlist resta separata da questo PDF."}</p>
        <div className="modal-actions"><Button variant="secondary" onClick={onClose}>{en ? "Cancel" : "Annulla"}</Button><Button onClick={exportPdf} disabled={!data}>{en ? "Generate PDF" : "Genera PDF"}</Button></div>
      </div>
    )}
  </Modal>;
}
