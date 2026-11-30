import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../../lib/api";
import type { Locale } from "../../lib/domain";
import { Alert, Button, Field, Input, Panel, PanelHeader, Select, Textarea, useToast } from "../../components/ui";

type Template = { id: string; name: string; category: string; species: string; defaults: Record<string, unknown> };
type CustomField = { id: string; category: string; speciesTemplateId?: string | null; key: string; label: string; fieldType: string; options?: string[] | null; unit?: string | null };
type AnimalTag = { id: string; name: string; color: string; _count?: { assignments: number } };

const categories = ["reptiles", "fish", "birds", "dogs_cats"];
const categoryLabel = (value: string, it: boolean) => ({
  reptiles: it ? "Rettili" : "Reptiles",
  fish: it ? "Pesci" : "Fish",
  birds: it ? "Uccelli" : "Birds",
  dogs_cats: it ? "Cani e gatti" : "Dogs and cats",
}[value] ?? value);

export function AnimalProductivityPanel({ locale, onChange }: { locale: Locale; onChange?: () => void }) {
  const it = locale === "it";
  const [templates, setTemplates] = useState<Template[]>([]);
  const [fields, setFields] = useState<CustomField[]>([]);
  const [tags, setTags] = useState<AnimalTag[]>([]);
  const [templateName, setTemplateName] = useState("");
  const [templateSpecies, setTemplateSpecies] = useState("");
  const [templateCategory, setTemplateCategory] = useState("reptiles");
  const [templateDefaults, setTemplateDefaults] = useState('{"feedingIntervalDays": 14}');
  const [fieldCategory, setFieldCategory] = useState("reptiles");
  const [fieldTemplateId, setFieldTemplateId] = useState("");
  const [fieldKey, setFieldKey] = useState("");
  const [fieldLabel, setFieldLabel] = useState("");
  const [fieldType, setFieldType] = useState("text");
  const [fieldOptions, setFieldOptions] = useState("");
  const [fieldUnit, setFieldUnit] = useState("");
  const [tagName, setTagName] = useState("");
  const [tagColor, setTagColor] = useState("#64748b");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { toast, show } = useToast();

  async function reload() {
    const [templateResult, fieldResult, tagResult] = await Promise.all([
      api.get<{ templates: Template[] }>("/animal-productivity/templates"),
      api.get<{ fields: CustomField[] }>("/animal-productivity/custom-fields"),
      api.get<{ tags: AnimalTag[] }>("/animal-productivity/tags"),
    ]);
    setTemplates(templateResult.templates);
    setFields(fieldResult.fields);
    setTags(tagResult.tags);
  }
  useEffect(() => {
    let active = true;
    Promise.all([
      api.get<{ templates: Template[] }>("/animal-productivity/templates"),
      api.get<{ fields: CustomField[] }>("/animal-productivity/custom-fields"),
      api.get<{ tags: AnimalTag[] }>("/animal-productivity/tags"),
    ]).then(([templateResult, fieldResult, tagResult]) => {
      if (!active) return;
      setTemplates(templateResult.templates);
      setFields(fieldResult.fields);
      setTags(tagResult.tags);
    }).catch((reason) => {
      if (active) setError(reason instanceof ApiError ? reason.message : (it ? "Impossibile caricare le configurazioni." : "Unable to load productivity settings."));
    });
    return () => { active = false; };
  }, [it]);

  async function createTemplate(event: FormEvent) {
    event.preventDefault();
    let defaults: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(templateDefaults);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not-object");
      defaults = parsed as Record<string, unknown>;
    } catch {
      setError(it ? "I suggerimenti del modello devono essere un oggetto JSON valido." : "Template suggestions must be a valid JSON object.");
      return;
    }
    setBusy(true); setError("");
    try {
      await api.post("/animal-productivity/templates", { name: templateName, category: templateCategory, species: templateSpecies, defaults });
      setTemplateName(""); setTemplateSpecies(""); await reload(); onChange?.();
      show(it ? "Modello specie salvato." : "Species template saved.");
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : (it ? "Salvataggio non riuscito." : "Unable to save template.")); }
    finally { setBusy(false); }
  }
  async function createField(event: FormEvent) {
    event.preventDefault();
    const options = fieldOptions.split("\n").map((value) => value.trim()).filter(Boolean);
    setBusy(true); setError("");
    try {
      await api.post("/animal-productivity/custom-fields", {
        category: fieldCategory, speciesTemplateId: fieldTemplateId || null,
        key: fieldKey, label: fieldLabel, fieldType,
        ...(options.length ? { options } : {}), unit: fieldUnit || null, isSearchable: true, isRequired: false,
      });
      setFieldKey(""); setFieldLabel(""); setFieldOptions(""); setFieldUnit(""); await reload(); onChange?.();
      show(it ? "Campo personalizzato creato." : "Custom field created.");
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : (it ? "Creazione del campo non riuscita." : "Unable to create custom field.")); }
    finally { setBusy(false); }
  }
  async function createTag(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      await api.post("/animal-productivity/tags", { name: tagName, color: tagColor });
      setTagName(""); await reload(); onChange?.();
      show(it ? "Etichetta creata." : "Tag created.");
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : (it ? "Creazione etichetta non riuscita." : "Unable to create tag.")); }
    finally { setBusy(false); }
  }
  async function editTemplate(item: Template) {
    const name = window.prompt(it ? "Nome del modello" : "Template name", item.name);
    if (name === null) return;
    let defaults: Record<string, unknown> = item.defaults ?? {};
    const raw = window.prompt(
      it ? "Suggerimenti del modello in formato JSON" : "Template suggestions as JSON",
      JSON.stringify(defaults, null, 2),
    );
    if (raw === null) return;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not-object");
      defaults = parsed as Record<string, unknown>;
    } catch {
      setError(it ? "I suggerimenti devono essere un oggetto JSON valido." : "Suggestions must be a valid JSON object.");
      return;
    }
    setBusy(true); setError("");
    try {
      await api.patch("/animal-productivity/templates/" + item.id, { name: name.trim(), defaults });
      await reload(); onChange?.();
      show(it ? "Modello aggiornato." : "Template updated.");
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : (it ? "Modifica modello non riuscita." : "Unable to update template.")); }
    finally { setBusy(false); }
  }

  async function editField(item: CustomField) {
    const label = window.prompt(it ? "Etichetta del campo" : "Field label", item.label);
    if (label === null) return;
    const unit = window.prompt(it ? "Unità (lascia vuoto per nessuna)" : "Unit (leave empty for none)", item.unit ?? "");
    if (unit === null) return;
    const payload: Record<string, unknown> = { label: label.trim(), unit: unit.trim() || null };
    if (item.fieldType === "select" || item.fieldType === "multi_select") {
      const options = window.prompt(
        it ? "Opzioni, una per riga" : "Options, one per line",
        (item.options ?? []).join("\n"),
      );
      if (options === null) return;
      const values = options.split("\n").map((value) => value.trim()).filter(Boolean);
      if (values.length === 0 || new Set(values).size !== values.length) {
        setError(it ? "Le opzioni devono essere non vuote e senza duplicati." : "Options must be non-empty and unique.");
        return;
      }
      payload.options = values;
    }
    if (!payload.label) {
      setError(it ? "L'etichetta non può essere vuota." : "The label cannot be empty.");
      return;
    }
    setBusy(true); setError("");
    try {
      await api.patch("/animal-productivity/custom-fields/" + item.id, payload);
      await reload(); onChange?.();
      show(it ? "Campo personalizzato aggiornato." : "Custom field updated.");
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : (it ? "Modifica campo non riuscita." : "Unable to update custom field.")); }
    finally { setBusy(false); }
  }

  async function editTag(item: AnimalTag) {
    const name = window.prompt(it ? "Nome etichetta" : "Tag name", item.name);
    if (name === null) return;
    const color = window.prompt(it ? "Colore HEX" : "HEX color", item.color);
    if (color === null) return;
    if (!name.trim() || !/^#[0-9a-fA-F]{6}$/.test(color)) {
      setError(it ? "Inserisci un nome e un colore HEX valido, ad esempio #64748b." : "Enter a name and a valid HEX color, e.g. #64748b.");
      return;
    }
    setBusy(true); setError("");
    try {
      await api.patch("/animal-productivity/tags/" + item.id, { name: name.trim(), color });
      await reload(); onChange?.();
      show(it ? "Etichetta aggiornata." : "Tag updated.");
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : (it ? "Modifica etichetta non riuscita." : "Unable to update tag.")); }
    finally { setBusy(false); }
  }

  async function remove(kind: "templates" | "custom-fields" | "tags", id: string) {
    const message = it ? "Eliminare questa configurazione? I valori dei campi eliminati verranno rimossi." : "Delete this setting? Values for deleted fields will be removed.";
    if (!window.confirm(message)) return;
    try { await api.delete("/animal-productivity/" + kind + "/" + id); await reload(); onChange?.(); }
    catch (reason) { setError(reason instanceof ApiError ? reason.message : (it ? "Eliminazione non riuscita." : "Unable to delete item.")); }
  }

  return <Panel>
    <PanelHeader
      title={it ? "Modelli, campi e tag" : "Templates, custom fields and tags"}
      description={it ? "Configura suggerimenti riutilizzabili e informazioni specifiche della tua collezione. I valori dei modelli restano modificabili nella scheda dell'animale." : "Configure reusable suggestions and collection-specific data. Template values remain editable on each animal profile."}
    />
    {error && <Alert tone="danger">{error}</Alert>}
    <div className="form-grid">
      <form className="form-stack" onSubmit={(event) => void createTemplate(event)}>
        <strong>{it ? "Nuovo modello specie" : "New species template"}</strong>
        <Field label={it ? "Nome modello" : "Template name"}><Input required value={templateName} maxLength={120} onChange={(event) => setTemplateName(event.target.value)} placeholder="Python regius personale" /></Field>
        <Field label={it ? "Categoria" : "Category"}><Select value={templateCategory} onChange={(event) => setTemplateCategory(event.target.value)}>{categories.map((value) => <option key={value} value={value}>{categoryLabel(value, it)}</option>)}</Select></Field>
        <Field label={it ? "Specie" : "Species"}><Input required value={templateSpecies} maxLength={160} onChange={(event) => setTemplateSpecies(event.target.value)} placeholder="Python regius" /></Field>
        <Field label={it ? "Suggerimenti JSON" : "JSON suggestions"} hint={it ? "Esempio: feedingIntervalDays, morph, notes, locationId, domainProfile, customFields, visibleFields: ["breedingLine"]. Non sono dati certificati." : "Example: feedingIntervalDays, morph, notes, locationId, domainProfile, customFields, visibleFields: ["breedingLine"]. These are not verified animal facts."}><Textarea rows={4} value={templateDefaults} onChange={(event) => setTemplateDefaults(event.target.value)} /></Field>
        <Button type="submit" disabled={busy || !templateName.trim() || !templateSpecies.trim()}>{it ? "Salva modello" : "Save template"}</Button>
      </form>
      <form className="form-stack" onSubmit={(event) => void createField(event)}>
        <strong>{it ? "Nuovo campo personalizzato" : "New custom field"}</strong>
        <Field label={it ? "Categoria" : "Category"}><Select value={fieldCategory} onChange={(event) => { setFieldCategory(event.target.value); setFieldTemplateId(""); }}>{categories.map((value) => <option key={value} value={value}>{categoryLabel(value, it)}</option>)}</Select></Field>
        <Field label={it ? "Modello (facoltativo)" : "Template (optional)"}><Select value={fieldTemplateId} onChange={(event) => setFieldTemplateId(event.target.value)}><option value="">{it ? "Tutta la categoria" : "Entire category"}</option>{templates.filter((item) => item.category === fieldCategory).map((item) => <option key={item.id} value={item.id}>{item.name} · {item.species}</option>)}</Select></Field>
        <Field label="Key"><Input required value={fieldKey} maxLength={60} onChange={(event) => setFieldKey(event.target.value.replace(/[^a-zA-Z0-9_]/g, ""))} placeholder="breedingLine" /></Field>
        <Field label={it ? "Etichetta" : "Label"}><Input required value={fieldLabel} maxLength={120} onChange={(event) => setFieldLabel(event.target.value)} placeholder={it ? "Linea di allevamento" : "Breeding line"} /></Field>
        <Field label={it ? "Tipo" : "Type"}><Select value={fieldType} onChange={(event) => setFieldType(event.target.value)}>{["text","number","date","select","multi_select","boolean"].map((value) => <option key={value} value={value}>{value}</option>)}</Select></Field>
        {(fieldType === "select" || fieldType === "multi_select") && <Field label={it ? "Opzioni (una per riga)" : "Options (one per line)"}><Textarea rows={3} value={fieldOptions} onChange={(event) => setFieldOptions(event.target.value)} /></Field>}
        <Field label={it ? "Unità (facoltativa)" : "Unit (optional)"}><Input value={fieldUnit} onChange={(event) => setFieldUnit(event.target.value)} placeholder="cm, g, °C…" /></Field>
        <Button type="submit" disabled={busy || !fieldKey.trim() || !fieldLabel.trim() || ((fieldType === "select" || fieldType === "multi_select") && !fieldOptions.trim())}>{it ? "Crea campo" : "Create field"}</Button>
      </form>
      <form className="form-stack" onSubmit={(event) => void createTag(event)}>
        <strong>{it ? "Nuova etichetta" : "New tag"}</strong>
        <Field label={it ? "Nome etichetta" : "Tag name"}><Input required maxLength={60} value={tagName} onChange={(event) => setTagName(event.target.value)} placeholder="Da monitorare" /></Field>
        <Field label={it ? "Colore" : "Color"}><Input value={tagColor} onChange={(event) => setTagColor(event.target.value)} maxLength={7} /></Field>
        <Button type="submit" disabled={busy || !tagName.trim() || !/^#[0-9a-fA-F]{6}$/.test(tagColor)}>{it ? "Crea etichetta" : "Create tag"}</Button>
      </form>
    </div>
    <div className="divider" />
    <div className="form-grid">
      <div className="form-stack"><strong>{it ? "Modelli salvati" : "Saved templates"}</strong>
        {templates.length ? templates.map((item) => <div className="record-row" key={item.id}><span><strong>{item.name}</strong><small>{categoryLabel(item.category, it)} · {item.species}</small></span><span className="inline-actions"><Button size="sm" variant="secondary" disabled={busy} onClick={() => void editTemplate(item)}>{it ? "Modifica" : "Edit"}</Button><Button size="sm" variant="danger" disabled={busy} onClick={() => void remove("templates", item.id)}>{it ? "Elimina" : "Delete"}</Button></span></div>) : <p className="muted-note">{it ? "Nessun modello ancora." : "No templates yet."}</p>}
      </div>
      <div className="form-stack"><strong>{it ? "Campi definiti" : "Defined fields"}</strong>
        {fields.length ? fields.map((item) => <div className="record-row" key={item.id}><span><strong>{item.label}</strong><small>{categoryLabel(item.category, it)}{item.speciesTemplateId ? " · " + (templates.find((template) => template.id === item.speciesTemplateId)?.name ?? (it ? "Modello" : "Template")) : ""} · {item.fieldType}{item.unit ? " · " + item.unit : ""}</small></span><span className="inline-actions"><Button size="sm" variant="secondary" disabled={busy} onClick={() => void editField(item)}>{it ? "Modifica" : "Edit"}</Button><Button size="sm" variant="danger" disabled={busy} onClick={() => void remove("custom-fields", item.id)}>{it ? "Elimina" : "Delete"}</Button></span></div>) : <p className="muted-note">{it ? "Nessun campo personalizzato." : "No custom fields yet."}</p>}
      </div>
      <div className="form-stack"><strong>{it ? "Etichette riutilizzabili" : "Reusable tags"}</strong>
        {tags.length ? tags.map((item) => <div className="record-row" key={item.id}><span style={{ display: "flex", gap: 8, alignItems: "center" }}><span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 999, background: item.color }} /><span><strong>{item.name}</strong><small>{item._count?.assignments ?? 0} {it ? "animali" : "animals"}</small></span></span><span className="inline-actions"><Button size="sm" variant="secondary" disabled={busy} onClick={() => void editTag(item)}>{it ? "Modifica" : "Edit"}</Button><Button size="sm" variant="danger" disabled={busy} onClick={() => void remove("tags", item.id)}>{it ? "Elimina" : "Delete"}</Button></span></div>) : <p className="muted-note">{it ? "Nessuna etichetta ancora." : "No tags yet."}</p>}
      </div>
    </div>
    {toast}
  </Panel>;
}
