import type { Locale } from "../../lib/domain";
import type { EggDto } from "@vivarqo/contracts/reproduction";
import { formatDate, formatDateTime } from "../../lib/domain";
import { translate } from "../../lib/i18n";
import { Badge, Button, EmptyState, Icon, IconButton, Panel, PanelHeader } from "../../components/ui";

interface Props {
  locale: Locale;
  eggs: EggDto[];
  onAdd: () => void;
  onEdit: (egg: EggDto) => void;
  onDelete: (egg: EggDto) => void;
  onMeasure: (egg: EggDto) => void;
  onOpenAnimal: (animalId: string) => void;
  remainingCount: number;
}

const statuses: Record<string, { it: string; en: string; tone: "neutral" | "success" | "warning" | "danger"; explanationIt: string; explanationEn: string }> = {
  unknown: { it: "Da valutare", en: "Unassessed", tone: "warning", explanationIt: "Stato non ancora valutato: non significa che l'uovo sia infertile.", explanationEn: "Not assessed yet: this does not mean the egg is infertile." },
  fertile: { it: "Fertile", en: "Fertile", tone: "success", explanationIt: "Classificato fertile; non equivale a una schiusa riuscita.", explanationEn: "Marked fertile; this is not the same as a successful hatch." },
  infertile: { it: "Non fertile", en: "Infertile", tone: "danger", explanationIt: "Esito non fertile registrato. È uno stato conclusivo per questa covata.", explanationEn: "An infertile outcome was recorded. This is a terminal state for this clutch." },
  damaged: { it: "Danneggiato", en: "Damaged", tone: "danger", explanationIt: "Uovo danneggiato. Consulta note e cronologia prima di modificare lo stato.", explanationEn: "Damaged egg. Review its notes and history before changing the status." },
  collapsed: { it: "Collassato", en: "Collapsed", tone: "danger", explanationIt: "Uovo collassato. È uno stato conclusivo, salvo correzione di un errore di registrazione.", explanationEn: "Collapsed egg. This is terminal unless you are correcting a recording mistake." },
  lost: { it: "Perso", en: "Lost", tone: "danger", explanationIt: "Uovo registrato come perso. Non è più disponibile per nuove misurazioni.", explanationEn: "Egg recorded as lost. It is no longer available for new measurements." },
  incubating: { it: "In incubazione", en: "Incubating", tone: "neutral", explanationIt: "Uovo in incubazione; lo stato non anticipa fertilità o successo della schiusa.", explanationEn: "Egg is incubating; this status does not predict fertility or hatch success." },
  hatched: { it: "Schiuso", en: "Hatched", tone: "success", explanationIt: "Schiusa registrata con data obbligatoria. Il collegamento a una scheda animale è facoltativo.", explanationEn: "Hatch recorded with a required date. Linking an animal profile is optional." },
};

export function EggManagement({ locale, eggs, onAdd, onEdit, onDelete, onMeasure, onOpenAnimal, remainingCount }: Props) {
  const t = (key: string) => translate(locale, key);
  const it = locale === "it";
  return <Panel className="clutch-eggs-panel">
    <PanelHeader
      title={t("eggs")}
      action={<Button size="sm" onClick={onAdd} disabled={remainingCount <= 0}><Icon name="plus" />{t("addEggs")}</Button>}
    />
    {eggs.length ? <div className="egg-card-list">{eggs.map((egg) => {
      const status = statuses[egg.status] ?? { it: egg.status, en: egg.status, tone: "neutral" as const, explanationIt: "Stato non riconosciuto.", explanationEn: "Unrecognized status." };
      const lastMeasurement = egg.measurements?.[egg.measurements.length - 1];
      return <article className="egg-card clutch-egg-card" key={egg.id}>
        <div className="egg-card-main">
          <div className="egg-card-icon" aria-hidden="true"><Icon name="egg" size={20} /></div>
          <div className="egg-card-heading">
            <strong>{egg.code?.trim() || (it ? "Uovo senza codice" : "Uncoded egg")}</strong>
            <Badge tone={status.tone}>{it ? status.it : status.en}</Badge>
            <small>{it ? status.explanationIt : status.explanationEn}</small>
          </div>
          <div className="egg-card-actions" aria-label={it ? "Azioni uovo" : "Egg actions"}>
            <IconButton label={it ? "Misurazioni" : "Measurements"} disabled={egg.status === "hatched" || egg.status === "lost"} onClick={() => onMeasure(egg)}><Icon name="scale" /></IconButton>
            <IconButton label={t("edit")} onClick={() => onEdit(egg)}><Icon name="edit" /></IconButton>
            <IconButton label={t("delete")} onClick={() => onDelete(egg)}><Icon name="trash" /></IconButton>
          </div>
        </div>
        <div className="egg-card-meta">
          <span>{it ? "Ultimo peso" : "Latest weight"}: <strong>{lastMeasurement ? `${lastMeasurement.weightG} g` : "—"}</strong>{lastMeasurement && <small>{formatDateTime(lastMeasurement.measuredAt, locale)}</small>}</span>
          <span>{it ? "Posizione" : "Position"}: <strong>{egg.currentIncubator?.name || "—"}{egg.incubatorPosition ? ` · ${egg.incubatorPosition}` : ""}</strong></span>
          {egg.expectedHatchAt && <span>{it ? "Schiusa prevista" : "Expected hatch"}: <strong>{formatDate(egg.expectedHatchAt, locale)}</strong></span>}
          {egg.hatchedAt && <span>{it ? "Schiusa" : "Hatched"}: <strong>{formatDate(egg.hatchedAt, locale)}</strong></span>}
          {egg.laidAt && <span>{it ? "Deposizione" : "Laid"}: <strong>{formatDateTime(egg.laidAt, locale)}</strong></span>}
        </div>
        <details className="egg-extra-details">
          <summary>{it ? "Foto, note e cronologia" : "Photo, notes and history"}</summary>
          {egg.photoUrl && <img className="egg-detail-photo" src={egg.photoUrl} alt={it ? `Fotografia uovo ${egg.code || ""}` : `Photo of egg ${egg.code || ""}`} />}
          {egg.notes && <p>{egg.notes}</p>}
          {egg.measurements?.length ? <div className="egg-detail-section">
            <strong>{it ? "Misurazioni registrate" : "Recorded measurements"}</strong>
            <ul>{egg.measurements.slice().reverse().map((measurement) => <li key={measurement.id}>
              {formatDateTime(measurement.measuredAt, locale)} · <strong>{measurement.weightG} g</strong>{measurement.notes ? ` · ${measurement.notes}` : ""}
            </li>)}</ul>
          </div> : <small>{it ? "Nessuna misurazione registrata." : "No measurements recorded."}</small>}
          {egg.history?.length ? <div className="egg-detail-section">
            <strong>{it ? "Cronologia stati" : "Status history"}</strong>
            <ul>{egg.history.slice().reverse().map((entry) => <li key={entry.id}>
              {statuses[entry.status]?.[locale] ?? entry.status} · {formatDateTime(entry.occurredAt, locale)}{entry.notes ? ` · ${entry.notes}` : ""}
            </li>)}</ul>
          </div> : null}
          {egg.offspringAnimal && <button type="button" className="egg-linked-animal" onClick={() => onOpenAnimal(egg.offspringAnimal!.id)}>
            {it ? "Apri scheda del piccolo" : "Open hatchling profile"}: {egg.offspringAnimal.name}
          </button>}
        </details>
      </article>;
    })}</div> : <EmptyState title={it ? "Nessun uovo registrato" : "No eggs registered"} description={it ? "Aggiungi i codici delle uova: un codice per riga crea una scheda uovo." : "Add egg codes: one code per line creates one egg record."} action={<Button size="sm" onClick={onAdd} disabled={remainingCount <= 0}><Icon name="plus" />{t("addEggs")}</Button>} />}
  </Panel>;
}
