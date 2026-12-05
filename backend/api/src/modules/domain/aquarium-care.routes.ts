import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../db/prisma.js";
import { AppError } from "../../errors/app-error.js";
import { requireSession, type AuthContext } from "../auth/session.js";
import { assertAnimalCapacity } from "./billing-entitlements.js";

const uuid = z.string().uuid();
const dateTime = z.string().datetime({ offset: true });
const stages = ["larvae", "free_swimming", "juvenile", "grow_out", "completed"] as const;

export const aquariumFeedingInputSchema = z.object({
  populationId: uuid.nullable().optional(),
  performedAt: dateTime,
  feedType: z.string().trim().min(1).max(120),
  quantity: z.coerce.number().positive().max(999999999.999),
  unit: z.enum(["g", "kg", "ml", "l", "portion", "pieces"]),
  notes: z.string().trim().max(10000).nullable().optional(),
}).strict();

export const aquariumFeedingPatchSchema = z.object({
  populationId: uuid.nullable().optional(),
  performedAt: dateTime.optional(),
  feedType: z.string().trim().min(1).max(120).optional(),
  quantity: z.coerce.number().positive().max(999999999.999).optional(),
  unit: z.enum(["g", "kg", "ml", "l", "portion", "pieces"]).optional(),
  notes: z.string().trim().max(10000).nullable().optional(),
}).strict().refine(value => Object.keys(value).length > 0, "At least one field is required");

export const aquariumFryBatchInputSchema = z.object({
  reproductionId: uuid,
  name: z.string().trim().max(120).nullable().optional(),
  hatchedAt: dateTime.nullable().optional(),
  initialCount: z.coerce.number().int().positive().max(1000000).optional(),
  notes: z.string().trim().max(10000).nullable().optional(),
}).strict();

export const aquariumFryBatchPatchSchema = z.object({
  name: z.string().trim().max(120).nullable().optional(),
  stage: z.enum(stages).optional(),
  notes: z.string().trim().max(10000).nullable().optional(),
}).strict().refine(value => Object.keys(value).length > 0, "At least one field is required");

export const aquariumFryLossInputSchema = z.object({
  lostAt: dateTime,
  count: z.coerce.number().int().positive().max(1000000),
  reason: z.string().trim().max(240).nullable().optional(),
  notes: z.string().trim().max(10000).nullable().optional(),
}).strict();

export const aquariumFryObservationInputSchema = z.object({
  recordedAt: dateTime,
  averageLengthMm: z.coerce.number().positive().max(100000).nullable().optional(),
  averageWeightG: z.coerce.number().positive().max(10000000).nullable().optional(),
  notes: z.string().trim().max(10000).nullable().optional(),
}).strict().refine(value => value.averageLengthMm != null || value.averageWeightG != null, "At least one growth measurement is required");

export const aquariumFryConversionInputSchema = z.object({
  count: z.coerce.number().int().positive().max(10000),
  namePrefix: z.string().trim().max(100).nullable().optional(),
}).strict();

function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new AppError(400, "VALIDATION_ERROR", "Request validation failed", {
      issues: result.error.issues.map(issue => ({ path: issue.path.map(String).join("."), message: issue.message })),
    });
  }
  return result.data;
}

function routeUuid(value: string | string[] | undefined, label = "id"): string {
  const id = Array.isArray(value) ? value[0] : value;
  if (!id || !uuid.safeParse(id).success) throw new AppError(400, "INVALID_ID", `Invalid ${label}`);
  return id;
}

async function requireFishCategory(userId: string): Promise<void> {
  const configuration = await prisma.accountConfiguration.findUnique({
    where: { userId },
    select: { animalCategories: true },
  });
  if (!configuration?.animalCategories.includes("fish")) {
    throw new AppError(403, "ANIMAL_CATEGORY_NOT_ENABLED", "Fish category is not enabled for this account", {
      category: "fish", settingsPath: "/settings/categories",
    });
  }
}

async function ownedAquarium(userId: string, aquariumId: string) {
  const aquarium = await prisma.aquarium.findFirst({
    where: { id: aquariumId, userId, archivedAt: null },
  });
  if (!aquarium) throw new AppError(404, "AQUARIUM_NOT_FOUND", "Aquarium not found");
  return aquarium;
}

async function ownedFryBatch(userId: string, aquariumId: string, batchId: string) {
  const batch = await prisma.aquariumFryBatch.findFirst({
    where: { id: batchId, aquariumId, aquarium: { is: { userId } } },
  });
  if (!batch) throw new AppError(404, "FRY_BATCH_NOT_FOUND", "Fry batch not found");
  return batch;
}

export function createAquariumCareRouter() {
  const router = Router();

  router.get("/aquariums/:id/feeding-records", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    await requireFishCategory(auth.userId);
    const aquarium = await ownedAquarium(auth.userId, routeUuid(req.params.id, "aquarium id"));
    const records = await prisma.aquariumFeedingRecord.findMany({
      where: { aquariumId: aquarium.id },
      include: { population: { select: { id: true, speciesKey: true, commonName: true, scientificName: true } } },
      orderBy: [{ performedAt: "desc" }, { id: "desc" }],
      take: 200,
    });
    res.status(200).json({ records });
  });

  router.post("/aquariums/:id/feeding-records", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    await requireFishCategory(auth.userId);
    const aquarium = await ownedAquarium(auth.userId, routeUuid(req.params.id, "aquarium id"));
    const input = parseBody(aquariumFeedingInputSchema, req.body);
    if (input.populationId) {
      const population = await prisma.aquariumPopulation.findFirst({
        where: { id: input.populationId, aquariumId: aquarium.id },
        select: { id: true },
      });
      if (!population) throw new AppError(404, "AQUARIUM_POPULATION_NOT_FOUND", "Population not found in this aquarium");
    }
    const record = await prisma.aquariumFeedingRecord.create({
      data: {
        aquariumId: aquarium.id, populationId: input.populationId ?? null,
        performedAt: new Date(input.performedAt), feedType: input.feedType,
        quantity: input.quantity, unit: input.unit, notes: input.notes ?? null,
      },
      include: { population: { select: { id: true, speciesKey: true, commonName: true, scientificName: true } } },
    });
    res.status(201).json({ record });
  });

  router.patch("/aquariums/:id/feeding-records/:recordId", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    await requireFishCategory(auth.userId);
    const aquarium = await ownedAquarium(auth.userId, routeUuid(req.params.id, "aquarium id"));
    const recordId = routeUuid(req.params.recordId, "feeding record id");
    const existing = await prisma.aquariumFeedingRecord.findFirst({ where: { id: recordId, aquariumId: aquarium.id } });
    if (!existing) throw new AppError(404, "AQUARIUM_FEEDING_NOT_FOUND", "Feeding record not found");
    const input = parseBody(aquariumFeedingPatchSchema, req.body);
    if (input.populationId) {
      const population = await prisma.aquariumPopulation.findFirst({
        where: { id: input.populationId, aquariumId: aquarium.id },
        select: { id: true },
      });
      if (!population) throw new AppError(404, "AQUARIUM_POPULATION_NOT_FOUND", "Population not found in this aquarium");
    }
    const record = await prisma.aquariumFeedingRecord.update({
      where: { id: recordId },
      data: {
        populationId: input.populationId === undefined ? undefined : input.populationId,
        performedAt: input.performedAt ? new Date(input.performedAt) : undefined,
        feedType: input.feedType, quantity: input.quantity, unit: input.unit, notes: input.notes,
      },
      include: { population: { select: { id: true, speciesKey: true, commonName: true, scientificName: true } } },
    });
    res.status(200).json({ record });
  });

  router.delete("/aquariums/:id/feeding-records/:recordId", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    await requireFishCategory(auth.userId);
    const aquarium = await ownedAquarium(auth.userId, routeUuid(req.params.id, "aquarium id"));
    const deleted = await prisma.aquariumFeedingRecord.deleteMany({ where: { id: routeUuid(req.params.recordId, "feeding record id"), aquariumId: aquarium.id } });
    if (!deleted.count) throw new AppError(404, "AQUARIUM_FEEDING_NOT_FOUND", "Feeding record not found");
    res.status(204).send();
  });

  router.get("/aquariums/:id/fry-batches", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    await requireFishCategory(auth.userId);
    const aquarium = await ownedAquarium(auth.userId, routeUuid(req.params.id, "aquarium id"));
    const batches = await prisma.aquariumFryBatch.findMany({
      where: { aquariumId: aquarium.id },
      include: {
        reproduction: { select: { id: true, startedAt: true, spawnedAt: true, hatchedAt: true, eggsCount: true, hatchedCount: true, survivingCount: true } },
        observations: { orderBy: [{ recordedAt: "desc" }, { id: "desc" }], take: 25 },
        losses: { orderBy: [{ lostAt: "desc" }, { id: "desc" }], take: 25 },
        individuals: { orderBy: { createdAt: "desc" }, include: { animal: { select: { id: true, name: true, species: true, sex: true, status: true } } } },
      },
      orderBy: [{ hatchedAt: "desc" }, { id: "desc" }],
      take: 100,
    });
    res.status(200).json({ batches });
  });

  router.post("/aquariums/:id/fry-batches", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    await requireFishCategory(auth.userId);
    const aquarium = await ownedAquarium(auth.userId, routeUuid(req.params.id, "aquarium id"));
    const input = parseBody(aquariumFryBatchInputSchema, req.body);
    const reproduction = await prisma.aquariumReproduction.findFirst({
      where: { id: input.reproductionId, aquariumId: aquarium.id },
    });
    if (!reproduction) throw new AppError(404, "AQUARIUM_REPRODUCTION_NOT_FOUND", "Reproduction record not found in this aquarium");
    const availableCount = reproduction.survivingCount ?? reproduction.hatchedCount ?? 0;
    const initialCount = input.initialCount ?? availableCount;
    const hatchedAt = input.hatchedAt ?? (reproduction.hatchedAt ? reproduction.hatchedAt.toISOString() : null);
    if (!reproduction.hatchedCount || reproduction.hatchedCount <= 0 || availableCount <= 0) {
      throw new AppError(409, "FRY_BATCH_NOT_READY", "Record a positive hatched and surviving count before creating a fry batch");
    }
    if (!hatchedAt) throw new AppError(400, "FRY_HATCH_DATE_REQUIRED", "A hatching date is required");
    if (initialCount <= 0 || initialCount > availableCount) {
      throw new AppError(400, "FRY_BATCH_COUNT_INVALID", "Initial fry count cannot exceed the surviving count recorded for the reproduction");
    }
    const existing = await prisma.aquariumFryBatch.findUnique({ where: { reproductionId: reproduction.id }, select: { id: true } });
    if (existing) throw new AppError(409, "FRY_BATCH_ALREADY_EXISTS", "A fry batch already exists for this reproduction record");
    const batch = await prisma.aquariumFryBatch.create({
      data: {
        aquariumId: aquarium.id, reproductionId: reproduction.id, name: input.name ?? null,
        speciesKey: reproduction.speciesKey, commonName: reproduction.commonName,
        hatchedAt: new Date(hatchedAt), initialCount, currentCount: initialCount, stage: "larvae",
        notes: input.notes ?? null,
      },
    });
    res.status(201).json({ batch });
  });

  router.patch("/aquariums/:id/fry-batches/:batchId", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    await requireFishCategory(auth.userId);
    const aquarium = await ownedAquarium(auth.userId, routeUuid(req.params.id, "aquarium id"));
    const batchId = routeUuid(req.params.batchId, "fry batch id");
    const batch = await ownedFryBatch(auth.userId, aquarium.id, batchId);
    const input = parseBody(aquariumFryBatchPatchSchema, req.body);
    if (input.stage === "completed" && batch.currentCount > 0) {
      throw new AppError(409, "FRY_BATCH_STILL_ACTIVE", "A batch can be completed only when no fry remain unregistered");
    }
    const updated = await prisma.aquariumFryBatch.update({
      where: { id: batch.id },
      data: { name: input.name, stage: input.stage, notes: input.notes },
    });
    res.status(200).json({ batch: updated });
  });

  router.post("/aquariums/:id/fry-batches/:batchId/losses", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    await requireFishCategory(auth.userId);
    const aquarium = await ownedAquarium(auth.userId, routeUuid(req.params.id, "aquarium id"));
    const batch = await ownedFryBatch(auth.userId, aquarium.id, routeUuid(req.params.batchId, "fry batch id"));
    const input = parseBody(aquariumFryLossInputSchema, req.body);
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.aquariumFryBatch.updateMany({
        where: { id: batch.id, currentCount: { gte: input.count } },
        data: { currentCount: { decrement: input.count }, lostCount: { increment: input.count } },
      });
      if (!updated.count) throw new AppError(409, "FRY_COUNT_EXCEEDED", "Loss count exceeds the number of fry currently in this batch");
      const loss = await tx.aquariumFryLoss.create({
        data: { batchId: batch.id, lostAt: new Date(input.lostAt), count: input.count, reason: input.reason ?? null, notes: input.notes ?? null },
      });
      const updatedBatch = await tx.aquariumFryBatch.findUniqueOrThrow({ where: { id: batch.id } });
      if (updatedBatch.currentCount === 0 && updatedBatch.stage !== "completed") {
        await tx.aquariumFryBatch.update({ where: { id: batch.id }, data: { stage: "completed" } });
      }
      return { loss, batch: updatedBatch };
    }, { isolationLevel: "Serializable" });
    res.status(201).json(result);
  });

  router.post("/aquariums/:id/fry-batches/:batchId/observations", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    await requireFishCategory(auth.userId);
    const aquarium = await ownedAquarium(auth.userId, routeUuid(req.params.id, "aquarium id"));
    const batch = await ownedFryBatch(auth.userId, aquarium.id, routeUuid(req.params.batchId, "fry batch id"));
    const input = parseBody(aquariumFryObservationInputSchema, req.body);
    if (batch.currentCount <= 0) throw new AppError(409, "FRY_BATCH_COMPLETED", "Growth observations cannot be added to an empty batch");
    const observation = await prisma.aquariumFryObservation.create({
      data: {
        batchId: batch.id, recordedAt: new Date(input.recordedAt),
        averageLengthMm: input.averageLengthMm ?? null, averageWeightG: input.averageWeightG ?? null,
        notes: input.notes ?? null,
      },
    });
    res.status(201).json({ observation });
  });

  router.post("/aquariums/:id/fry-batches/:batchId/convert", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    await requireFishCategory(auth.userId);
    const aquarium = await ownedAquarium(auth.userId, routeUuid(req.params.id, "aquarium id"));
    const batchId = routeUuid(req.params.batchId, "fry batch id");
    const input = parseBody(aquariumFryConversionInputSchema, req.body);
    const result = await prisma.$transaction(async (tx) => {
      const batch = await tx.aquariumFryBatch.findFirst({
        where: { id: batchId, aquariumId: aquarium.id, aquarium: { is: { userId: auth.userId } } },
      });
      if (!batch) throw new AppError(404, "FRY_BATCH_NOT_FOUND", "Fry batch not found");
      await assertAnimalCapacity(tx, auth.userId, input.count);
      const decremented = await tx.aquariumFryBatch.updateMany({
        where: { id: batch.id, currentCount: { gte: input.count } },
        data: {
          currentCount: { decrement: input.count },
          convertedCount: { increment: input.count },
          ...(batch.currentCount === input.count ? { stage: "completed" } : {}),
        },
      });
      if (!decremented.count) throw new AppError(409, "FRY_COUNT_EXCEEDED", "Conversion count exceeds the number of fry currently in this batch");
      const populationSpeciesKey = batch.speciesKey.toLocaleLowerCase("en").trim();
      const population = await tx.aquariumPopulation.upsert({
        where: { aquariumId_speciesKey: { aquariumId: aquarium.id, speciesKey: populationSpeciesKey } },
        create: {
          aquariumId: aquarium.id, speciesKey: populationSpeciesKey,
          commonName: batch.commonName, scientificName: batch.speciesKey, quantity: 0,
        },
        update: { commonName: batch.commonName ?? undefined, scientificName: batch.speciesKey },
      });
      const prefix = (input.namePrefix?.trim() || batch.commonName || batch.speciesKey).slice(0, 100);
      const existingConverted = batch.convertedCount;
      const birthDate = new Date(batch.hatchedAt.toISOString().slice(0, 10) + "T00:00:00.000Z");
      const animals = await tx.animal.createManyAndReturn({
        data: Array.from({ length: input.count }, (_, index) => ({
          userId: auth.userId,
          name: (`${prefix} ${String(existingConverted + index + 1).padStart(2, "0")}`).slice(0, 120),
          species: batch.speciesKey,
          category: "fish",
          sex: "unknown",
          status: "active",
          birthDate,
          domainProfile: { aquariumId: aquarium.id, waterType: aquarium.waterType, fryBatchId: batch.id } as never,
          originDescription: `Converted from aquarium fry batch ${batch.id}`,
        })),
      });
      await tx.aquariumPopulationIndividual.createMany({
        data: animals.map(animal => ({ populationId: population.id, animalId: animal.id })),
      });
      await tx.aquariumFryIndividual.createMany({
        data: animals.map(animal => ({ batchId: batch.id, animalId: animal.id })),
      });
      await tx.aquariumPopulationMovement.create({
        data: {
          fromAquariumId: null, toAquariumId: aquarium.id,
          speciesKey: populationSpeciesKey, commonName: batch.commonName,
          scientificName: batch.speciesKey, movementType: "introduction",
          quantity: input.count, occurredAt: new Date(),
          reason: "Fry converted to individual animal records",
          notes: `Fry batch ${batch.id}; animal IDs: ${animals.map(animal => animal.id).join(", ")}`,
        },
      });
      const updatedBatch = await tx.aquariumFryBatch.findUniqueOrThrow({
        where: { id: batch.id },
        include: { individuals: { include: { animal: { select: { id: true, name: true, species: true, sex: true, status: true } } } } },
      });
      return { animals, population, batch: updatedBatch, convertedCount: animals.length };
    }, { isolationLevel: "Serializable" });
    res.status(201).json(result);
  });

  return router;
}
