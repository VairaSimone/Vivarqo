import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { BreederProfileDto } from "@vivarqo/contracts/settings";
import type { CitesTransferDeclarationDto } from "@vivarqo/contracts/animals";
import { api, ApiError } from "../../lib/api";
import { Alert, Badge, Button, EmptyState, Field, Icon, Input, Panel, PanelHeader, Select, Textarea, useToast } from "../../components/ui";
import type { Locale } from "../../lib/domain";
import { formatDateTime } from "../../lib/domain";
import { CitesTransferDeclaration } from "./CitesTransferDeclaration";
import "./AnimalMovementHistory.css";

type Move = {
  id: string;
  movedAt: string;
  reason?: string | null;
  fromLocation?: { name: string } | null;
  toLocation?: { name: string } | null;
};
type Transfer = {
  id: string;
  transferType: string;
  recipientName: string;
  recipientEmail?: string | null;
  recipientBreeder?: string | null;
  transferredAt: string;
  priceCents?: string | null;
  notes?: string | null;
  citesDeclaration?: CitesTransferDeclarationDto | null;
};
type AnimalTransferInfo = {
  id: string;
  name: string;
  species: string;
  commonName: string | null;
  sex: string;
  morph: string | null;
  birthDate: string | null;
  isCites: boolean;
  citesNumber: string | null;
  citesAnnex: string | null;
  citesAuthority: string | null;
  citesIssuedAt: string | null;
  citesExpiresAt: string | null;
  originType: string | null;
  originPlace: string | null;
  originDescription: string | null;
  markings: Array<{ type: string; value: string }>;
};
type MovementEvent =
  | { id: string; kind: "move"; occurredAt: string; title: string; detail: string }
  | { id: string; kind: "transfer"; occurredAt: string; title: string; detail: string; transfer: Transfer };

function blankToNull(value: string): string | null {
  return value.trim() || null;
}

function breederProfileMissing(profile: BreederProfileDto | null): string[] {
  if (!profile) return ["fullName", "taxCode", "address", "postalCode", "city", "province", "phone"];
  return (["fullName", "taxCode", "address", "postalCode", "city", "province", "phone"] as const)
    .filter((key) => !profile[key]?.trim());
}

export function AnimalMovementHistory({ id, locale, readOnly, onTransferRecorded }: {
  id: string;
  locale: Locale;
  readOnly: boolean;
  onTransferRecorded: () => void;
}) {
  const it = locale === "it";
  const [moves, setMoves] = useState<Move[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [animalInfo, setAnimalInfo] = useState<AnimalTransferInfo | null>(null);
  const [breederProfile, setBreederProfile] = useState<BreederProfileDto | null>(null);
  const [type, setType] = useState("sale");
  const [recipientName, setRecipientName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [recipientBreeder, setRecipientBreeder] = useState("");
  const [recipientTaxCode, setRecipientTaxCode] = useState("");
  const [recipientAddress, setRecipientAddress] = useState("");
  const [recipientPostalCode, setRecipientPostalCode] = useState("");
  const [recipientCity, setRecipientCity] = useState("");
  const [recipientProvince, setRecipientProvince] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [citesAnnex, setCitesAnnex] = useState("");
  const [citesAuthority, setCitesAuthority] = useState("");
  const [citesIssuedAt, setCitesIssuedAt] = useState("");
  const [citesExpiresAt, setCitesExpiresAt] = useState("");
  const [originCountry, setOriginCountry] = useState("");
  const [originDocumentType, setOriginDocumentType] = useState("");
  const [originDocumentNumber, setOriginDocumentNumber] = useState("");
  const [originDocumentDate, setOriginDocumentDate] = useState("");
  const [originAuthority, setOriginAuthority] = useState("");
  const [countryOfProvenance, setCountryOfProvenance] = useState("");
  const [sourceCode, setSourceCode] = useState("");
  const [importPermitNumber, setImportPermitNumber] = useState("");
  const [importPermitDate, setImportPermitDate] = useState("");
  const [citesCertificateNumber, setCitesCertificateNumber] = useState("");
  const [citesCertificateDate, setCitesCertificateDate] = useState("");
  const [purchaseInvoiceNumber, setPurchaseInvoiceNumber] = useState("");
  const [purchaseInvoiceDate, setPurchaseInvoiceDate] = useState("");
  const [purchaseInvoiceCompany, setPurchaseInvoiceCompany] = useState("");
  const [customsDocumentNumber, setCustomsDocumentNumber] = useState("");
  const [customsDocumentDate, setCustomsDocumentDate] = useState("");
  const [date, setDate] = useState(() => {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    return now.toISOString().slice(0, 16);
  });
  const [price, setPrice] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [declaration, setDeclaration] = useState<CitesTransferDeclarationDto | null>(null);
  const { toast, show } = useToast();

  async function loadHistory() {
    const [moveResponse, transferResponse] = await Promise.all([
      api.get<{ moves: Move[] }>("/animals/" + encodeURIComponent(id) + "/location-history"),
      api.get<{ animal: AnimalTransferInfo; transfers: Transfer[] }>("/animals/" + encodeURIComponent(id) + "/transfers"),
    ]);
    setMoves(moveResponse.moves);
    setAnimalInfo(transferResponse.animal);
    setTransfers(transferResponse.transfers);
    if (transferResponse.animal.isCites) {
      try {
        const breederResponse = await api.get<{ profile: BreederProfileDto }>("/account/breeder-profile");
        setBreederProfile(breederResponse.profile);
      } catch {
        // Keep the transfer history available even if the reusable seller profile cannot be loaded.
        setBreederProfile(null);
      }
    } else {
      setBreederProfile(null);
    }
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void loadHistory().catch((reason: unknown) => {
      if (!active) return;
      setError(reason instanceof ApiError ? reason.message : (it ? "Impossibile caricare lo storico." : "Unable to load history."));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
    // Load the current animal history when the selected animal or locale changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, it]);

  useEffect(() => {
    if (!originCountry && animalInfo?.originPlace) setOriginCountry(animalInfo.originPlace);
    if (!citesAnnex && animalInfo?.citesAnnex) setCitesAnnex(animalInfo.citesAnnex);
    if (!citesAuthority && animalInfo?.citesAuthority) setCitesAuthority(animalInfo.citesAuthority);
    if (!citesIssuedAt && animalInfo?.citesIssuedAt) setCitesIssuedAt(animalInfo.citesIssuedAt.slice(0, 10));
    if (!citesExpiresAt && animalInfo?.citesExpiresAt) setCitesExpiresAt(animalInfo.citesExpiresAt.slice(0, 10));
    if (!citesCertificateNumber && animalInfo?.citesNumber) setCitesCertificateNumber(animalInfo.citesNumber);
    if (!citesCertificateDate && animalInfo?.citesIssuedAt) setCitesCertificateDate(animalInfo.citesIssuedAt.slice(0, 10));
  }, [animalInfo, originCountry, originAuthority]);

  const missingSellerFields = breederProfileMissing(breederProfile);
  const sellerProfileComplete = missingSellerFields.length === 0;
  const events = useMemo<MovementEvent[]>(() => [
    ...moves.map((move): MovementEvent => ({
      id: "move:" + move.id,
      kind: "move",
      occurredAt: move.movedAt,
      title: (move.fromLocation?.name ?? (it ? "Non assegnato" : "Unassigned"))
        + " → " + (move.toLocation?.name ?? (it ? "Non assegnato" : "Unassigned")),
      detail: move.reason ?? "",
    })),
    ...transfers.map((transfer): MovementEvent => {
      const transferType = transfer.transferType === "sale" ? (it ? "Vendita" : "Sale")
        : transfer.transferType === "gift" ? (it ? "Cessione gratuita" : "Gift")
          : (it ? "Trasferimento ad allevatore" : "Breeder transfer");
      const priceLabel = transfer.priceCents == null ? "" : (Number(transfer.priceCents) / 100)
        .toLocaleString(it ? "it-IT" : "en-GB", { style: "currency", currency: "EUR" });
      return {
        id: "transfer:" + transfer.id,
        kind: "transfer",
        occurredAt: transfer.transferredAt,
        title: transfer.recipientName + " · " + transferType,
        detail: [transfer.recipientBreeder, priceLabel, transfer.notes].filter(Boolean).join(" · "),
        transfer,
      };
    }),
  ].sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt)), [moves, transfers, it]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api.post<{ transfer: Transfer }>("/animals/" + encodeURIComponent(id) + "/transfers", {
        type,
        recipientName: recipientName.trim(),
        recipientEmail: blankToNull(recipientEmail),
        recipientBreeder: blankToNull(recipientBreeder),
        recipientTaxCode: animalInfo?.isCites ? blankToNull(recipientTaxCode) : undefined,
        recipientAddress: animalInfo?.isCites ? blankToNull(recipientAddress) : undefined,
        recipientPostalCode: animalInfo?.isCites ? blankToNull(recipientPostalCode) : undefined,
        recipientCity: animalInfo?.isCites ? blankToNull(recipientCity) : undefined,
        recipientProvince: animalInfo?.isCites ? blankToNull(recipientProvince) : undefined,
        recipientPhone: animalInfo?.isCites ? blankToNull(recipientPhone) : undefined,
        citesAnnex: animalInfo?.isCites ? blankToNull(citesAnnex) : undefined,
        citesAuthority: animalInfo?.isCites ? blankToNull(citesAuthority) : undefined,
        citesIssuedAt: animalInfo?.isCites ? (citesIssuedAt || null) : undefined,
        citesExpiresAt: animalInfo?.isCites ? (citesExpiresAt || null) : undefined,
        originCountry: animalInfo?.isCites ? blankToNull(originCountry) : undefined,
        originDocumentType: animalInfo?.isCites ? (originDocumentType || null) : undefined,
        originDocumentNumber: animalInfo?.isCites ? blankToNull(originDocumentNumber) : undefined,
        originDocumentDate: animalInfo?.isCites ? (originDocumentDate || null) : undefined,
        originAuthority: animalInfo?.isCites ? blankToNull(originAuthority) : undefined,
        countryOfProvenance: animalInfo?.isCites ? blankToNull(countryOfProvenance) : undefined,
        sourceCode: animalInfo?.isCites ? blankToNull(sourceCode) : undefined,
        importPermitNumber: animalInfo?.isCites ? blankToNull(importPermitNumber) : undefined,
        importPermitDate: animalInfo?.isCites ? (importPermitDate || null) : undefined,
        citesCertificateNumber: animalInfo?.isCites ? blankToNull(citesCertificateNumber) : undefined,
        citesCertificateDate: animalInfo?.isCites ? (citesCertificateDate || null) : undefined,
        purchaseInvoiceNumber: animalInfo?.isCites ? blankToNull(purchaseInvoiceNumber) : undefined,
        purchaseInvoiceDate: animalInfo?.isCites ? (purchaseInvoiceDate || null) : undefined,
        purchaseInvoiceCompany: animalInfo?.isCites ? blankToNull(purchaseInvoiceCompany) : undefined,
        customsDocumentNumber: animalInfo?.isCites ? blankToNull(customsDocumentNumber) : undefined,
        customsDocumentDate: animalInfo?.isCites ? (customsDocumentDate || null) : undefined,
        transferredAt: new Date(date).toISOString(),
        priceCents: price === "" ? null : Math.round(Number(price) * 100),
        notes: notes.trim() || null,
      });
      setRecipientName("");
      setRecipientEmail("");
      setRecipientBreeder("");
      setRecipientTaxCode("");
      setRecipientAddress("");
      setRecipientPostalCode("");
      setRecipientCity("");
      setRecipientProvince("");
      setRecipientPhone("");
      setCitesAnnex("");
      setCitesAuthority("");
      setCitesIssuedAt("");
      setCitesExpiresAt("");
      setOriginDocumentNumber("");
      setOriginDocumentDate("");
      setCountryOfProvenance("");
      setImportPermitNumber("");
      setImportPermitDate("");
      setPurchaseInvoiceNumber("");
      setPurchaseInvoiceDate("");
      setPurchaseInvoiceCompany("");
      setCustomsDocumentNumber("");
      setCustomsDocumentDate("");
      setPrice("");
      setNotes("");
      setFormOpen(false);
      if (result.transfer.citesDeclaration) setDeclaration(result.transfer.citesDeclaration);
      onTransferRecorded();
      show(it ? "Cessione registrata." : "Transfer recorded.");
      try {
        await loadHistory();
      } catch {
        setError(it ? "Cessione registrata, ma non è stato possibile aggiornare lo storico." : "Transfer recorded, but the history could not be refreshed.");
      }
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Impossibile registrare la cessione." : "Unable to record the transfer."));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <Panel className="animal-movement-history">
      <PanelHeader
        title={it ? "Spostamenti e cessioni" : "Movements and transfers"}
        description={it ? "Un'unica cronologia per cambi di posizione e passaggi di proprietà." : "One timeline for location changes and ownership transfers."}
        action={!readOnly ? <Button size="sm" variant={formOpen ? "secondary" : "primary"} onClick={() => setFormOpen((open) => !open)}>
          <Icon name={formOpen ? "x" : "plus"} size={14} />{formOpen ? (it ? "Chiudi" : "Close") : (it ? "Registra cessione" : "Record transfer")}
        </Button> : undefined}
      />
      {error && <Alert tone="danger">{error}</Alert>}
      {formOpen && !readOnly && <form className="form-stack animal-transfer-form" onSubmit={submit}>
        <div className="form-grid">
          <Field label={it ? "Tipo" : "Type"}>
            <Select value={type} onChange={(event) => setType(event.target.value)}>
              <option value="sale">{it ? "Vendita" : "Sale"}</option>
              <option value="gift">{it ? "Cessione gratuita" : "Gift"}</option>
              <option value="breeder_transfer">{it ? "Trasferimento ad allevatore" : "Breeder transfer"}</option>
            </Select>
          </Field>
          <Field label={it ? "Destinatario" : "Recipient"}>
            <Input required maxLength={160} value={recipientName} onChange={(event) => setRecipientName(event.target.value)} />
          </Field>
          <Field label={it ? "Data e ora" : "Date and time"}>
            <Input required type="datetime-local" value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>
        </div>

        {animalInfo?.isCites && <>
          <div className="animal-cites-transfer-intro">
            <div>
              <strong>{it ? "Dichiarazione di cessione CITES" : "CITES transfer declaration"}</strong>
              <p>{it
                ? "I dati dell'animale e del cedente saranno precompilati. Inserisci i dati del ricevente e verifica la documentazione di provenienza."
                : "Animal and transferor details are pre-filled. Enter the recipient details and verify the provenance records."}</p>
            </div>
            <Badge tone={sellerProfileComplete ? "success" : "warning"}>{sellerProfileComplete ? (it ? "Cedente configurato" : "Transferor configured") : (it ? "Profilo da completare" : "Profile incomplete")}</Badge>
          </div>
          {!sellerProfileComplete && <Alert tone="warning">
            {it
              ? "Prima di registrare la cessione, completa i dati richiesti in Impostazioni → Dati allevatore: nome e cognome, codice fiscale, indirizzo, CAP, comune, provincia e telefono."
              : "Before recording the transfer, complete Settings → Breeder details: full name, tax code, address, postal code, city, province and phone."}
          </Alert>}
          <div className="form-grid animal-cites-recipient-fields">
            <Field label={it ? "Allegato CITES" : "CITES annex"}><Input maxLength={24} placeholder="A / B / C" value={citesAnnex} onChange={(event) => setCitesAnnex(event.target.value)} /></Field>
            <Field label={it ? "Autorità che ha rilasciato il documento" : "Issuing authority"}><Input maxLength={160} value={citesAuthority} onChange={(event) => setCitesAuthority(event.target.value)} /></Field>
            <Field label={it ? "Data rilascio CITES" : "CITES issue date"}><Input type="date" value={citesIssuedAt} onChange={(event) => setCitesIssuedAt(event.target.value)} /></Field>
            <Field label={it ? "Scadenza CITES" : "CITES expiry date"}><Input type="date" value={citesExpiresAt} onChange={(event) => setCitesExpiresAt(event.target.value)} /></Field>
            <Field label={it ? "Codice fiscale ricevente" : "Recipient tax code"}><Input required maxLength={16} value={recipientTaxCode} onChange={(event) => setRecipientTaxCode(event.target.value.toLocaleUpperCase())} /></Field>
            <Field label={it ? "Indirizzo ricevente" : "Recipient address"}><Input required maxLength={240} value={recipientAddress} onChange={(event) => setRecipientAddress(event.target.value)} /></Field>
            <Field label={it ? "CAP" : "Postal code"}><Input required maxLength={16} value={recipientPostalCode} onChange={(event) => setRecipientPostalCode(event.target.value)} /></Field>
            <Field label={it ? "Comune" : "City"}><Input required maxLength={120} value={recipientCity} onChange={(event) => setRecipientCity(event.target.value)} /></Field>
            <Field label={it ? "Provincia" : "Province / state"}><Input required maxLength={80} value={recipientProvince} onChange={(event) => setRecipientProvince(event.target.value)} /></Field>
            <Field label={it ? "Telefono (facoltativo)" : "Phone (optional)"}><Input maxLength={40} value={recipientPhone} onChange={(event) => setRecipientPhone(event.target.value)} /></Field>
          </div>
          <details className="form-optional-details" open>
            <summary>{it ? "Verifica e completa la provenienza dell'esemplare" : "Verify and complete the specimen provenance"}</summary>
            <div className="form-grid">
              <Field label={it ? "Nome comune" : "Common name"}>
                <Input value={animalInfo.commonName || ""} readOnly />
              </Field>
              <Field label={it ? "Fonte / codice CITES" : "CITES source code"}>
                <Input maxLength={24} value={sourceCode} onChange={(event) => setSourceCode(event.target.value)} />
              </Field>
              <Field label={it ? "Paese / luogo di origine" : "Country / place of origin"}>
                <Input maxLength={120} value={originCountry} onChange={(event) => setOriginCountry(event.target.value)} />
              </Field>
              <Field label={it ? "Paese di provenienza" : "Country of provenance"}>
                <Input maxLength={120} value={countryOfProvenance} onChange={(event) => setCountryOfProvenance(event.target.value)} />
              </Field>
              <Field label={it ? "Ufficio / autorità CITES" : "CITES office / authority"}>
                <Input maxLength={160} value={originAuthority} onChange={(event) => setOriginAuthority(event.target.value)} />
              </Field>
              <Field label={it ? "Documento di provenienza (altro)" : "Other supporting document type"}>
                <Select value={originDocumentType} onChange={(event) => setOriginDocumentType(event.target.value)}>
                  <option value="">{it ? "Seleziona…" : "Select…"}</option>
                  <option value="birth_notification">{it ? "Denuncia di nascita in cattività" : "Captive birth notification"}</option>
                  <option value="purchase_document">{it ? "Documento di acquisto" : "Purchase document"}</option>
                  <option value="previous_declaration">{it ? "Precedente dichiarazione di cessione" : "Previous transfer declaration"}</option>
                  <option value="other">{it ? "Altro" : "Other"}</option>
                </Select>
              </Field>
              <Field label={it ? "Altro documento - numero" : "Other document number"}>
                <Input maxLength={160} value={originDocumentNumber} onChange={(event) => setOriginDocumentNumber(event.target.value)} />
              </Field>
              <Field label={it ? "Altro documento - data" : "Other document date"}>
                <Input type="date" value={originDocumentDate} onChange={(event) => setOriginDocumentDate(event.target.value)} />
              </Field>
              <Field label={it ? "Permesso importazione - numero" : "Import permit number"}>
                <Input maxLength={160} value={importPermitNumber} onChange={(event) => setImportPermitNumber(event.target.value)} />
              </Field>
              <Field label={it ? "Permesso importazione - data" : "Import permit date"}>
                <Input type="date" value={importPermitDate} onChange={(event) => setImportPermitDate(event.target.value)} />
              </Field>
              <Field label={it ? "Certificato CITES - numero" : "CITES certificate number"}>
                <Input maxLength={160} value={citesCertificateNumber} onChange={(event) => setCitesCertificateNumber(event.target.value)} />
              </Field>
              <Field label={it ? "Certificato CITES - data" : "CITES certificate date"}>
                <Input type="date" value={citesCertificateDate} onChange={(event) => setCitesCertificateDate(event.target.value)} />
              </Field>
              <Field label={it ? "Fattura acquisto - numero" : "Purchase invoice number"}>
                <Input maxLength={160} value={purchaseInvoiceNumber} onChange={(event) => setPurchaseInvoiceNumber(event.target.value)} />
              </Field>
              <Field label={it ? "Fattura acquisto - data" : "Purchase invoice date"}>
                <Input type="date" value={purchaseInvoiceDate} onChange={(event) => setPurchaseInvoiceDate(event.target.value)} />
              </Field>
              <Field label={it ? "Fattura acquisto - ditta" : "Purchase invoice company"}>
                <Input maxLength={160} value={purchaseInvoiceCompany} onChange={(event) => setPurchaseInvoiceCompany(event.target.value)} />
              </Field>
              <Field label={it ? "Bolla doganale - numero" : "Customs document number"}>
                <Input maxLength={160} value={customsDocumentNumber} onChange={(event) => setCustomsDocumentNumber(event.target.value)} />
              </Field>
              <Field label={it ? "Bolla doganale - data" : "Customs document date"}>
                <Input type="date" value={customsDocumentDate} onChange={(event) => setCustomsDocumentDate(event.target.value)} />
              </Field>
            </div>
          </details>
          <Alert tone="info">
            {it
              ? "Vivarqo riporta automaticamente specie, sesso, nascita, marcaggi e identificativo CITES presenti nella scheda. Controlla i dati e allega al documento le prove di acquisizione legale: questa dichiarazione non sostituisce certificati o permessi ufficiali."
              : "Vivarqo automatically includes species, sex, birth date, markings and the CITES identifier stored in the animal record. Check the details and attach proof of legal acquisition: this declaration does not replace official certificates or permits."}
          </Alert>
        </>}

        <details className="form-optional-details" open={Boolean(recipientEmail || recipientBreeder || price || notes.trim())}>
          <summary>{it ? "Aggiungi email, allevamento, prezzo e note" : "Add email, facility, price and notes"}</summary>
          <div className="form-grid">
            <Field label="Email"><Input type="email" maxLength={254} value={recipientEmail} onChange={(event) => setRecipientEmail(event.target.value)} /></Field>
            <Field label={it ? "Allevatore / attività" : "Breeder / business"}><Input maxLength={160} value={recipientBreeder} onChange={(event) => setRecipientBreeder(event.target.value)} /></Field>
            <Field label={it ? "Prezzo (€)" : "Price (€)"}><Input type="number" min="0" max="1000000" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} /></Field>
            <Field label={it ? "Note" : "Notes"}><Textarea rows={2} maxLength={5000} value={notes} onChange={(event) => setNotes(event.target.value)} /></Field>
          </div>
        </details>
        <div className="modal-actions">
          <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>{it ? "Annulla" : "Cancel"}</Button>
          <Button type="submit" disabled={busy || !recipientName.trim() || (Boolean(animalInfo?.isCites) && !sellerProfileComplete)}>
            {busy ? (it ? "Salvataggio…" : "Saving…") : (it ? "Registra cessione" : "Record transfer")}
          </Button>
        </div>
      </form>}

      {loading ? <div className="loading-state"><span className="spinner" /><span className="loading-state-label">{it ? "Caricamento storico" : "Loading history"}</span></div>
        : events.length
          ? <ol className="animal-movement-timeline">
            {events.map((event) => <li className="animal-movement-event" key={event.id}>
              <span className={"animal-movement-marker is-" + event.kind}><Icon name={event.kind === "move" ? "leaf" : "file"} size={15} /></span>
              <div>
                <div className="animal-movement-meta"><time dateTime={event.occurredAt}>{formatDateTime(event.occurredAt, locale)}</time><Badge>{event.kind === "move" ? (it ? "Spostamento" : "Move") : (it ? "Cessione" : "Transfer")}</Badge></div>
                <strong>{event.title}</strong>
                {event.detail && <p>{event.detail}</p>}
                {event.kind === "transfer" && event.transfer.citesDeclaration && <div className="animal-cites-print-action">
                  <Button size="sm" variant="secondary" onClick={() => setDeclaration(event.transfer.citesDeclaration ?? null)}>
                    <Icon name="printer" size={14} />{it ? "Stampa dichiarazione CITES" : "Print CITES declaration"}
                  </Button>
                </div>}
              </div>
            </li>)}
          </ol>
          : <EmptyState
            title={it ? "Nessuno spostamento o trasferimento" : "No movements or transfers yet"}
            description={it ? "Quando cambi la posizione dell'animale o lo cedi, gli eventi compariranno qui in ordine cronologico." : "When you move or transfer this animal, the events will appear here in chronological order."}
            nextStep={it ? "Puoi iniziare registrando una cessione oppure spostando l'animale dalla sezione Posizione." : "Start by recording a transfer or moving the animal from the Location section."}
            action={!readOnly ? <Button size="sm" onClick={() => setFormOpen(true)}><Icon name="plus" size={14} />{it ? "Registra cessione" : "Record transfer"}</Button> : undefined}
          />}
    </Panel>
    {declaration && <CitesTransferDeclaration declaration={declaration} locale={locale} onClose={() => setDeclaration(null)} />}
    {toast}
  </>;
}
