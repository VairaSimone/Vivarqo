import { useEffect, useState, type FormEvent, type MouseEvent } from "react";
import { api } from "../../lib/api";
import { Alert, Button, Icon, PageHeader, Panel, PanelHeader } from "../../components/ui";
import { PrivacyContact } from "../../components/PrivacyContact";
import type { Locale } from "../../lib/domain";
import "./PrivacyCenterPage.css";

type PrivacyRequestType =
  | "access"
  | "rectification"
  | "erasure"
  | "restriction"
  | "portability"
  | "objection"
  | "consent_withdrawal"
  | "other";

type PrivacyRequestStatus =
  | "received"
  | "in_review"
  | "waiting_for_information"
  | "completed"
  | "rejected";

type PrivacyRequestEventDto = {
  id: string;
  eventType: "status_changed" | "public_response";
  previousStatus: PrivacyRequestStatus | null;
  newStatus: PrivacyRequestStatus | null;
  publicMessage: string | null;
  createdAt: string;
};

type PrivacyRequestDto = {
  id: string;
  requestType: PrivacyRequestType;
  message: string;
  status: PrivacyRequestStatus;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  events: PrivacyRequestEventDto[];
};

const privacyRequestTypes: Record<Locale, Array<{ value: PrivacyRequestType; label: string }>> = {
  it: [
    { value: "access", label: "Accesso ai dati" },
    { value: "rectification", label: "Rettifica dei dati" },
    { value: "erasure", label: "Cancellazione dei dati" },
    { value: "restriction", label: "Limitazione del trattamento" },
    { value: "portability", label: "Portabilità dei dati" },
    { value: "objection", label: "Opposizione al trattamento" },
    { value: "consent_withdrawal", label: "Revoca del consenso" },
    { value: "other", label: "Altra richiesta privacy" },
  ],
  en: [
    { value: "access", label: "Access to personal data" },
    { value: "rectification", label: "Rectification of data" },
    { value: "erasure", label: "Erasure of data" },
    { value: "restriction", label: "Restriction of processing" },
    { value: "portability", label: "Data portability" },
    { value: "objection", label: "Objection to processing" },
    { value: "consent_withdrawal", label: "Withdraw consent" },
    { value: "other", label: "Other privacy request" },
  ],
};


export function PrivacyCenterPage({ locale, navigate }: { locale: Locale; navigate: (path: string) => void }) {
  const it = locale === "it";
  const [personalWorkspace, setPersonalWorkspace] = useState(false);
  const [isPrivacyAdmin, setIsPrivacyAdmin] = useState(false);
  const [privacyRequests, setPrivacyRequests] = useState<PrivacyRequestDto[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(true);
  const [requestType, setRequestType] = useState<PrivacyRequestType>("access");
  const [requestMessage, setRequestMessage] = useState("");
  const [requestSubmitting, setRequestSubmitting] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [requestNotice, setRequestNotice] = useState("");
  const [requestsError, setRequestsError] = useState("");

  useEffect(() => {
    let active = true;
    api.get<{ isPersonalWorkspace: boolean }>("/collaborators/context")
      .then((context) => { if (active) setPersonalWorkspace(context.isPersonalWorkspace); })
      .catch(() => { if (active) setPersonalWorkspace(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    api.get<{ isPrivacyAdmin: boolean }>("/privacy-requests/admin/access")
      .then((result) => { if (active) setIsPrivacyAdmin(result.isPrivacyAdmin); })
      .catch(() => { if (active) setIsPrivacyAdmin(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    api.get<{ requests: PrivacyRequestDto[] }>("/privacy-requests")
      .then((result) => {
        if (active) setPrivacyRequests(result.requests);
      })
      .catch(() => {
        if (active) setRequestsError(it
          ? "Non è stato possibile caricare le richieste privacy."
          : "Privacy requests could not be loaded.");
      })
      .finally(() => {
        if (active) setRequestsLoading(false);
      });
    return () => { active = false; };
  }, [it]);

  const requestTypeLabel = (value: PrivacyRequestType) =>
    privacyRequestTypes[locale].find((item) => item.value === value)?.label ?? value;

  const requestStatusLabel = (value: PrivacyRequestStatus | null) => {
    if (!value) return "—";
    const labels: Record<PrivacyRequestStatus, { it: string; en: string }> = {
      received: { it: "Ricevuta", en: "Received" },
      in_review: { it: "In lavorazione", en: "In review" },
      waiting_for_information: { it: "In attesa di informazioni", en: "Waiting for information" },
      completed: { it: "Completata", en: "Completed" },
      rejected: { it: "Non accolta", en: "Not approved" },
    };
    return labels[value]?.[locale] ?? value;
  };

  function formatRequestDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat(it ? "it-IT" : "en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date);
  }

  async function submitPrivacyRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (requestSubmitting || requestMessage.trim().length < 10) return;
    setRequestSubmitting(true);
    setRequestError("");
    setRequestNotice("");
    try {
      const result = await api.post<{ request: PrivacyRequestDto }>("/privacy-requests", {
        requestType,
        message: requestMessage.trim(),
      });
      setPrivacyRequests((current) => [result.request, ...current].slice(0, 100));
      setRequestMessage("");
      setRequestNotice(it
        ? "Richiesta registrata. Puoi seguirne lo stato nell’elenco qui sotto."
        : "Request recorded. You can follow its status in the list below.");
    } catch {
      setRequestError(it
        ? "Non è stato possibile registrare la richiesta. Riprova."
        : "The request could not be recorded. Please try again.");
    } finally {
      setRequestSubmitting(false);
    }
  }

  const openDocument = (path: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    navigate(path);
  };

  return (
    <div className="page-stack privacy-center">
      <PageHeader
        eyebrow={it ? "ACCOUNT E DATI" : "ACCOUNT AND DATA"}
        title={it ? "Centro privacy" : "Privacy centre"}
        description={it
          ? "Gestisci direttamente i dati disponibili nell’app e distingui queste operazioni dalle richieste che richiedono l’intervento del titolare."
          : "Manage the data available in the app and distinguish these actions from requests that require the controller's involvement."}
      />

      {isPrivacyAdmin && (
        <Panel className="privacy-center-panel privacy-admin-entry">
          <div className="privacy-center-admin-entry-copy">
            <div>
              <strong>{it ? "Area riservata al team privacy" : "Privacy team area"}</strong>
              <p>{it ? "Gestisci la coda delle richieste, le assegnazioni, gli stati e le comunicazioni ai richiedenti." : "Manage the request queue, assignments, statuses and requester-facing messages."}</p>
            </div>
            <Button variant="secondary" onClick={() => navigate("/admin/privacy-requests")}>
              <Icon name="shield-check" size={16} />
              {it ? "Apri gestione pratiche" : "Open case management"}
            </Button>
          </div>
        </Panel>
      )}

      <Alert tone="info">
        <div className="privacy-center-alert-copy">
          <strong>{it ? "Cosa puoi fare qui" : "What you can do here"}</strong>
          <p>{personalWorkspace
            ? (it
              ? "Puoi esportare una copia dei dati disponibili, correggere le informazioni modificabili, gestire la procedura di cancellazione dell’account e inviare o consultare richieste privacy relative al tuo account."
              : "You can export a copy of the available data, correct editable information, open the account deletion procedure and submit or track privacy requests relating to your account.")
            : (it
              ? "Puoi correggere le informazioni del tuo account personale e inviare o consultare richieste privacy. Le richieste restano associate al tuo account anche mentre usi un workspace condiviso; l’esportazione dei dati gestionali personali richiede invece il workspace personale."
              : "You can correct your personal account information and submit or track privacy requests. Requests remain linked to your account while you use a shared workspace; exporting personal management data still requires your personal workspace.")}</p>
        </div>
      </Alert>

      <Panel className="privacy-center-panel privacy-contact-panel">
        <PanelHeader
          title={it ? "Contatto privacy del titolare" : "Data controller privacy contact"}
          description={it
            ? "Per comunicazioni relative ai dati personali e per esercitare i tuoi diritti."
            : "For personal-data enquiries and to exercise your data-protection rights."}
        />
        <div className="privacy-center-copy">
          <p><PrivacyContact locale={locale} /></p>
          <p className="privacy-center-muted">{it
            ? "Puoi usare questo recapito anche senza inviare una richiesta dal modulo. Per seguire lo stato di una pratica, usa invece la sezione Le tue richieste."
            : "You can use this contact address without submitting the form. To track a case, use the Your requests section."}</p>
        </div>
      </Panel>

      <div className="privacy-center-sections">
        <section className="privacy-center-section" aria-label={it ? "Scarica i dati" : "Download data"}>
          <Panel className="privacy-center-panel">
            <PanelHeader
              title={it ? "Scarica i tuoi dati" : "Download your data"}
              description={it
                ? "Crea una copia privata delle sezioni disponibili nel tuo account."
                : "Create a private copy of the sections available in your account."}
            />
            <div className="privacy-center-copy">
              <p>{it
                ? "L’esportazione genera un archivio ZIP. Le tabelle dei dati sono in formato CSV; documenti e fotografie di animali e uova possono essere aggiunti come allegati."
                : "The export creates a ZIP archive. Data tables are provided as CSV files; animal and egg documents and photos can be included as attachments."}</p>
              <p>{personalWorkspace
                ? (it
                  ? "Puoi selezionare animali e schede, alimentazioni e registri di cura, riproduzione, finanze e inventario. Puoi includere o escludere gli allegati."
                  : "You can select animals and profiles, feeding and care records, reproduction, finances and inventory. Attachments can be included or excluded.")
                : (it
                  ? "L'esportazione del workspace condiviso è riservata al proprietario. Per scaricare i dati del tuo account personale, passa al workspace personale prima di avviare l'export."
                  : "Exports for the shared workspace are reserved for its owner. To download your personal account data, switch to your personal workspace before starting an export.")}</p>
              <p>{personalWorkspace
                ? (it
                  ? "La preparazione avviene in background: la pagina Esportazione mostra gli stati effettivi del job (in coda, in elaborazione, pronto, fallito o scaduto). Puoi avere al massimo due esportazioni in coda o in elaborazione."
                  : "The archive is prepared in the background. The Export page shows the actual job states (queued, processing, ready, failed or expired). You can have at most two exports queued or processing at a time.")
                : (it
                  ? "La pagina Esportazione completa è disponibile soltanto nel workspace personale o per il proprietario del workspace condiviso."
                  : "The full Export page is available only in your personal workspace or to the owner of the shared workspace.")}</p>
              <p className="privacy-center-muted">{it
                ? "Lo stato riguarda solo la generazione e il download dell’archivio: non è lo stato di una richiesta GDPR e non certifica che sia stata gestita una richiesta formale."
                : "This status applies only to archive generation and download. It is not the status of a GDPR request and does not certify that a formal request has been handled."}</p>
              {personalWorkspace
                ? <div className="privacy-center-actions">
                    <Button onClick={() => navigate("/exports")}>
                      <Icon name="download" size={16} />
                      {it ? "Apri esportazione dati" : "Open data export"}
                    </Button>
                  </div>
                : <Alert tone="info">
                    {it
                      ? "L'esportazione completa non è disponibile nel workspace condiviso. Per esportare i dati del tuo account personale, torna prima al workspace personale da Impostazioni → Collaboratori e workspace."
                      : "Full exports are not available in a shared workspace. To export your personal account data, first switch back to your personal workspace in Settings → Collaborators and workspaces."}
                  </Alert>}
            </div>
          </Panel>
        </section>

        <section className="privacy-center-section" aria-label={it ? "Correggi i dati" : "Correct data"}>
          <Panel className="privacy-center-panel">
            <PanelHeader
              title={it ? "Correggi o aggiorna i dati" : "Correct or update your data"}
              description={it
                ? "Le modifiche disponibili direttamente in app si effettuano nelle rispettive sezioni."
                : "Changes available directly in the app are made in their respective sections."}
            />
            <div className="privacy-center-copy">
              <p>{it
                ? "Nelle impostazioni account puoi aggiornare nome visualizzato, email, fuso orario e preferenze. Le schede animali, i registri di cura e gli altri dati gestionali si modificano nelle relative sezioni."
                : "In account settings you can update your display name, email, timezone and preferences. Animal profiles, care records and other operational data can be edited in their respective sections."}</p>
              <div className="privacy-center-actions">
                <Button variant="secondary" onClick={() => navigate("/settings")}>
                  <Icon name="edit" size={16} />
                  {it ? "Apri impostazioni account" : "Open account settings"}
                </Button>
              </div>
            </div>
          </Panel>
        </section>

        <section className="privacy-center-section" aria-label={it ? "Cancella l'account" : "Delete account"}>
          <Panel className="privacy-center-panel privacy-center-danger">
            <PanelHeader
              title={it ? "Cancella l’account" : "Delete your account"}
              description={it
                ? "La procedura è disponibile esclusivamente nelle impostazioni account."
                : "The procedure is available only in account settings."}
            />
            <div className="privacy-center-copy">
              <Alert tone="danger">
                <div className="privacy-center-alert-copy">
                  <strong>{it ? "Operazione irreversibile" : "Irreversible action"}</strong>
                  <p>{it
                    ? "La cancellazione rimuove i dati gestionali e i file privati, revoca gli accessi e annulla l’eventuale abbonamento attivo. Il sistema conserva un record tecnico dell’account con i dati identificativi anonimizzati."
                    : "Deletion removes operational data and private files, revokes access and cancels any active subscription. The system retains a technical account record with identifying details anonymised."}</p>
                </div>
              </Alert>
              <p>{it
                ? "Per procedere servono la password attuale e una conferma esplicita. Se la rimozione dei file o l’annullamento dell’abbonamento non riescono, la procedura viene bloccata: non considerare l’account cancellato finché l’operazione non termina correttamente."
                : "You must provide your current password and an explicit confirmation. If private-file removal or subscription cancellation fails, the procedure is stopped. Do not consider the account deleted until the operation completes successfully."}</p>
              <p className="privacy-center-muted">{it
                ? "La cancellazione non viene avviata da questa pagina. Prima di confermare, consulta il riepilogo delle conseguenze mostrato nelle impostazioni account."
                : "Deletion is not started from this page. Review the consequences shown in account settings before confirming."}</p>
              <div className="privacy-center-actions">
                <Button variant="secondary" onClick={() => navigate("/settings")}>
                  <Icon name="settings" size={16} />
                  {it ? "Vai alle impostazioni account" : "Go to account settings"}
                </Button>
              </div>
            </div>
          </Panel>
        </section>

        <section className="privacy-center-section" aria-label={it ? "Richieste privacy" : "Privacy requests"}>
          <Panel className="privacy-center-panel">
            <PanelHeader
              title={it ? "Invia una richiesta privacy" : "Submit a privacy request"}
              description={it
                ? "Puoi inoltrare una richiesta relativa ai dati personali associati al tuo account."
                : "Submit a request concerning the personal data associated with your account."}
            />
            <div className="privacy-center-copy">
              <p>{it
                ? "Seleziona il tipo di richiesta e descrivi quali dati o trattamenti riguardano. La richiesta viene registrata nel tuo account e riceve un codice identificativo."
                : "Choose the request type and describe the data or processing it concerns. The request is recorded in your account and receives a reference code."}</p>
              <form className="privacy-request-form" onSubmit={(event) => void submitPrivacyRequest(event)}>
                <label className="privacy-request-field">
                  <span>{it ? "Tipo di richiesta" : "Request type"}</span>
                  <select value={requestType} onChange={(event) => setRequestType(event.target.value as PrivacyRequestType)}>
                    {privacyRequestTypes[locale].map((item) => (
                      <option key={item.value} value={item.value}>{item.label}</option>
                    ))}
                  </select>
                </label>
                <label className="privacy-request-field">
                  <span>{it ? "Dettagli della richiesta" : "Request details"}</span>
                  <textarea
                    value={requestMessage}
                    onChange={(event) => setRequestMessage(event.target.value)}
                    minLength={10}
                    maxLength={5000}
                    rows={5}
                    required
                    placeholder={it
                      ? "Descrivi la richiesta e indica, quando possibile, quali dati o trattamenti sono interessati."
                      : "Describe your request and, where possible, identify the data or processing concerned."}
                  />
                </label>
                <p className="privacy-center-muted">{it
                  ? "Non inserire password, codici di verifica o dati di pagamento. La conferma di ricezione attesta la registrazione della richiesta, non il suo accoglimento o completamento."
                  : "Do not include passwords, verification codes or payment details. The receipt confirmation records the request; it does not mean that it has been approved or completed."}</p>
                {requestError && <Alert tone="danger">{requestError}</Alert>}
                {requestNotice && <Alert tone="success">{requestNotice}</Alert>}
                <div className="privacy-center-actions">
                  <Button type="submit" disabled={requestSubmitting || requestMessage.trim().length < 10}>
                    <Icon name="send" size={16} />
                    {requestSubmitting
                      ? (it ? "Invio in corso…" : "Submitting…")
                      : (it ? "Invia richiesta" : "Submit request")}
                  </Button>
                </div>
              </form>
            </div>
          </Panel>

          <Panel className="privacy-center-panel">
            <PanelHeader
              title={it ? "Le tue richieste" : "Your requests"}
              description={it
                ? "Consulta il codice, la data di registrazione e lo stato delle richieste inviate."
                : "Review the reference, submission date and status of your requests."}
            />
            <div className="privacy-center-requests" aria-live="polite">
              {requestsLoading ? (
                <p className="privacy-center-muted">{it ? "Caricamento richieste…" : "Loading requests…"}</p>
              ) : requestsError ? (
                <Alert tone="danger">{requestsError}</Alert>
              ) : privacyRequests.length === 0 ? (
                <p className="privacy-center-muted">{it
                  ? "Non hai ancora inviato richieste privacy."
                  : "You have not submitted any privacy requests yet."}</p>
              ) : privacyRequests.map((item) => (
                <article className="privacy-request-card" key={item.id}>
                  <div className="privacy-request-card-heading">
                    <div>
                      <strong>{requestTypeLabel(item.requestType)}</strong>
                      <span className="privacy-request-reference">PRV-{item.id.slice(0, 8).toUpperCase()}</span>
                    </div>
                    <span className={"privacy-request-status" + (item.status === "received" ? " is-received" : "")}>
                      {requestStatusLabel(item.status)}
                    </span>
                  </div>
                  <p>{item.message}</p>
                  <div className="privacy-request-meta">
                    <span>{it ? "Registrata il" : "Submitted"}: {formatRequestDate(item.createdAt)}</span>
                    <span>{it ? "Ultimo aggiornamento" : "Last updated"}: {formatRequestDate(item.updatedAt)}</span>
                    {item.resolvedAt && <span>{it ? "Conclusa il" : "Resolved"}: {formatRequestDate(item.resolvedAt)}</span>}
                  </div>
                  {item.events.length > 0 && (
                    <div className="privacy-request-public-history">
                      <strong>{it ? "Aggiornamenti del titolare" : "Controller updates"}</strong>
                      {item.events.map((event) => (
                        <div key={event.id}>
                          <span>{formatRequestDate(event.createdAt)}</span>
                          {event.eventType === "status_changed"
                            ? <p>{it ? "Stato aggiornato" : "Status updated"}: {requestStatusLabel(event.newStatus)}</p>
                            : <p>{event.publicMessage}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          </Panel>
        </section>

        <section className="privacy-center-section" aria-label={it ? "Informative e documenti" : "Notices and documents"}>
          <Panel className="privacy-center-panel">
            <PanelHeader
              title={it ? "Documenti e informative" : "Legal notices and documents"}
              description={it
                ? "Consulta le informazioni e i documenti relativi al servizio."
                : "Review the information and documents related to the service."}
            />
            <div className="privacy-center-copy">
              <div className="privacy-center-documents">
                <a href="/legal/privacy" onClick={openDocument("/legal/privacy")}>
                  <span>{it ? "Informativa privacy" : "Privacy notice"}</span>
                  <Icon name="external" size={16} />
                </a>
                <a href="/legal/cookies" onClick={openDocument("/legal/cookies")}>
                  <span>{it ? "Informativa cookie" : "Cookie notice"}</span>
                  <Icon name="arrow-up-right" size={16} />
                </a>
                <a href="/legal/terms" onClick={openDocument("/legal/terms")}>
                  <span>{it ? "Termini e condizioni" : "Terms and conditions"}</span>
                  <Icon name="arrow-up-right" size={16} />
                </a>
                <a href="/legal/accessibility" onClick={openDocument("/legal/accessibility")}>
                  <span>{it ? "Accessibilità" : "Accessibility"}</span>
                  <Icon name="arrow-up-right" size={16} />
                </a>
              </div>
            </div>
          </Panel>
        </section>
      </div>
    </div>
  );
}
