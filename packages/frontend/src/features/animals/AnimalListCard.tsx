import type { AnimalDto } from "@vivarqo/contracts/animals";
import type { Locale } from "../../lib/domain";
import { Badge, Button, Icon } from "../../components/ui";

type AnimalListTag = { id: string; name: string; color: string };
type AnimalWithTags = AnimalDto & { tags?: Array<{ tag?: AnimalListTag }> };

export function AnimalListCard({
  animal, locale, t, selected, completionPercentage, onSelect, onOpen, onDuplicate, onEdit, onStatusAction,
}: {
  animal: AnimalWithTags;
  locale: Locale;
  t: (key: string) => string;
  selected: boolean;
  completionPercentage: number;
  onSelect: (checked: boolean) => void;
  onOpen: () => void;
  onDuplicate: () => void;
  onEdit: () => void;
  onStatusAction: (action: "archive" | "restore" | "delete") => void;
}) {
  const animalStatus = animal.status;
  const tags = animal.tags?.map((assignment) => assignment.tag).filter((tag): tag is AnimalListTag => Boolean(tag)) ?? [];
  const profile = (animal.domainProfile ?? {}) as unknown as Record<string, unknown>;
  const domainDetails = animal.category === "reptiles"
    ? [animal.morph ? "Morph · " + animal.morph : "", animal.feedingIntervalDays ? animal.feedingIntervalDays + (locale === "it" ? " giorni" : " days") : (typeof profile.subspecies === "string" ? profile.subspecies : "")]
    : animal.category === "fish"
      ? [typeof profile.commonName === "string" ? profile.commonName : "", typeof profile.waterType === "string" ? profile.waterType : "", typeof profile.maxSizeCm === "number" ? profile.maxSizeCm + " cm" : ""]
      : animal.category === "birds"
        ? [typeof profile.diet === "string" ? profile.diet : "", typeof profile.tameness === "string" ? profile.tameness : "", typeof profile.flightStatus === "string" ? profile.flightStatus : ""]
        : [typeof profile.breed === "string" ? profile.breed : "", typeof profile.weightKg === "number" ? profile.weightKg + " kg" : ""];
  const visibleDomainDetails = domainDetails.filter((value) => typeof value === "string" && value.trim()).slice(0, 2);

  return <article className="animal-record-card">
    <div className="animal-card-top">
      <label className="animal-card-select" aria-label={locale === "it" ? "Seleziona " + animal.name : "Select " + animal.name}>
        <input type="checkbox" checked={selected} disabled={animalStatus !== "active"} onChange={(event) => onSelect(event.target.checked)} />
      </label>
      <span className="animal-card-avatar">{animal.photoUrl ? <img src={animal.photoUrl} alt="" loading="lazy" /> : <Icon name="snake" size={22} />}</span>
      <Badge tone={animalStatus === "active" ? "success" : "neutral"}>{t("animalStatus_" + animalStatus)}</Badge>
    </div>
    <button className="animal-card-title" onClick={onOpen}><strong>{animal.name}</strong><span>{animal.identifier || animal.species}</span></button>
    <div className="animal-card-meta">
      <span><small>{t("species")}</small><strong>{animal.species || "—"}</strong></span>
      <span><small>{t("sex")}</small><strong>{animal.sex ? t(animal.sex) : "—"}</strong></span>
      <span><small>{t("location")}</small><strong>{animal.locationLabel || "—"}</strong></span>
    </div>
    {visibleDomainDetails.length > 0 && <div className="animal-card-domain-details">{visibleDomainDetails.map((detail, index) => <span key={index}>{detail}</span>)}</div>}
    <div className="animal-card-completeness">
      <div><span>{locale === "it" ? "Completezza scheda" : "Profile completeness"}</span><strong>{completionPercentage}%</strong></div>
      <span className="animal-completeness-track"><span style={{ width: completionPercentage + "%" }} /></span>
    </div>
    {tags.length > 0 && <div className="animal-card-tags">{tags.map((tag) => <span key={tag.id} style={{ borderColor: tag.color, color: tag.color }}>{tag.name}</span>)}</div>}
    <div className="animal-card-actions">
      <Button size="sm" variant="secondary" onClick={onOpen}>{t("details")}</Button>
      <details className="animal-card-menu">
        <summary aria-label={locale === "it" ? "Azioni per " + animal.name : "Actions for " + animal.name}><Icon name="more-horizontal" size={19} /></summary>
        <div className="animal-card-menu-items">
          <button type="button" onClick={onDuplicate}><Icon name="copy" size={15} />{locale === "it" ? "Duplica" : "Duplicate"}</button>
          <button type="button" onClick={onEdit}><Icon name="edit" size={15} />{t("edit")}</button>
          {animalStatus === "archived"
            ? <button type="button" onClick={() => onStatusAction("restore")}><Icon name="restore" size={15} />{t("restore")}</button>
            : <button type="button" onClick={() => onStatusAction("archive")}><Icon name="archive" size={15} />{t("archive")}</button>}
          <button type="button" className="is-danger" onClick={() => onStatusAction("delete")}><Icon name="trash" size={15} />{t("delete")}</button>
        </div>
      </details>
    </div>
  </article>;
}
