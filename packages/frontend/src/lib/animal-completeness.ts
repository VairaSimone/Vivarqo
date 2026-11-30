import type { AnimalDto } from "@vivarqo/contracts/animals";

export type AnimalCompletenessItemKey = "identity" | "speciesSex" | "location" | "photo" | "weight" | "genealogy" | "feeding" | "categoryDetails";
export interface AnimalCompletenessItem { key: AnimalCompletenessItemKey; label: string; complete: boolean; points: number }
export interface AnimalCompletenessResult { percentage: number; complete: boolean; items: AnimalCompletenessItem[]; missingItems: AnimalCompletenessItem[] }

type AnimalWithCompletenessSignals = AnimalDto & {
  hasWeightMeasurement?: boolean;
  hasFeedingRecord?: boolean;
  hasDocuments?: boolean;
  hasGeneticTraits?: boolean;
};

function hasValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "number") return Number.isFinite(value) && value > 0;
  if (typeof value === "boolean") return true;
  if (Array.isArray(value)) return value.length > 0;
  return false;
}
function hasAny(profile: Record<string, unknown>, keys: readonly string[]): boolean {
  return keys.some((key) => hasValue(profile[key]));
}
function hasCategoryDetails(animal: AnimalWithCompletenessSignals, profile: Record<string, unknown>): boolean {
  switch (animal.category) {
    case "reptiles":
      return hasValue(animal.morph) || hasAny(profile, ["subspecies", "enclosure", "brumation"])
        || hasValue(animal.geneticsNotes) || Boolean(animal.hasGeneticTraits);
    case "birds":
      return hasAny(profile, ["aviaryId", "tameness", "flightStatus", "behavioralNotes", "diet"])
        || (animal.identifiers ?? []).some((item) => item.identifierType === "ring" || item.identifierType === "cites");
    case "fish":
      return hasAny(profile, ["commonName", "aquariumId", "waterType", "temperament", "maxSizeCm", "shoaling", "diet"]);
    case "dogs_cats":
      return hasAny(profile, ["breed", "vaccinationStatus", "sterilized", "coatColor", "allergies", "chronicConditions", "indoorOutdoor"]);
    default: return false;
  }
}
function hasFeedingInformation(animal: AnimalWithCompletenessSignals, profile: Record<string, unknown>): boolean {
  if (animal.hasFeedingRecord) return true;
  switch (animal.category) {
    case "reptiles":
      return Boolean(animal.feedingIntervalDays) || hasAny(profile, ["feedingType", "usualPreyType", "preySize", "preyWeightG", "feedingNotes"]);
    case "birds":
    case "fish": return hasValue(profile.diet);
    case "dogs_cats": return hasAny(profile, ["habitualFood", "feedingHabits"]);
    default: return false;
  }
}

/** Four shared basics account for 75%; category-specific optional data makes up the rest. */
export function calculateAnimalCompleteness(animal: AnimalWithCompletenessSignals, locale: "it" | "en" = "it"): AnimalCompletenessResult {
  const profile = (animal.domainProfile ?? {}) as Record<string, unknown>;
  const labels = locale === "it" ? {
    identity: "Identità", speciesSex: "Specie e sesso", location: "Posizione", photo: "Fotografia",
    weight: "Peso iniziale", genealogy: "Genitori", feeding: "Informazioni alimentari",
    categoryDetails: animal.category === "reptiles" ? "Morphologia e genetica"
      : animal.category === "birds" ? "Informazioni specifiche sugli uccelli"
        : animal.category === "fish" ? "Habitat e caratteristiche" : "Razza e profilo sanitario",
  } : {
    identity: "Identity", speciesSex: "Species and sex", location: "Location", photo: "Photo",
    weight: "Initial weight", genealogy: "Parents", feeding: "Feeding information",
    categoryDetails: animal.category === "reptiles" ? "Morphology and genetics"
      : animal.category === "birds" ? "Bird-specific information"
        : animal.category === "fish" ? "Habitat and characteristics" : "Breed and health profile",
  };
  const definitions: Array<{ key: AnimalCompletenessItemKey; complete: boolean; points: number }> = [
    { key: "identity", complete: hasValue(animal.name), points: 18.75 },
    { key: "speciesSex", complete: hasValue(animal.species) && hasValue(animal.sex), points: 18.75 },
    { key: "location", complete: hasValue(animal.locationId) || hasValue(animal.locationLabel), points: 18.75 },
    { key: "photo", complete: hasValue(animal.photoUrl), points: 18.75 },
    { key: "weight", complete: Boolean(animal.hasWeightMeasurement) || hasValue(profile.weightKg), points: 7.5 },
    { key: "genealogy", complete: hasValue(animal.motherAnimalId) || hasValue(animal.fatherAnimalId)
      || hasValue(animal.motherDescription) || hasValue(animal.fatherDescription), points: 5 },
    { key: "feeding", complete: hasFeedingInformation(animal, profile), points: 7.5 },
    { key: "categoryDetails", complete: hasCategoryDetails(animal, profile), points: 5 },
  ];
  const items = definitions.map(({ key, complete, points }) => ({ key, label: labels[key], complete, points }));
  const percentage = Math.min(100, Math.round(items.reduce((sum, item) => sum + (item.complete ? item.points : 0), 0)));
  return { percentage, complete: percentage === 100, items, missingItems: items.filter((item) => !item.complete) };
}
