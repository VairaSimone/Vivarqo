import { useEffect, useMemo, useState } from "react";
import { Alert, Button, Icon, Modal } from "../../components/ui";
import { api, ApiError } from "../../lib/api";
import {
  downloadQrTemplateSvg, renderQrTemplateSvg,
  type QrLabelDetails, type QrLabelField, type QrTemplateId,
} from "../../lib/qr";
import type { Locale } from "../../lib/domain";
import "./QrTemplateDialog.css";

interface QrTemplateOption {
  id: QrTemplateId;
  name: string;
  description: string;
  priceAmount: number;
  currency: "EUR";
  unlocked: boolean;
  unlockedAt: string | null;
}
interface QrTemplateCatalogueResponse { templates: QrTemplateOption[] }
interface QrCheckoutResponse { alreadyUnlocked: boolean; url: string | null; sessionId: string | null }

const FIELD_OPTIONS: Array<{ id: QrLabelField; it: string; en: string }> = [
  { id: "name", it: "Nome animale", en: "Animal name" },
  { id: "identifier", it: "Codice identificativo", en: "Identifier" },
  { id: "species", it: "Specie", en: "Species" },
  { id: "morph", it: "Morph", en: "Morph" },
  { id: "sex", it: "Sesso", en: "Sex" },
  { id: "birthDate", it: "Data di nascita", en: "Birth date" },
];

export function QrTemplateDialog({
  open, onClose, value, filename, details, visibleFields, locale, returnPath,
}: {
  open: boolean;
  onClose: () => void;
  value: string;
  filename: string;
  details: QrLabelDetails;
  /** When set, the QR is public and the label can use only its existing allowlist. */
  visibleFields?: string[];
  locale: Locale;
  returnPath: string;
}) {
  const english = locale === "en";
  const [templates, setTemplates] = useState<QrTemplateOption[]>([]);
  const [selectedId, setSelectedId] = useState<QrTemplateId>("minimal");
  const [selectedFields, setSelectedFields] = useState<QrLabelField[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const availableFields = useMemo(() => FIELD_OPTIONS.filter((field) => {
    const allowed = !visibleFields || visibleFields.includes(field.id);
    return allowed && Boolean(details[field.id]?.trim());
  }), [visibleFields, details.name, details.identifier, details.species, details.morph, details.sex, details.birthDate]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError("");
    setSelectedId("minimal");
    setSelectedFields(availableFields.map((field) => field.id));
    api.get<QrTemplateCatalogueResponse>("/billing/qr-templates")
      .then((response) => { if (active) setTemplates(response.templates); })
      .catch((reason) => { if (active) setError(reason instanceof ApiError ? reason.message : (english ? "Could not load QR templates." : "Impossibile caricare i modelli QR.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, value, english, availableFields]);

  const selected = templates.find((template) => template.id === selectedId) ?? null;
  const svg = useMemo(() => {
    try { return renderQrTemplateSvg(value, selectedId, details, selectedFields, locale); }
    catch { return ""; }
  }, [value, selectedId, details, selectedFields, locale]);
  const previewSrc = svg ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg) : "";

  function priceLabel(amount: number): string {
    return new Intl.NumberFormat(english ? "en-GB" : "it-IT", {
      style: "currency", currency: "EUR",
    }).format(amount / 100);
  }

  async function refreshCatalogue(): Promise<void> {
    const response = await api.get<QrTemplateCatalogueResponse>("/billing/qr-templates");
    setTemplates(response.templates);
  }

  async function purchaseSelected(): Promise<void> {
    if (!selected || selected.unlocked || selected.priceAmount <= 0) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.post<QrCheckoutResponse>(
        `/billing/qr-templates/${encodeURIComponent(selected.id)}/checkout`,
        { returnPath },
      );
      if (result.alreadyUnlocked) {
        await refreshCatalogue();
        setBusy(false);
        return;
      }
      if (!result.url) throw new Error(english ? "Stripe did not return a checkout link." : "Stripe non ha restituito il link di pagamento.");
      window.location.assign(result.url);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : reason instanceof Error ? reason.message : (english ? "Checkout could not be started." : "Impossibile avviare il pagamento."));
      setBusy(false);
    }
  }

  function downloadSelected(): void {
    if (!selected?.unlocked || !svg) return;
    downloadQrTemplateSvg(value, filename, selected.id, details, selectedFields, locale);
  }

  return <Modal title={english ? "QR print templates" : "Modelli QR da stampare"} onClose={onClose} wide className="qr-template-modal">
    <div className="qr-template-content">
      <p className="qr-template-intro">
        {english
          ? "Choose a layout, select which identity details to print and download a crisp vector SVG. The QR is generated locally."
          : "Scegli l'impaginazione, seleziona i dati anagrafici da stampare e scarica un SVG vettoriale nitido. Il QR viene generato localmente."}
      </p>
      {error && <Alert tone="danger">{error}</Alert>}
      {loading ? <p className="muted-note">{english ? "Loading available templates…" : "Caricamento dei modelli disponibili…"}</p> : (
        <div className="qr-template-grid">
          {templates.map((template) => {
            let thumb = "";
            try { thumb = renderQrTemplateSvg(value, template.id, details, [], locale); } catch { /* The full preview remains disabled for an oversized QR value. */ }
            const src = thumb ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(thumb) : "";
            return <button
              type="button"
              key={template.id}
              className={"qr-template-choice" + (selectedId === template.id ? " is-selected" : "")}
              aria-pressed={selectedId === template.id}
              onClick={() => setSelectedId(template.id)}
            >
              <span className="qr-template-thumb">{src && <img src={src} alt="" loading="lazy" />}</span>
              <span className="qr-template-choice-copy">
                <strong>{template.name}</strong>
                <small>{template.description}</small>
                <span className="qr-template-price">
                  {template.priceAmount === 0
                    ? (english ? "Free" : "Gratis")
                    : template.unlocked
                      ? (english ? "Unlocked forever" : "Sbloccato per sempre")
                      : priceLabel(template.priceAmount)}
                </span>
              </span>
              {template.unlocked
                ? <span className="qr-template-unlocked"><Icon name="checkCircle" size={15} />{english ? "Unlocked" : "Sbloccato"}</span>
                : <span className="qr-template-locked"><Icon name="lock" size={14} /></span>}
            </button>;
          })}
        </div>
      )}
      {selected && selected.id !== "minimal" && availableFields.length > 0 && (
        <fieldset className="qr-template-fields">
          <legend>{english ? "Details printed on the label" : "Informazioni stampate sull'etichetta"}</legend>
          <div className="qr-template-field-list">
            {availableFields.map((field) => <label key={field.id}>
              <input
                type="checkbox"
                checked={selectedFields.includes(field.id)}
                onChange={(event) => setSelectedFields((current) => event.target.checked
                  ? [...current, field.id]
                  : current.filter((item) => item !== field.id))}
              />
              {english ? field.en : field.it}
            </label>)}
          </div>
          {visibleFields && <small>{english ? "Only fields already enabled on this public profile can be printed." : "Puoi stampare soltanto i campi già abilitati su questa scheda pubblica."}</small>}
        </fieldset>
      )}
      {selected && <div className="qr-template-preview-row">
        <div className="qr-template-preview">{previewSrc && <img src={previewSrc} alt={english ? "Selected QR label preview" : "Anteprima etichetta QR selezionata"} />}</div>
        <div className="qr-template-selection">
          <strong>{selected.name}</strong>
          <p>{selected.description}</p>
          <small>{english ? "Permanent account unlock. No subscription or recurring charge." : "Sblocco permanente sull'account. Nessun abbonamento o costo ricorrente."}</small>
          {selected.unlocked
            ? <Button onClick={downloadSelected} disabled={!svg}>
                <Icon name="download" size={16} />{english ? "Download print-ready SVG" : "Scarica SVG pronto per la stampa"}
              </Button>
            : <Button onClick={() => void purchaseSelected()} loading={busy} disabled={busy}>
                <Icon name="lock" size={16} />{english ? `Unlock for ${priceLabel(selected.priceAmount)}` : `Sblocca per ${priceLabel(selected.priceAmount)}`}
              </Button>}
        </div>
      </div>}
      {!loading && templates.length === 0 && !error && <Alert tone="warning">{english ? "No QR templates are currently available." : "Nessun modello QR disponibile al momento."}</Alert>}
      <p className="qr-template-footnote">
        {english
          ? "Public labels respect the public profile allowlist. Private notes, health records and location details are never printed."
          : "Le etichette pubbliche rispettano i campi autorizzati nella scheda. Note private, dati sanitari e posizione non vengono mai stampati."}
      </p>
    </div>
  </Modal>;
}
