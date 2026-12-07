import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { dispatchImportJob } from "../src/modules/domain/data-jobs-worker.js";
import { prisma } from "../src/db/prisma.js";

const enabled = process.env.RUN_DB_INTEGRATION === "true";
const origin = "http://localhost:5173";
const password = "Correct-Horse-Battery-42!";

describe.skipIf(!enabled)("Aquarium and aviary PostgreSQL integration", () => {
  const userIds: string[] = [];
  let app: Express;
  beforeAll(() => { app = createApp({ checkDatabase: async () => undefined }); });
  afterAll(async () => {
    await prisma.companionCareRecord.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.companionReproduction.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.healthRecord.deleteMany({ where: { animal: { is: { userId: { in: userIds } } } } });
    await prisma.birdBreedingPair.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.reproductionCycle.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.aquariumFryIndividual.deleteMany({ where: { batch: { is: { aquarium: { is: { userId: { in: userIds } } } } } } });
    await prisma.aquariumPopulationIndividual.deleteMany({ where: { population: { is: { aquarium: { is: { userId: { in: userIds } } } } } } });
    await prisma.aquarium.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.aviary.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.animal.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.accountConfiguration.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });
  async function account(categories: string[]) {
    const email = `ecosystems-${randomUUID()}@example.com`;
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 }),
        displayName: "Ecosystem integration",
        emailVerifiedAt: new Date(),
        accountConfiguration: { create: { animalCategories: categories } },
      },
    });
    userIds.push(user.id);
    const agent = request.agent(app);
    const csrf = (await agent.get("/api/v1/auth/csrf")).body.csrfToken as string;
    await agent.post("/api/v1/auth/login").set("Origin", origin).set("X-CSRF-Token", csrf).send({ email, password }).expect(200);
    return { userId: user.id, agent, csrf };
  }

  it("enforces account categories on module API routes", async () => {
    const birdsOnly = await account(["birds"]);
    await birdsOnly.agent.get("/api/v1/aquariums").expect(403).expect((res) => expect(res.body.error?.code ?? res.body.code).toBe("ANIMAL_CATEGORY_NOT_ENABLED"));
    await birdsOnly.agent.get("/api/v1/aviaries").expect(200);
  });
  it("records aquarium water parameters and prevents cross-account access", async () => {
    const owner = await account(["fish"]);
    const other = await account(["fish"]);
    const aquarium = await owner.agent.post("/api/v1/aquariums").set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ name: "Tropical", waterType: "freshwater", volumeLiters: 120, setupDate: "2026-01-01" }).expect(201);
    const id = aquarium.body.aquarium.id as string;
    await owner.agent.post(`/api/v1/aquariums/${id}/readings`).set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ measuredAt: new Date().toISOString(), temperatureC: 25.5, ph: 6.8, ghDkh: null, khDkh: null, ammoniaMgL: 0, nitriteMgL: 0, nitrateMgL: null }).expect(201);
    await owner.agent.get(`/api/v1/aquariums/${id}/readings`).expect(200).expect((res) => {
      expect(res.body.readings).toHaveLength(1);
      expect(Number(res.body.readings[0].ph)).toBeCloseTo(6.8);
      expect(res.body.readings[0].ghDkh).toBeNull();
      expect(res.body.readings[0].khDkh).toBeNull();
      expect(res.body.readings[0].nitrateMgL).toBeNull();
    });
    await owner.agent.put(`/api/v1/aquariums/${id}/ranges`).set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ ranges: [{ parameter: "ph", minValue: 6.5, maxValue: 7.2 }, { parameter: "temperatureC", minValue: 24, maxValue: 28 }] }).expect(200)
      .expect((res) => expect(res.body.ranges).toHaveLength(2));
    await owner.agent.get(`/api/v1/aquariums/${id}/ranges`).expect(200).expect((res) => expect(res.body.ranges).toHaveLength(2));
    await owner.agent.put(`/api/v1/aquariums/${id}/ranges`).set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ ranges: [{ parameter: "ph", minValue: 8, maxValue: 6 }] }).expect(400);
    await owner.agent.get(`/api/v1/aquariums/${id}/export.csv`).expect(200).expect("Content-Type", new RegExp("text/csv")).expect((res) => expect(res.text).toContain("temperatureC"));
    await other.agent.get(`/api/v1/aquariums/${id}/readings`).expect(404);
    await owner.agent.patch(`/api/v1/aquariums/${id}`).set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ name: "Tropical updated", location: "Living room" }).expect(200);
    await owner.agent.patch(`/api/v1/aquariums/${id}/readings/${(await owner.agent.get(`/api/v1/aquariums/${id}/readings`)).body.readings[0].id}`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({ ph: 7.1, ghDkh: null, khDkh: null }).expect(200)
      .expect((res) => { expect(res.body.reading.ghDkh).toBeNull(); expect(res.body.reading.khDkh).toBeNull(); });
    await owner.agent.delete(`/api/v1/aquariums/${id}`).set("Origin", origin).set("X-CSRF-Token", owner.csrf).expect(204);
    await owner.agent.get("/api/v1/aquariums").expect(200).expect((res) => expect(res.body.aquariums).toHaveLength(0));
    await owner.agent.get("/api/v1/aquariums?archived=true").expect(200).expect((res) => expect(res.body.aquariums).toHaveLength(1));
    await owner.agent.post(`/api/v1/aquariums/${id}/restore`).set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(200);
    await owner.agent.get(`/api/v1/aquariums/${id}/readings`).expect(200).expect((res) => expect(res.body.readings).toHaveLength(1));
  });

  it("records dog and cat health events with account isolation", async () => {
    const owner = await account(["dogs_cats"]);
    const other = await account(["dogs_cats"]);
    const animal = await prisma.animal.create({ data: {
      userId: owner.userId, name: "Milo", species: "Gatto europeo", category: "dogs_cats",
      domainProfile: { microchip: "380260000000001", sterilized: true },
    } });
    const created = await owner.agent.post("/api/v1/companion-care").set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ animalId: animal.id, kind: "vaccination", title: "Richiamo annuale", occurredAt: new Date().toISOString(), nextDueAt: new Date(Date.now() + 365 * 86400000).toISOString(), provider: "Ambulatorio test" }).expect(201);
    const recordId = created.body.record.id as string;
    const linkedTask = await prisma.task.findFirstOrThrow({ where: { companionCareRecordId: recordId, userId: owner.userId } });
    expect(linkedTask.category).toBe("health");
    await owner.agent.get(`/api/v1/companion-care?animalId=${animal.id}`).expect(200).expect((res) => expect(res.body.records).toHaveLength(1));
    await owner.agent.post(`/api/v1/tasks/${linkedTask.id}/complete`).set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(200);
    await owner.agent.get(`/api/v1/companion-care?animalId=${animal.id}&status=completed`).expect(200).expect((res) => {
      expect(res.body.records).toHaveLength(1);
      expect(res.body.records[0].dueStatus).toBe("completed");
    });
    await other.agent.get(`/api/v1/companion-care?animalId=${animal.id}`).expect(404);
    await other.agent.patch(`/api/v1/companion-care/${recordId}`).set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .send({ title: "Tentativo cross-account" }).expect(404);
  });
  it("assigns only birds owned by the account to an aviary", async () => {
    const owner = await account(["birds"]);
    const aviary = await owner.agent.post("/api/v1/aviaries").set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ name: "Voliere esterna", environment: "outdoor", capacity: 12 }).expect(201);
    const bird = await prisma.animal.create({ data: { userId: owner.userId, name: "Cocorita", species: "Melopsittacus undulatus", category: "birds" } });
    await owner.agent.put(`/api/v1/aviaries/${aviary.body.aviary.id}/birds`).set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ animalIds: [bird.id] }).expect(200).expect((res) => expect(res.body.assignedCount).toBe(1));
    await owner.agent.post(`/api/v1/aviaries/${aviary.body.aviary.id}/notes`).set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ title: "Pulizia", body: "Pulizia e disinfezione settimanale" }).expect(201);
    await owner.agent.get(`/api/v1/aviaries/${aviary.body.aviary.id}/history`).expect(200).expect((res) => {
      expect(res.body.movements).toHaveLength(1);
      expect(res.body.notes).toHaveLength(1);
    });
    await owner.agent.get("/api/v1/home/today/collection").expect(200).expect((res) => {
      expect(res.body.totals.total).toBe(1);
      expect(res.body.totals.active).toBe(1);
      expect(res.body.categories.find((item: { category: string }) => item.category === "birds").total).toBe(1);
      expect(res.body.categories.find((item: { category: string }) => item.category === "birds").active).toBe(1);
    });
    await owner.agent.get("/api/v1/home/today/recent").expect(200).expect((res) => {
      expect(res.body.events.some((item: { type: string }) => item.type === "aviary_movement")).toBe(true);
      expect(res.body.events.some((item: { type: string }) => item.type === "aviary_note")).toBe(true);
    });
    await owner.agent.get("/api/v1/aviaries").expect(200).expect((res) => expect(res.body.aviaries[0].capacityRemaining).toBe(11));
    await owner.agent.patch(`/api/v1/aviaries/${aviary.body.aviary.id}`).set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ name: "Voliera aggiornata", capacity: 15 }).expect(200);
    const aviaryId = aviary.body.aviary.id as string;
    await owner.agent.delete(`/api/v1/aviaries/${aviaryId}`).set("Origin", origin).set("X-CSRF-Token", owner.csrf).expect(204);
    await owner.agent.get("/api/v1/aviaries").expect(200).expect((res) => expect(res.body.aviaries).toHaveLength(0));
    expect(await prisma.aviaryBird.count({ where: { aviaryId, animalId: bird.id } })).toBe(1);
    await owner.agent.get("/api/v1/aviaries?archived=true").expect(200).expect((res) => expect(res.body.aviaries).toHaveLength(1));
    await owner.agent.post(`/api/v1/aviaries/${aviaryId}/restore`).set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(200);
    await owner.agent.get(`/api/v1/aviaries/${aviaryId}/birds`).expect(200).expect((res) => expect(res.body.birds.map((item: { id: string }) => item.id)).toContain(bird.id));
  });

  it("imports specialist aquarium, aviary, bird and companion registers from external CSV files", async () => {
    const owner = await account(["fish", "birds", "dogs_cats"]);
    const other = await account(["fish"]);

    async function importCsv(entity: string, csv: string) {
      const preview = await owner.agent.post("/api/v1/imports?entity=" + entity)
        .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
        .set("Content-Type", "text/csv").send(Buffer.from(csv, "utf8")).expect(201);
      expect(preview.body.validRows, JSON.stringify(preview.body.errors)).toBe(1);
      expect(preview.body.invalidRows).toBe(0);
      const queued = await owner.agent.post("/api/v1/imports/" + preview.body.importId + "/confirm")
        .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(202);
      expect(queued.body.status).toBe("queued");
      await dispatchImportJob(preview.body.importId);
      const completed = await owner.agent.get("/api/v1/imports/" + preview.body.importId).expect(200);
      expect(completed.body.status).toBe("completed");
      expect(completed.body.createdCount).toBe(1);
      return { id: completed.body.report.createdRows[0].id as string, importId: preview.body.importId };
    }

    const aquarium = await importCsv("aquariums",
      "name,waterType,volumeLiters,setupDate,location\nTropical freshwater,freshwater,120,2026-01-01,Living room\n");
    const storedAquarium = await prisma.aquarium.findUniqueOrThrow({ where: { id: aquarium.id } });
    expect(storedAquarium.userId).toBe(owner.userId);
    expect(storedAquarium.waterType).toBe("freshwater");

    const population = await importCsv("aquariumPopulations",
      "aquariumName,speciesKey,commonName,scientificName,quantity\nTropical freshwater,guppy,Guppy,Poecilia reticulata,6\n");
    const fish = await prisma.animal.create({ data: {
      userId: owner.userId, name: "Guppy 01", identifier: "FISH-001", species: "Poecilia reticulata",
      category: "fish", sex: "unknown",
    } });
    const populationIndividual = await importCsv("aquariumPopulationIndividuals",
      "aquariumName,speciesKey,animalIdentifier\nTropical freshwater,guppy,FISH-001\n");
    const storedPopulationIndividual = await prisma.aquariumPopulationIndividual.findUniqueOrThrow({ where: { id: populationIndividual.id } });
    expect(storedPopulationIndividual.populationId).toBe(population.id);
    expect(storedPopulationIndividual.animalId).toBe(fish.id);
    expect((await prisma.aquariumPopulation.findUniqueOrThrow({ where: { id: population.id } })).quantity).toBe(5);
    await owner.agent.post("/api/v1/imports/" + populationIndividual.importId + "/undo")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(200);
    expect(await prisma.aquariumPopulationIndividual.findUnique({ where: { id: populationIndividual.id } })).toBeNull();
    expect((await prisma.aquariumPopulation.findUniqueOrThrow({ where: { id: population.id } })).quantity).toBe(6);

    const movement = await importCsv("aquariumPopulationMovements",
      "fromAquariumName,speciesKey,movementType,quantity,occurredAt,reason\nTropical freshwater,Guppy,removal,2,2026-12-02T10:00:00.000Z,Imported mortality adjustment\n");
    const storedMovement = await prisma.aquariumPopulationMovement.findUniqueOrThrow({ where: { id: movement.id } });
    expect(storedMovement.fromAquariumId).toBe(aquarium.id);
    expect(storedMovement.toAquariumId).toBeNull();
    expect((await prisma.aquariumPopulation.findUniqueOrThrow({ where: { id: population.id } })).quantity).toBe(4);
    await owner.agent.post("/api/v1/imports/" + movement.importId + "/undo")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(200);
    expect(await prisma.aquariumPopulationMovement.findUnique({ where: { id: movement.id } })).toBeNull();
    expect((await prisma.aquariumPopulation.findUniqueOrThrow({ where: { id: population.id } })).quantity).toBe(6);

    const compatibility = await importCsv("aquariumCompatibilityRules",
      "speciesAKey,speciesBKey,compatibility\nGuppy,Betta,caution\n");
    const storedCompatibility = await prisma.aquariumCompatibilityRule.findUniqueOrThrow({ where: { id: compatibility.id } });
    expect(storedCompatibility.userId).toBe(owner.userId);
    expect(storedCompatibility.speciesAKey).toBe("betta");
    expect(storedCompatibility.speciesBKey).toBe("guppy");

    const readingPreview = await other.agent.post("/api/v1/imports?entity=aquariumReadings")
      .set("Origin", origin).set("X-CSRF-Token", other.csrf).set("Content-Type", "text/csv")
      .send(Buffer.from("aquariumName,measuredAt,ph\nTropical freshwater,2026-12-01T10:00:00.000Z,6.8\n", "utf8"))
      .expect(201);
    expect(readingPreview.body.validRows).toBe(0);
    expect(readingPreview.body.invalidRows).toBe(1);

    const reading = await importCsv("aquariumReadings",
      "aquariumName,measuredAt,temperatureC,ph\nTropical freshwater,2026-12-01T10:00:00.000Z,25.5,6.8\n");
    const storedReading = await prisma.aquariumWaterReading.findUniqueOrThrow({ where: { id: reading.id } });
    expect(storedReading.aquariumId).toBe(aquarium.id);
    expect(Number(storedReading.ph)).toBeCloseTo(6.8);

    const reproduction = await importCsv("aquariumReproductions",
      "aquariumName,speciesKey,startedAt,hatchedAt,hatchedCount,survivingCount\nTropical freshwater,guppy,2026-11-15T10:00:00.000Z,2026-12-01T10:00:00.000Z,6,5\n");
    const fryBatch = await importCsv("aquariumFryBatches",
      "aquariumName,speciesKey,hatchedAt,initialCount\nTropical freshwater,guppy,2026-12-01T10:00:00.000Z,5\n");
    const fry = await prisma.animal.create({ data: {
      userId: owner.userId, name: "Guppy fry 01", identifier: "FRY-001", species: "Poecilia reticulata",
      category: "fish", sex: "unknown",
    } });
    const fryIndividual = await importCsv("aquariumFryIndividuals",
      "aquariumName,speciesKey,hatchedAt,animalIdentifier\nTropical freshwater,guppy,2026-12-01T10:00:00.000Z,FRY-001\n");
    const storedFryIndividual = await prisma.aquariumFryIndividual.findUniqueOrThrow({ where: { id: fryIndividual.id } });
    expect(storedFryIndividual.batchId).toBe(fryBatch.id);
    expect(storedFryIndividual.animalId).toBe(fry.id);
    const convertedBatch = await prisma.aquariumFryBatch.findUniqueOrThrow({ where: { id: fryBatch.id } });
    expect(convertedBatch.currentCount).toBe(4);
    expect(convertedBatch.convertedCount).toBe(1);
    expect(await prisma.aquariumPopulationIndividual.count({ where: { animalId: fry.id } })).toBe(1);
    await owner.agent.post("/api/v1/imports/" + fryIndividual.importId + "/undo")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(200);
    expect(await prisma.aquariumFryIndividual.findUnique({ where: { id: fryIndividual.id } })).toBeNull();
    expect(await prisma.aquariumPopulationIndividual.count({ where: { animalId: fry.id } })).toBe(0);
    const restoredBatch = await prisma.aquariumFryBatch.findUniqueOrThrow({ where: { id: fryBatch.id } });
    expect(restoredBatch.currentCount).toBe(5);
    expect(restoredBatch.convertedCount).toBe(0);
    expect(reproduction.id).toBeDefined();

    const aviary = await importCsv("aviaries", "name,environment,location,capacity\nOutdoor,outdoor,Back garden,8\n");
    const storedAviary = await prisma.aviary.findUniqueOrThrow({ where: { id: aviary.id } });
    expect(storedAviary.userId).toBe(owner.userId);

    const female = await prisma.animal.create({ data: {
      userId: owner.userId, name: "Luna", identifier: "BIRD-F-001", species: "Melopsittacus undulatus",
      category: "birds", sex: "female",
    } });
    const male = await prisma.animal.create({ data: {
      userId: owner.userId, name: "Rio", identifier: "BIRD-M-001", species: "Melopsittacus undulatus",
      category: "birds", sex: "male",
    } });
    const assignment = await importCsv("aviaryBirds",
      "aviaryName,animalIdentifier\nOutdoor,BIRD-F-001\n");
    const storedAssignment = await prisma.aviaryBird.findUniqueOrThrow({ where: { id: assignment.id } });
    expect(storedAssignment.aviaryId).toBe(aviary.id);
    expect(storedAssignment.animalId).toBe(female.id);

    const profile = await importCsv("birdProfiles",
      "animalIdentifier,ringType,ringNumber,ringYear,citesNumber\nBIRD-F-001,closed,IT-IMPORT-001,2026,CITES-IMPORT-001\n");
    const storedProfile = await prisma.birdProfile.findUniqueOrThrow({ where: { id: profile.id } });
    expect(storedProfile.userId).toBe(owner.userId);
    expect(storedProfile.animalId).toBe(female.id);

    const pair = await importCsv("birdBreedingPairs",
      "femaleAnimalIdentifier,maleAnimalIdentifier,pairedAt,cycleName\nBIRD-F-001,BIRD-M-001,2026-11-01,Imported pair\n");
    const storedPair = await prisma.birdBreedingPair.findUniqueOrThrow({ where: { id: pair.id } });
    expect(storedPair.femaleAnimalId).toBe(female.id);
    expect(storedPair.maleAnimalId).toBe(male.id);
    const generatedCycle = await prisma.reproductionCycle.findUniqueOrThrow({ where: { id: storedPair.cycleId } });
    expect(generatedCycle.name).toBe("Imported pair");
    await owner.agent.post("/api/v1/imports/" + pair.importId + "/undo")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(200);
    expect(await prisma.birdBreedingPair.findUnique({ where: { id: pair.id } })).toBeNull();
    expect(await prisma.reproductionCycle.findUnique({ where: { id: storedPair.cycleId } })).toBeNull();

    const companion = await prisma.animal.create({ data: {
      userId: owner.userId, name: "Milo", identifier: "DOG-001", species: "Cane", category: "dogs_cats", sex: "male",
    } });
    const clinical = await importCsv("companionCareRecords",
      "animalIdentifier,kind,title,occurredAt,provider,clinic\nDOG-001,vaccination,Richiamo annuale,2026-12-01T09:00:00.000Z,Veterinario,Ambulatorio test\n");
    const storedClinical = await prisma.companionCareRecord.findUniqueOrThrow({ where: { id: clinical.id } });
    expect(storedClinical.userId).toBe(owner.userId);
    expect(storedClinical.animalId).toBe(companion.id);

    const femaleDog = await prisma.animal.create({ data: {
      userId: owner.userId, name: "Luna cane", identifier: "DOG-F-001", species: "Cane",
      category: "dogs_cats", sex: "female",
    } });
    const mating = await importCsv("companionReproductions",
      "femaleAnimalIdentifier,maleAnimalIdentifier,matedAt,pregnancyConfirmedAt,expectedDueAt,deliveredAt,status,totalBorn,liveBorn,stillborn\nDOG-F-001,DOG-001,2026-03-01,2026-03-20,2026-05-01,2026-05-02,delivered,3,2,1\n");
    const storedMating = await prisma.companionReproduction.findUniqueOrThrow({ where: { id: mating.id } });
    expect(storedMating.femaleAnimalId).toBe(femaleDog.id);
    expect(storedMating.maleAnimalId).toBe(companion.id);

    const litter = await importCsv("companionLitters",
      "femaleAnimalIdentifier,maleAnimalIdentifier,matedAt,bornAt,totalBorn,liveBorn,stillborn\nDOG-F-001,DOG-001,2026-03-01,2026-05-02,3,2,1\n");
    const storedLitter = await prisma.companionLitter.findUniqueOrThrow({ where: { id: litter.id } });
    expect(storedLitter.reproductionId).toBe(mating.id);

    const puppy = await importCsv("companionLitterPuppies",
      "femaleAnimalIdentifier,maleAnimalIdentifier,matedAt,ordinal,name,sex\nDOG-F-001,DOG-001,2026-03-01,1,Cucciolo 01,male\n");
    const storedPuppy = await prisma.companionLitterPuppy.findUniqueOrThrow({ where: { id: puppy.id } });
    expect(storedPuppy.litterId).toBe(litter.id);
    expect(storedPuppy.ordinal).toBe(1);

    const puppyWeight = await importCsv("companionPuppyWeights",
      "femaleAnimalIdentifier,maleAnimalIdentifier,matedAt,ordinal,measuredAt,weightG\nDOG-F-001,DOG-001,2026-03-01,1,2026-05-03T10:00:00.000Z,510\n");
    const storedPuppyWeight = await prisma.companionPuppyWeight.findUniqueOrThrow({ where: { id: puppyWeight.id } });
    expect(storedPuppyWeight.puppyId).toBe(puppy.id);
    expect(Number(storedPuppyWeight.weightG)).toBe(510);

    const puppyEvent = await importCsv("companionPuppyEvents",
      "femaleAnimalIdentifier,maleAnimalIdentifier,matedAt,ordinal,occurredAt,kind,title\nDOG-F-001,DOG-001,2026-03-01,1,2026-05-03T12:00:00.000Z,vaccination,Prima vaccinazione\n");
    const storedPuppyEvent = await prisma.companionPuppyEvent.findUniqueOrThrow({ where: { id: puppyEvent.id } });
    expect(storedPuppyEvent.puppyId).toBe(puppy.id);
    expect(storedPuppyEvent.kind).toBe("vaccination");
  });

  it("manages bird identification, breeding cycles, health and aviary maintenance with account isolation", async () => {
    const owner = await account(["birds"]);
    const other = await account(["birds"]);
    const female = await prisma.animal.create({ data: { userId: owner.userId, name: "Luna", species: "Melopsittacus undulatus", sex: "female", category: "birds" } });
    const male = await prisma.animal.create({ data: { userId: owner.userId, name: "Rio", species: "Melopsittacus undulatus", sex: "male", category: "birds" } });
    const aviary = await owner.agent.post("/api/v1/aviaries").set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ name: "Riproduzione", environment: "indoor", capacity: 8 }).expect(201);
    const aviaryId = aviary.body.aviary.id as string;

    await owner.agent.put(`/api/v1/birds/${female.id}/profile`).set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ ringType: "closed", ringNumber: "IT-26-001", ringYear: 2026, citesNumber: "CITES-TEST-001", citesAnnex: "B", citesAuthority: "Autorità test", citesIssuedAt: "2026-01-01", citesExpiresAt: "2027-01-01" })
      .expect(200).expect((res) => { expect(res.body.profile.ringNumber).toBe("IT-26-001"); expect(res.body.profile.citesNumber).toBe("CITES-TEST-001"); });
    await other.agent.get(`/api/v1/birds/${female.id}/profile`).expect(404);
    await owner.agent.put(`/api/v1/birds/${female.id}/profile`).set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ ringType: "closed", ringNumber: "IT-26-001", citesIssuedAt: "2027-01-01", citesExpiresAt: "2026-01-01" }).expect(400);

    const pair = await owner.agent.post("/api/v1/bird-breeding-pairs").set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ femaleAnimalId: female.id, maleAnimalId: male.id, pairedAt: "2026-11-01", notes: "Prima stagione" }).expect(201);
    const cycleId = pair.body.pair.cycleId as string;
    await owner.agent.get("/api/v1/bird-breeding-pairs").expect(200).expect((res) => {
      expect(res.body.pairs).toHaveLength(1);
      expect(res.body.pairs[0].cycle.id).toBe(cycleId);
    });
    await other.agent.get("/api/v1/bird-breeding-pairs").expect(200).expect((res) => expect(res.body.pairs).toHaveLength(0));
    await owner.agent.get(`/api/v1/reproduction-cycles/${cycleId}/clutches`).expect(200)
      .expect((res) => expect(res.body.clutches).toHaveLength(0));

    await owner.agent.post(`/api/v1/animals/${female.id}/health-records`).set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ recordType: "vaccination", status: "ongoing", occurredAt: new Date().toISOString(), title: "Controllo veterinario", veterinarian: "Dott.ssa Test", clinic: "Ambulatorio test" }).expect(201);
    await owner.agent.get(`/api/v1/animals/${female.id}/health-records`).expect(200).expect((res) => expect(res.body.records).toHaveLength(1));

    await owner.agent.post(`/api/v1/aviaries/${aviaryId}/maintenance`).set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ occurredAt: new Date().toISOString(), action: "disinfection", area: "Posatoi e griglie", products: "Disinfettante idoneo", nextDueAt: new Date(Date.now() + 30 * 86400000).toISOString() }).expect(201);
    await owner.agent.get(`/api/v1/aviaries/${aviaryId}/maintenance`).expect(200).expect((res) => {
      expect(res.body.records).toHaveLength(1);
      expect(res.body.records[0].action).toBe("disinfection");
    });
    await other.agent.get(`/api/v1/aviaries/${aviaryId}/maintenance`).expect(404);
    await owner.agent.patch(`/api/v1/bird-breeding-pairs/${pair.body.pair.id}`).set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ status: "completed", separatedAt: "2026-11-20" }).expect(200);
  });

});
