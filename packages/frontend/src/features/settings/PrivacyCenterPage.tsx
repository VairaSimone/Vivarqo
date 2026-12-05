import { useEffect, useState, type MouseEvent } from "react";
import { api } from "../../lib/api";
import { Alert, Button, Icon, PageHeader, Panel, PanelHeader } from "../../components/ui";
import type { Locale } from "../../lib/domain";
import "./PrivacyCenterPage.css";

export function PrivacyCenterPage({ locale, navigate }: { locale: Locale; navigate: (path: string) => void }) {
  const it = locale === "it";
  const [personalWorkspace, setPersonalWorkspace] = useState(false);
  useEffect(() => {
    let active = true;
    api.get<{ isPersonalWorkspace: boolean }>("/collaborators/context")
      .then((context) => { if (active) setPersonalWorkspace(context.isPersonalWorkspace); })
      .catch(() => { if (active) setPersonalWorkspace(false); });
    return () => { active = false; };
  }, []);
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

      <Alert tone="info">
        <div className="privacy-center-alert-copy">
          <strong>{it ? "Cosa puoi fare qui" : "What you can do here"}</strong>
          <p>{personalWorkspace
            ? (it
              ? "Puoi esportare una copia dei dati disponibili, correggere le informazioni modificabili e raggiungere la procedura di cancellazione dell’account. Questa pagina non invia richieste formali e non apre pratiche."
              : "You can export a copy of the available data, correct editable information and open the account deletion procedure. This page does not submit formal requests or create cases.")
            : (it
              ? "Puoi correggere le informazioni modificabili e gestire la procedura relativa al tuo account personale. Per scaricare una copia dei tuoi dati personali devi prima tornare al workspace personale; i dati e gli export completi del workspace condiviso restano riservati al proprietario."
              : "You can correct editable information and manage the procedure for your personal account. To download a copy of your personal data, first switch back to your personal workspace; data and full exports for the shared workspace remain owner-only.")}</p>
        </div>
      </Alert>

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

        <section className="privacy-center-section" aria-label={it ? "Richieste e informative" : "Requests and notices"}>
          <Panel className="privacy-center-panel">
            <PanelHeader
              title={it ? "Richieste e informative" : "Requests and notices"}
              description={it
                ? "I diritti previsti dal GDPR e i documenti legali restano distinti dagli strumenti self-service."
                : "GDPR rights and legal notices remain separate from self-service tools."}
            />
            <div className="privacy-center-copy">
              <p>{it
                ? "Nei casi previsti dalla normativa puoi chiedere accesso, rettifica, cancellazione, limitazione del trattamento, portabilità e opposizione. Puoi inoltre revocare il consenso quando il trattamento si basa effettivamente sul consenso."
                : "Where provided by law, you may request access, rectification, erasure, restriction of processing, portability and objection. You may also withdraw consent where processing is actually based on consent."}</p>
              <Alert tone="warning">
                <div className="privacy-center-alert-copy">
                  <strong>{it ? "Canale formale non ancora configurato" : "Formal contact channel not configured"}</strong>
                  <p>{it
                    ? "Al momento non è disponibile un recapito privacy ufficiale verificato. Questa pagina non invia una richiesta, non apre un ticket e non mostra uno stato pratica. Non usare indirizzi non verificati per trasmettere dati personali."
                    : "A verified official privacy contact is not currently available. This page does not submit a request, open a ticket or show a case status. Do not send personal data to unverified addresses."}</p>
                  <p>{it
                    ? "Prima della pubblicazione definitiva devono essere completati i dati del titolare e il canale formale; le informazioni minime da includere in una richiesta vanno definite dopo revisione legale."
                    : "Before final publication, the controller details and formal contact channel must be completed. The minimum information to include in a request must be defined after legal review."}</p>
                </div>
              </Alert>
              <div className="privacy-center-documents">
                <h3>{it ? "Documenti e informative" : "Legal notices and documents"}</h3>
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
              <p className="privacy-center-muted">{it
                ? "Aprire un’informativa è una semplice navigazione: non equivale all’invio o alla gestione di una richiesta dell’interessato."
                : "Opening a notice is navigation only. It does not submit or process a data-subject request."}</p>
            </div>
          </Panel>
        </section>
      </div>
    </div>
  );
}
