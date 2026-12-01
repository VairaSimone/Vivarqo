import type { Locale } from "../../lib/domain";
import type { IncubationLogDto } from "@vivarqo/contracts/reproduction";
import { formatDateTime, formatTemperature } from "../../lib/domain";
import { translate } from "../../lib/i18n";
import { Button, EmptyState, Icon, IconButton, Panel, PanelHeader } from "../../components/ui";

interface Props {
  locale: Locale;
  logs: IncubationLogDto[];
  onAdd: () => void;
  onEdit: (log: IncubationLogDto) => void;
  onDelete: (log: IncubationLogDto) => void;
}

const eventLabels: Record<string, { it: string; en: string }> = {
  measurement: { it: "Rilevazione", en: "Measurement" },
  turning: { it: "Rotazione", en: "Turning" },
  candling: { it: "Speratura", en: "Candling" },
  opening: { it: "Apertura", en: "Opening" },
  alarm: { it: "Allarme", en: "Alarm" },
  cleaning: { it: "Pulizia", en: "Cleaning" },
  adjustment: { it: "Regolazione", en: "Adjustment" },
  other: { it: "Altro", en: "Other" },
};

export function IncubationLogs({ locale, logs, onAdd, onEdit, onDelete }: Props) {
  const t = (key: string) => translate(locale, key);
  const it = locale === "it";
  return <Panel className="incubation-logs-panel">
    <PanelHeader title={t("incubation")} action={<Button size="sm" onClick={onAdd}><Icon name="plus" />{t("addIncubationLog")}</Button>} />
    {logs.length ? <ol className="incubation-log-list">
      {logs.map((log) => <li className="incubation-log-card" key={log.id}>
        <div className="incubation-log-main">
          <div>
            <strong>{eventLabels[log.eventType]?.[locale] ?? log.eventType}</strong>
            <time dateTime={log.recordedAt}>{formatDateTime(log.recordedAt, locale)}</time>
            <div className="incubation-log-values">
              <span>{it ? "Temperatura" : "Temperature"}: <strong>{log.temperatureC !== null ? formatTemperature(log.temperatureC, locale) : "—"}</strong></span>
              <span>{it ? "Umidità" : "Humidity"}: <strong>{log.humidityPct !== null ? `${log.humidityPct} %` : "—"}</strong></span>
            </div>
            {log.notes && <p>{log.notes}</p>}
          </div>
          <div className="incubation-log-actions">
            <IconButton label={t("edit")} onClick={() => onEdit(log)}><Icon name="edit" /></IconButton>
            <IconButton label={t("delete")} onClick={() => onDelete(log)}><Icon name="trash" /></IconButton>
          </div>
        </div>
      </li>)}
    </ol> : <EmptyState title={it ? "Nessuna registrazione di incubazione" : "No incubation records"} description={it ? "Registra temperatura, umidità o un intervento per iniziare lo storico." : "Record temperature, humidity or an intervention to start the history."} action={<Button size="sm" onClick={onAdd}><Icon name="plus" />{t("addIncubationLog")}</Button>} />}
  </Panel>;
}
