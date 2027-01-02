import { Modal, Button, Icon } from "../../components/ui";
import type { Locale } from "../../lib/domain";
import type { CitesTransferDeclarationDto } from "@vivarqo/contracts/animals";
import "./CitesTransferDeclaration.css";

function dateLabel(value: string | null, locale: Locale): string {
  if (!value) return "—";
  const date = new Date(value.length === 10 ? value + "T00:00:00" : value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(locale === "it" ? "it-IT" : "en-GB");
}

function sourceLabel(value: string | null, locale: Locale): string {
  const labels: Record<string, [string, string]> = {
    bred_in_house: ["Nato / allevato in cattività", "Bred in captivity"],
    purchased: ["Acquistato", "Purchased"],
    adopted: ["Adottato", "Adopted"],
    rescue: ["Recupero", "Rescue"],
    wild_caught: ["Prelevato in natura", "Wild-caught"],
    transferred: ["Ricevuto in cessione", "Transferred"],
    unknown: ["Sconosciuto", "Unknown"],
    other: ["Altro", "Other"],
  };
  if (!value) return "—";
  return labels[value]?.[locale === "it" ? 0 : 1] ?? value;
}

function sexLabel(value: string, locale: Locale): string {
  if (value === "male") return locale === "it" ? "Maschio" : "Male";
  if (value === "female") return locale === "it" ? "Femmina" : "Female";
  return locale === "it" ? "Non specificato" : "Unspecified";
}

function transferLabel(value: string, locale: Locale): string {
  if (value === "sale") return locale === "it" ? "Vendita" : "Sale";
  if (value === "gift") return locale === "it" ? "Cessione gratuita" : "Gift";
  return locale === "it" ? "Trasferimento ad allevatore" : "Breeder transfer";
}

function documentTypeLabel(value: string | null, locale: Locale): string {
  const labels: Record<string, [string, string]> = {
    birth_notification: ["Denuncia di nascita in cattività", "Captive birth notification"],
    cites_certificate: ["Certificato CITES", "CITES certificate"],
    import_permit: ["Permesso di importazione", "Import permit"],
    purchase_document: ["Documento di acquisto", "Purchase document"],
    previous_declaration: ["Precedente dichiarazione di cessione", "Previous transfer declaration"],
    other: ["Altro documento", "Other document"],
  };
  if (!value) return "—";
  return labels[value]?.[locale === "it" ? 0 : 1] ?? value;
}

function partyAddress(party: CitesTransferDeclarationDto["seller"]): string {
  return [party.address, [party.postalCode, party.city, party.province].filter(Boolean).join(" "), party.facilityAddress]
    .filter(Boolean).join(" · ");
}

export function CitesTransferDeclaration({ declaration, locale, onClose }: {
  declaration: CitesTransferDeclarationDto;
  locale: Locale;
  onClose: () => void;
}) {
  const it = locale === "it";

  function printDocument() {
    document.body.classList.add("printing-cites-declaration");
    const cleanup = () => document.body.classList.remove("printing-cites-declaration");
    window.addEventListener("afterprint", cleanup, { once: true });
    window.print();
  }

  const animal = declaration.animal;
  const markings = animal.markings.map((item) => item.type.toLocaleUpperCase() + ": " + item.value).join(" · ") || "—";
  const transferDate = dateLabel(declaration.transferredAt, locale);

  return <Modal
    title={it ? "Dichiarazione di cessione CITES" : "CITES transfer declaration"}
    wide
    className="cites-declaration-modal"
    onClose={onClose}
  >
    <div className="cites-declaration-toolbar">
      <p>{it
        ? "Documento precompilato. Verifica gli estremi di provenienza, allega la documentazione pertinente e stampa due copie da firmare."
        : "Pre-filled document. Verify the provenance details, attach supporting records and print two copies for signature."}</p>
      <div>
        <Button variant="secondary" onClick={onClose}>{it ? "Chiudi" : "Close"}</Button>
        <Button onClick={printDocument}><Icon name="printer" size={15} />{it ? "Stampa" : "Print"}</Button>
      </div>
    </div>

    <article className="cites-declaration-print">
      <header className="cites-declaration-heading">
        <p>{it ? "DOCUMENTO DI TRACCIABILITÀ" : "TRACEABILITY DOCUMENT"}</p>
        <h1>{it ? "DICHIARAZIONE DI CESSIONE AI FINI CITES" : "CITES TRANSFER DECLARATION"}</h1>
        <span>{it ? "Dichiarazione privata di passaggio di detenzione e proprietà" : "Private declaration of transfer of possession and ownership"}</span>
      </header>

      <section>
        <h2>{it ? "1. Cedente" : "1. Transferor"}</h2>
        <p><strong>{declaration.seller.fullName}</strong> — {it ? "Codice fiscale" : "Tax code"}: {declaration.seller.taxCode}</p>
        <p>{partyAddress(declaration.seller)}</p>
        <p>{it ? "Telefono" : "Phone"}: {declaration.seller.phone || "—"} · Email: {declaration.seller.email || "—"}</p>
        {declaration.seller.breederName && <p>{it ? "Allevamento / attività" : "Breeding facility / business"}: {declaration.seller.breederName}</p>}
      </section>

      <section>
        <h2>{it ? "2. Ricevente" : "2. Recipient"}</h2>
        <p><strong>{declaration.recipient.fullName}</strong> — {it ? "Codice fiscale" : "Tax code"}: {declaration.recipient.taxCode || "—"}</p>
        <p>{partyAddress(declaration.recipient)}</p>
        <p>{it ? "Telefono" : "Phone"}: {declaration.recipient.phone || "—"} · Email: {declaration.recipient.email || "—"}</p>
        {declaration.recipient.breederName && <p>{it ? "Allevamento / attività" : "Breeding facility / business"}: {declaration.recipient.breederName}</p>}
      </section>

      <section>
        <h2>{it ? "3. Esemplare ceduto" : "3. Transferred specimen"}</h2>
        <table>
          <tbody>
            <tr><th>{it ? "Nome registrato" : "Registered name"}</th><td>{animal.name || "—"}</td><th>{it ? "Quantità" : "Quantity"}</th><td>1</td></tr>
            <tr><th>{it ? "Nome comune" : "Common name"}</th><td>{animal.commonName || "—"}</td><th>{it ? "Nome scientifico" : "Scientific name"}</th><td>{animal.species || "—"}</td></tr>
            <tr><th>{it ? "Sesso" : "Sex"}</th><td>{sexLabel(animal.sex, locale)}</td><th>{it ? "Nascita" : "Birth"}</th><td>{dateLabel(animal.birthDate, locale)}</td></tr>
            <tr><th>{it ? "Morfologia" : "Morph"}</th><td>{animal.morph || "—"}</td><th>{it ? "Marcaggi" : "Markings"}</th><td>{markings}</td></tr>
            <tr><th>{it ? "Numero documento CITES" : "CITES document number"}</th><td>{animal.citesNumber}</td><th>{it ? "Allegato" : "Annex"}</th><td>{animal.citesAnnex || "—"}</td></tr>
            <tr><th>{it ? "Autorità indicata" : "Issuing authority on record"}</th><td>{animal.citesAuthority || "—"}</td><th>{it ? "Data rilascio" : "Issue date"}</th><td>{dateLabel(animal.citesIssuedAt, locale)}</td></tr>
            <tr><th>{it ? "Scadenza" : "Expiry date"}</th><td colSpan={3}>{dateLabel(animal.citesExpiresAt, locale)}</td></tr>
          </tbody>
        </table>
      </section>

      <section>
        <h2>{it ? "4. Provenienza e documentazione" : "4. Origin and supporting documentation"}</h2>
        <table>
          <tbody>
            <tr><th>{it ? "Provenienza registrata" : "Recorded origin"}</th><td>{sourceLabel(animal.originType, locale)}</td></tr>
            <tr><th>{it ? "Fonte / codice CITES" : "CITES source code"}</th><td>{declaration.provenance.sourceCode || "—"}</td></tr>
            <tr><th>{it ? "Paese / luogo di origine" : "Country / place of origin"}</th><td>{declaration.provenance.country || animal.originPlace || "—"}</td></tr>
            <tr><th>{it ? "Paese di provenienza" : "Country of provenance"}</th><td>{declaration.provenance.countryOfProvenance || "—"}</td></tr>
            <tr><th>{it ? "Documento di provenienza" : "Other supporting document type"}</th><td>{documentTypeLabel(declaration.provenance.documentType, locale)}</td></tr>
            <tr><th>{it ? "Numero / protocollo" : "Number / reference"}</th><td>{declaration.provenance.documentNumber || "—"}</td></tr>
            <tr><th>{it ? "Data documento" : "Document date"}</th><td>{dateLabel(declaration.provenance.documentDate, locale)}</td></tr>
            <tr><th>{it ? "Ufficio / autorità" : "Office / authority"}</th><td>{declaration.provenance.authority || "—"}</td></tr>
            <tr><th>{it ? "Permesso importazione" : "Import permit"}</th><td>{declaration.provenance.importPermitNumber || "—"} · {dateLabel(declaration.provenance.importPermitDate, locale)}</td></tr>
            <tr><th>{it ? "Certificato CITES" : "CITES certificate"}</th><td>{declaration.provenance.citesCertificateNumber || "—"} · {dateLabel(declaration.provenance.citesCertificateDate, locale)}</td></tr>
            <tr><th>{it ? "Fattura di acquisto" : "Purchase invoice"}</th><td>{declaration.provenance.purchaseInvoiceNumber || "—"} · {dateLabel(declaration.provenance.purchaseInvoiceDate, locale)} · {declaration.provenance.purchaseInvoiceCompany || "—"}</td></tr>
            <tr><th>{it ? "Bolla doganale" : "Customs document"}</th><td>{declaration.provenance.customsDocumentNumber || "—"} · {dateLabel(declaration.provenance.customsDocumentDate, locale)}</td></tr>
            <tr><th>{it ? "Ambito dell'origine" : "Origin scope"}</th><td>{animal.originScope === "internal" ? (it ? "Interna all'allevamento" : "Within the facility") : animal.originScope === "external" ? (it ? "Esterna" : "External") : "—"}</td></tr>
            <tr><th>{it ? "Precedente proprietario" : "Previous owner"}</th><td>{animal.previousOwner || "—"}</td></tr>
            <tr><th>{it ? "Precedente allevatore" : "Previous breeder"}</th><td>{animal.previousBreeder || "—"}</td></tr>
            <tr><th>{it ? "Note sulla provenienza" : "Origin notes"}</th><td>{animal.originDescription || "—"}</td></tr>
          </tbody>
        </table></table>
      </section>

      <section>
        <h2>{it ? "5. Dichiarazione delle parti" : "5. Parties' declaration"}</h2>
        <p>{it
          ? <>Il/La cedente dichiara di trasferire al/alla ricevente sopra indicato/a l'esemplare descritto, a titolo di <strong>{transferLabel(declaration.transferType, locale).toLocaleLowerCase("it-IT")}</strong>, in data <strong>{transferDate}</strong>, consegnando la documentazione di provenienza in suo possesso. Il/La ricevente dichiara di ricevere l'esemplare e la documentazione indicata.</>
          : <>The transferor declares that the specimen described above is transferred to the recipient as a <strong>{transferLabel(declaration.transferType, locale).toLocaleLowerCase("en-GB")}</strong> on <strong>{transferDate}</strong>, together with the provenance records in their possession. The recipient acknowledges receipt of the specimen and the listed documentation.</>}
        </p>
      </section>

      <div className="cites-declaration-place">
        <strong>{it ? "Luogo e data" : "Place and date"}:</strong> ______________________________________________
      </div>
      <div className="cites-declaration-signatures">
        <div><strong>{it ? "Firma del cedente" : "Transferor signature"}</strong><span /></div>
        <div><strong>{it ? "Firma del ricevente" : "Recipient signature"}</strong><span /></div>
      </div>

      <footer className="cites-declaration-legal-note">
        {it
          ? "Facsimile generato da Vivarqo a supporto della tracciabilità della cessione. Non è un certificato o permesso CITES ufficiale e non sostituisce certificati, autorizzazioni, documenti che provano l'origine legale, eventuali registri o comunicazioni dovute all'autorità competente. Verificare gli obblighi applicabili alla specie e all'allegato prima della cessione."
          : "Template generated by Vivarqo to support transfer traceability. It is not an official CITES certificate or permit and does not replace certificates, permits, proof of legal origin, required registers or notices to the competent authority. Check the requirements applicable to the species and annex before transfer."}
      </footer>
      <div className="cites-declaration-copy-label">{it ? "Stampare in due copie e far firmare entrambe le parti." : "Print two copies and have both parties sign each copy."}</div>
    </article>
  </Modal>;
}
