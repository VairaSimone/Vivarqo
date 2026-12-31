import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "../../lib/api";
import { formatDate } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import { Alert, Badge, Button, Modal, Panel, PanelHeader } from "../../components/ui";
import "./ConsumerWithdrawalsPanel.css";

type ContractType = "qr_template" | "premium_subscription";
type WithdrawalStatus = "received" | "processing" | "refunded" | "completed" | "rejected";

interface ExistingWithdrawal {
  id: string;
  status: WithdrawalStatus;
  submittedAt: string;
}
interface WithdrawalContract {
  contractType: ContractType;
  contractReference: string;
  contractDescription: string;
  contractConcludedAt: string;
  state: string;
  amountTotal: number | null;
  currency: string | null;
  withdrawal: ExistingWithdrawal | null;
}
interface ContractsResponse {
  identity: { name: string; email: string };
  contracts: WithdrawalContract[];
}
interface SubmissionResponse {
  withdrawal: {
    id: string;
    status: WithdrawalStatus;
    submittedAt: string;
    confirmationEmail: string;
    contractDescription: string;
  };
}

function statusLabel(status: WithdrawalStatus, locale: Locale): string {
  const labels: Record<WithdrawalStatus, { it: string; en: string }> = {
    received: { it: "Dichiarazione inviata", en: "Declaration submitted" },
    processing: { it: "In gestione", en: "Being handled" },
    refunded: { it: "Rimborsato", en: "Refunded" },
    completed: { it: "Completato", en: "Completed" },
    rejected: { it: "Non accolto", en: "Not accepted" },
  };
  return labels[status][locale === "en" ? "en" : "it"];
}

export function ConsumerWithdrawalsPanel({ locale }: { locale: Locale }) {
  const english = locale === "en";
  const [data, setData] = useState<ContractsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<WithdrawalContract | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [receipt, setReceipt] = useState<SubmissionResponse["withdrawal"] | null>(null);

  const refresh = useCallback(async () => {
    const result = await api.get<ContractsResponse>("/account/withdrawals/contracts");
    setData(result);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api.get<ContractsResponse>("/account/withdrawals/contracts")
      .then((result) => { if (active) setData(result); })
      .catch((reason) => {
        if (active) setError(reason instanceof ApiError ? reason.message : (english ? "Could not load your contracts." : "Impossibile caricare i tuoi contratti."));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [english]);

  function openWithdrawal(contract: WithdrawalContract) {
    setSelected(contract);
    setConfirmed(false);
    setError("");
  }

  async function submitWithdrawal() {
    if (!selected || !confirmed || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.post<SubmissionResponse>("/account/withdrawals", {
        contractType: selected.contractType,
        contractReference: selected.contractReference,
        isConsumer: true,
        confirmIdentity: true,
      });
      setReceipt(result.withdrawal);
      setSelected(null);
      setConfirmed(false);
      await refresh();
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : reason instanceof Error ? reason.message : (english ? "The withdrawal declaration could not be submitted." : "Impossibile inviare la dichiarazione di recesso."));
    } finally {
      setBusy(false);
    }
  }

  const money = (amount: number | null, currency: string | null) => amount === null
    ? null
    : new Intl.NumberFormat(english ? "en-GB" : "it-IT", {
        style: "currency",
        currency: (currency ?? "eur").toUpperCase(),
      }).format(amount / 100);

  const withdrawalDeclaration = english
    ? "I expressly declare that I am acting as a consumer, confirm the name and email address shown below, and exercise my right to withdraw from the selected distance contract: " + (selected?.contractDescription ?? "") + ". Contract reference: " + (selected?.contractReference ?? "") + "."
    : "Dichiaro espressamente di agire in qualità di consumatore, confermo il nome e l'indirizzo email indicati di seguito ed esercito il diritto di recedere dal contratto a distanza selezionato: " + (selected?.contractDescription ?? "") + ". Riferimento contratto: " + (selected?.contractReference ?? "") + ".";

  return <>
    <Panel className="consumer-withdrawals-panel">
      <PanelHeader
        title={english ? "Right of withdrawal" : "Diritto di recesso"}
        description={english
          ? "Submit an online withdrawal declaration for an eligible distance contract."
          : "Invia online una dichiarazione di recesso relativa a un contratto a distanza."}
      />
      <p className="consumer-withdrawal-explainer">
        {english
          ? "This function submits your declaration and records its date and time. It is separate from cancelling a future Premium renewal. A durable-medium receipt is queued to the confirmed email address."
          : "Questa funzione trasmette la tua dichiarazione e ne registra data e ora. È distinta dalla disdetta dei rinnovi Premium futuri. La ricevuta su supporto durevole viene accodata per l'indirizzo email confermato."}
      </p>
      {receipt && (
        <Alert tone="success">
          {english
            ? <>Your declaration for <strong>{receipt.contractDescription}</strong> was recorded on {formatDate(receipt.submittedAt, locale)}. A receipt is being sent to {receipt.confirmationEmail}. Reference: {receipt.id}.</>
            : <>La dichiarazione relativa a <strong>{receipt.contractDescription}</strong> è stata registrata il {formatDate(receipt.submittedAt, locale)}. È in coda l'invio della ricevuta a {receipt.confirmationEmail}. Riferimento: {receipt.id}.</>}
        </Alert>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      {loading
        ? <p className="muted-note">{english ? "Loading contracts…" : "Caricamento contratti…"}</p>
        : data?.contracts.length
          ? <div className="consumer-withdrawal-contracts">
              {data.contracts.map((contract) => (
                <article className="consumer-withdrawal-contract" key={contract.contractType + ":" + contract.contractReference}>
                  <div className="consumer-withdrawal-contract-copy">
                    <strong>{contract.contractDescription}</strong>
            <span>{withdrawalDeclaration}</span>
                    {money(contract.amountTotal, contract.currency) && <span>{money(contract.amountTotal, contract.currency)}</span>}
                    <small>{contract.contractType === "qr_template"
                      ? (english ? "One-time digital content purchase" : "Acquisto una tantum di contenuto digitale")
                      : (english ? "Premium subscription contract" : "Contratto di abbonamento Premium")}</small>
                  </div>
                  {contract.withdrawal
                    ? <Badge tone={contract.withdrawal.status === "rejected" ? "warning" : "success"}>{statusLabel(contract.withdrawal.status, locale)}</Badge>
                    : <Button size="sm" variant="secondary" onClick={() => openWithdrawal(contract)}>
                        {english ? "Withdraw from this contract here" : "Recedere dal contratto qui"}
                      </Button>}
                </article>
              ))}
            </div>
          : <p className="muted-note">{english ? "No completed QR purchases or Premium contracts are available for withdrawal." : "Non risultano acquisti QR completati o contratti Premium da selezionare."}</p>}
    </Panel>

    {selected && data && (
      <Modal
        title={english ? "Submit a withdrawal declaration" : "Invia una dichiarazione di recesso"}
        onClose={() => { if (!busy) { setSelected(null); setConfirmed(false); } }}
      >
        <div className="consumer-withdrawal-confirmation">
          <p>{english
            ? "Review the contract and confirm the identity details. Use this function only if you are acting as a consumer."
            : "Controlla il contratto e conferma i dati identificativi. Utilizza questa funzione quando agisci in qualità di consumatore."}</p>
          <dl>
            <div><dt>{english ? "Name" : "Nome"}</dt><dd>{data.identity.name}</dd></div>
            <div><dt>{english ? "Confirmation email" : "Email di conferma"}</dt><dd>{data.identity.email}</dd></div>
            <div><dt>{english ? "Contract" : "Contratto"}</dt><dd>{selected.contractDescription}</dd></div>
            <div><dt>{english ? "Concluded on" : "Concluso il"}</dt><dd>{formatDate(selected.contractConcludedAt, locale)}</dd></div>
          </dl>
          <label className="consumer-withdrawal-confirm-label">
            <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
            <span>{english
              ? "I expressly declare that I am acting as a consumer, confirm the name and email address shown below, and exercise my right to withdraw from the selected distance contract: " + selected.contractDescription + ". Contract reference: " + selected.contractReference + "."
              : "Dichiaro espressamente di agire in qualità di consumatore, confermo il nome e l'indirizzo email indicati di seguito ed esercito il diritto di recedere dal contratto a distanza selezionato: " + selected.contractDescription + ". Riferimento contratto: " + selected.contractReference + "."}</span>
          </label>
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setSelected(null)} disabled={busy}>{english ? "Cancel" : "Annulla"}</Button>
            <Button onClick={() => void submitWithdrawal()} disabled={!confirmed || busy}>
              {busy
                ? (english ? "Submitting…" : "Invio…")
                : (english ? "Confirm withdrawal" : "Conferma recesso")}
            </Button>
          </div>
        </div>
      </Modal>
    )}
  </>;
}
