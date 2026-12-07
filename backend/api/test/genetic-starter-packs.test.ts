import { describe, expect, it } from "vitest";
import {
  GENETIC_STARTER_PACKS,
  getGeneticStarterPackSummaries,
  sameGeneticSpecies,
} from "../src/modules/domain/genetic-starter-packs.js";

describe("genetic starter packs", () => {
  it("provides complete, source-linked starter catalogues for three common species", () => {
    expect(GENETIC_STARTER_PACKS.map((pack) => pack.id)).toEqual([
      "ball-python", "leopard-gecko", "corn-snake",
    ]);
    for (const pack of GENETIC_STARTER_PACKS) {
      expect(pack.genes.length).toBeGreaterThan(0);
      expect(pack.sources.length).toBeGreaterThan(0);
      expect(pack.sources.every((source) => source.url.startsWith("https://"))).toBe(true);
      for (const gene of pack.genes) {
        expect(gene.locus.alleles.filter((allele) => allele.isReference)).toHaveLength(1);
        expect(gene.locus.alleles.length).toBeGreaterThanOrEqual(2);
        expect(Object.keys(gene.locus.phenotypeRules).length).toBeGreaterThan(0);
        const symbols = new Set(gene.locus.alleles.map((allele) => allele.symbol));
        for (const genotype of Object.keys(gene.locus.phenotypeRules)) {
          const parts = genotype.split("|");
          expect(parts).toHaveLength(2);
          expect(parts.every((part) => symbols.has(part))).toBe(true);
        }
      }
    }
  });

  it("normalizes species aliases when matching starter packs to animal records", () => {
    expect(sameGeneticSpecies("Python regius", "Ball Python")).toBe(true);
    expect(sameGeneticSpecies("pitone reale", "Python regius")).toBe(true);
    expect(sameGeneticSpecies("Eublepharis macularius", "Leopard Gecko")).toBe(true);
    expect(sameGeneticSpecies("Pantherophis guttatus", "Corn Snake")).toBe(true);
    expect(sameGeneticSpecies("Python regius", "Pantherophis guttatus")).toBe(false);
    expect(sameGeneticSpecies("", "Ball Python")).toBe(false);
  });

  it("exposes stable pack summaries without exposing account-specific records", () => {
    const summaries = getGeneticStarterPackSummaries();
    expect(summaries).toHaveLength(3);
    expect(summaries.find((pack) => pack.id === "ball-python")).toMatchObject({
      scientificName: "Python regius", geneCount: 4, locusCount: 4, alleleCount: 8,
    });
    expect(summaries.flatMap((pack) => pack.aliases)).toContain("gecko leopardino");
  });
});
