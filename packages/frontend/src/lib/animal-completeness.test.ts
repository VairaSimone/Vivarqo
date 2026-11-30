import { describe, expect, it } from "vitest";
import type { AnimalDto } from "@vivarqo/contracts/animals";
import { calculateAnimalCompleteness } from "./animal-completeness";

function animal(overrides: Partial<AnimalDto> = {}): AnimalDto {
  return {
    id: "animal-1", name: "Alpha", identifier: null, species: "Python regius",
    category: "reptiles", domainProfile: {}, sex: "female", morph: null,
    geneticsNotes: null, birthDate: null, birthDateEstimated: false, acquiredDate: null,
    originDescription: null, previousBreeder: null, locationLabel: "Room / Rack 1",
    locationId: "location-1", status: "active", notes: null, photoUrl: "/photo.jpg",
    createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  } as AnimalDto;
}

describe("animal profile completeness", () => {
  it("counts the four shared profile basics as 75 percent", () => {
    const result = calculateAnimalCompleteness(animal());
    expect(result.percentage).toBe(75);
    expect(result.missingItems.map((item) => item.key)).toEqual(["weight", "genealogy", "feeding", "categoryDetails"]);
  });
  it("uses reptile feeding, weight, genealogy and morph data", () => {
    const result = calculateAnimalCompleteness(animal({
      hasWeightMeasurement: true, motherDescription: "External mother", feedingIntervalDays: 14, morph: "Pastel",
    }));
    expect(result.percentage).toBe(100);
  });
  it("does not ask dogs and cats for reptile genetics", () => {
    const result = calculateAnimalCompleteness(animal({
      category: "dogs_cats", species: "Felis catus",
      domainProfile: { animalType: "cat", breed: "European shorthair", habitualFood: "Wet and dry", weightKg: 4.2 },
      motherDescription: "Unknown",
    }));
    expect(result.percentage).toBe(100);
    expect(result.items.find((item) => item.key === "categoryDetails")?.complete).toBe(true);
  });
  it("recognizes bird and fish diet and category details", () => {
    const bird = calculateAnimalCompleteness(animal({ category: "birds", species: "Psittacus erithacus", domainProfile: { diet: "Seeds", aviaryId: "aviary-1" } }));
    const fish = calculateAnimalCompleteness(animal({ category: "fish", species: "Betta splendens", domainProfile: { diet: "Carnivore", waterType: "freshwater" } }));
    expect(bird.items.find((item) => item.key === "categoryDetails")?.complete).toBe(true);
    expect(fish.items.find((item) => item.key === "categoryDetails")?.complete).toBe(true);
  });
});
