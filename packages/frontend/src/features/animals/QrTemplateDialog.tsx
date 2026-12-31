import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, Icon, Modal } from "../../components/ui";
import { api, ApiError } from "../../lib/api";
import {
  DEFAULT_QR_LABEL_SIZE,
  downloadQrTemplateSvg,
  printQrTemplateA4,
  renderQrTemplateSvg,
  type QrLabelDetails,
  type QrLabelField,
  type QrLabelSize,
  type QrTemplateId,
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
type QrPurchaseStatus = "creating" | "pending" | "paid" | "expired" | "failed" | "refunded" | "disputed" | "dispute_lost";
interface QrTemplatePurchase {
  id: string;
  templateId: QrTemplateId;
  templateName: string;
  status: QrPurchaseStatus;
  amountTotal: number | null;
  currency: string | null;
  createdAt: string;
  unlockedAt: string | null;
  paymentReference: string | null;
}
interface QrTemplateCatalogueResponse { templates: QrTemplateOption[]; purchases: QrTemplatePurchase[] }
interface QrCheckoutResponse { alreadyUnlocked: boolean; pendingConfirmation?: boolean; url: string | null; sessionId: string | null }
interface QrCheckoutStatusResponse { templateId: QrTemplateId; status: QrPurchaseStatus; updatedAt: string; unlockedAt: string | null }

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
  checkoutSessionId = null, checkoutReturnStatus = null,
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
  checkoutSessionId?: string | null;
  checkoutReturnStatus?: "success" | "cancelled" | null;
}) {
  const english = locale === "en";
  const [templates, setTemplates] = useState<QrTemplateOption[]>([]);
  const [purchases, setPurchases] = useState<QrTemplatePurchase[]>([]);
  const [selectedId, setSelectedId] = useState<QrTemplateId>("minimal");
  const [selectedFields, setSelectedFields] = useState<QrLabelField[]>([]);
  const [labelSize, setLabelSize] = useState<QrLabelSize>(DEFAULT_QR_LABEL_SIZE);
  const [copies, setCopies] = useState(4);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [immediateSupplyConsentAccepted, setImmediateSupplyConsentAccepted] = useState(false);
  const [error, setError] = useState("");
  const [paymentMessage, setPaymentMessage] = useState<"checking" | "paid" | "cancelled" | "pending" | "failed" | "unavailable" | null>(null);
  const [paymentAttempts, setPaymentAttempts] = useState(0);
  const [pendingCheckoutSessionId, setPendingCheckoutSessionId] = useState<string | null>(null);
  const [manualCheck, setManualCheck] = useState(0);

  const availableFields = useMemo(() => FIELD_OPTIONS.filter((field) => {
    const allowed = !visibleFields || visibleFields.includes(field.id);
    return allowed && Boolean(details[field.id]?.trim());
  }), [visibleFields, details.name, details.identifier, details.species, details.morph, details.sex, details.birthDate]);

  const refreshCatalogue = useCallback(async (): Promise<void> => {
    const response = await api.get<QrTemplateCatalogueResponse>("/billing/qr-templates");
    setTemplates(response.templates);
    setPurchases(response.purchases ?? []);
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError("");
    setSelectedId("minimal");
    setImmediateSupplyConsentAccepted(false);
    setPendingCheckoutSessionId(null);
    setSelectedFields(availableFields.map((field) => field.id));
    if (checkoutReturnStatus === "cancelled") setPaymentMessage("cancelled");
    else if (checkoutReturnStatus === "success") setPaymentMessage(checkoutSessionId ? "checking" : "unavailable");
    else setPaymentMessage(null);
    api.get<QrTemplateCatalogueResponse>("/billing/qr-templates")
      .then((response) => {
        if (!active) return;
        setTemplates(response.templates);
        setPurchases(response.purchases ?? []);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof ApiError ? reason.message : (english ? "Could not load QR templates." : "Impossibile caricare i modelli QR."));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, value, english, availableFields, checkoutSessionId, checkoutReturnStatus]);

  useEffect(() => {
    const activeCheckoutSessionId = checkoutSessionId ?? pendingCheckoutSessionId;
    const shouldVerify = checkoutReturnStatus === "success" || pendingCheckoutSessionId !== null;
    if (!open || !shouldVerify || !activeCheckoutSessionId) return;
    let active = true;
    let timeout: number | undefined;
    let attempt = 0;
    setPaymentMessage("checking");
    setPaymentAttempts(0);

    const check = async () => {
      if (!active) return;
      attempt += 1;
      setPaymentAttempts(attempt);
      try {
        const status = await api.get<QrCheckoutStatusResponse>(
          "/billing/qr-templates/checkout-status?sessionId=" + encodeURIComponent(activeCheckoutSessionId),
        );
        if (!active) return;
        if (status.status === "paid" && status.unlockedAt) {
          setPaymentMessage("paid");
          setPendingCheckoutSessionId(null);
          await refreshCatalogue();
          return;
        }
        if (status.status === "expired" || status.status === "failed" || status.status === "refunded" || status.status === "dispute_lost") {
          setPaymentMessage("failed");
          setPendingCheckoutSessionId(null);
          await refreshCatalogue();
          return;
        }
        if (status.status === "disputed") {
          setPaymentMessage("pending");
          await refreshCatalogue();
          return;
        }
      } catch {
        // A 404 can happen for a brief window while Stripe's webhook is still
        // correlating the Checkout session with the pending purchase.
      }
      if (!active) return;
      if (attempt >= 25) {
        setPaymentMessage("pending");
        await refreshCatalogue().catch(() => undefined);
        return;
      }
      timeout = window.setTimeout(check, 1_500);
    };

    void check();
    return () => {
      active = false;
      if (timeout !== undefined) window.clearTimeout(timeout);
    };
  }, [open, checkoutReturnStatus, checkoutSessionId, pendingCheckoutSessionId, manualCheck, refreshCatalogue]);

  const selected = templates.find((template) => template.id === selectedId) ?? null;
  const svg = useMemo(() => {
    try { return renderQrTemplateSvg(value, selectedId, details, selectedFields, locale, labelSize); }
    catch { return ""; }
  }, [value, selectedId, details, selectedFields, locale, labelSize]);
  const previewSrc = svg ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg) : "";

  function priceLabel(amount: number): string {
    return new Intl.NumberFormat(english ? "en-GB" : "it-IT", {
      style: "currency", currency: "EUR",
    }).format(amount / 100);
  }
  function dateLabel(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(english ? "en-GB" : "it-IT", {
      dateStyle: "medium", timeStyle: "short",
    }).format(date);
  }
  function purchaseStatusLabel(status: QrPurchaseStatus): string {
    const labels: Record<QrPurchaseStatus, { it: string; en: string }> = {
      creating: { it: "Creazione pagamento", en: "Creating checkout" },
      pending: { it: "In elaborazione", en: "Processing" },
      paid: { it: "Pagato", en: "Paid" },
      expired: { it: "Scaduto", en: "Expired" },
      failed: { it: "Non riuscito", en: "Failed" },
      refunded: { it: "Rimborsato", en: "Refunded" },
      disputed: { it: "Contestato", en: "Disputed" },
      dispute_lost: { it: "Contestazione persa", en: "Dispute lost" },
    };
    return english ? labels[status].en : labels[status].it;
  }

  async function purchaseSelected(): Promise<void> {
    if (!selected || selected.unlocked || selected.priceAmount <= 0 || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.post<QrCheckoutResponse>(
        `/billing/qr-templates/${encodeURIComponent(selected.id)}/checkout`,
        { returnPath, immediateSupplyConsent: immediateSupplyConsentAccepted },
      );
      if (result.alreadyUnlocked) {
        await refreshCatalogue();
        setBusy(false);
        return;
      }
      if (result.pendingConfirmation && result.sessionId) {
        setPendingCheckoutSessionId(result.sessionId);
        setPaymentMessage("checking");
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
    downloadQrTemplateSvg(value, filename, selected.id, details, selectedFields, locale, labelSize);
  }

  function printA4(): void {
    if (!selected?.unlocked || !svg) return;
    try {
      printQrTemplateA4(svg, labelSize, copies);
    } catch {
      setError(english
        ? "The print window was blocked. Allow pop-ups for Vivarqo and try again."
        : "Il browser ha bloccato la finestra di stampa. Consenti i popup per Vivarqo e riprova.");
    }
  }

  const paymentAlert = paymentMessage === "checking"
    ? (english ? "Payment returned successfully. We are verifying Stripe's signed confirmation; the template is not unlocked yet." : "Pagamento completato su Stripe. Stiamo verificando la conferma firmata: il modello non è ancora sbloccato.")
    : paymentMessage === "paid"
      ? (english ? "Payment completed! Template unlocked on your account." : "Pagamento completato! Template sbloccato sul tuo account.")
      : paymentMessage === "cancelled"
        ? (english ? "Payment cancelled. No template was unlocked." : "Pagamento annullato. Nessun modello è stato sbloccato.")
        : paymentMessage === "pending"
          ? (english ? "Payment is being confirmed and the contract email is being sent. Do not purchase again; retry the check shortly." : "Il pagamento è in verifica e stiamo inviando la conferma del contratto via email. Non acquistare di nuovo: riprova il controllo tra poco.")
          : paymentMessage === "failed"
            ? (english ? "The payment was not completed or was refunded. The template is locked." : "Il pagamento non è stato completato o è stato rimborsato. Il modello è bloccato.")
            : paymentMessage === "unavailable"
              ? (english ? "We cannot verify this payment without a Checkout session reference. Contact support before trying another payment." : "Non possiamo verificare il pagamento senza il riferimento Checkout. Contatta il supporto prima di effettuare un nuovo pagamento.")
              : null;

  return <Modal title={english ? "QR print templates" : "Modelli QR da stampare"} onClose={onClose} wide className="qr-template-modal">
    <div className="qr-template-content">
      <p className="qr-template-intro">
        {english
          ? "Choose a layout, select which identity details to print and download a crisp vector SVG. The QR is generated locally."
          : "Scegli l'impaginazione, seleziona i dati anagrafici da stampare e scarica un SVG vettoriale nitido. Il QR viene generato localmente."}
      </p>
      {paymentAlert && <Alert tone={paymentMessage === "paid" ? "success" : paymentMessage === "failed" || paymentMessage === "cancelled" ? "warning" : "info"}>{paymentAlert}</Alert>}
      {paymentMessage === "pending" && (checkoutSessionId || pendingCheckoutSessionId) && <Button variant="secondary" onClick={() => setManualCheck((value) => value + 1)}>{english ? "Check payment again" : "Verifica di nuovo il pagamento"}</Button>}
      {paymentMessage === "checking" && <p className="muted-note">{english ? `Verification attempt ${paymentAttempts}/25…` : `Verifica in corso ${paymentAttempts}/25…`}</p>}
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
              onClick={() => { setSelectedId(template.id); setImmediateSupplyConsentAccepted(false); }}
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
          {selected.unlocked ? <>
            <div className="qr-template-size-controls">
              <label>
                <span>{english ? "Width (mm)" : "Larghezza (mm)"}</span>
                <input type="number" min={30} max={120} step={1} value={labelSize.widthMm}
                  onChange={(event) => setLabelSize((current) => ({ ...current, widthMm: Number(event.target.value) }))} />
              </label>
              <label>
                <span>{english ? "Height (mm)" : "Altezza (mm)"}</span>
                <input type="number" min={30} max={120} step={1} value={labelSize.heightMm}
                  onChange={(event) => setLabelSize((current) => ({ ...current, heightMm: Number(event.target.value) }))} />
              </label>
            </div>
            <div className="qr-template-print-controls">
              <label>
                <span>{english ? "Labels to print" : "Etichette da stampare"}</span>
                <input type="number" min={1} max={48} step={1} value={copies}
                  onChange={(event) => setCopies(Number(event.target.value))} />
              </label>
              <small>{english ? "30–120 mm · A4 sheet · crop marks · Save as PDF from the print dialog." : "30–120 mm · foglio A4 · segni di taglio · puoi salvare in PDF dalla finestra di stampa."}</small>
            </div>
            <div className="qr-template-actions">
              <Button onClick={downloadSelected} disabled={!svg || labelSize.widthMm < 30 || labelSize.widthMm > 120 || labelSize.heightMm < 30 || labelSize.heightMm > 120}>
                <Icon name="download" size={16} />{english ? "Download SVG" : "Scarica SVG"}
              </Button>
              <Button variant="secondary" onClick={printA4} disabled={!svg || labelSize.widthMm < 30 || labelSize.widthMm > 120 || labelSize.heightMm < 30 || labelSize.heightMm > 120 || copies < 1 || copies > 48}>
                <Icon name="printer" size={16} />{english ? "Print A4 / Save PDF" : "Stampa A4 / Salva PDF"}
              </Button>
            </div>
          </> : <>
            <label className="qr-template-consent">
              <input
                type="checkbox"
                checked={immediateSupplyConsentAccepted}
                onChange={(event) => setImmediateSupplyConsentAccepted(event.target.checked)}
              />
              <span>{english
                ? "I expressly request that supply of the selected digital QR layout begin immediately, before the end of the withdrawal period. I acknowledge that, when supply begins after the contract confirmation and this declaration have been sent to me on a durable medium, I will lose my right of withdrawal for this digital content under Article 59(1)(o) of the Italian Consumer Code."
                : "Chiedo espressamente che la fornitura del modello QR digitale selezionato inizi immediatamente, prima della scadenza del periodo di recesso. Riconosco che, quando la fornitura inizierà dopo l'invio della conferma del contratto e della presente dichiarazione su supporto durevole, perderò il diritto di recesso relativo a questo contenuto digitale ai sensi dell'art. 59, comma 1, lettera o), del Codice del consumo."}</span>
            </label>
            <small className="qr-template-consent-note">{english
              ? "This consent is optional. You can still purchase without it; if you do not consent to immediate supply, your statutory withdrawal right is not treated as lost."
              : "Questo consenso è facoltativo. Puoi acquistare anche senza prestarlo; in tal caso il diritto legale di recesso non viene considerato perso per la fornitura immediata."}</small>
            <Button onClick={() => void purchaseSelected()} loading={busy} disabled={busy}>
              <Icon name="lock" size={16} />{english ? `Unlock for ${priceLabel(selected.priceAmount)}` : `Sblocca per ${priceLabel(selected.priceAmount)}`}
            </Button>
          </>}
        </div>
      </div>}
      {purchases.length > 0 && <section className="qr-template-history" aria-labelledby="qr-template-history-title">
        <h3 id="qr-template-history-title">{english ? "Purchase history" : "Storico acquisti"}</h3>
        <div className="qr-template-history-list">
          {purchases.map((purchase) => (
            <article key={purchase.id} className="qr-template-history-item">
              <div>
                <strong>{purchase.templateName}</strong>
                <small>{dateLabel(purchase.createdAt)} · {purchase.paymentReference ? (english ? "Ref. " : "Rif. ") + purchase.paymentReference : (english ? "No payment reference" : "Riferimento non disponibile")}</small>
              </div>
              <div>
                <strong>{purchase.amountTotal == null ? "—" : priceLabel(purchase.amountTotal)}</strong>
                <span className={"qr-template-history-status status-" + purchase.status}>{purchaseStatusLabel(purchase.status)}</span>
              </div>
            </article>
          ))}
        </div>
      </section>}
      {!loading && templates.length === 0 && !error && <Alert tone="warning">{english ? "No QR templates are currently available." : "Nessun modello QR disponibile al momento."}</Alert>}
      <p className="qr-template-footnote">
        {english
          ? "Public labels respect the public profile allowlist. Private notes, health records and location details are never printed."
          : "Le etichette pubbliche rispettano i campi autorizzati nella scheda. Note private, dati sanitari e posizione non vengono mai stampati."}
      </p>
    </div>
  </Modal>;
}
