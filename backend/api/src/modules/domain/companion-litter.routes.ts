import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../db/prisma.js";
import { AppError } from "../../errors/app-error.js";
import { requireSession, type AuthContext } from "../auth/session.js";
import { assertAnimalCapacity } from "./billing-entitlements.js";

const uuid = z.string().uuid();
const dateTime = z.string().datetime({ offset: true });
const puppyStages = ["neonatal", "transitional", "socialization", "weaning", "juvenile", "ready"] as const;
const puppyStatuses = ["active", "deceased", "placed"] as const;
const puppyEventKinds = ["feeding", "weaning", "vet_visit", "vaccination", "deworming", "socialization", "behavior", "milestone", "other"] as const;

export const companionLitterPuppyPatchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  sex: z.enum(["unknown", "male", "female"]).optional(),
  coat: z.string().trim().max(120).nullable().optional(),
  stage: z.enum(puppyStages).optional(),
  status: z.enum(puppyStatuses).optional(),
  birthWeightG: z.coerce.number().positive().max(100000).nullable().optional(),
  notes: z.string().trim().max(10000).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const companionPuppyWeightCreateSchema = z.object({
  measuredAt: dateTime,
  weightG: z.coerce.number().positive().max(100000),
  notes: z.string().trim().max(5000).nullable().optional(),
}).strict();

export const companionPuppyEventCreateSchema = z.object({
  occurredAt: dateTime,
  kind: z.enum(puppyEventKinds),
  title: z.string().trim().min(1).max(160),
  provider: z.string().trim().max(160).nullable().optional(),
  details: z.string().trim().max(5000).nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
}).strict();

function parse<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new AppError(400, "VALIDATION_ERROR", "Request validation failed", {
      issues: result.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        message: issue.message,
      })),
    });
  }
  return result.data;
}

function parseRouteId(value: string | string[] | undefined, label = "id"): string {
  const id = Array.isArray(value) ? value[0] : value;
  if (!id || !uuid.safeParse(id).success) throw new AppError(400, "INVALID_ID", `Invalid ${label}`);
  return id;
}

async function requireDogsCats(userId: string): Promise<void> {
  const configuration = await prisma.accountConfiguration.findUnique({
    where: { userId },
    select: { animalCategories: true },
  });
  if (!configuration?.animalCategories.includes("dogs_cats")) {
    throw new AppError(403, "ANIMAL_CATEGORY_NOT_ENABLED", "Dogs and cats are not enabled for this account", {
      category: "dogs_cats",
      settingsPath: "/settings/categories",
    });
  }
}

async function ownedPuppy(userId: string, puppyId: string) {
  const puppy = await prisma.companionLitterPuppy.findFirst({
    where: { id: puppyId, litter: { is: { userId } } },
    include: {
      litter: {
        include: {
          reproduction: {
            include: { female: true, male: true },
          },
        },
      },
    },
  });
  if (!puppy) throw new AppError(404, "COMPANION_LITTER_PUPPY_NOT_FOUND", "Puppy not found");
  return puppy;
}

function animalStatusForPuppy(status: typeof puppyStatuses[number]): string {
  if (status === "deceased") return "deceased";
  if (status === "placed") return "transferred";
  return "active";
}

function puppyEventBody(event: {
  kind: string;
  provider: string | null;
  details: string | null;
  notes: string | null;
}): string {
  return [
    "Event: " + event.kind,
    event.provider ? "Provider: " + event.provider : null,
    event.details,
    event.notes,
  ].filter(Boolean).join("\n");
}

export function createCompanionLitterRouter() {
  const router = Router();

  router.get("/companion-litters", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    await requireDogsCats(auth.userId);
    const litters = await prisma.companionLitter.findMany({
      where: { userId: auth.userId },
      include: {
        reproduction: {
          select: {
            id: true,
            status: true,
            matedAt: true,
            deliveredAt: true,
            female: { select: { id: true, name: true, species: true } },
            male: { select: { id: true, name: true, species: true } },
          },
        },
        puppies: {
          orderBy: { ordinal: "asc" },
          include: {
            animal: { select: { id: true, name: true, species: true, status: true } },
            weights: { orderBy: [{ measuredAt: "desc" }, { id: "desc" }], take: 1 },
            events: { orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take: 3 },
          },
        },
      },
      orderBy: [{ bornAt: "desc" }, { createdAt: "desc" }],
      take: 100,
    });
    res.status(200).json({ litters });
  });

  router.get("/companion-litters/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    await requireDogsCats(auth.userId);
    const litter = await prisma.companionLitter.findFirst({
      where: { id: parseRouteId(req.params.id, "litter id"), userId: auth.userId },
      include: {
        reproduction: {
          select: {
            id: true,
            status: true,
            matedAt: true,
            pregnancyConfirmedAt: true,
            expectedDueAt: true,
            deliveredAt: true,
            female: { select: { id: true, name: true, species: true } },
            male: { select: { id: true, name: true, species: true } },
          },
        },
        puppies: {
          orderBy: { ordinal: "asc" },
          include: {
            animal: { select: { id: true, name: true, species: true, status: true } },
            weights: { orderBy: [{ measuredAt: "desc" }, { id: "desc" }] },
            events: { orderBy: [{ occurredAt: "desc" }, { id: "desc" }] },
          },
        },
      },
    });
    if (!litter) throw new AppError(404, "COMPANION_LITTER_NOT_FOUND", "Companion litter not found");
    res.status(200).json({ litter });
  });

  router.patch("/companion-litter-puppies/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    await requireDogsCats(auth.userId);
    const puppyId = parseRouteId(req.params.id, "puppy id");
    const input = parse(companionLitterPuppyPatchSchema, req.body);
    const puppy = await ownedPuppy(auth.userId, puppyId);
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.companionLitterPuppy.update({
        where: { id: puppy.id },
        data: {
          name: input.name,
          sex: input.sex,
          coat: input.coat,
          stage: input.stage,
          status: input.status,
          birthWeightG: input.birthWeightG,
          notes: input.notes,
        },
      });
      if (puppy.animalId) {
        await tx.animal.update({
          where: { id: puppy.animalId },
          data: {
            name: input.name,
            sex: input.sex,
            ...(input.coat !== undefined ? { morph: input.coat } : {}),
            ...(input.status !== undefined ? { status: animalStatusForPuppy(input.status) } : {}),
          },
        });
        if (input.birthWeightG !== undefined) {
          const marker = "Birth weight captured from companion litter profile";
          const previous = await tx.weightMeasurement.findFirst({
            where: { animalId: puppy.animalId, notes: marker },
            orderBy: { measuredAt: "asc" },
            select: { id: true },
          });
          if (input.birthWeightG === null) {
            if (previous) await tx.weightMeasurement.delete({ where: { id: previous.id } });
          } else if (previous) {
            await tx.weightMeasurement.update({
              where: { id: previous.id },
              data: { weightG: input.birthWeightG, measuredAt: puppy.litter.bornAt },
            });
          } else {
            await tx.weightMeasurement.create({
              data: {
                animalId: puppy.animalId,
                measuredAt: puppy.litter.bornAt,
                weightG: input.birthWeightG,
                notes: marker,
              },
            });
          }
        }
      }
      return updated;
    });
    res.status(200).json({ puppy: result });
  });

  router.post("/companion-litter-puppies/:id/weights", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    await requireDogsCats(auth.userId);
    const puppy = await ownedPuppy(auth.userId, parseRouteId(req.params.id, "puppy id"));
    const input = parse(companionPuppyWeightCreateSchema, req.body);
    const result = await prisma.$transaction(async (tx) => {
      const weight = await tx.companionPuppyWeight.create({
        data: {
          puppyId: puppy.id,
          measuredAt: new Date(input.measuredAt),
          weightG: input.weightG,
          notes: input.notes ?? null,
        },
      });
      if (puppy.animalId) {
        await tx.weightMeasurement.create({
          data: {
            animalId: puppy.animalId,
            measuredAt: new Date(input.measuredAt),
            weightG: input.weightG,
            notes: input.notes ?? null,
          },
        });
      }
      return weight;
    });
    res.status(201).json({ weight: result });
  });

  router.post("/companion-litter-puppies/:id/events", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    await requireDogsCats(auth.userId);
    const puppy = await ownedPuppy(auth.userId, parseRouteId(req.params.id, "puppy id"));
    const input = parse(companionPuppyEventCreateSchema, req.body);
    const result = await prisma.$transaction(async (tx) => {
      const event = await tx.companionPuppyEvent.create({
        data: {
          puppyId: puppy.id,
          occurredAt: new Date(input.occurredAt),
          kind: input.kind,
          title: input.title,
          provider: input.provider ?? null,
          details: input.details ?? null,
          notes: input.notes ?? null,
        },
      });
      if (puppy.animalId) {
        await tx.animalNote.create({
          data: {
            animalId: puppy.animalId,
            occurredAt: new Date(input.occurredAt),
            category: "companion_development",
            title: input.title,
            body: puppyEventBody(event),
          },
        });
      }
      return event;
    });
    res.status(201).json({ event: result });
  });

  router.post("/companion-litter-puppies/:id/convert", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    await requireDogsCats(auth.userId);
    const puppyId = parseRouteId(req.params.id, "puppy id");
    const result = await prisma.$transaction(async (tx) => {
      const puppy = await tx.companionLitterPuppy.findFirst({
        where: { id: puppyId, litter: { is: { userId: auth.userId } } },
        include: {
          litter: { include: { reproduction: { include: { female: true, male: true } } } },
          weights: { orderBy: [{ measuredAt: "asc" }, { id: "asc" }] },
          events: { orderBy: [{ occurredAt: "asc" }, { id: "asc" }] },
        },
      });
      if (!puppy) throw new AppError(404, "COMPANION_LITTER_PUPPY_NOT_FOUND", "Puppy not found");
      if (puppy.animalId) {
        throw new AppError(409, "COMPANION_LITTER_PUPPY_ALREADY_CONVERTED", "This puppy already has an individual animal record");
      }
      if (puppy.status !== "active") {
        throw new AppError(409, "COMPANION_LITTER_PUPPY_NOT_ACTIVE", "Only active puppies can be converted into animal records");
      }

      await assertAnimalCapacity(tx, auth.userId, 1);
      const reproduction = puppy.litter.reproduction;
      const animal = await tx.animal.create({
        data: {
          userId: auth.userId,
          name: puppy.name,
          species: reproduction.female.species,
          category: "dogs_cats",
          sex: puppy.sex,
          morph: puppy.coat,
          birthDate: puppy.litter.bornAt,
          motherAnimalId: reproduction.femaleAnimalId,
          fatherAnimalId: reproduction.maleAnimalId,
          notes: puppy.notes,
          domainProfile: {
            companionLitterId: puppy.litterId,
            companionLitterPuppyId: puppy.id,
          } as never,
          originDescription: "Converted from a companion litter: " + puppy.litterId,
        },
      });

      const weights = [
        ...(puppy.birthWeightG == null ? [] : [{
          animalId: animal.id,
          measuredAt: puppy.litter.bornAt,
          weightG: puppy.birthWeightG,
          notes: "Birth weight captured from companion litter profile",
        }]),
        ...puppy.weights.map((weight) => ({
          animalId: animal.id,
          measuredAt: weight.measuredAt,
          weightG: weight.weightG,
          notes: weight.notes,
        })),
      ];
      if (weights.length) await tx.weightMeasurement.createMany({ data: weights });

      if (puppy.events.length) {
        await tx.animalNote.createMany({
          data: puppy.events.map((event) => ({
            animalId: animal.id,
            occurredAt: event.occurredAt,
            category: "companion_development",
            title: event.title,
            body: puppyEventBody(event),
          })),
        });
      }

      const updatedPuppy = await tx.companionLitterPuppy.update({
        where: { id: puppy.id },
        data: { animalId: animal.id },
      });
      await tx.auditEvent.create({
        data: {
          userId: auth.userId,
          action: "companion_litter_puppy.converted",
          entityType: "companion_litter_puppy",
          entityId: puppy.id,
        },
      });
      return { animal, puppy: updatedPuppy };
    }, { isolationLevel: "Serializable" });
    res.status(201).json(result);
  });

  return router;
}
