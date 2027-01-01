import { Router } from "express";
import type { Response } from "express";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../errors/app-error.js";
import { prisma } from "../../db/prisma.js";
import { env } from "../../config/env.js";
import { logger } from "../../logger.js";
import { enqueuePrivateObjectDeletions } from "../domain/private-object-deletion.js";
import { assertAnimalCapacity, lockPrivateStorageQuota } from "../domain/billing-entitlements.js";
import { requireSession, type AuthContext } from "../auth/session.js";
import { persistAnimalProductivityData } from "./animal-productivity.service.js";
import { bulkAnimalsSchema, createAnimalSchema, mergeAnimalDomainProfile, pageQuerySchema, patchAnimalSchema } from "./animals.schemas.js";

function requestId(res: Response): string {
  return typeof res.locals.requestId === "string" ? res.locals.requestId : "unknown";
}

function parseBody<TSchema extends z.ZodType>(schema: TSchema, body: unknown): z.output<TSchema> {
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

function parseUuid(value: string | string[] | undefined, label = "id"): string {
  const id = Array.isArray(value) ? value[0] : value;
  if (!id || !z.string().uuid().safeParse(id).success) {
    throw new AppError(400, "INVALID_ID", `Invalid ${label}`);
  }
  return id;
}


async function assertAnimalCategoryEnabled(userId: string, category: string) {
  const configuration = await prisma.accountConfiguration.findUnique({
    where: { userId },
    select: { animalCategories: true },
  });
  if (!configuration?.animalCategories.includes(category)) {
    throw new AppError(403, "ANIMAL_CATEGORY_NOT_ENABLED", "This animal category is not enabled for the account", {
      category,
      settingsPath: "/settings/categories",
    });
  }
}

function toAnimalData(input: z.output<typeof createAnimalSchema>) {
  const {
    identifiers: _identifiers,
    initialWeight: _initialWeight,
    initialMeasurements: _initialMeasurements,
    birdProfile: _birdProfile,
    initialGeneticTraits: _initialGeneticTraits,
    acquisitionValueCents: _acquisitionValueCents,
    templateId: _templateId,
    customFieldValues: _customFieldValues,
    tagIds: _tagIds,
    initialReminders: _initialReminders,
    ...animal
  } = input;
  void _identifiers; void _initialWeight; void _initialMeasurements; void _birdProfile; void _initialGeneticTraits; void _acquisitionValueCents;
  void _templateId; void _customFieldValues; void _tagIds; void _initialReminders;
  return {
    ...animal,
    domainProfile: input.domainProfile as Prisma.InputJsonValue,
    birthDate: input.birthDate ? new Date(`${input.birthDate}T00:00:00.000Z`) : null,
    acquiredDate: input.acquiredDate ? new Date(`${input.acquiredDate}T00:00:00.000Z`) : null,
    collectionEntryDate: input.collectionEntryDate ? new Date(`${input.collectionEntryDate}T00:00:00.000Z`) : null,
  };
}

type IdentifierInput = { type: "internal_code" | "microchip" | "ring" | "cites" | "individual"; value: string; note?: string | null };

// Resolve catalog IDs and account-owned location paths before creating the animal aggregate.
async function resolveAnimalSpeciesAndLocation(
  tx: Prisma.TransactionClient,
  userId: string,
  input: z.output<typeof createAnimalSchema>,
) {
  let species = input.species.trim();
  let speciesId = input.speciesId ?? null;
  if (input.category === "dogs_cats") {
    const profile = input.domainProfile as Record<string, unknown>;
    species = profile.animalType === "cat" ? "Felis catus" : "Canis lupus familiaris";
    speciesId = null;
  } else if (speciesId) {
    const catalogSpecies = await tx.speciesCatalog.findFirst({ where: { id: speciesId, category: input.category } });
    if (!catalogSpecies) throw new AppError(400, "SPECIES_NOT_FOUND", "Selected species does not belong to this animal category");
    species = catalogSpecies.scientificName;
  }

  let locationLabel = input.locationLabel ?? null;
  if (input.locationId) {
    const location = await tx.animalLocation.findFirst({
      where: { id: input.locationId, userId },
      include: { parent: { include: { parent: { include: { parent: true } } } } },
    });
    if (!location) throw new AppError(400, "LOCATION_NOT_FOUND", "Selected location does not belong to this account");
    const nodes = [location, location.parent, location.parent?.parent, location.parent?.parent?.parent].filter(Boolean) as Array<{ id: string; kind: string; name: string; isActive: boolean }>;
    if (nodes.some((node) => !node.isActive)) throw new AppError(400, "LOCATION_INACTIVE", "Selected location or one of its parent locations is inactive");
    const chain = nodes.reverse().map((node) => node.kind);
    const validChains: Record<string, string[][]> = {
      reptiles: [["room"], ["room", "rack"], ["room", "rack", "shelf"], ["room", "rack", "shelf", "container"]],
      birds: [["structure"], ["structure", "aviary"], ["structure", "aviary", "cage"]],
      fish: [["room"], ["room", "aquarium"], ["room", "aquarium", "tank"]],
      dogs_cats: [["home"], ["home", "room"], ["home", "area"]],
    };
    if (!(validChains[input.category] ?? []).some((candidate) => candidate.join("/") === chain.join("/"))) {
      throw new AppError(400, "INVALID_LOCATION_HIERARCHY", "Selected location hierarchy is not valid for this animal category");
    }
    locationLabel = nodes.map((node) => node.name).join(" / ");
  }

  return { species, speciesId, locationLabel };
}

async function persistBirdProfile(
  tx: Prisma.TransactionClient,
  userId: string,
  animalId: string,
  profile: z.output<typeof createAnimalSchema>["birdProfile"] | undefined,
  identifiers?: IdentifierInput[],
) {
  const existing = await tx.birdProfile.findUnique({ where: { animalId } });
  if (!profile && !identifiers?.length && !existing) return;
  const ringNumber = identifiers
    ? identifiers.find((identifier) => identifier.type === "ring")?.value ?? null
    : existing?.ringNumber ?? null;
  const citesNumber = identifiers
    ? identifiers.find((identifier) => identifier.type === "cites")?.value ?? null
    : existing?.citesNumber ?? null;
  const ringType = profile?.ringType ?? existing?.ringType ?? "none";
  const ringYear = profile?.ringYear !== undefined ? profile.ringYear : existing?.ringYear ?? null;
  const citesAnnex = profile?.citesAnnex !== undefined ? profile.citesAnnex : existing?.citesAnnex ?? null;
  const citesAuthority = profile?.citesAuthority !== undefined ? profile.citesAuthority : existing?.citesAuthority ?? null;
  const citesIssuedAt = profile?.citesIssuedAt !== undefined
    ? (profile.citesIssuedAt ? new Date(profile.citesIssuedAt + "T00:00:00.000Z") : null)
    : existing?.citesIssuedAt ?? null;
  const citesExpiresAt = profile?.citesExpiresAt !== undefined
    ? (profile.citesExpiresAt ? new Date(profile.citesExpiresAt + "T00:00:00.000Z") : null)
    : existing?.citesExpiresAt ?? null;
  const notes = profile?.notes !== undefined ? profile.notes : existing?.notes ?? null;
  await tx.birdProfile.upsert({
    where: { animalId },
    create: {
      userId, animalId, ringType, ringNumber, ringYear, citesNumber,
      citesAnnex, citesAuthority, citesIssuedAt, citesExpiresAt, notes,
    },
    update: {
      ringType, ringNumber, ringYear, citesNumber,
      citesAnnex, citesAuthority, citesIssuedAt, citesExpiresAt, notes,
    },
  });
}

async function persistInitialGeneticTraits(
  tx: Prisma.TransactionClient,
  userId: string,
  animalId: string,
  animalSpecies: string,
  traits: z.output<typeof createAnimalSchema>["initialGeneticTraits"],
) {
  for (const trait of traits) {
    if (trait.sourceAnimalId) {
      if (trait.sourceAnimalId === animalId) {
        throw new AppError(400, "GENETIC_SOURCE_SELF_REFERENCE", "An animal cannot be its own genetic source");
      }
      const source = await tx.animal.findFirst({
        where: { id: trait.sourceAnimalId, userId },
        select: { id: true, species: true },
      });
      if (!source) throw new AppError(404, "ANIMAL_NOT_FOUND", "Genetic source animal not found");
      if (source.species.trim().toLocaleLowerCase("it-IT") !== animalSpecies.trim().toLocaleLowerCase("it-IT")) {
        throw new AppError(400, "GENETIC_SPECIES_MISMATCH", "Genetic source animal must belong to the same species");
      }
    }
    let allowedAlleles: string[] = [];
    if (trait.locusId) {
      const locus = await tx.geneticLocus.findFirst({
        where: { id: trait.locusId, gene: { is: { userId } } },
        include: { alleles: { select: { symbol: true } }, gene: { select: { species: true } } },
      });
      if (!locus) throw new AppError(404, "GENETIC_LOCUS_NOT_FOUND", "Genetic locus not found");
      if (locus.gene.species.trim().toLocaleLowerCase("it-IT") !== animalSpecies.trim().toLocaleLowerCase("it-IT")) {
        throw new AppError(400, "GENETIC_SPECIES_MISMATCH", "Genetic locus species does not match the animal species");
      }
      allowedAlleles = locus.alleles.map((allele) => allele.symbol);
    }
    if (allowedAlleles.length) {
      const allowed = new Set(allowedAlleles);
      for (const value of [trait.genotype, trait.theoreticalGenotype, trait.confirmedGenotype]) {
        if (!value) continue;
        const parts = value.includes("|") ? value.split("|").map((part) => part.trim()) : value.length === 2 ? [...value] : [];
        if (parts.length !== 2 || parts.some((part) => !part || (part !== "?" && !allowed.has(part)))) {
          throw new AppError(400, "GENOTYPE_ALLELE_INVALID", "Genotype contains an allele not defined for this locus");
        }
      }
    }
    const created = await tx.animalGeneticTrait.create({
      data: {
        animalId,
        traitName: trait.traitName,
        traitValue: trait.traitValue,
        sourceAnimalId: trait.sourceAnimalId ?? null,
        confidenceNote: trait.confidenceNote ?? null,
        inheritanceMode: trait.inheritanceMode ?? null,
        genotype: trait.genotype ?? null,
        phenotypeRules: trait.phenotypeRules as never,
        certainty: trait.certainty,
        locusId: trait.locusId ?? null,
        theoreticalGenotype: trait.theoreticalGenotype ?? null,
        observedPhenotype: trait.observedPhenotype ?? null,
        confirmedGenotype: trait.confirmedGenotype ?? null,
      },
    });
    await tx.animalGeneticTraitHistory.create({
      data: { traitId: created.id, animalId, changedBy: userId, snapshot: JSON.parse(JSON.stringify(created)) as never },
    });
  }
}

async function syncAnimalDomainLinks(
  tx: Prisma.TransactionClient,
  userId: string,
  animalId: string,
  category: string,
  domainProfile: unknown,
  syncBirdAviary = true,
) {
  if (typeof domainProfile !== "object" || domainProfile === null || Array.isArray(domainProfile)) return;
  const profile = domainProfile as Record<string, unknown>;
  if (category === "birds" && syncBirdAviary && profile.aviaryId) {
    const aviaryId = String(profile.aviaryId);
    const aviary = await tx.aviary.findFirst({
      where: { id: aviaryId, userId, archivedAt: null },
      select: { id: true, capacity: true, _count: { select: { birds: true } } },
    });
    if (!aviary) throw new AppError(404, "AVIARY_NOT_FOUND", "Selected aviary does not belong to this account or is archived");
    const existing = await tx.aviaryBird.findFirst({ where: { animalId }, select: { id: true, aviaryId: true } });
    if (existing?.aviaryId !== aviaryId) {
      if (aviary.capacity !== null && aviary._count.birds >= aviary.capacity) {
        throw new AppError(409, "AVIARY_CAPACITY_EXCEEDED", "The selected aviary has no remaining capacity", {
          capacity: aviary.capacity, assigned: aviary._count.birds,
        });
      }
      if (existing) {
        await tx.aviaryBird.delete({ where: { id: existing.id } });
        await tx.aviaryMovement.create({ data: { animalId, fromAviaryId: existing.aviaryId, toAviaryId: aviaryId, notes: "Moved from animal profile" } });
      } else {
        await tx.aviaryMovement.create({ data: { animalId, fromAviaryId: null, toAviaryId: aviaryId, notes: "Initial assignment from animal profile" } });
      }
      await tx.aviaryBird.create({ data: { aviaryId, animalId } });
    }
  } else if (category === "birds" && syncBirdAviary) {
    const existing = await tx.aviaryBird.findFirst({ where: { animalId }, select: { id: true, aviaryId: true } });
    if (existing) {
      await tx.aviaryBird.delete({ where: { id: existing.id } });
      await tx.aviaryMovement.create({ data: { animalId, fromAviaryId: existing.aviaryId, toAviaryId: null, notes: "Unassigned from animal profile" } });
    }
  }
  if (category === "fish" && profile.aquariumId) {
    const aquarium = await tx.aquarium.findFirst({ where: { id: String(profile.aquariumId), userId, archivedAt: null }, select: { id: true } });
    if (!aquarium) throw new AppError(404, "AQUARIUM_NOT_FOUND", "Selected aquarium does not belong to this account");
  }
}

async function replaceAnimalIdentifiers(
  tx: Prisma.TransactionClient,
  userId: string,
  animalId: string,
  internalCode: string | null | undefined,
  identifiers: IdentifierInput[],
) {
  const entries: IdentifierInput[] = [
    ...(internalCode?.trim() ? [{ type: "internal_code" as const, value: internalCode.trim() }] : []),
    ...identifiers.filter((identifier) => identifier.value.trim()).map((identifier) => ({ ...identifier, value: identifier.value.trim() })),
  ];
  const unique = new Set<string>();
  for (const entry of entries) {
    const key = entry.type + ":" + entry.value.toLocaleLowerCase("it-IT");
    if (unique.has(key)) throw new AppError(400, "DUPLICATE_IDENTIFIERS_IN_REQUEST", "The request contains repeated identifiers");
    unique.add(key);
  }
  await tx.animalIdentifier.deleteMany({ where: { animalId, userId } });
  if (entries.length) {
    await tx.animalIdentifier.createMany({
      data: entries.map((entry) => ({ animalId, userId, identifierType: entry.type, value: entry.value, note: entry.note ?? null })),
    });
  }
}


function animalResponse<T extends { id: string; photoKey: string | null; photoSizeBytes?: bigint | null; qrToken?: string | null; updatedAt: Date }>(animal: T) {
  const metadata = animal as T & { _count?: { weightMeasurements?: number; feedingEntries?: number; documents?: number; geneticTraits?: number } };
  const { photoKey, photoSizeBytes: _photoSizeBytes, qrToken: _qrToken, ...safeAnimal } = animal;
  // Storage metadata is internal and BigInt cannot be serialized by JSON.stringify.
  void _photoSizeBytes;
  void _qrToken;
  return {
    ...safeAnimal,
    photoUrl: photoKey ? "/api/v1/animals/" + animal.id + "/photo?v=" + animal.updatedAt.getTime() : null,
    ...(metadata._count ? {
      hasWeightMeasurement: (metadata._count.weightMeasurements ?? 0) > 0,
      hasFeedingRecord: (metadata._count.feedingEntries ?? 0) > 0,
      hasDocuments: (metadata._count.documents ?? 0) > 0,
      hasGeneticTraits: (metadata._count.geneticTraits ?? 0) > 0,
    } : {}),
  };
}

async function validateAnimalParents(
  userId: string,
  motherAnimalId: string | null | undefined,
  fatherAnimalId: string | null | undefined,
  childCategory: string,
  childSpecies: string,
  childId?: string,
) {
  if (motherAnimalId && fatherAnimalId && motherAnimalId === fatherAnimalId) {
    throw new AppError(400, "INVALID_ANIMAL_PARENT", "The same animal cannot be both parents");
  }
  const ids = [...new Set([motherAnimalId, fatherAnimalId].filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return;
  if (childId && ids.includes(childId)) throw new AppError(400, "INVALID_ANIMAL_PARENT", "An animal cannot be its own parent");
  const parents = await prisma.animal.findMany({
    where: { id: { in: ids }, userId },
    select: { id: true, sex: true, category: true, species: true },
  });
  if (parents.length !== ids.length) throw new AppError(400, "INVALID_ANIMAL_PARENT", "Selected parent not found in this account");
  const incompatible = parents.find((parent) =>
    parent.category !== childCategory ||
    parent.species.trim().toLocaleLowerCase("it-IT") !== childSpecies.trim().toLocaleLowerCase("it-IT"),
  );
  if (incompatible) {
    throw new AppError(400, "INCOMPATIBLE_ANIMAL_PARENT", "Parents must belong to the same animal category and species as the offspring", {
      childCategory, childSpecies,
    });
  }
  if (motherAnimalId && parents.find((parent) => parent.id === motherAnimalId)?.sex !== "female") throw new AppError(400, "INVALID_MOTHER", "The selected mother must be female");
  if (fatherAnimalId && parents.find((parent) => parent.id === fatherAnimalId)?.sex !== "male") throw new AppError(400, "INVALID_FATHER", "The selected father must be male");
  if (childId) {
    const descendants = await prisma.$queryRaw<Array<{ id: string }>>`
      WITH RECURSIVE descendants(id) AS (
        SELECT id FROM animals WHERE mother_animal_id = ${childId}::uuid OR father_animal_id = ${childId}::uuid
        UNION
        SELECT child.id FROM animals child
        INNER JOIN descendants parent ON child.mother_animal_id = parent.id OR child.father_animal_id = parent.id
      )
      SELECT id FROM descendants WHERE id = ANY(${ids}::uuid[])
    `;
    if (descendants.length > 0) throw new AppError(400, "CYCLIC_ANIMAL_PARENTAGE", "A descendant cannot be selected as a parent");
  }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "P2002";
}

function mapUniqueViolation(error: unknown): never {
  if (isUniqueViolation(error)) {
    throw new AppError(409, "ANIMAL_IDENTIFIER_CONFLICT", "The animal identifier is already used in this account");
  }
  throw error;
}

export function createAnimalRouter() {
  const router = Router();

  router.get("/", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const pageInput = parseBody(pageQuerySchema, req.query);
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const sex = typeof req.query.sex === "string" ? req.query.sex : undefined;
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 160) : "";
    const species = typeof req.query.species === "string" ? req.query.species.trim().slice(0, 160) : "";
    const speciesExact = typeof req.query.speciesExact === "string" ? req.query.speciesExact.trim().slice(0, 160) : "";
    const category = typeof req.query.category === "string" ? req.query.category : "";
    const tagId = typeof req.query.tagId === "string" ? req.query.tagId : "";
    if (tagId && !z.string().uuid().safeParse(tagId).success) throw new AppError(400, "VALIDATION_ERROR", "Invalid tag filter");
    const morph = typeof req.query.morph === "string" ? req.query.morph.trim().slice(0, 200) : "";
    const location = typeof req.query.location === "string" ? req.query.location.trim().slice(0, 160) : "";
    const parent = typeof req.query.parent === "string" ? req.query.parent.trim().slice(0, 160) : "";
    const completeness = typeof req.query.completeness === "string" ? req.query.completeness : "";
    const sort = typeof req.query.sort === "string" ? req.query.sort : "updatedAt";
    const allowedStatuses = ["active", "sold", "transferred", "deceased", "archived"];
    if (status && status !== "all" && !allowedStatuses.includes(status)) {
      throw new AppError(400, "VALIDATION_ERROR", "Invalid status filter");
    }
    if (sex && !["male", "female", "unknown"].includes(sex)) {
      throw new AppError(400, "VALIDATION_ERROR", "Invalid sex filter");
    }
    if (category && !["reptiles", "fish", "birds", "dogs_cats"].includes(category)) {
      throw new AppError(400, "VALIDATION_ERROR", "Invalid animal category filter");
    }
    if (completeness && !["complete", "incomplete"].includes(completeness)) {
      throw new AppError(400, "VALIDATION_ERROR", "Invalid profile completeness filter");
    }
    if (!["name", "createdAt", "updatedAt"].includes(sort)) {
      throw new AppError(400, "VALIDATION_ERROR", "Invalid sort option");
    }

    const configuration = await prisma.accountConfiguration.findUnique({ where: { userId: auth.userId }, select: { animalCategories: true } });
    const enabledCategories = configuration?.animalCategories ?? [];
    const where: Record<string, unknown> = { userId: auth.userId, category: category || { in: enabledCategories } };
    if (status && status !== "all") where.status = status;
    if (tagId) where.tags = { some: { tagId } };
    else if (!status) where.status = "active";
    if (sex) where.sex = sex;
    if (speciesExact) where.species = { equals: speciesExact, mode: "insensitive" };
    else if (species) where.species = { contains: species, mode: "insensitive" };
    if (morph) where.morph = { contains: morph, mode: "insensitive" };
    if (location) where.locationLabel = { contains: location, mode: "insensitive" };
    const additionalFilters: Record<string, unknown>[] = [];
    if (q) {
      const customMatches = await prisma.$queryRaw<Array<{ animal_id: string }>>(Prisma.sql`
        SELECT DISTINCT v.animal_id
        FROM animal_custom_field_values v
        INNER JOIN custom_field_definitions f ON f.id = v.field_id
        WHERE v.user_id = ${auth.userId}::uuid
          AND f.is_searchable = TRUE
          AND COALESCE(v.value #>> '{}', v.value::text) ILIKE ${"%" + q + "%"}
      `);
      additionalFilters.push({
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { identifier: { contains: q, mode: "insensitive" } },
          { identifiers: { some: { value: { contains: q, mode: "insensitive" } } } },
          ...(customMatches.length ? [{ id: { in: customMatches.map((item) => item.animal_id) } }] : []),
        ],
      });
    }
    if (parent) additionalFilters.push({
      OR: [
        { mother: { is: { name: { contains: parent, mode: "insensitive" } } } },
        { father: { is: { name: { contains: parent, mode: "insensitive" } } } },
        { motherDescription: { contains: parent, mode: "insensitive" } },
        { fatherDescription: { contains: parent, mode: "insensitive" } },
      ],
    });
    if (additionalFilters.length) where.AND = additionalFilters;

    if (completeness) {
      const completeRows = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT a.id FROM animals a
        WHERE a.user_id = ${auth.userId}::uuid
          AND NULLIF(BTRIM(a.name), '') IS NOT NULL
          AND NULLIF(BTRIM(a.species), '') IS NOT NULL
          AND NULLIF(BTRIM(a.sex), '') IS NOT NULL
          AND (a.location_id IS NOT NULL OR NULLIF(BTRIM(a.location_label), '') IS NOT NULL)
          AND NULLIF(BTRIM(a.photo_key), '') IS NOT NULL
          AND (
            EXISTS (SELECT 1 FROM weight_measurements w WHERE w.animal_id = a.id)
            OR (a.category = 'dogs_cats' AND NULLIF(BTRIM(a.domain_profile->>'weightKg'), '') IS NOT NULL
              AND (a.domain_profile->>'weightKg')::numeric > 0)
          )
          AND (
            a.mother_animal_id IS NOT NULL OR a.father_animal_id IS NOT NULL
            OR NULLIF(BTRIM(a.mother_description), '') IS NOT NULL
            OR NULLIF(BTRIM(a.father_description), '') IS NOT NULL
          )
          AND (
            EXISTS (SELECT 1 FROM feeding_entries f WHERE f.animal_id = a.id)
            OR CASE a.category
              WHEN 'reptiles' THEN a.feeding_interval_days IS NOT NULL
                OR NULLIF(BTRIM(a.domain_profile->>'feedingType'), '') IS NOT NULL
                OR NULLIF(BTRIM(a.domain_profile->>'usualPreyType'), '') IS NOT NULL
                OR NULLIF(BTRIM(a.domain_profile->>'preySize'), '') IS NOT NULL
                OR NULLIF(BTRIM(a.domain_profile->>'preyWeightG'), '') IS NOT NULL
                OR NULLIF(BTRIM(a.domain_profile->>'feedingNotes'), '') IS NOT NULL
              WHEN 'birds' THEN NULLIF(BTRIM(a.domain_profile->>'diet'), '') IS NOT NULL
              WHEN 'fish' THEN NULLIF(BTRIM(a.domain_profile->>'diet'), '') IS NOT NULL
              WHEN 'dogs_cats' THEN NULLIF(BTRIM(a.domain_profile->>'habitualFood'), '') IS NOT NULL
                OR NULLIF(BTRIM(a.domain_profile->>'feedingHabits'), '') IS NOT NULL
              ELSE FALSE
            END
          )
          AND CASE a.category
            WHEN 'reptiles' THEN a.morph IS NOT NULL
              OR NULLIF(BTRIM(a.domain_profile->>'subspecies'), '') IS NOT NULL
              OR NULLIF(BTRIM(a.domain_profile->>'enclosure'), '') IS NOT NULL
              OR NULLIF(BTRIM(a.domain_profile->>'brumation'), '') IS NOT NULL
              OR NULLIF(BTRIM(a.genetics_notes), '') IS NOT NULL
              OR EXISTS (SELECT 1 FROM animal_genetic_traits g WHERE g.animal_id = a.id)
            WHEN 'birds' THEN NULLIF(BTRIM(a.domain_profile->>'aviaryId'), '') IS NOT NULL
              OR NULLIF(BTRIM(a.domain_profile->>'tameness'), '') IS NOT NULL
              OR NULLIF(BTRIM(a.domain_profile->>'flightStatus'), '') IS NOT NULL
              OR NULLIF(BTRIM(a.domain_profile->>'behavioralNotes'), '') IS NOT NULL
              OR NULLIF(BTRIM(a.domain_profile->>'diet'), '') IS NOT NULL
              OR EXISTS (SELECT 1 FROM animal_identifiers i WHERE i.animal_id = a.id AND i.identifier_type IN ('ring', 'cites'))
            WHEN 'fish' THEN NULLIF(BTRIM(a.domain_profile->>'aquariumId'), '') IS NOT NULL
              OR NULLIF(BTRIM(a.domain_profile->>'waterType'), '') IS NOT NULL
              OR NULLIF(BTRIM(a.domain_profile->>'temperament'), '') IS NOT NULL
              OR NULLIF(BTRIM(a.domain_profile->>'commonName'), '') IS NOT NULL
              OR NULLIF(BTRIM(a.domain_profile->>'maxSizeCm'), '') IS NOT NULL
              OR a.domain_profile->>'shoaling' IN ('true', 'false')
              OR NULLIF(BTRIM(a.domain_profile->>'diet'), '') IS NOT NULL
            WHEN 'dogs_cats' THEN NULLIF(BTRIM(a.domain_profile->>'breed'), '') IS NOT NULL
              OR NULLIF(BTRIM(a.domain_profile->>'vaccinationStatus'), '') IS NOT NULL
              OR NULLIF(BTRIM(a.domain_profile->>'coatColor'), '') IS NOT NULL
              OR NULLIF(BTRIM(a.domain_profile->>'allergies'), '') IS NOT NULL
              OR NULLIF(BTRIM(a.domain_profile->>'chronicConditions'), '') IS NOT NULL
              OR NULLIF(BTRIM(a.domain_profile->>'indoorOutdoor'), '') IS NOT NULL
              OR a.domain_profile->>'sterilized' IN ('true', 'false')
            ELSE FALSE
          END
      `);
      const completeIds = completeRows.map((row) => row.id);
      where.id = completeness === "complete" ? { in: completeIds } : { notIn: completeIds };
    }

    const [total, animals] = await Promise.all([
      prisma.animal.count({ where: where as never }),
      prisma.animal.findMany({
        where: where as never,
        orderBy: sort === "name" ? [{ name: "asc" }, { id: "asc" }] : sort === "createdAt" ? { createdAt: "desc" } : { updatedAt: "desc" },
        skip: (pageInput.page - 1) * pageInput.pageSize,
        take: pageInput.pageSize,
        include: {
          mother: { select: { id: true, name: true, morph: true, sex: true } },
          father: { select: { id: true, name: true, morph: true, sex: true } },
          identifiers: { select: { id: true, identifierType: true, value: true, note: true } },
          populationOrigin: { include: { population: { include: { aquarium: { select: { id: true, name: true } } } } } },
        speciesTemplate: { select: { id: true, name: true, species: true } },
        tags: { include: { tag: { select: { id: true, name: true, color: true } } } },
        customFieldValues: { include: { field: { select: { id: true, key: true, label: true, fieldType: true, unit: true } } } },
        _count: { select: { weightMeasurements: true, feedingEntries: true, documents: { where: { deletedAt: null } }, geneticTraits: true } },
        },
      }),
    ]);
    res.status(200).json({
      animals: animals.map(animalResponse),
      pagination: {
        page: pageInput.page,
        pageSize: pageInput.pageSize,
        total,
        totalPages: Math.ceil(total / pageInput.pageSize),
      },
    });
  });

  router.post("/", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parseBody(createAnimalSchema, req.body);
    await assertAnimalCategoryEnabled(auth.userId, input.category);
    let parentSpecies = input.species;
    if (input.category === "dogs_cats") {
      parentSpecies = (input.domainProfile as Record<string, unknown>).animalType === "cat" ? "Felis catus" : "Canis lupus familiaris";
    } else if (input.speciesId) {
      const selectedSpecies = await prisma.speciesCatalog.findFirst({ where: { id: input.speciesId, category: input.category }, select: { scientificName: true } });
      if (!selectedSpecies) throw new AppError(400, "SPECIES_NOT_FOUND", "Selected species does not belong to this animal category");
      parentSpecies = selectedSpecies.scientificName;
    }
    await validateAnimalParents(auth.userId, input.motherAnimalId, input.fatherAnimalId, input.category, parentSpecies);
    try {
      const animal = await prisma.$transaction(async (tx) => {
        await assertAnimalCapacity(tx, auth.userId, 1);
        const resolved = await resolveAnimalSpeciesAndLocation(tx, auth.userId, input);
        const created = await tx.animal.create({
          data: { ...toAnimalData(input), ...resolved, userId: auth.userId },
          include: { mother: { select: { id: true, name: true, morph: true, sex: true } }, father: { select: { id: true, name: true, morph: true, sex: true } }, identifiers: { select: { id: true, identifierType: true, value: true, note: true } } },
        });
        if (input.acquisitionValueCents != null) {
          await tx.financeEntry.create({
            data: {
              userId: auth.userId,
              animalId: created.id,
              entryType: "expense",
              occurredOn: new Date(`${input.acquiredDate ?? new Date().toISOString().slice(0, 10)}T00:00:00.000Z`),
              amountCents: BigInt(input.acquisitionValueCents),
              currency: "EUR",
              category: "Acquisto animale",
              description: `Acquisto animale: ${created.name}`,
            },
          });
        }
        await replaceAnimalIdentifiers(tx, auth.userId, created.id, input.identifier, input.identifiers);
        if (created.category === "birds") await persistBirdProfile(tx, auth.userId, created.id, input.birdProfile, input.identifiers);
        await syncAnimalDomainLinks(tx, auth.userId, created.id, created.category, input.domainProfile);
        if (input.category === "reptiles" && input.initialGeneticTraits.length) {
          await persistInitialGeneticTraits(tx, auth.userId, created.id, created.species, input.initialGeneticTraits);
        }
        await persistAnimalProductivityData(tx, auth.userId, created.id, created.category, {
          templateId: input.templateId,
          customFieldValues: input.customFieldValues,
          tagIds: input.tagIds,
          initialReminders: input.initialReminders,
          feedingIntervalDays: input.feedingIntervalDays,
        });
        if (input.initialWeight) {
          await tx.weightMeasurement.create({ data: { animalId: created.id, weightG: input.initialWeight.weightG, measuredAt: new Date(input.initialWeight.measuredAt), notes: input.initialWeight.notes ?? null } });
        }
        if (input.initialMeasurements.length) {
          await tx.animalMeasurement.createMany({
            data: input.initialMeasurements.map((measurement) => ({
              animalId: created.id, measurementType: measurement.type, value: measurement.value,
              unit: measurement.unit, measuredAt: new Date(measurement.measuredAt), notes: measurement.notes ?? null,
            })),
          });
        }
        if (input.locationId) {
          await tx.animalLocationMove.create({ data: { userId: auth.userId, animalId: created.id, fromLocationId: null, toLocationId: input.locationId, reason: "Initial placement" } });
        }
        const createdWithIdentifiers = await tx.animal.findUniqueOrThrow({
          where: { id: created.id },
          include: { mother: { select: { id: true, name: true, morph: true, sex: true } }, father: { select: { id: true, name: true, morph: true, sex: true } }, identifiers: { select: { id: true, identifierType: true, value: true, note: true } } },
        });
        await tx.auditEvent.create({
          data: {
            userId: auth.userId,
            action: "animal.created",
            entityType: "animal",
            entityId: created.id,
            requestId: requestId(res),
          },
        });
        return createdWithIdentifiers;
      });
      res.status(201).json({ animal: animalResponse(animal) });
    } catch (error) {
      mapUniqueViolation(error);
    }
  });

  router.post("/bulk", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parseBody(bulkAnimalsSchema, req.body);
    await Promise.all([...new Set(input.animals.map((animal) => animal.category))].map((category) => assertAnimalCategoryEnabled(auth.userId, category)));
    // Resolve catalog IDs and companion species before checking parent links.
    for (const animal of input.animals) {
      let parentSpecies = animal.species;
      if (animal.category === "dogs_cats") {
        parentSpecies = (animal.domainProfile as Record<string, unknown>).animalType === "cat" ? "Felis catus" : "Canis lupus familiaris";
      } else if (animal.speciesId) {
        const selectedSpecies = await prisma.speciesCatalog.findFirst({
          where: { id: animal.speciesId, category: animal.category },
          select: { scientificName: true },
        });
        if (!selectedSpecies) throw new AppError(400, "SPECIES_NOT_FOUND", "Selected species does not belong to this animal category");
        parentSpecies = selectedSpecies.scientificName;
      }
      await validateAnimalParents(auth.userId, animal.motherAnimalId, animal.fatherAnimalId, animal.category, parentSpecies);
    }
    const submittedIdentifiers = input.animals.flatMap((animal) => [
      ...(animal.identifier?.trim() ? [{ type: "internal_code", value: animal.identifier.trim() }] : []),
      ...animal.identifiers.map((item) => ({ type: item.type, value: item.value.trim() })),
    ]).filter((item) => item.type !== "cites");
    const identifierKeys = submittedIdentifiers.map((item) => item.type + ":" + item.value.toLocaleLowerCase("it-IT"));
    if (new Set(identifierKeys).size !== identifierKeys.length) {
      throw new AppError(400, "DUPLICATE_IDENTIFIERS_IN_REQUEST", "The request contains repeated identifiers");
    }
    const hasAdvancedAnimalData = input.animals.some((animal) => {
      const domainProfile = animal.domainProfile as Record<string, unknown>;
      return animal.category === "dogs_cats" || Boolean(
        animal.speciesId || animal.locationId || animal.identifiers.length || animal.initialWeight
        || animal.initialMeasurements.length || animal.birdProfile || animal.initialGeneticTraits.length
        || animal.acquisitionValueCents != null || domainProfile.aviaryId || domainProfile.aquariumId
        || animal.templateId || animal.customFieldValues.length || animal.tagIds.length || animal.initialReminders.length
        || (animal.category === "reptiles" && animal.feedingIntervalDays != null),
      );
    });
    try {
      const created = await prisma.$transaction(async (tx) => {
        await assertAnimalCapacity(tx, auth.userId, input.animals.length);
        let animals: Prisma.AnimalGetPayload<{}>[];
        if (!hasAdvancedAnimalData) {
          // Keep the efficient single INSERT path for legacy/import batches.
          animals = await tx.animal.createManyAndReturn({
            data: input.animals.map((animalInput) => ({ ...toAnimalData(animalInput), userId: auth.userId })),
          });
        } else {
          // Advanced creation data needs transactional per-animal records and location validation.
          animals = [];
          for (const animalInput of input.animals) {
            const resolved = await resolveAnimalSpeciesAndLocation(tx, auth.userId, animalInput);
            const createdAnimal = await tx.animal.create({
              data: { ...toAnimalData(animalInput), ...resolved, userId: auth.userId },
            });
            if (animalInput.acquisitionValueCents != null) {
              await tx.financeEntry.create({
                data: {
                  userId: auth.userId,
                  animalId: createdAnimal.id,
                  entryType: "expense",
                  occurredOn: new Date(`${animalInput.acquiredDate ?? new Date().toISOString().slice(0, 10)}T00:00:00.000Z`),
                  amountCents: BigInt(animalInput.acquisitionValueCents),
                  currency: "EUR",
                  category: "Acquisto animale",
                  description: `Acquisto animale: ${createdAnimal.name}`,
                },
              });
            }
            await replaceAnimalIdentifiers(tx, auth.userId, createdAnimal.id, animalInput.identifier, animalInput.identifiers);
            if (createdAnimal.category === "birds") await persistBirdProfile(tx, auth.userId, createdAnimal.id, animalInput.birdProfile, animalInput.identifiers);
            await syncAnimalDomainLinks(tx, auth.userId, createdAnimal.id, createdAnimal.category, animalInput.domainProfile);
            if (animalInput.category === "reptiles" && animalInput.initialGeneticTraits.length) {
              await persistInitialGeneticTraits(tx, auth.userId, createdAnimal.id, createdAnimal.species, animalInput.initialGeneticTraits);
            }
            await persistAnimalProductivityData(tx, auth.userId, createdAnimal.id, createdAnimal.category, {
              templateId: animalInput.templateId,
              customFieldValues: animalInput.customFieldValues,
              tagIds: animalInput.tagIds,
              initialReminders: animalInput.initialReminders,
              feedingIntervalDays: animalInput.feedingIntervalDays,
            });
            if (animalInput.initialWeight) {
              await tx.weightMeasurement.create({
                data: {
                  animalId: createdAnimal.id,
                  weightG: animalInput.initialWeight.weightG,
                  measuredAt: new Date(animalInput.initialWeight.measuredAt),
                  notes: animalInput.initialWeight.notes ?? null,
                },
              });
            }
            if (animalInput.initialMeasurements.length) {
              await tx.animalMeasurement.createMany({
                data: animalInput.initialMeasurements.map((measurement) => ({
                  animalId: createdAnimal.id,
                  measurementType: measurement.type,
                  value: measurement.value,
                  unit: measurement.unit,
                  measuredAt: new Date(measurement.measuredAt),
                  notes: measurement.notes ?? null,
                })),
              });
            }
            if (animalInput.locationId) {
              await tx.animalLocationMove.create({
                data: {
                  userId: auth.userId,
                  animalId: createdAnimal.id,
                  fromLocationId: null,
                  toLocationId: animalInput.locationId,
                  reason: "Initial placement",
                },
              });
            }
            const createdWithIdentifiers = await tx.animal.findUniqueOrThrow({
              where: { id: createdAnimal.id },
              include: {
                mother: { select: { id: true, name: true, morph: true, sex: true } },
                father: { select: { id: true, name: true, morph: true, sex: true } },
                identifiers: { select: { id: true, identifierType: true, value: true, note: true } },
              },
            });
            animals.push(createdWithIdentifiers);
          }
        }
        await tx.auditEvent.create({
          data: {
            userId: auth.userId,
            action: "animal.bulk_created",
            entityType: "animal",
            requestId: requestId(res),
            metadata: { count: animals.length },
          },
        });
        return animals;
      });
      res.status(201).json({ animals: created.map(animalResponse), createdCount: created.length });
    } catch (error) {
      mapUniqueViolation(error);
    }
  });

  router.get("/:id/dossier", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const animalId = parseUuid(req.params.id!);
    const animal = await prisma.animal.findFirst({
      where: { id: animalId, userId: auth.userId },
      include: {
        mother: { select: { id: true, name: true, species: true, sex: true, morph: true, birthDate: true, motherAnimalId: true, fatherAnimalId: true, originType: true, originPlace: true, previousBreeder: true, geneticsNotes: true } },
        father: { select: { id: true, name: true, species: true, sex: true, morph: true, birthDate: true, motherAnimalId: true, fatherAnimalId: true, originType: true, originPlace: true, previousBreeder: true, geneticsNotes: true } },
        identifiers: { select: { identifierType: true, value: true } },
      },
    });
    if (!animal) throw new AppError(404, "ANIMAL_NOT_FOUND", "Animal not found");
    await assertAnimalCategoryEnabled(auth.userId, animal.category);

    const knownAncestorIds = new Set<string>([animal.id]);
    let frontier = [...new Set([animal.motherAnimalId, animal.fatherAnimalId].filter((value): value is string => Boolean(value)))];
    const ancestors: Array<Record<string, unknown>> = [];
    for (let generation = 1; generation <= 6 && frontier.length > 0; generation++) {
      const level = await prisma.animal.findMany({
        where: { userId: auth.userId, id: { in: frontier } },
        select: {
          id: true, name: true, species: true, sex: true, morph: true, birthDate: true,
          motherAnimalId: true, fatherAnimalId: true, originType: true, originPlace: true,
          previousBreeder: true, geneticsNotes: true,
        },
      });
      for (const parent of level) {
        if (!knownAncestorIds.has(parent.id)) {
          ancestors.push({ ...parent, generation });
          knownAncestorIds.add(parent.id);
        }
      }
      frontier = [...new Set(level.flatMap((item) => [item.motherAnimalId, item.fatherAnimalId].filter((value): value is string => Boolean(value))))]
        .filter((value) => !knownAncestorIds.has(value));
    }

    const [feedings, weights, sheds, documents, healthRecords, geneticTraits, publicShare] = await Promise.all([
      prisma.feedingEntry.findMany({
        where: { animalId, session: { is: { userId: auth.userId } } },
        orderBy: [{ session: { performedAt: "desc" } }, { createdAt: "desc" }], take: 100,
        include: { session: { select: { performedAt: true } }, inventoryItem: { select: { name: true } } },
      }),
      prisma.weightMeasurement.findMany({ where: { animalId }, orderBy: { measuredAt: "desc" }, take: 100 }),
      prisma.shedRecord.findMany({ where: { animalId }, orderBy: { occurredAt: "desc" }, take: 100 }),
      prisma.document.findMany({
        where: { userId: auth.userId, animalId, deletedAt: null }, orderBy: { createdAt: "desc" }, take: 100,
        select: { id: true, originalFilename: true, mimeType: true, category: true, note: true, expiresAt: true, createdAt: true },
      }),
      prisma.healthRecord.findMany({ where: { animalId }, orderBy: { occurredAt: "desc" }, take: 100 }),
      prisma.animalGeneticTrait.findMany({ where: { animalId }, orderBy: { createdAt: "asc" }, take: 100 }),
      prisma.publicShare.findFirst({ where: { userId: auth.userId, animalId }, select: { visibleFields: true, slug: true, isEnabled: true, revokedAt: true } }),
    ]);
    const publicUrl = publicShare?.isEnabled && publicShare.revokedAt === null
      ? env.APP_ORIGIN + "/public/animals/" + publicShare.slug
      : null;
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({
      animal: animalResponse(animal), ancestors, feedings, weights, sheds, documents, healthRecords, geneticTraits,
      publicShare: publicUrl ? { url: publicUrl, visibleFields: publicShare?.visibleFields ?? [] } : null,
      recordLimits: { feedings: 100, weights: 100, sheds: 100, documents: 100, healthRecords: 100, geneticTraits: 100, ancestors: 6 },
    });
  });

  router.get("/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = parseUuid(req.params.id!);
    const animal = await prisma.animal.findFirst({
      where: { id, userId: auth.userId },
      include: {
        mother: { select: { id: true, name: true, morph: true, sex: true } },
        father: { select: { id: true, name: true, morph: true, sex: true } },
        identifiers: { select: { id: true, identifierType: true, value: true, note: true } },
        populationOrigin: { include: { population: { include: { aquarium: { select: { id: true, name: true } } } } } },
        speciesTemplate: { select: { id: true, name: true, species: true } },
        tags: { include: { tag: { select: { id: true, name: true, color: true } } } },
        customFieldValues: { include: { field: { select: { id: true, key: true, label: true, fieldType: true, unit: true } } } },
        _count: { select: { weightMeasurements: true, feedingEntries: true, documents: { where: { deletedAt: null } }, geneticTraits: true } },
      },
    });
    if (!animal) throw new AppError(404, "ANIMAL_NOT_FOUND", "Animal not found");
    await assertAnimalCategoryEnabled(auth.userId, animal.category);
    res.status(200).json({ animal: animalResponse(animal) });
  });

  router.patch("/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = parseUuid(req.params.id!);
    const input = parseBody(patchAnimalSchema, req.body);
    const existing = await prisma.animal.findFirst({ where: { id, userId: auth.userId } });
    if (!existing) throw new AppError(404, "ANIMAL_NOT_FOUND", "Animal not found");
    if (input.category && input.category !== existing.category) {
      throw new AppError(
        409,
        "ANIMAL_CATEGORY_IMMUTABLE",
        "An animal category cannot be changed after creation. Create a new animal in the target category and archive the original to preserve its history and module associations.",
        { currentCategory: existing.category, requestedCategory: input.category },
      );
    }
    const allowedIdentifierTypes: Record<string, string[]> = {
      reptiles: ["internal_code", "microchip", "cites"],
      birds: ["internal_code", "microchip", "ring", "cites"],
      fish: ["internal_code", "individual"],
      dogs_cats: ["internal_code", "microchip"],
    };
    if (input.identifiers?.some((identifier) => !allowedIdentifierTypes[existing.category]?.includes(identifier.type))) {
      throw new AppError(400, "INVALID_IDENTIFIER_FOR_CATEGORY", "Identifier type is not valid for this animal category");
    }
    let resultingSpecies = input.species ?? existing.species;
    if (existing.category === "dogs_cats") {
      const incomingProfile = input.domainProfile && typeof input.domainProfile === "object"
        ? input.domainProfile as Record<string, unknown>
        : null;
      const existingProfile = existing.domainProfile && typeof existing.domainProfile === "object"
        ? existing.domainProfile as Record<string, unknown>
        : null;
      const animalType = incomingProfile?.animalType ?? existingProfile?.animalType;
      resultingSpecies = animalType === "cat" ? "Felis catus" : "Canis lupus familiaris";
    } else if (input.speciesId) {
      if (input.speciesId === null) {
        resultingSpecies = input.species ?? existing.species;
      } else {
        const selectedSpecies = await prisma.speciesCatalog.findFirst({ where: { id: input.speciesId, category: existing.category }, select: { scientificName: true } });
        if (!selectedSpecies) throw new AppError(400, "SPECIES_NOT_FOUND", "Selected species does not belong to this animal category");
        resultingSpecies = selectedSpecies.scientificName;
      }
    }
    await validateAnimalParents(
      auth.userId,
      input.motherAnimalId !== undefined ? input.motherAnimalId : existing.motherAnimalId,
      input.fatherAnimalId !== undefined ? input.fatherAnimalId : existing.fatherAnimalId,
      existing.category,
      resultingSpecies,
      id,
    );
    await assertAnimalCategoryEnabled(auth.userId, existing.category);
    let mergedDomainProfile: Record<string, unknown> | undefined;
    if ("domainProfile" in input) {
      const profile = mergeAnimalDomainProfile(
        existing.category as "reptiles" | "fish" | "birds" | "dogs_cats",
        existing.domainProfile,
        input.domainProfile ?? {},
      );
      if (!profile.success) {
        throw new AppError(400, "VALIDATION_ERROR", "Invalid category-specific animal profile", { issues: profile.error.issues });
      }
      mergedDomainProfile = profile.data;
    }
    if (existing.status === "archived" && "status" in input) {
      throw new AppError(409, "ANIMAL_ARCHIVED", "Use the restore action before changing an archived animal status");
    }

    const data: Record<string, unknown> = {
      ...input,
      ...(mergedDomainProfile !== undefined ? { domainProfile: mergedDomainProfile } : {}),
    };
    // Category is immutable; repeating the current category is a harmless no-op.
    delete data.category;
    if ("birthDate" in input) data.birthDate = input.birthDate ? new Date(`${input.birthDate}T00:00:00.000Z`) : null;
    if ("acquiredDate" in input) data.acquiredDate = input.acquiredDate ? new Date(`${input.acquiredDate}T00:00:00.000Z`) : null;
    if ("collectionEntryDate" in input) data.collectionEntryDate = input.collectionEntryDate ? new Date(`${input.collectionEntryDate}T00:00:00.000Z`) : null;
    if (existing.category === "dogs_cats") data.species = resultingSpecies;
    if ("speciesId" in input && input.speciesId) data.species = resultingSpecies;
    if ("speciesId" in input && input.speciesId === null) data.speciesId = null;
    if ("identifiers" in input) delete data.identifiers;
    if ("birdProfile" in input) delete data.birdProfile;
    if ("locationId" in input) {
      // The selected location is checked again inside the transaction below.
      data.locationId = input.locationId ?? null;
      data.locationLabel = input.locationLabel ?? null;
    } else if ("locationLabel" in input) {
      data.locationId = null;
      data.locationLabel = input.locationLabel ?? null;
    }
    try {
      const animal = await prisma.$transaction(async (tx) => {
        if (input.locationId) {
          const selectedLocation = await tx.animalLocation.findFirst({ where: { id: input.locationId, userId: auth.userId }, include: { parent: { include: { parent: { include: { parent: true } } } } } });
          if (!selectedLocation) throw new AppError(400, "LOCATION_NOT_FOUND", "Selected location does not belong to this account");
          if (input.locationId !== existing.locationId) {
            const chainNodes = [selectedLocation, selectedLocation.parent, selectedLocation.parent?.parent, selectedLocation.parent?.parent?.parent].filter(Boolean) as Array<{ id: string; kind: string; name: string; isActive: boolean }>;
            if (chainNodes.some((node) => !node.isActive)) throw new AppError(400, "LOCATION_INACTIVE", "Selected location or one of its parent locations is inactive");
            const chain = chainNodes.reverse().map((node) => node.kind).join("/");
            const allowed = {
              reptiles: ["room", "room/rack", "room/rack/shelf", "room/rack/shelf/container"],
              birds: ["structure", "structure/aviary", "structure/aviary/cage"],
              fish: ["room", "room/aquarium", "room/aquarium/tank"],
              dogs_cats: ["home", "home/room", "home/area"],
            }[existing.category] ?? [];
            if (!allowed.includes(chain)) throw new AppError(400, "INVALID_LOCATION_HIERARCHY", "Selected location hierarchy is not valid for this animal category");
            data.locationLabel = chainNodes.map((node) => node.name).join(" / ");
          } else {
            // Keep an existing (possibly deactivated) location while editing unrelated profile fields.
            data.locationLabel = existing.locationLabel;
          }
        }
        const updated = await tx.animal.update({ where: { id }, data: data as never, include: { mother: { select: { id: true, name: true, morph: true, sex: true } }, father: { select: { id: true, name: true, morph: true, sex: true } }, identifiers: { select: { id: true, identifierType: true, value: true, note: true } } } });
        if (input.birdProfile !== undefined && existing.category !== "birds") {
          throw new AppError(400, "INVALID_BIRD_PROFILE", "Bird profile data can only be saved for birds");
        }
        if (mergedDomainProfile !== undefined) {
          const syncBirdAviary = existing.category !== "birds" || (
            input.domainProfile !== undefined && Object.prototype.hasOwnProperty.call(input.domainProfile, "aviaryId")
          );
          await syncAnimalDomainLinks(tx, auth.userId, id, existing.category, mergedDomainProfile, syncBirdAviary);
        }
        const nextLocationId = "locationId" in input ? (input.locationId ?? null) : null;
        if (("locationId" in input || "locationLabel" in input) && nextLocationId !== existing.locationId) {
          await tx.animalLocationMove.create({
            data: {
              userId: auth.userId, animalId: id, fromLocationId: existing.locationId,
              toLocationId: nextLocationId, reason: "Updated from animal profile",
            },
          });
        }
        if ("identifier" in input || "identifiers" in input) {
          const current = await tx.animalIdentifier.findMany({ where: { animalId: id, userId: auth.userId, identifierType: { not: "internal_code" } }, select: { identifierType: true, value: true, note: true } });
          const identifierInput: IdentifierInput[] = input.identifiers ?? current.map((item) => ({ type: item.identifierType as IdentifierInput["type"], value: item.value, note: item.note }));
          await replaceAnimalIdentifiers(tx, auth.userId, id, input.identifier !== undefined ? input.identifier : existing.identifier, identifierInput);
          if (existing.category === "birds") await persistBirdProfile(tx, auth.userId, id, input.birdProfile, identifierInput);
        } else if (existing.category === "birds" && input.birdProfile !== undefined) {
          await persistBirdProfile(tx, auth.userId, id, input.birdProfile);
        }
        
        await tx.auditEvent.create({
          data: {
            userId: auth.userId,
            action: "animal.updated",
            entityType: "animal",
            entityId: id,
            requestId: requestId(res),
            metadata: { fields: Object.keys(input) },
          },
        });
        return await tx.animal.findUniqueOrThrow({
          where: { id },
          include: { mother: { select: { id: true, name: true, morph: true, sex: true } }, father: { select: { id: true, name: true, morph: true, sex: true } }, identifiers: { select: { id: true, identifierType: true, value: true, note: true } } },
        });
      });
      res.status(200).json({ animal: animalResponse(animal) });
    } catch (error) {
      mapUniqueViolation(error);
    }
  });

  router.post("/:id/archive", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = parseUuid(req.params.id!);
    const animal = await prisma.animal.findFirst({ where: { id, userId: auth.userId } });
    if (!animal) throw new AppError(404, "ANIMAL_NOT_FOUND", "Animal not found");
    if (animal.status === "archived") {
      res.status(200).json({ animal: animalResponse(animal) });
      return;
    }
    const archived = await prisma.$transaction(async (tx) => {
      const result = await tx.animal.update({
        where: { id },
        data: { status: "archived", archivedAt: new Date() },
      });
      await tx.auditEvent.create({
        data: { userId: auth.userId, action: "animal.archived", entityType: "animal", entityId: id, requestId: requestId(res) },
      });
      return result;
    });
    res.status(200).json({ animal: animalResponse(archived) });
  });

  router.post("/:id/restore", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = parseUuid(req.params.id!);
    const animal = await prisma.animal.findFirst({ where: { id, userId: auth.userId } });
    if (!animal) throw new AppError(404, "ANIMAL_NOT_FOUND", "Animal not found");
    if (animal.status !== "archived") throw new AppError(409, "ANIMAL_NOT_ARCHIVED", "Only archived animals can be restored");
    const restored = await prisma.animal.update({ where: { id }, data: { status: "active", archivedAt: null } });
    res.status(200).json({ animal: animalResponse(restored) });
  });

  router.delete("/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = parseUuid(req.params.id!);

    await prisma.$transaction(async (tx) => {
      await lockPrivateStorageQuota(tx, auth.userId);
      const animal = await tx.animal.findFirst({
        where: { id, userId: auth.userId },
        select: {
          id: true,
          photoKey: true,
          publicShare: { select: { id: true } },
          hatchedEgg: { select: { id: true } },
          companionLitterPuppy: { select: { id: true } },
          _count: {
            select: {
              feedingEntries: true,
              weightMeasurements: true,
              shedRecords: true,
              notesHistory: true,
              reminderRules: true,
              parentCyclesA: true,
              parentCyclesB: true,
              reproductiveEvents: true,
              documents: true,
              financeEntries: true,
              geneticTraits: true,
              traitsAsSource: true,
              companionReproductionsAsFemale: true,
              companionReproductionsAsMale: true,
              transfers: true,
              healthRecords: true,
              breedingPairsAsFemale: true,
              breedingPairsAsMale: true,
              childrenAsMother: true,
              childrenAsFather: true,
            },
          },
        },
      });
      if (!animal) throw new AppError(404, "ANIMAL_NOT_FOUND", "Animal not found");

      // Tasks owned by a health/care record or document follow that record's
      // lifecycle; only standalone animal tasks independently prevent deletion.
      const standaloneTaskCount = await tx.task.count({
        where: {
          userId: auth.userId,
          animalId: id,
          companionCareRecordId: null,
          healthRecordId: null,
          documentId: null,
        },
      });

      const blockers = [
        { key: "feedingEntries", count: animal._count.feedingEntries },
        { key: "weightMeasurements", count: animal._count.weightMeasurements },
        { key: "shedRecords", count: animal._count.shedRecords },
        { key: "notesHistory", count: animal._count.notesHistory },
        { key: "reminderRules", count: animal._count.reminderRules },
        { key: "tasks", count: standaloneTaskCount },
        { key: "parentCyclesA", count: animal._count.parentCyclesA },
        { key: "parentCyclesB", count: animal._count.parentCyclesB },
        { key: "reproductiveEvents", count: animal._count.reproductiveEvents },
        { key: "documents", count: animal._count.documents },
        { key: "financeEntries", count: animal._count.financeEntries },
        { key: "geneticTraits", count: animal._count.geneticTraits },
        { key: "traitsAsSource", count: animal._count.traitsAsSource },
        { key: "companionReproductionsAsFemale", count: animal._count.companionReproductionsAsFemale },
        { key: "companionReproductionsAsMale", count: animal._count.companionReproductionsAsMale },
        { key: "transfers", count: animal._count.transfers },
        { key: "healthRecords", count: animal._count.healthRecords },
        { key: "breedingPairsAsFemale", count: animal._count.breedingPairsAsFemale },
        { key: "breedingPairsAsMale", count: animal._count.breedingPairsAsMale },
        { key: "childrenAsMother", count: animal._count.childrenAsMother },
        { key: "childrenAsFather", count: animal._count.childrenAsFather },
        { key: "hatchedEgg", count: animal.hatchedEgg ? 1 : 0 },
        { key: "companionLitterPuppy", count: animal.companionLitterPuppy ? 1 : 0 },
      ].filter((item) => item.count > 0);

      if (blockers.length > 0) {
        throw new AppError(
          409,
          "ANIMAL_HAS_HISTORY",
          "Remove or unlink the listed records before permanently deleting this animal.",
          { blockers },
        );
      }

      // A public profile is owned by this animal and has no independent history.
      // Remove it explicitly because its FK intentionally uses RESTRICT.
      await tx.publicShare.deleteMany({ where: { animalId: id, userId: auth.userId } });
      if (animal.photoKey) await enqueuePrivateObjectDeletions(tx, [animal.photoKey]);
      await tx.animal.delete({ where: { id } });
    }, { maxWait: 10_000, timeout: 30_000 });

    res.status(204).send();
  });

  return router;
}
