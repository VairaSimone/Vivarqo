import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, Icon, Modal } from "../../components/ui";
import { api, ApiError } from "../../lib/api";
import {
  DEFAULT_QR_LABEL_SIZE,
  getDefaultQrLabelCustomization,
  QR_LABEL_PALETTES,
  QR_LABEL_PRESETS,
  downloadQrTemplateSvg,
  getPublicExpoPhotoUrl,
  getQrPrintMetrics,
  isPublicExpoQrValue,
  printQrExpoFlyers,
  printQrTemplateA4,
  renderQrCodeSvg,
  renderQrTemplateSvg,
  type QrExpoFlyer,
  type QrExpoPaperSize,
  type QrLabelCustomization,
  type QrLabelDetails,
  type QrLabelField,
  type QrLabelSize,
  type QrLabelVisibility,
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
export interface QrTemplateBatchItem {
  animalId?: string;
  value: string;
  filename: string;
  details: QrLabelDetails;
  visibleFields?: string[];
  publicDescription?: string | null;
  photoAvailable?: boolean;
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

function QrExpoPreview({
  locale,
  details,
  visibleFields,
  publicDescription,
  photoUrl,
  qrCodeSrc,
  compact = false,
}: {
  locale: Locale;
  details: QrLabelDetails;
  visibleFields: readonly string[];
  publicDescription?: string | null;
  photoUrl?: string | null;
  qrCodeSrc: string;
  compact?: boolean;
}) {
  const english = locale === "en";
  const facts = FIELD_OPTIONS
    .filter((field) => field.id !== "identifier" && visibleFields.includes(field.id) && Boolean(details[field.id]?.trim()))
    .map((field) => ({ label: english ? field.en : field.it, value: details[field.id]!.trim() }));
  const title = visibleFields.includes("name") && details.name?.trim()
    ? details.name.trim()
    : (english ? "Animal profile" : "Scheda animale");
  if (compact) {
    return <span className="qr-expo-preview-card is-compact">
      <span className="qr-expo-preview-header">
        <small>{english ? "EXHIBIT PROFILE" : "SCHEDA ESPOSITIVA"}</small>
        <strong>{title}</strong>
        {visibleFields.includes("species") && details.species && <em>{details.species}</em>}
      </span>
      <span className="qr-expo-preview-main">
        <span className="qr-expo-preview-photo">
          {photoUrl
            ? <img src={photoUrl} alt={title} />
            : <span>{english ? "PHOTO" : "FOTO"}</span>}
        </span>
        <span className="qr-expo-preview-details">
          <span className="qr-expo-preview-facts">
            {facts.map((fact) => <span className="qr-expo-preview-fact" key={fact.label}><small>{fact.label}</small><strong>{fact.value}</strong></span>)}
          </span>
          {publicDescription?.trim() && <span className="qr-expo-preview-description">{publicDescription.trim()}</span>}
        </span>
      </span>
      <span className="qr-expo-preview-footer">
        {qrCodeSrc && <img src={qrCodeSrc} alt={english ? "Public QR code" : "QR code pubblico"} />}
      </span>
    </span>;
  }
  return <article className="qr-expo-preview-card">
    <header className="qr-expo-preview-header">
      <small>{english ? "EXHIBIT PROFILE" : "SCHEDA ESPOSITIVA"}</small>
      <strong>{title}</strong>
      {visibleFields.includes("species") && details.species && <em>{details.species}</em>}
    </header>
    <div className="qr-expo-preview-main">
      <div className="qr-expo-preview-photo">
        {photoUrl
          ? <img src={photoUrl} alt={title} />
          : <span>{english ? "PHOTO" : "FOTO"}</span>}
      </div>
      <div className="qr-expo-preview-details">
        <div className="qr-expo-preview-facts">
          {facts.map((fact) => <div key={fact.label}><small>{fact.label}</small><strong>{fact.value}</strong></div>)}
        </div>
        {publicDescription?.trim() && <p>{publicDescription.trim()}</p>}
      </div>
    </div>
    <footer className="qr-expo-preview-footer">
      {qrCodeSrc && <img src={qrCodeSrc} alt={english ? "Public QR code" : "QR code pubblico"} />}
    </footer>
  </article>;
}

export function QrTemplateDialog({
  open, onClose, value, filename, details, visibleFields, publicDescription, publicPhotoAvailable, locale, returnPath, batchItems,
  qrVisibility = "internal", checkoutSessionId = null, checkoutReturnStatus = null,
  layout = "modal", catalogOnly = false, onNavigateToAnimals,
}: {
  open: boolean;
  onClose: () => void;
  value: string;
  filename: string;
  details: QrLabelDetails;
  /** When set, the QR is public and the label can use only its existing allowlist. */
  visibleFields?: string[];
  publicDescription?: string | null;
  publicPhotoAvailable?: boolean;
  batchItems?: readonly QrTemplateBatchItem[];
  qrVisibility?: QrLabelVisibility;
  locale: Locale;
  returnPath: string;
  checkoutSessionId?: string | null;
  checkoutReturnStatus?: "success" | "cancelled" | null;
  /** Render the catalogue as a full application page instead of an animal modal. */
  layout?: "modal" | "page";
  /** In catalogue mode, preview and purchase templates without printing demo animal data. */
  catalogOnly?: boolean;
  onNavigateToAnimals?: () => void;
}) {
  const english = locale === "en";
  const [templates, setTemplates] = useState<QrTemplateOption[]>([]);
  const [purchases, setPurchases] = useState<QrTemplatePurchase[]>([]);
  const [selectedId, setSelectedId] = useState<QrTemplateId>("minimal");
  const [selectedFields, setSelectedFields] = useState<QrLabelField[]>([]);
  const [labelSize, setLabelSize] = useState<QrLabelSize>(DEFAULT_QR_LABEL_SIZE);
  const [customization, setCustomization] = useState<QrLabelCustomization>(() => getDefaultQrLabelCustomization(qrVisibility));
  const [ratioLocked, setRatioLocked] = useState(true);
  const [copies, setCopies] = useState(4);
  const [expoPaperSize, setExpoPaperSize] = useState<QrExpoPaperSize>("A4");
  const isBatch = Boolean(batchItems?.length);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [immediateSupplyConsentAccepted, setImmediateSupplyConsentAccepted] = useState(false);
  const [error, setError] = useState("");
  const [paymentMessage, setPaymentMessage] = useState<"checking" | "paid" | "cancelled" | "pending" | "failed" | "unavailable" | null>(null);
  const [paymentAttempts, setPaymentAttempts] = useState(0);
  const [pendingCheckoutSessionId, setPendingCheckoutSessionId] = useState<string | null>(null);
  const [manualCheck, setManualCheck] = useState(0);

  const availableFields = useMemo(() => FIELD_OPTIONS.filter((field) => {
    if (batchItems?.length) {
      return batchItems.every((item) =>
        (!item.visibleFields || item.visibleFields.includes(field.id)) &&
        Boolean(item.details[field.id]?.trim())
      );
    }
    const allowed = !visibleFields || visibleFields.includes(field.id);
    return allowed && Boolean(details[field.id]?.trim());
  }), [batchItems, visibleFields, details.name, details.identifier, details.species, details.morph, details.sex, details.birthDate]);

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
    setCustomization(getDefaultQrLabelCustomization(qrVisibility));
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
  }, [open, value, english, availableFields, qrVisibility, checkoutSessionId, checkoutReturnStatus]);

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
          setSelectedId(status.templateId);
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
    try { return renderQrTemplateSvg(value, selectedId, details, selectedFields, locale, labelSize, qrVisibility, customization); }
    catch { return ""; }
  }, [value, selectedId, details, selectedFields, locale, labelSize, qrVisibility, customization]);
  const previewSrc = svg ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg) : "";
  const printMetrics = useMemo(() => {
    const values = batchItems?.length ? batchItems.map((item) => item.value) : [value];
    try {
      return values.map((itemValue) => getQrPrintMetrics(itemValue, labelSize))
        .reduce((smallest, item) => item.moduleSizeMm < smallest.moduleSizeMm ? item : smallest);
    } catch { return null; }
  }, [batchItems, value, labelSize]);
  const selectedPreset = QR_LABEL_PRESETS.find((preset) =>
    Math.abs(preset.widthMm - labelSize.widthMm) < 0.11 &&
    Math.abs(preset.heightMm - labelSize.heightMm) < 0.11
  )?.id ?? "custom";
  const expoFlyers = useMemo<QrExpoFlyer[]>(() => {
    const source = batchItems?.length
      ? batchItems
      : [{ value, details, visibleFields, publicDescription, photoAvailable: publicPhotoAvailable }];
    return source.map((item) => {
      const publicFields = item.visibleFields ?? visibleFields ?? [];
      const printableFields = selectedFields.filter((field) => publicFields.includes(field));
      if (publicFields.includes("photo")) printableFields.push("photo" as QrLabelField);
      return {
        value: item.value,
        details: item.details,
        visibleFields: printableFields,
        publicDescription: item.publicDescription ?? publicDescription ?? null,
        photoAvailable: item.photoAvailable ?? publicPhotoAvailable,
        photoUrl: getPublicExpoPhotoUrl(item.value, publicFields),
      };
    });
  }, [batchItems, value, details, visibleFields, publicDescription, publicPhotoAvailable, selectedFields]);
  const canPrintExpo = qrVisibility === "public" && expoFlyers.length > 0 &&
    expoFlyers.every((flyer) => isPublicExpoQrValue(flyer.value));
  const expoPreviewItem = batchItems?.[0] ?? {
    value, details, visibleFields: visibleFields ?? availableFields.map((field) => field.id), publicDescription,
    photoAvailable: publicPhotoAvailable,
  };
  const expoPreviewAllowedFields = expoPreviewItem.visibleFields ?? availableFields.map((field) => field.id);
  const expoPreviewFields = selectedFields.filter((field) => expoPreviewAllowedFields.includes(field));
  const expoPreviewPhoto = qrVisibility === "public" && expoPreviewItem.photoAvailable !== false
    ? getPublicExpoPhotoUrl(expoPreviewItem.value, expoPreviewAllowedFields)
    : null;
  let expoPreviewQrSrc = "";
  try {
    expoPreviewQrSrc = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(renderQrCodeSvg(expoPreviewItem.value));
  } catch {
    // The normal QR preview above will display an empty state for unsupported payloads.
  }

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
    if (selected.id === "expo" && !catalogOnly && !canPrintExpo) {
      setError(english
        ? "Expo flyers require an active public QR profile. Enable public sharing and reopen its QR."
        : "Le schede Expo richiedono un QR pubblico attivo. Attiva la condivisione pubblica e riapri il relativo QR.");
      return;
    }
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
    if (isBatch || selectedId === "expo" || !selected?.unlocked || !svg) return;
    downloadQrTemplateSvg(value, filename, selected.id, details, selectedFields, locale, labelSize, qrVisibility, customization);
  }

  function changeLabelWidth(raw: string): void {
    const value = Number(raw);
    if (!Number.isFinite(value)) return;
    if (!ratioLocked) {
      setLabelSize((current) => ({ ...current, widthMm: value }));
      return;
    }
    const widthMm = Math.min(120 * 70 / 92, Math.max(30, value));
    setLabelSize({ widthMm, heightMm: Math.round(widthMm * 92 / 70 * 10) / 10 });
  }

  function changeLabelHeight(raw: string): void {
    const value = Number(raw);
    if (!Number.isFinite(value)) return;
    if (!ratioLocked) {
      setLabelSize((current) => ({ ...current, heightMm: value }));
      return;
    }
    const heightMm = Math.min(120, Math.max(30 * 92 / 70, value));
    setLabelSize({ widthMm: Math.round(heightMm * 70 / 92 * 10) / 10, heightMm });
  }

  function changePreset(id: string): void {
    const preset = QR_LABEL_PRESETS.find((item) => item.id === id);
    if (!preset) return;
    setRatioLocked(true);
    setLabelSize({ widthMm: preset.widthMm, heightMm: preset.heightMm });
  }

  function printA4(): void {
    if (!selected?.unlocked) return;
    try {
      if (selected.id === "expo") {
        if (!canPrintExpo) throw new Error("QR_EXPO_REQUIRES_PUBLIC_LINK");
        printQrExpoFlyers(expoFlyers, expoPaperSize, locale);
        return;
      }
      if (!svg) return;
      const labels = batchItems?.length
        ? batchItems.map((item) => {
            const itemFields = selectedFields.filter((field) =>
              (!item.visibleFields || item.visibleFields.includes(field)) &&
              Boolean(item.details[field]?.trim())
            );
            return renderQrTemplateSvg(item.value, selected.id, item.details, itemFields, locale, labelSize, qrVisibility, customization);
          })
        : svg;
      printQrTemplateA4(labels, labelSize, batchItems?.length ? 1 : copies, locale);
    } catch (reason) {
      setError(reason instanceof Error && reason.message === "QR_EXPO_REQUIRES_PUBLIC_LINK"
        ? (english
          ? "Expo flyers require a public animal QR. Private QR links require the owner to sign in and are not suitable for visitors at a fair."
          : "Le schede Expo richiedono un QR pubblico. I QR privati richiedono l'accesso del proprietario e non sono adatti ai visitatori in fiera.")
        : reason instanceof Error && reason.message === "QR_VALUE_TOO_LONG"
          ? (english ? "One of the selected animal links is too long for the built-in QR encoder." : "Uno dei link degli animali selezionati è troppo lungo per il generatore QR integrato.")
          : (english
            ? "The print window was blocked. Allow pop-ups for Vivarqo and try again."
            : "Il browser ha bloccato la finestra di stampa. Consenti i popup per Vivarqo e riprova."));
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

  const content = (
    <div className="qr-template-content">
      <p className="qr-template-intro">
        {catalogOnly
          ? (english
            ? "Browse the complete catalogue, compare live previews and unlock the layouts you want to use throughout your account."
            : "Esplora tutto il catalogo, confronta le anteprime e sblocca i modelli da utilizzare in tutto il tuo account.")
          : selectedId === "expo"
            ? (isBatch
              ? (english ? `Prepare ${batchItems?.length ?? 0} separate public exhibition flyers, one animal per page.` : `Prepara ${batchItems?.length ?? 0} schede espositive pubbliche separate, una per animale.`)
              : (english ? "Create a full-page exhibition sheet with public photo, selected animal details, breeder description and a large public QR." : "Crea una scheda espositiva a pagina intera con foto pubblica, dati dell'animale, descrizione dell'allevatore e QR pubblico grande."))
            : isBatch
              ? (english
                ? `Prepare ${batchItems?.length ?? 0} different animal labels in one A4 document. Each label contains that animal's own QR code.`
                : `Prepara ${batchItems?.length ?? 0} etichette diverse in un unico documento A4. Ogni etichetta contiene il QR del relativo animale.`)
              : (english
                ? "Choose a layout, select which identity details to print and download a crisp vector SVG. The QR is generated locally."
                : "Scegli l'impaginazione, seleziona i dati anagrafici da stampare e scarica un SVG vettoriale nitido.")}
      </p>
      {paymentAlert && <Alert tone={paymentMessage === "paid" ? "success" : paymentMessage === "failed" || paymentMessage === "cancelled" ? "warning" : "info"}>{paymentAlert}</Alert>}
      {paymentMessage === "pending" && (checkoutSessionId || pendingCheckoutSessionId) && <Button variant="secondary" onClick={() => setManualCheck((value) => value + 1)}>{english ? "Check payment again" : "Verifica di nuovo il pagamento"}</Button>}
      {paymentMessage === "checking" && <p className="muted-note">{english ? `Verification attempt ${paymentAttempts}/25…` : `Verifica in corso ${paymentAttempts}/25…`}</p>}
      {error && <Alert tone="danger">{error}</Alert>}
      {loading ? <p className="muted-note">{english ? "Loading available templates…" : "Caricamento dei modelli disponibili…"}</p> : (
        <div className="qr-template-grid">
          {templates.map((template) => {
            let thumb = "";
            if (template.id !== "expo") {
              try {
                thumb = renderQrTemplateSvg(
                  value,
                  template.id,
                  details,
                  availableFields.map((field) => field.id),
                  locale,
                  DEFAULT_QR_LABEL_SIZE,
                  qrVisibility,
                  getDefaultQrLabelCustomization(qrVisibility),
                );
              } catch { /* The full preview remains disabled for an oversized QR value. */ }
            }
            const src = thumb ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(thumb) : "";
            return <button
              type="button"
              key={template.id}
              className={"qr-template-choice" + (selectedId === template.id ? " is-selected" : "")}
              aria-pressed={selectedId === template.id}
              onClick={() => { setSelectedId(template.id); setImmediateSupplyConsentAccepted(false); }}
            >
              <span className={"qr-template-thumb" + (template.id === "expo" ? " qr-template-thumb-expo" : "")}>
                {template.id === "expo"
                  ? <QrExpoPreview
                      compact
                      locale={locale}
                      details={expoPreviewItem.details}
                      visibleFields={expoPreviewFields}
                      publicDescription={expoPreviewItem.publicDescription ?? publicDescription}
                      photoUrl={expoPreviewPhoto}
                      qrCodeSrc={expoPreviewQrSrc}
                    />
                  : src && <img src={src} alt="" loading="lazy" />}
              </span>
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
      {!catalogOnly && selected && selected.id !== "minimal" && availableFields.length > 0 && (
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
          {(visibleFields || isBatch && qrVisibility === "public") && <small>{english ? "Only fields enabled on every selected public profile can be printed." : "Puoi stampare soltanto i campi autorizzati su tutte le schede pubbliche selezionate."}</small>}
        </fieldset>
      )}
      {selected?.unlocked && selected.id !== "expo" && <fieldset className="qr-template-customization">
        <legend>{english ? "Graphic customization" : "Personalizzazione grafica"}</legend>
        <div className="qr-template-customization-grid">
          <label>
            <span>{english ? "Colour palette" : "Palette colori"}</span>
            <select
              value={customization.palette}
              onChange={(event) => setCustomization((current) => ({ ...current, palette: event.target.value as QrLabelCustomization["palette"] }))}
            >
              {QR_LABEL_PALETTES.map((palette) => (
                <option key={palette.id} value={palette.id}>{english ? palette.labelEn : palette.labelIt}</option>
              ))}
            </select>
          </label>
          <label>
            <span>{english ? "Custom heading (optional)" : "Titolo personalizzato (facoltativo)"}</span>
            <input
              type="text"
              maxLength={32}
              value={customization.customTitle}
              placeholder={details.name || (english ? "Animal profile" : "Scheda animale")}
              onChange={(event) => setCustomization((current) => ({ ...current, customTitle: event.target.value }))}
            />
          </label>
          <label>
            <span>{english ? "Custom footer (optional)" : "Testo in fondo (facoltativo)"}</span>
            <input
              type="text"
              maxLength={48}
              value={customization.customFooter}
              placeholder={english ? "e.g. Contact the breeder" : "es. Contatta l'allevatore"}
              onChange={(event) => setCustomization((current) => ({ ...current, customFooter: event.target.value }))}
            />
          </label>
        </div>
        <div className="qr-template-customization-toggles">
          <label><input type="checkbox" checked={customization.showBrand} onChange={(event) => setCustomization((current) => ({ ...current, showBrand: event.target.checked }))} />{english ? "Show Vivarqo signature" : "Mostra firma Vivarqo"}</label>
          <label><input type="checkbox" checked={customization.showScope} onChange={(event) => setCustomization((current) => ({ ...current, showScope: event.target.checked }))} />{english ? "Show public / internal label" : "Mostra dicitura pubblico / interno"}</label>
          <label><input type="checkbox" checked={customization.showGuidance} onChange={(event) => setCustomization((current) => ({ ...current, showGuidance: event.target.checked }))} />{english ? "Show scan instruction" : "Mostra istruzione di scansione"}</label>
        </div>
        <small>{english
          ? "QR modules stay square, dark and surrounded by a clear quiet zone to preserve scan reliability."
          : "I moduli QR restano quadrati, scuri e con area libera intorno per mantenere una scansione affidabile."}</small>
      </fieldset>}
      {catalogOnly && selected && <div className="qr-template-preview-row qr-template-catalog-detail">
        <div className={"qr-template-preview" + (selected.id === "expo" ? " qr-template-preview-expo" : "")} style={{ aspectRatio: selected.id === "expo" ? "210 / 297" : `${labelSize.widthMm} / ${labelSize.heightMm}` }}>
          {selected.id === "expo"
            ? <QrExpoPreview
                locale={locale}
                details={details}
                visibleFields={availableFields.map((field) => field.id)}
                publicDescription={publicDescription}
                photoUrl={null}
                qrCodeSrc={expoPreviewQrSrc}
              />
            : previewSrc && <img src={previewSrc} alt={english ? "Sample QR template preview" : "Anteprima dimostrativa del modello QR"} />}
        </div>
        <div className="qr-template-selection">
          <strong>{selected.name}</strong>
          <p>{selected.description}</p>
          <small>{english
            ? "One-time purchase. Once paid, this layout is unlocked for every animal in your Vivarqo account."
            : "Acquisto una tantum. Una volta pagato, questo modello è sbloccato per tutti gli animali del tuo account Vivarqo."}</small>
          {selected.unlocked ? <>
            <span className="qr-template-unlocked"><Icon name="checkCircle" size={15} />{english ? "Available across your account" : "Disponibile su tutto l'account"}</span>
            {onNavigateToAnimals && <Button onClick={onNavigateToAnimals}>
              <Icon name="qr-code" size={16} />{english ? "Customize an animal QR" : "Personalizza il QR di un animale"}
            </Button>}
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
              ? "This consent is optional. You can purchase without it and retain your statutory withdrawal right."
              : "Il consenso è facoltativo. Puoi acquistare anche senza prestarlo, mantenendo il diritto legale di recesso."}</small>
            {selected.id === "expo" && !canPrintExpo && !catalogOnly && <small className="qr-template-consent-note">{english
              ? "Open this template from an active public-share QR to use it for an exhibition."
              : "Apri questo modello dal QR di una condivisione pubblica attiva per usarlo in fiera."}</small>}
            <Button onClick={() => void purchaseSelected()} loading={busy} disabled={busy || (selected.id === "expo" && !catalogOnly && !canPrintExpo)}>
              <Icon name="lock" size={16} />{english ? `Unlock for ${priceLabel(selected.priceAmount)} — all animals` : `Sblocca per ${priceLabel(selected.priceAmount)} · tutti gli animali`}
            </Button>
          </>}
        </div>
      </div>}
      {!catalogOnly && selected && <div className={"qr-template-preview-row" + (selected.id === "expo" ? " qr-template-expo-preview-row" : "")}>
        <div className={"qr-template-preview" + (selected.id === "expo" ? " qr-template-preview-expo" : "")} style={{ aspectRatio: selected.id === "expo" ? "210 / 297" : `${labelSize.widthMm} / ${labelSize.heightMm}` }}>
          {selected.id === "expo"
            ? <QrExpoPreview
                locale={locale}
                details={expoPreviewItem.details}
                visibleFields={expoPreviewFields}
                publicDescription={expoPreviewItem.publicDescription ?? publicDescription}
                photoUrl={expoPreviewPhoto}
                qrCodeSrc={expoPreviewQrSrc}
              />
            : previewSrc && <img src={previewSrc} alt={english ? "Selected QR label preview" : "Anteprima etichetta QR selezionata"} />}
        </div>
        <div className="qr-template-selection">
          <strong>{selected.name}</strong>
          <p>{selected.description}</p>
          <small>{english ? "Permanent account unlock. No subscription or recurring charge." : "Sblocco permanente sull'account. Nessun abbonamento o costo ricorrente."}</small>
          {isBatch && <small>{english ? "Each QR is generated from the selected animal, not duplicated." : "Ogni QR viene generato per il rispettivo animale, non duplicato."}</small>}
          {selected.unlocked ? <>
            {selected.id === "expo" ? <>
              <div className="qr-template-expo-controls">
                <label>
                  <span>{english ? "Paper size" : "Formato foglio"}</span>
                  <select value={expoPaperSize} onChange={(event) => setExpoPaperSize(event.target.value as QrExpoPaperSize)}>
                    <option value="A4">A4 · 210 × 297 mm</option>
                    <option value="A3">A3 · 297 × 420 mm</option>
                  </select>
                </label>
                <small>{isBatch
                  ? (english ? `${expoFlyers.length} individual public flyers · one animal per page.` : `${expoFlyers.length} schede pubbliche separate · un animale per foglio.`)
                  : (english ? "One full-page public animal profile, with photo, selected details and a large QR code." : "Una scheda pubblica a pagina intera, con foto, dettagli selezionati e QR grande.")}</small>
              </div>
              {!canPrintExpo && <Alert tone="warning">{english
                ? "This format is for public fair displays. Open the public-share QR to print it; internal QR codes require sign-in and are blocked here."
                : "Questo formato è pensato per l'esposizione in fiera. Apri il QR della condivisione pubblica per stamparlo; i QR interni richiedono l'accesso e vengono bloccati."}</Alert>}
              <div className="qr-template-actions">
                <Button variant="secondary" onClick={printA4} disabled={!canPrintExpo}>
                  <Icon name="printer" size={16} />{isBatch
                    ? (english ? `Print ${expoFlyers.length} expo flyers / Save PDF` : `Stampa ${expoFlyers.length} schede Expo / Salva PDF`)
                    : (english ? `Print ${expoPaperSize} expo flyer / Save PDF` : `Stampa scheda Expo ${expoPaperSize} / Salva PDF`)}
                </Button>
              </div>
            </> : <>
            <div className="qr-template-size-controls">
              <label>
                <span>{english ? "Preset size" : "Formato predefinito"}</span>
                <select value={selectedPreset} onChange={(event) => changePreset(event.target.value)}>
                  {QR_LABEL_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{english ? preset.labelEn : preset.labelIt}</option>)}
                  {selectedPreset === "custom" && <option value="custom">{english ? "Custom" : "Personalizzato"}</option>}
                </select>
              </label>
              <label>
                <span>{english ? "Width (mm)" : "Larghezza (mm)"}</span>
                <input type="number" min={ratioLocked ? 30 : 30} max={ratioLocked ? 91.3 : 120} step={0.1} value={labelSize.widthMm}
                  onChange={(event) => changeLabelWidth(event.target.value)} />
              </label>
              <label>
                <span>{english ? "Height (mm)" : "Altezza (mm)"}</span>
                <input type="number" min={ratioLocked ? 39.4 : 30} max={120} step={0.1} value={labelSize.heightMm}
                  onChange={(event) => changeLabelHeight(event.target.value)} />
              </label>
              <label className="qr-template-ratio-lock">
                <input type="checkbox" checked={ratioLocked} onChange={(event) => {
                  const next = event.target.checked;
                  setRatioLocked(next);
                  if (next) setLabelSize((current) => {
                    const widthMm = Math.min(120 * 70 / 92, Math.max(30, current.widthMm));
                    return { widthMm, heightMm: Math.round(widthMm * 92 / 70 * 10) / 10 };
                  });
                }} />
                {english ? "Keep aspect ratio" : "Mantieni proporzioni"}
              </label>
            </div>
            {printMetrics && <div className={`qr-template-scan-warning ${printMetrics.moduleSizeMm < 0.3 ? "is-critical" : printMetrics.moduleSizeMm < 0.4 ? "is-warning" : ""}`}>
              {printMetrics.moduleSizeMm < 0.4
                ? (english
                  ? `QR modules are small (${printMetrics.moduleSizeMm.toFixed(2)} mm). Scanning may be unreliable; use a larger label and test with a phone.`
                  : `I moduli QR sono piccoli (${printMetrics.moduleSizeMm.toFixed(2)} mm). La scansione potrebbe essere difficile: aumenta la dimensione e prova con il telefono.`)
                : (english
                  ? `Estimated QR module size: ${printMetrics.moduleSizeMm.toFixed(2)} mm.`
                  : `Dimensione stimata del modulo QR: ${printMetrics.moduleSizeMm.toFixed(2)} mm.`)}
            </div>}
            <div className="qr-template-print-controls">
              {!isBatch && <label>
                <span>{english ? "Labels to print" : "Etichette da stampare"}</span>
                <input type="number" min={1} max={48} step={1} value={copies}
                  onChange={(event) => setCopies(Number(event.target.value))} />
              </label>}
              <small>{isBatch
                ? (english ? `${batchItems?.length ?? 0} distinct QR codes · A4 multi-page sheet · save one PDF from the print dialog.` : `${batchItems?.length ?? 0} QR diversi · fogli A4 multipagina · salva un unico PDF dalla finestra di stampa.`)
                : (english ? "A4 sheets · SVG crop marks · print at 100% (disable Fit to page) or save as PDF." : "Fogli A4 · segni di taglio SVG · stampa al 100% (disattiva Adatta alla pagina) o salva in PDF.")}
              </small>
            </div>
            <div className="qr-template-actions">
              {!isBatch && <Button onClick={downloadSelected} disabled={!svg || labelSize.widthMm < 30 || labelSize.widthMm > 120 || labelSize.heightMm < 30 || labelSize.heightMm > 120}>
                <Icon name="download" size={16} />{english ? "Download SVG" : "Scarica SVG"}
              </Button>}
              <Button variant="secondary" onClick={printA4} disabled={!svg || !printMetrics || labelSize.widthMm < 30 || labelSize.widthMm > 120 || labelSize.heightMm < 30 || labelSize.heightMm > 120 || (!isBatch && (copies < 1 || copies > 48))}>
                <Icon name="printer" size={16} />{isBatch
                  ? (english ? `Print ${batchItems?.length ?? 0} different labels / Save PDF` : `Stampa ${batchItems?.length ?? 0} etichette diverse / Salva PDF`)
                  : (english ? "Print A4 / Save PDF" : "Stampa A4 / Salva PDF")}
              </Button>
            </div>
            </> }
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
        {catalogOnly
          ? (english
            ? "The purchase belongs to your Vivarqo account, not to an individual animal. From each animal profile you can choose a different unlocked layout and customize its printed fields, size and number of copies."
            : "L'acquisto appartiene al tuo account Vivarqo, non a un singolo animale. Dalla scheda di ogni esemplare puoi scegliere un modello sbloccato diverso e personalizzare campi stampati, dimensioni e numero di copie.")
          : selectedId === "expo"
            ? (english ? "Expo flyers use only the public fields enabled for each profile. The public photo is included only when photo sharing is enabled; private notes, health records and location details are never printed." : "Le schede Expo usano soltanto i campi pubblici abilitati per ogni profilo. La foto viene inclusa solo se la condivisione della foto è attiva; note private, dati sanitari e posizione non vengono mai stampati.")
            : english
              ? (isBatch ? "Public labels use only the common allowlist of every selected profile. Private notes, health records and location details are never printed." : qrVisibility === "public" ? "This is a public QR. It opens the share page using only the enabled public fields." : "This internal QR requires the animal owner to sign in to Vivarqo.")
              : (isBatch ? "Le etichette pubbliche usano solo i campi comuni autorizzati in tutte le schede. Note private, dati sanitari e posizione non vengono mai stampati." : qrVisibility === "public" ? "Questo QR è pubblico: apre la scheda condivisa usando soltanto i campi pubblicati." : "Questo QR è interno: per consultare la scheda è necessario accedere a Vivarqo.")}
      </p>
    </div>
  );
  if (layout === "page") {
    return (
      <section className="qr-template-page">
        <header className="qr-template-page-heading">
          <div>
            <p className="eyebrow">{english ? "QR PERSONALIZATION" : "PERSONALIZZAZIONE QR"}</p>
            <h1>{english ? "QR template gallery" : "Galleria modelli QR"}</h1>
            <p>{english
              ? "Unlock a design once and use it on every animal. Choose and customize the layout independently from each animal profile."
              : "Sblocca un modello una sola volta e usalo su tutti gli animali. Scegli e personalizza il layout in modo indipendente dalla scheda di ogni esemplare."}</p>
          </div>
          {onNavigateToAnimals && <Button variant="secondary" onClick={onNavigateToAnimals}>
            <Icon name="qr-code" size={16} />{english ? "Choose an animal" : "Scegli un animale"}
          </Button>}
        </header>
        {content}
      </section>
    );
  }
  return <Modal title={english ? "QR print templates" : "Modelli QR da stampare"} onClose={onClose} wide className="qr-template-modal">{content}</Modal>;
}
