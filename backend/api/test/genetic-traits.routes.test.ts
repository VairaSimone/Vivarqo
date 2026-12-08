import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  animal: { findFirst: vi.fn(), findMany: vi.fn() },
  geneticGene: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), findUnique: vi.fn(), upsert: vi.fn() },
  geneticLocus: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn() },
  geneticAllele: { create: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), upsert: vi.fn() },
  animalGeneticTrait: { count: vi.fn(), findMany: vi.fn(), create: vi.fn(), findFirst: vi.fn(), update: vi.fn(), findUniqueOrThrow: vi.fn(), delete: vi.fn() },
  animalGeneticTraitHistory: { create: vi.fn(), findMany: vi.fn() },
  auditEvent: { create: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("../src/db/prisma.js", () => ({ prisma: mocks }));

import { createGeneticTraitsRouter } from "../src/modules/domain/genetic-traits.routes.js";

function app() {
  const server = express();
  server.use(express.json());
  server.use((req, res, next) => {
    res.locals.auth = { userId: "00000000-0000-4000-8000-000000000001", sessionId: "session", email: "breeder@example.test", displayName: "Breeder", locale: "it", timezone: "Europe/Rome", emailVerifiedAt: new Date() };
    next();
  });
  server.use(createGeneticTraitsRouter());
  return server;
}

describe("genetic traits API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.$transaction.mockImplementation(async (callback: (tx: typeof mocks) => unknown) => callback(mocks));
    mocks.geneticGene.findFirst.mockResolvedValue(null);
    mocks.geneticGene.findUnique.mockResolvedValue(null);
    mocks.geneticLocus.findUnique.mockResolvedValue(null);
    mocks.geneticAllele.findFirst.mockResolvedValue(null);
    mocks.geneticAllele.findUnique.mockResolvedValue(null);
    mocks.geneticGene.upsert.mockImplementation(async (args: { create: Record<string, unknown> }) => ({
      id: "gene-" + String(args.create.symbol), ...args.create,
    }));
    mocks.geneticLocus.upsert.mockImplementation(async (args: { create: Record<string, unknown> }) => ({
      id: "locus-" + String(args.create.symbol), ...args.create,
    }));
    mocks.geneticAllele.upsert.mockImplementation(async (args: { create: Record<string, unknown> }) => ({
      id: "allele-" + String(args.create.symbol), ...args.create,
    }));
  });

  it("scopes catalog reads to the authenticated breeder", async () => {
    mocks.geneticGene.findMany.mockResolvedValue([]);
    await request(app()).get("/genetics/catalog").expect(200).expect({ genes: [] });
    expect(mocks.geneticGene.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: "00000000-0000-4000-8000-000000000001" },
    }));
  });

  it("lists the curated starter packs and their counts", async () => {
    const response = await request(app()).get("/genetics/catalog/packs").expect(200);
    expect(response.body.packs).toHaveLength(3);
    expect(response.body.packs.map((pack: { id: string }) => pack.id)).toEqual([
      "ball-python", "leopard-gecko", "corn-snake",
    ]);
    expect(response.body.packs.every((pack: { geneCount: number; locusCount: number; alleleCount: number }) =>
      pack.geneCount > 0 && pack.locusCount > 0 && pack.alleleCount >= pack.geneCount * 2,
    )).toBe(true);
  });

  it("installs a starter pack into the authenticated user's catalogue with phenotype rules", async () => {
    const response = await request(app())
      .post("/genetics/catalog/packs/ball-python/install")
      .expect(200);
    expect(response.body.pack).toMatchObject({ id: "ball-python", scientificName: "Python regius" });
    expect(response.body.installation.created).toEqual({ genes: 4, loci: 4, alleles: 8 });
    expect(mocks.geneticGene.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_species_symbol: {
        userId: "00000000-0000-4000-8000-000000000001",
        species: "Python regius",
        symbol: "TYR",
      } },
    }));
    expect(mocks.geneticLocus.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        inheritanceMode: "autosomal_recessive",
        phenotypeRules: expect.objectContaining({ "WT|alb": "Portatore (het) Albino", "alb|alb": "Albino visuale" }),
      }),
    }));
    const alleleCreates = mocks.geneticAllele.upsert.mock.calls.map((call) => call[0].create);
    expect(alleleCreates.filter((allele: { isReference: boolean }) => allele.isReference)).toHaveLength(4);
  });

  it("reuses a matching gene created under a common species alias", async () => {
    mocks.geneticGene.findFirst.mockResolvedValue({ id: "gene-alias", species: "Ball Python" });
    mocks.geneticGene.upsert.mockResolvedValue({ id: "gene-alias", species: "Ball Python" });
    await request(app()).post("/genetics/catalog/packs/ball-python/install").expect(200);
    expect(mocks.geneticGene.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_species_symbol: {
        userId: "00000000-0000-4000-8000-000000000001",
        species: "Ball Python",
        symbol: "TYR",
      } },
    }));
  });

  it("does not overwrite existing catalogue entries when a starter pack is reinstalled", async () => {
    mocks.geneticGene.findFirst.mockResolvedValue({ id: "gene-existing", species: "Python regius" });
    mocks.geneticGene.upsert.mockResolvedValue({ id: "gene-existing", name: "My gene" });
    mocks.geneticLocus.findUnique.mockResolvedValue({ id: "locus-existing" });
    mocks.geneticLocus.upsert.mockResolvedValue({
      id: "locus-existing", description: "My description", phenotypeRules: { "WT|x": "My phenotype" },
    });
    mocks.geneticAllele.findFirst.mockResolvedValue({ id: "reference-existing" });
    mocks.geneticAllele.findUnique.mockResolvedValue({
      id: "reference-existing", description: "My allele description", isReference: true,
    });
    const response = await request(app())
      .post("/genetics/catalog/packs/ball-python/install")
      .expect(200);
    expect(response.body.installation.created).toEqual({ genes: 0, loci: 0, alleles: 0 });
    expect(mocks.geneticGene.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: {} }));
    expect(mocks.geneticLocus.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: {} }));
    for (const [args] of mocks.geneticAllele.upsert.mock.calls) {
      expect(args.update).not.toHaveProperty("name");
      expect(args.update).not.toHaveProperty("isReference", false);
    }
    expect(mocks.geneticLocus.update).not.toHaveBeenCalled();
  });

  it("backfills missing locus rules without replacing existing catalogue metadata", async () => {
    mocks.geneticGene.findFirst.mockResolvedValue({ id: "gene-existing", species: "Python regius" });
    mocks.geneticGene.upsert.mockResolvedValue({ id: "gene-existing", name: "My gene" });
    mocks.geneticLocus.findUnique.mockResolvedValue({ id: "locus-existing" });
    mocks.geneticLocus.upsert.mockResolvedValue({
      id: "locus-existing", description: null, phenotypeRules: null,
    });
    mocks.geneticLocus.update.mockResolvedValue({
      id: "locus-existing",
      description: "Starter locus description",
      phenotypeRules: { "WT|alb": "Carrier", "alb|alb": "Albino" },
    });

    await request(app()).post("/genetics/catalog/packs/ball-python/install").expect(200);

    expect(mocks.geneticLocus.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "locus-existing" },
      data: expect.objectContaining({
        description: expect.any(String),
        phenotypeRules: expect.objectContaining({ "WT|alb": "Portatore (het) Albino" }),
      }),
    }));
  });

  it("rejects unknown starter pack IDs without opening a database transaction", async () => {
    await request(app()).post("/genetics/catalog/packs/unknown/install").expect(404);
    expect(mocks.$transaction).not.toHaveBeenCalled();
  });

  it("creates a gene owned by the authenticated breeder", async () => {
    mocks.geneticGene.create.mockResolvedValue({ id: "gene-1", symbol: "O", name: "Example", species: "Python regius" });
    const response = await request(app()).post("/genetics/genes").send({ species: "Python regius", symbol: "O", name: "Example" }).expect(201);
    expect(response.body.gene.id).toBe("gene-1");
    expect(mocks.geneticGene.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userId: "00000000-0000-4000-8000-000000000001", symbol: "O" }),
    }));
  });

  it("writes an immutable snapshot when a trait is created", async () => {
    mocks.animal.findFirst.mockResolvedValue({ id: "00000000-0000-4000-8000-000000000010" });
    const created = { id: "trait-1", animalId: "00000000-0000-4000-8000-000000000010", traitName: "Albino", traitValue: "Possible", certainty: "possible" };
    mocks.animalGeneticTrait.create.mockResolvedValue(created);
    mocks.animalGeneticTraitHistory.create.mockResolvedValue({ id: "history-1" });
    mocks.auditEvent.create.mockResolvedValue({});
    const response = await request(app())
      .post("/animals/00000000-0000-4000-8000-000000000010/genetic-traits")
      .send({ traitName: "Albino", traitValue: "Possible", certainty: "possible", observedPhenotype: "White" })
      .expect(201);
    expect(response.body.trait.id).toBe("trait-1");
    expect(mocks.animalGeneticTraitHistory.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ traitId: "trait-1", animalId: created.animalId, changedBy: "00000000-0000-4000-8000-000000000001", snapshot: created }),
    }));
  });
});
