import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import { dispatchImportJob } from "../src/modules/domain/data-jobs-worker.js";

const enabled = process.env.RUN_DB_INTEGRATION === "true";
const origin = "http://localhost:5173";
const password = "Correct-Horse-Battery-42!";

describe.skipIf(!enabled)("Domain CSV/XLSX import integration", () => {
  let app: Express;
  const userIds: string[] = [];

  beforeAll(() => {
    app = createApp({ checkDatabase: async () => undefined });
  });

  afterAll(async () => {
    if (userIds.length) {
      const users = { in: userIds };
      const cycles = await prisma.reproductionCycle.findMany({ where: { userId: users }, select: { id: true } });
      const cycleIds = cycles.map((row) => row.id);
      const clutches = await prisma.clutch.findMany({ where: { cycleId: { in: cycleIds } }, select: { id: true } });
      const clutchIds = clutches.map((row) => row.id);
      const items = await prisma.inventoryItem.findMany({ where: { userId: users }, select: { id: true } });
      const itemIds = items.map((row) => row.id);
      const animals = await prisma.animal.findMany({ where: { userId: users }, select: { id: true } });
      const animalIds = animals.map((row) => row.id);
      await prisma.financeEntry.deleteMany({ where: { userId: users } });
      await prisma.task.deleteMany({ where: { userId: users } });
      await prisma.reminderRule.deleteMany({ where: { userId: users } });
      await prisma.healthRecord.deleteMany({ where: { animalId: { in: animalIds } } });
      await prisma.stockMovement.deleteMany({ where: { itemId: { in: itemIds } } });
      await prisma.inventoryItem.deleteMany({ where: { userId: users } });
      await prisma.incubationLog.deleteMany({ where: { clutchId: { in: clutchIds } } });
      await prisma.egg.deleteMany({ where: { clutchId: { in: clutchIds } } });
      await prisma.offspringBatch.deleteMany({ where: { cycleId: { in: cycleIds } } });
      await prisma.clutch.deleteMany({ where: { id: { in: clutchIds } } });
      await prisma.reproductiveEvent.deleteMany({ where: { cycleId: { in: cycleIds } } });
      await prisma.reproductionCycle.deleteMany({ where: { id: { in: cycleIds } } });
      await prisma.animalNote.deleteMany({ where: { animalId: { in: animalIds } } });
      await prisma.weightMeasurement.deleteMany({ where: { animalId: { in: animalIds } } });
      await prisma.shedRecord.deleteMany({ where: { animalId: { in: animalIds } } });
      await prisma.feedingSession.deleteMany({ where: { userId: users } });
      await prisma.animalGeneticTrait.deleteMany({ where: { animalId: { in: animalIds } } });
      await prisma.animalGeneticTrait.deleteMany({ where: { sourceAnimalId: { in: animalIds } } });
      await prisma.animal.deleteMany({ where: { userId: users } });
      await prisma.importJob.deleteMany({ where: { userId: users } });
      await prisma.auditEvent.deleteMany({ where: { userId: users } });
      await prisma.user.deleteMany({ where: { id: users } });
    }
    await prisma.$disconnect();
  });

  async function account() {
    const email = "domain-import-" + randomUUID() + "@example.com";
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 }),
        displayName: "Domain Import",
        emailVerifiedAt: new Date(),
      },
    });
    userIds.push(user.id);
    await prisma.accountConfiguration.upsert({
      where: { userId: user.id },
      create: { userId: user.id, animalCategories: ["reptiles", "fish", "birds", "dogs_cats"] },
      update: { animalCategories: ["reptiles", "fish", "birds", "dogs_cats"] },
    });
    const agent = request.agent(app);
    const csrf = (await agent.get("/api/v1/auth/csrf").expect(200)).body.csrfToken as string;
    await agent.post("/api/v1/auth/login").set("Origin", origin).set("X-CSRF-Token", csrf).send({ email, password }).expect(200);
    return { userId: user.id, agent, csrf };
  }

  async function importCsv(owner: Awaited<ReturnType<typeof account>>, entity: string, csv: string) {
    const preview = await owner.agent.post("/api/v1/imports?entity=" + entity)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv").send(Buffer.from(csv, "utf8")).expect(201);
    expect(preview.body.validRows).toBe(1);
    expect(preview.body.invalidRows).toBe(0);
    const queued = await owner.agent.post("/api/v1/imports/" + preview.body.importId + "/confirm")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({}).expect(202);
    expect(queued.body.status).toBe("queued");
    await dispatchImportJob(preview.body.importId);
    const completed = await owner.agent.get("/api/v1/imports/" + preview.body.importId).expect(200);
    expect(completed.body.status).toBe("completed");
    expect(completed.body.createdCount).toBe(1);
    return completed.body.report.createdRows[0].id as string;
  }

  it("imports inventory, reproduction relations and finance through preview and atomic confirmation", async () => {
    const owner = await account();
    const parent = await prisma.animal.create({
      data: { userId: owner.userId, name: "Import parent", identifier: "P-IMPORT-1", species: "Python regius" },
    });

    await importCsv(owner, "inventory", "name,category,unit,quantityOnHand,minimumQuantity,notes\nFrozen mice,food,pcs,12,3,Opening stock\n");
    const inventory = await owner.agent.get("/api/v1/inventory/items?q=Frozen%20mice").expect(200);
    expect(inventory.body.items).toHaveLength(1);
    expect(Number(inventory.body.items[0].quantityOnHand)).toBe(12);
    const stockMovement = await prisma.stockMovement.findMany({ where: { itemId: inventory.body.items[0].id } });
    expect(stockMovement).toHaveLength(1);
    expect(stockMovement[0].movementType).toBe("in");

    const cycleId = await importCsv(owner, "reproductionCycles", "name,startedOn,status,parentAAnimalIdentifier\nSpring pairing,2026-03-01,active," + parent.identifier + "\n");
    const cycle = await prisma.reproductionCycle.findUniqueOrThrow({ where: { id: cycleId } });
    expect(cycle.parentAAnimalId).toBe(parent.id);
    const clutchId = await importCsv(owner, "clutches", "cycleId,laidOn,eggCount,status,incubatorLabel\n" + cycleId + ",2026-10-01,4,active,Incubator A\n");
    const clutch = await prisma.clutch.findUniqueOrThrow({ where: { id: clutchId } });
    expect(clutch.cycleId).toBe(cycleId);
    expect(clutch.eggCount).toBe(4);

    await importCsv(owner, "finance", "entryType,occurredOn,amountEUR,currency,category,description\nexpense,2026-10-02,19.99,EUR,food,Imported food receipt\n");
    const entry = await prisma.financeEntry.findFirstOrThrow({ where: { userId: owner.userId, description: "Imported food receipt" } });
    expect(entry.amountCents).toBe(1999n);
  });

  it("imports genetics, health, tasks, reminders, tags and custom animal fields", async () => {
    const owner = await account();
    const animal = await prisma.animal.create({
      data: { userId: owner.userId, name: "Genetic import animal", identifier: "GEN-IMPORT-1", species: "Python regius", category: "reptiles" },
    });

    const geneId = await importCsv(owner, "geneticGenes",
      "species,symbol,name,description\nPython regius,TYR,Tyrosinase,Colour gene\n");
    const locusId = await importCsv(owner, "geneticLoci",
      "geneSpecies,geneSymbol,symbol,name,inheritanceMode\nPython regius,TYR,albino,Albino,autosomal_recessive\n");
    const alleleId = await importCsv(owner, "geneticAlleles",
      "geneSpecies,geneSymbol,locusSymbol,symbol,name,isReference\nPython regius,TYR,albino,a,Reference,true\n");
    const traitId = await importCsv(owner, "animalGeneticTraits",
      "animalIdentifier,traitName,traitValue,geneSpecies,geneSymbol,locusSymbol,genotype,certainty\nGEN-IMPORT-1,Albino,Visual,Python regius,TYR,albino,a|a,confirmed\n");
    expect((await prisma.geneticGene.findUniqueOrThrow({ where: { id: geneId } })).symbol).toBe("TYR");
    expect((await prisma.geneticLocus.findUniqueOrThrow({ where: { id: locusId } })).geneId).toBe(geneId);
    expect((await prisma.geneticAllele.findUniqueOrThrow({ where: { id: alleleId } })).isReference).toBe(true);
    const trait = await prisma.animalGeneticTrait.findUniqueOrThrow({ where: { id: traitId } });
    expect(trait.animalId).toBe(animal.id);
    expect(trait.locusId).toBe(locusId);
    expect(trait.genotype).toBe("a|a");

    const healthId = await importCsv(owner, "healthRecords",
      "animalIdentifier,recordType,occurredAt,title,nextDueAt\nGEN-IMPORT-1,visit,2026-11-01T10:00:00Z,Annual check,2027-11-01T10:00:00Z\n");
    const health = await prisma.healthRecord.findUniqueOrThrow({ where: { id: healthId } });
    expect(health.animalId).toBe(animal.id);
    expect(await prisma.task.count({ where: { healthRecordId: healthId, userId: owner.userId } })).toBe(1);

    const taskId = await importCsv(owner, "tasks",
      "animalIdentifier,title,category,dueAt,status\nGEN-IMPORT-1,Check enclosure,custom,2027-01-01T10:00:00Z,open\n");
    expect((await prisma.task.findUniqueOrThrow({ where: { id: taskId } })).animalId).toBe(animal.id);
    const reminderId = await importCsv(owner, "reminderRules",
      "animalIdentifier,title,category,intervalDays,nextDueAt,isEnabled\nGEN-IMPORT-1,Monthly weighing,weighing,30,2027-01-02T10:00:00Z,true\n");
    expect((await prisma.reminderRule.findUniqueOrThrow({ where: { id: reminderId } })).animalId).toBe(animal.id);
    expect(await prisma.task.count({ where: { reminderRuleId: reminderId, status: "open" } })).toBe(1);

    const tagId = await importCsv(owner, "animalTags", "name,color\nBreeding,#aabbcc\n");
    await importCsv(owner, "animalTagAssignments", "animalIdentifier,tagName\nGEN-IMPORT-1,Breeding\n");
    expect(await prisma.animalTagAssignment.count({ where: { animalId: animal.id, tagId } })).toBe(1);

    const templateId = await importCsv(owner, "speciesTemplates",
      "name,category,species\nPython profile,reptiles,Python regius\n");
    const fieldId = await importCsv(owner, "customFieldDefinitions",
      'category,speciesTemplateName,speciesTemplateSpecies,key,label,fieldType,options\nreptiles,Python profile,Python regius,temperament,Temperament,select,"[""calmo""]"\n');
    expect((await prisma.customFieldDefinition.findUniqueOrThrow({ where: { id: fieldId } })).speciesTemplateId).toBe(templateId);
    const valueId = await importCsv(owner, "animalCustomFieldValues",
      "animalIdentifier,fieldCategory,fieldKey,value\nGEN-IMPORT-1,reptiles,temperament,calmo\n");
    const value = await prisma.animalCustomFieldValue.findUniqueOrThrow({ where: { id: valueId } });
    expect(value.animalId).toBe(animal.id);
    expect(value.fieldId).toBe(fieldId);
    expect(value.value).toBe("calmo");
  });

  it("supports cancelling and undoing extended imports", async () => {
    const owner = await account();
    const preview = await owner.agent.post("/api/v1/imports?entity=animalTags")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv").send(Buffer.from("name,color\nTemporary,#112233\n", "utf8")).expect(201);
    await owner.agent.post("/api/v1/imports/" + preview.body.importId + "/confirm")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(202);
    await dispatchImportJob(preview.body.importId);
    expect(await prisma.animalTag.count({ where: { userId: owner.userId, name: "Temporary" } })).toBe(1);
    await owner.agent.post("/api/v1/imports/" + preview.body.importId + "/undo")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(200);
    expect(await prisma.animalTag.count({ where: { userId: owner.userId, name: "Temporary" } })).toBe(0);
    expect((await owner.agent.get("/api/v1/imports/" + preview.body.importId).expect(200)).body.status).toBe("rolled_back");
  });

  it("allows manual field mapping for domain imports and blocks confirmation until required fields are mapped", async () => {
    const owner = await account();
    const csv = "Tipo contabile,Data registrata,Valore EUR,Settore,Descrizione riga\n" +
      "expense,2026-10-02,19.99,food,Manual mapped receipt\n";

    const incomplete = await owner.agent.post("/api/v1/imports?entity=finance")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv").send(Buffer.from(csv, "utf8")).expect(201);
    expect(incomplete.body.validRows).toBe(0);
    expect(incomplete.body.missingFields).toHaveLength(5);
    await owner.agent.post("/api/v1/imports/" + incomplete.body.importId + "/confirm")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({}).expect(409);

    const mapping = {
      fields: {
        entryType: "Tipo contabile",
        occurredOn: "Data registrata",
        amountEUR: "Valore EUR",
        category: "Settore",
        description: "Descrizione riga",
      },
      ignoredHeaders: [],
    };
    const preview = await owner.agent
      .post("/api/v1/imports?entity=finance&mapping=" + encodeURIComponent(JSON.stringify(mapping)))
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv").send(Buffer.from(csv, "utf8")).expect(201);
    expect(preview.body.validRows).toBe(1);
    expect(preview.body.missingFields).toEqual([]);

    await owner.agent.post("/api/v1/imports/" + preview.body.importId + "/confirm")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(202);
    await dispatchImportJob(preview.body.importId);
    const entry = await prisma.financeEntry.findFirstOrThrow({
      where: { userId: owner.userId, description: "Manual mapped receipt" },
    });
    expect(entry.amountCents).toBe(1999n);
  });

  it("accepts valid three-decimal inventory quantities in API and CSV imports", async () => {
    const owner = await account();
    const created = await owner.agent.post("/api/v1/inventory/items")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        name: "Precision stock",
        category: "food",
        unit: "kg",
        quantityOnHand: 1.001,
        minimumQuantity: 1.005,
      }).expect(201);
    expect(Number(created.body.item.quantityOnHand)).toBe(1.001);
    expect(Number(created.body.item.minimumQuantity)).toBe(1.005);

    const movement = await owner.agent.post("/api/v1/inventory/items/" + created.body.item.id + "/movements")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        movementType: "adjustment",
        quantity: 1.005,
        occurredAt: new Date().toISOString(),
      }).expect(201);
    expect(Number(movement.body.item.quantityOnHand)).toBe(1.005);

    const validImport = await owner.agent.post("/api/v1/imports?entity=inventory")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv")
      .send(Buffer.from("name,category,unit,quantityOnHand,minimumQuantity\nCSV precision,food,kg,1.001,1.005\n", "utf8"))
      .expect(201);
    expect(validImport.body.validRows).toBe(1);
    expect(validImport.body.invalidRows).toBe(0);

    const invalidImport = await owner.agent.post("/api/v1/imports?entity=inventory")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv")
      .send(Buffer.from("name,category,unit,quantityOnHand\nToo precise,food,kg,1.0001\n", "utf8"))
      .expect(201);
    expect(invalidImport.body.validRows).toBe(0);
    expect(invalidImport.body.invalidRows).toBe(1);
  });

  it("rejects impossible calendar dates during preview", async () => {
    const owner = await account();
    const preview = await owner.agent.post("/api/v1/imports?entity=reproductionCycles")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv")
      .send(Buffer.from("startedOn,name\n2026-02-31,Invalid date\n", "utf8"))
      .expect(201);

    expect(preview.body.validRows).toBe(0);
    expect(preview.body.invalidRows).toBe(1);
    expect(preview.body.errors[0].reason).toContain("data valida nel formato AAAA-MM-GG");
  });

  it("rejects an offspring batch linked to a clutch from another cycle", async () => {
    const owner = await account();
    const firstCycleId = await importCsv(owner, "reproductionCycles", "name,startedOn\nFirst cycle,2026-01-01\n");
    const secondCycleId = await importCsv(owner, "reproductionCycles", "name,startedOn\nSecond cycle,2026-02-01\n");
    const clutchId = await importCsv(owner, "clutches", "cycleId,laidOn,eggCount\n" + firstCycleId + ",2026-10-01,2\n");
    const csv = "cycleId,bornOn,count,clutchId\n" + secondCycleId + ",2026-10-20,2," + clutchId + "\n";
    const preview = await owner.agent.post("/api/v1/imports?entity=offspringBatches")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv").send(Buffer.from(csv, "utf8")).expect(201);

    expect(preview.body.validRows).toBe(0);
    expect(preview.body.invalidRows).toBe(1);
    expect(preview.body.errors[0].reason).toContain("stesso ciclo");
  });

  it("rejects offspring batch imports that mix a cycle with another cycle's clutch", async () => {
    const owner = await account();
    const firstCycle = await prisma.reproductionCycle.create({
      data: { userId: owner.userId, name: "First cycle", startedOn: new Date("2026-01-01T00:00:00.000Z") },
    });
    const secondCycle = await prisma.reproductionCycle.create({
      data: { userId: owner.userId, name: "Second cycle", startedOn: new Date("2026-02-01T00:00:00.000Z") },
    });
    const clutch = await prisma.clutch.create({
      data: { cycleId: secondCycle.id, laidOn: new Date("2026-06-01T00:00:00.000Z"), eggCount: 2 },
    });

    const csv = "cycleId,clutchId,bornOn,count\n" +
      `${firstCycle.id},${clutch.id},2026-08-01,2\n`;
    const preview = await owner.agent.post("/api/v1/imports?entity=offspringBatches")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv").send(Buffer.from(csv, "utf8")).expect(201);

    expect(preview.body.validRows).toBe(0);
    expect(preview.body.invalidRows).toBe(1);
    expect(preview.body.errors[0].reason).toContain("stesso ciclo");
  });

  it("rejects imports that reference another account's reproduction cycle", async () => {
    const owner = await account();
    const other = await account();
    const cycle = await prisma.reproductionCycle.create({
      data: { userId: other.userId, name: "Private cycle", startedOn: new Date("2026-01-01T00:00:00.000Z") },
    });
    const csv = "cycleId,laidOn,eggCount\n" + cycle.id + ",2026-10-01,2\n";
    const preview = await owner.agent.post("/api/v1/imports?entity=clutches")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv").send(Buffer.from(csv, "utf8")).expect(201);
    expect(preview.body.validRows).toBe(0);
    expect(preview.body.invalidRows).toBe(1);
    expect(preview.body.errors[0].reason).toContain("Ciclo non trovato in questo account");
  });

  it("downloads Excel-compatible templates, detects exact duplicates and requires explicit confirmation", async () => {
    const owner = await account();
    const animalTemplate = await owner.agent.get("/api/v1/imports/templates/animals").expect(200);
    expect(animalTemplate.headers["content-type"]).toContain("text/csv");
    expect(animalTemplate.headers["content-disposition"]).toContain('filename="vivarqo-animals-template.csv"');
    expect(animalTemplate.text).toContain('"Nome","Identificativo","Specie","Categoria"');

    const template = await owner.agent.get("/api/v1/imports/templates/inventory").expect(200);
    expect(template.headers["content-type"]).toContain("text/csv");
    expect(template.text).toContain('"name","category","unit"');
    const csv = "entryType,occurredOn,amountEUR,currency,category,description\n" +
      "expense,2026-10-02,19.99,EUR,food,Duplicate receipt\n" +
      "expense,2026-10-02,19.99,EUR,food,Duplicate receipt\n";
    const preview = await owner.agent.post("/api/v1/imports?entity=finance")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv").send(Buffer.from(csv, "utf8")).expect(201);
    expect(preview.body.possibleDuplicates).toHaveLength(1);
    await owner.agent.post("/api/v1/imports/" + preview.body.importId + "/confirm")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(409);
    await owner.agent.post("/api/v1/imports/" + preview.body.importId + "/confirm")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ allowPossibleDuplicates: true }).expect(202);
    await dispatchImportJob(preview.body.importId);
    expect(await prisma.financeEntry.count({ where: { userId: owner.userId, description: "Duplicate receipt" } })).toBe(2);
  });

  it("cancels an unstarted import and transactionally rolls back an unused imported inventory item", async () => {
    const owner = await account();
    const pending = await owner.agent.post("/api/v1/imports?entity=inventory")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).set("Content-Type", "text/csv")
      .send(Buffer.from("name,category,unit,quantityOnHand\nCancelled stock,food,pcs,2\n", "utf8")).expect(201);
    await owner.agent.post("/api/v1/imports/" + pending.body.importId + "/undo")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(200);
    expect((await owner.agent.get("/api/v1/imports/" + pending.body.importId).expect(200)).body.status).toBe("cancelled");

    const preview = await owner.agent.post("/api/v1/imports?entity=inventory")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).set("Content-Type", "text/csv")
      .send(Buffer.from("name,category,unit,quantityOnHand\nRollback stock,food,pcs,2\n", "utf8")).expect(201);
    await owner.agent.post("/api/v1/imports/" + preview.body.importId + "/confirm")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(202);
    await dispatchImportJob(preview.body.importId);
    const created = await prisma.inventoryItem.findFirstOrThrow({ where: { userId: owner.userId, name: "Rollback stock" } });
    await owner.agent.post("/api/v1/imports/" + preview.body.importId + "/undo")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(200);
    expect(await prisma.inventoryItem.findUnique({ where: { id: created.id } })).toBeNull();
    expect((await owner.agent.get("/api/v1/imports/" + preview.body.importId).expect(200)).body.status).toBe("rolled_back");
  });


  it("queues modular exports and rejects an empty selection", async () => {
    const owner = await account();
    await owner.agent.post("/api/v1/exports")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ modules: [] }).expect(400);
    const response = await owner.agent.post("/api/v1/exports")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ modules: ["inventory", "finance"], includeDocuments: false }).expect(202);
    expect(response.body.modules).toEqual(["inventory", "finance"]);
    const job = await prisma.exportJob.findUniqueOrThrow({ where: { id: response.body.export.id } });
    expect(job.modules).toEqual(["inventory", "finance"]);
  });

});
