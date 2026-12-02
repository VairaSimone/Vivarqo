import { useResource } from "../hooks/useResource";
import { getString, type Locale } from "../lib/domain";
import { translate } from "../lib/i18n";
import { Icon, LoadingState } from "../components/ui";
import "./PublicAnimalPage.css";

type PublicAnimal = Record<string, unknown>;
type PublicAnimalResponse = {
  animal?: PublicAnimal;
  description?: unknown;
};

type PublicField = {
  key: "species" | "morph" | "sex" | "birthDate";
  label: string;
  value: string;
};

function formatPublicDate(value: string, locale: Locale): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = new Date(value + "T00:00:00.000Z");
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return value;
  return new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-GB", {
    dateStyle: "long",
    timeZone: "UTC"
  }).format(parsed);
}

export function PublicAnimalPage({ slug, locale }: { slug: string; locale: Locale }) {
  const resource = useResource<PublicAnimalResponse>(`/public/animals/${encodeURIComponent(slug)}`);
  const data = resource.data;
  const animal = data?.animal && typeof data.animal === "object" && !Array.isArray(data.animal)
    ? data.animal
    : undefined;
  const t = (key: string) => translate(locale, key);
  const it = locale === "it";

  const name = getString(animal, "name").trim();
  const species = getString(animal, "species").trim();
  const description = typeof data?.description === "string" ? data.description.trim() : "";
  const photoUrl = getString(animal, "photoUrl");
  const title = name || (it ? "Scheda animale condivisa" : "Shared animal profile");
  const sex = getString(animal, "sex");
  const sexLabels: Record<string, string> = {
    male: t("male"),
    female: t("female"),
    unknown: t("unknown")
  };

  // Render only fields explicitly returned by the public endpoint's allowlist.
  const fields: PublicField[] = [
    { key: "species", label: t("species"), value: species },
    { key: "morph", label: t("morph"), value: getString(animal, "morph").trim() },
    { key: "sex", label: t("sex"), value: sex ? (sexLabels[sex] ?? sex) : "" },
    {
      key: "birthDate",
      label: t("birthDate"),
      value: getString(animal, "birthDate").trim()
    }
  ].filter((field) => field.value.length > 0).map((field) => ({
    ...field,
    value: field.key === "birthDate" ? formatPublicDate(field.value, locale) : field.value
  }));

  return (
    <div className="public-page public-animal-page">
      <header className="public-header public-animal-header">
        <span className="brand-mark"><Icon name="leaf" /></span>
        <strong>Vivarqo</strong>
        <span className="public-badge">
          <Icon name="shield" size={14} />
          {it ? "Scheda condivisa" : "Shared profile"}
        </span>
      </header>

      {resource.loading ? (
        <main className="public-animal-state" role="status" aria-live="polite">
          <LoadingState />
        </main>
      ) : resource.error || !animal ? (
        <main className="public-animal-state public-animal-unavailable" role="status">
          <Icon name="leaf" size={30} />
          <h1>{it ? "Scheda non disponibile" : "Profile unavailable"}</h1>
          <p>{it
            ? "Questo link potrebbe non essere più valido oppure la scheda non è al momento disponibile."
            : "This link may no longer be valid, or the profile is currently unavailable."}</p>
        </main>
      ) : (
        <main className="public-animal-card public-animal-content">
          {photoUrl && (
            <img
              className="public-animal-photo"
              src={photoUrl}
              alt={name ? (it ? `Foto di ${name}` : `Photo of ${name}`) : (it ? "Foto dell’animale condiviso" : "Shared animal photo")}
              loading="eager"
              decoding="async"
            />
          )}

          <div className="public-animal-intro">
            <span className="public-animal-eyebrow">
              {it ? "PROFILO ANIMALE" : "ANIMAL PROFILE"}
            </span>
            <h1>{title}</h1>
            {species && <p className="public-animal-species">{species}</p>}
          </div>

          {description && <p className="public-description">{description}</p>}

          {fields.length > 0 && (
            <section className="public-animal-details" aria-label={it ? "Dati condivisi" : "Shared details"}>
              <h2>{it ? "Informazioni condivise" : "Shared information"}</h2>
              <dl className="public-fields">
                {fields.map((field) => (
                  <div key={field.key}>
                    <dt>{field.label}</dt>
                    <dd>{field.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          <p className="public-privacy-note">
            <Icon name="lock" size={16} />
            <span>{it
              ? "Sono mostrati soltanto i dati che l’allevatore ha scelto di condividere."
              : "Only the information the breeder chose to share is displayed."}</span>
          </p>
        </main>
      )}
    </div>
  );
}
