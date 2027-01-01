import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import { deletePrivateObject } from "../src/modules/domain/private-storage.js";
import { dispatchDocumentDeletionJob, dispatchExportJob, dispatchImportJob } from "../src/modules/domain/data-jobs-worker.js";
import { dispatchInventoryNotifications } from "../src/modules/domain/notification-worker.js";
import { dispatchEmailDeliveryBatch } from "../src/modules/domain/email-delivery-worker.js";

const enabled = process.env.RUN_DB_INTEGRATION === "true";
const origin = "http://localhost:5173";
const password = "Correct-Horse-Battery-42!";
const pdf = Buffer.from("%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n", "ascii");

describe.skipIf(!enabled)("Remaining domain modules PostgreSQL integration", () => {
  const userIds: string[] = [];
  let app: Express;

  beforeAll(() => {
    app = createApp({ checkDatabase: async () => undefined });
  });

  afterAll(async () => {
    if (userIds.length === 0) {
      await prisma.$disconnect();
      return;
    }
    const ids = { in: userIds };
    const exports = await prisma.exportJob.findMany({ where: { userId: ids }, select: { storageKey: true } });
    const docs = await prisma.document.findMany({ where: { userId: ids }, select: { storageKey: true } });
    for (const object of [...exports.map((item) => item.storageKey), ...docs.map((item) => item.storageKey)]) {
      if (object) await deletePrivateObject(object).catch(() => undefined);
    }
    const cycleRows = await prisma.reproductionCycle.findMany({ where: { userId: ids }, select: { id: true } });
    const cycleIds = cycleRows.map((item) => item.id);
    const clutches = await prisma.clutch.findMany({ where: { cycleId: { in: cycleIds } }, select: { id: true } });
    const clutchIds = clutches.map((item) => item.id);
    const itemRows = await prisma.inventoryItem.findMany({ where: { userId: ids }, select: { id: true } });
    const itemIds = itemRows.map((item) => item.id);
    const animalRows = await prisma.animal.findMany({ where: { userId: ids }, select: { id: true } });
    const animalIds = animalRows.map((item) => item.id);

    await prisma.financeEntry.deleteMany({ where: { userId: ids } });
    await prisma.document.deleteMany({ where: { userId: ids } });
    await prisma.publicShare.deleteMany({ where: { userId: ids } });
    await prisma.stockMovement.deleteMany({ where: { itemId: { in: itemIds } } });
    await prisma.inventoryLot.deleteMany({ where: { itemId: { in: itemIds } } });
    await prisma.feedingEntry.deleteMany({ where: { animalId: { in: animalIds } } });
    await prisma.inventoryItem.deleteMany({ where: { userId: ids } });
    await prisma.inventorySupplier.deleteMany({ where: { userId: ids } });
    await prisma.incubationLog.deleteMany({ where: { clutchId: { in: clutchIds } } });
    await prisma.egg.deleteMany({ where: { clutchId: { in: clutchIds } } });
    // Hatchling provenance deliberately uses restrictive foreign keys. Detach
    // test-owned offspring from their batch and clutch before deleting those
    // parent records; the animals themselves are removed later in teardown.
    await prisma.animal.updateMany({
      where: { userId: ids, OR: [{ originClutchId: { not: null } }, { originOffspringBatchId: { not: null } }] },
      data: { originClutchId: null, originOffspringBatchId: null },
    });
    await prisma.offspringBatch.deleteMany({ where: { cycleId: { in: cycleIds } } });
    await prisma.clutch.deleteMany({ where: { id: { in: clutchIds } } });
    await prisma.reproductiveEvent.deleteMany({ where: { cycleId: { in: cycleIds } } });
    await prisma.birdBreedingPair.deleteMany({ where: { userId: ids } });
    await prisma.reproductionCycle.deleteMany({ where: { id: { in: cycleIds } } });
    await prisma.animalNote.deleteMany({ where: { animalId: { in: animalIds } } });
    await prisma.weightMeasurement.deleteMany({ where: { animalId: { in: animalIds } } });
    await prisma.shedRecord.deleteMany({ where: { animalId: { in: animalIds } } });
    await prisma.feedingSession.deleteMany({ where: { userId: ids } });
    await prisma.emailDeliveryAttempt.deleteMany({ where: { userId: ids } });
    await prisma.notification.deleteMany({ where: { userId: ids } });
    await prisma.notificationPreferences.deleteMany({ where: { userId: ids } });
    await prisma.pushSubscription.deleteMany({ where: { userId: ids } });
    await prisma.exportJob.deleteMany({ where: { userId: ids } });
    await prisma.subscription.deleteMany({ where: { userId: ids } });
    await prisma.auditEvent.deleteMany({ where: { userId: ids } });
    await prisma.animalGeneticTrait.deleteMany({ where: { animalId: { in: animalIds } } });
    await prisma.animalGeneticTrait.deleteMany({ where: { sourceAnimalId: { in: animalIds } } });
    await prisma.aquariumFryIndividual.deleteMany({ where: { batch: { is: { aquarium: { is: { userId: ids } } } } } });
    await prisma.aquariumPopulationIndividual.deleteMany({ where: { population: { is: { aquarium: { is: { userId: ids } } } } } });
    const ownedAquariums = await prisma.aquarium.findMany({ where: { userId: ids }, select: { id: true } });
    const ownedAquariumIds = ownedAquariums.map((aquarium) => aquarium.id);
    if (ownedAquariumIds.length) {
      await prisma.aquariumPopulationMovement.deleteMany({
        where: { OR: [{ fromAquariumId: { in: ownedAquariumIds } }, { toAquariumId: { in: ownedAquariumIds } }] },
      });
    }
    await prisma.aquarium.deleteMany({ where: { userId: ids } });
    await prisma.companionLitter.deleteMany({ where: { userId: ids } });
    await prisma.companionReproduction.deleteMany({ where: { userId: ids } });
    await prisma.animal.deleteMany({ where: { userId: ids } });
    await prisma.user.deleteMany({ where: { id: ids } });
    await prisma.$disconnect();
  });

  async function account(animalCategories: string[] = ["reptiles"]) {
    const email = `domains-${randomUUID()}@example.com`;
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 }),
        displayName: "Domain Integration",
        emailVerifiedAt: new Date(),
        accountConfiguration: { create: { animalCategories } },
      },
    });
    userIds.push(user.id);
    const agent = request.agent(app);
    const csrf = (await agent.get("/api/v1/auth/csrf")).body.csrfToken as string;
    const login = await agent.post("/api/v1/auth/login").set("Origin", origin).set("X-CSRF-Token", csrf).send({ email, password });
    expect(login.status).toBe(200);
    return { userId: user.id, agent, csrf };
  }
  function mutation(ctx: Awaited<ReturnType<typeof account>>) {
    return { agent: ctx.agent, csrf: ctx.csrf };
  }

  it("isolates reproductive cycles, events and clutches by account", async () => {
    const owner = await account();
    const other = await account();
    const animal = await prisma.animal.create({ data: { userId: owner.userId, name: "Parent", species: "Python regius" } });
    const created = await owner.agent.post("/api/v1/reproduction-cycles")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ name: "Pairing 2026", startedOn: "2026-10-01", status: "active", parentAAnimalId: animal.id })
      .expect(201);
    const cycleId = created.body.cycle.id as string;
    const event = await owner.agent.post(`/api/v1/reproduction-cycles/${cycleId}/events`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ eventType: "laying", occurredAt: "2026-10-28T09:00:00.000Z", animalId: animal.id })
      .expect(201);
    expect(event.body.event.eventType).toBe("laying");

    const clutch = await owner.agent.post("/api/v1/clutches")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ cycleId, laidOn: "2026-10-28", eggCount: 2, incubatorLabel: "Incubator A" })
      .expect(201);
    const foreign = await other.agent.get(`/api/v1/reproduction-cycles/${cycleId}`).expect(404);
    expect(foreign.body.code).toBe("REPRODUCTION_CYCLE_NOT_FOUND");

    const clutchList = await owner.agent.get(`/api/v1/reproduction-cycles/${cycleId}/clutches?page=1&pageSize=10`).expect(200);
    expect(clutchList.body.clutches.map((item: { id: string }) => item.id)).toContain(clutch.body.clutch.id);
    expect(clutchList.body.pagination.total).toBe(1);
    const foreignClutches = await other.agent.get(`/api/v1/reproduction-cycles/${cycleId}/clutches`).expect(404);
    expect(foreignClutches.body.code).toBe("REPRODUCTION_CYCLE_NOT_FOUND");

    const eggs = await owner.agent.post(`/api/v1/clutches/${clutch.body.clutch.id}/eggs`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ eggs: [{ code: "E1" }, { code: "E2" }] })
      .expect(201);
    expect(eggs.body.createdCount).toBe(2);
    await owner.agent.post(`/api/v1/clutches/${clutch.body.clutch.id}/incubation-logs`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ recordedAt: "2026-10-28T10:00:00.000Z", temperatureC: 31.5, humidityPct: 80, eventType: "routine_check" })
      .expect(201);
    expect((await owner.agent.get(`/api/v1/clutches/${clutch.body.clutch.id}`).expect(200)).body.clutch.incubationLogs).toHaveLength(1);
  });


  it("supports bird-only incubation and offspring conversion without reptile defaults", async () => {
    const owner = await account(["birds"]);
    const female = await prisma.animal.create({
      data: { userId: owner.userId, name: "Bird mother", species: "Nymphicus hollandicus", category: "birds", sex: "female" },
    });
    const male = await prisma.animal.create({
      data: { userId: owner.userId, name: "Bird father", species: "Nymphicus hollandicus", category: "birds", sex: "male" },
    });

    const pair = await owner.agent.post("/api/v1/bird-breeding-pairs")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ femaleAnimalId: female.id, maleAnimalId: male.id, pairedAt: "2026-11-01" })
      .expect(201);
    const cycleId = pair.body.pair.cycleId as string;

    const cycle = await owner.agent.get(`/api/v1/reproduction-cycles/${cycleId}`).expect(200);
    expect(cycle.body.cycle.parentA.category).toBe("birds");
    expect(cycle.body.cycle.parentB.category).toBe("birds");

    const incubator = await owner.agent.post("/api/v1/incubators")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ name: "Bird incubator" })
      .expect(201);
    expect(incubator.body.incubator.name).toBe("Bird incubator");
    expect((await owner.agent.get("/api/v1/incubators").expect(200)).body.incubators)
      .toEqual([expect.objectContaining({ id: incubator.body.incubator.id })]);

    const clutch = await owner.agent.post("/api/v1/clutches")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ cycleId, laidOn: "2026-11-10", eggCount: 1, incubatorId: incubator.body.incubator.id })
      .expect(201);
    await owner.agent.post(`/api/v1/clutches/${clutch.body.clutch.id}/incubation-logs`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ recordedAt: "2026-11-10T10:00:00.000Z", temperatureC: 37, humidityPct: 55, eventType: "routine_check" })
      .expect(201);

    const event = await owner.agent.post(`/api/v1/reproduction-cycles/${cycleId}/events`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ eventType: "laying", occurredAt: "2026-11-10T09:00:00.000Z" })
      .expect(201);
    await owner.agent.patch(`/api/v1/reproductive-events/${event.body.event.id}`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ details: "Bird laying event" })
      .expect(200);

    const batch = await owner.agent.post("/api/v1/offspring-batches")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ cycleId, clutchId: clutch.body.clutch.id, bornOn: "2026-11-25", count: 1 })
      .expect(201);
    const batches = await owner.agent.get(`/api/v1/offspring-batches?cycleId=${cycleId}`).expect(200);
    expect(batches.body.offspringBatches.map((item: { id: string }) => item.id)).toContain(batch.body.offspringBatch.id);

    const converted = await owner.agent.post(`/api/v1/offspring-batches/${batch.body.offspringBatch.id}/animals`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ animals: [{ name: "Bird chick", species: "Nymphicus hollandicus", sex: "unknown" }] })
      .expect(201);
    const offspring = converted.body.animals[0] as { id: string; category: string; motherAnimalId: string; fatherAnimalId: string };
    expect(offspring.category).toBe("birds");
    expect(offspring.motherAnimalId).toBe(female.id);
    expect(offspring.fatherAnimalId).toBe(male.id);
    await owner.agent.get(`/api/v1/animals/${offspring.id}/hatchling-care`).expect(200);

    const reptileParent = await prisma.animal.create({
      data: { userId: owner.userId, name: "Disabled reptile parent", species: "Python regius", category: "reptiles", sex: "male" },
    });
    const mixedCategoryCycle = await owner.agent.post("/api/v1/reproduction-cycles")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ startedOn: "2026-11-26", parentAAnimalId: female.id, parentBAnimalId: reptileParent.id })
      .expect(400);
    expect(mixedCategoryCycle.body.code).toBe("INCOMPATIBLE_ANIMAL_PARENT_CATEGORIES");
  });

  it("locks stock rows and applies inbound, outbound and count-adjustment movements atomically", async () => {
    const owner = await account();
    const other = await account();
    const item = await owner.agent.post("/api/v1/inventory/items")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ name: "Frozen mice", category: "food", unit: "pcs", quantityOnHand: 2, minimumQuantity: 1 })
      .expect(201);
    const itemId = item.body.item.id as string;
    const denied = await other.agent.get(`/api/v1/inventory/items/${itemId}`).expect(404);
    expect(denied.body.code).toBe("INVENTORY_ITEM_NOT_FOUND");

    await owner.agent.post(`/api/v1/inventory/items/${itemId}/movements`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ movementType: "out", quantity: 3, occurredAt: "2026-10-28T10:00:00.000Z" })
      .expect(409);
    const stillTwo = await owner.agent.get(`/api/v1/inventory/items/${itemId}`).expect(200);
    expect(Number(stillTwo.body.item.quantityOnHand)).toBe(2);

    const movement = await owner.agent.post(`/api/v1/inventory/items/${itemId}/movements`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ movementType: "out", quantity: 1.25, occurredAt: "2026-10-28T10:00:00.000Z" })
      .expect(201);
    expect(Number(movement.body.item.quantityOnHand)).toBe(0.75);
    const lowStock = await owner.agent.get("/api/v1/inventory/items?lowStock=true").expect(200);
    expect(lowStock.body.items.some((entry: { id: string }) => entry.id === itemId)).toBe(true);

    const adjustment = await owner.agent.post(`/api/v1/inventory/items/${itemId}/movements`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ movementType: "adjustment", quantity: 4.5, occurredAt: "2026-10-28T11:00:00.000Z", notes: "Physical count" })
      .expect(201);
    expect(Number(adjustment.body.item.quantityOnHand)).toBe(4.5);

    const cleared = await owner.agent.post(`/api/v1/inventory/items/${itemId}/movements`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ movementType: "adjustment", quantity: 0, occurredAt: "2026-10-28T12:00:00.000Z", notes: "Physical count: empty" })
      .expect(201);
    expect(Number(cleared.body.item.quantityOnHand)).toBe(0);

    await owner.agent.post(`/api/v1/inventory/items/${itemId}/movements`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ movementType: "in", quantity: 0, occurredAt: "2026-10-28T12:30:00.000Z" })
      .expect(400);

    const history = await owner.agent.get(`/api/v1/inventory/items/${itemId}/movements?page=1&pageSize=2`).expect(200);
    expect(history.body.movements).toHaveLength(2);
    expect(history.body.pagination.total).toBe(4);
    expect(history.body.pagination.totalPages).toBe(2);
  });

  it("stores private documents, exposes only allowlisted share fields, and revocation hides the public page", async () => {
    const owner = await account();
    const other = await account();
    const animal = await prisma.animal.create({
      data: { userId: owner.userId, name: "Private name", species: "Boa constrictor", morph: "Hypo", notes: "PRIVATE NOTES NEVER PUBLISH" },
    });
    const upload = await owner.agent.post("/api/v1/documents")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "application/pdf")
      .set("X-Document-Name", "records.pdf")
      .set("X-Document-Category", "CITES")
      .set("X-Animal-Id", animal.id)
      .send(pdf)
      .expect(201);
    const docId = upload.body.document.id as string;
    expect(upload.body.document.sizeBytes).toBe(String(pdf.length));

    const detailWithDocument = await owner.agent.get(`/api/v1/animals/${animal.id}`).expect(200);
    expect(detailWithDocument.body.animal.hasDocuments).toBe(true);
    const listWithDocument = await owner.agent.get("/api/v1/animals?category=reptiles").expect(200);
    expect(listWithDocument.body.animals.find((item: { id: string }) => item.id === animal.id).hasDocuments).toBe(true);
    const storedDocument = await prisma.document.findUniqueOrThrow({
      where: { id: docId },
      select: { storageKey: true },
    });
    await expect(prisma.documentDeletionJob.create({
      data: {
        userId: other.userId,
        documentId: docId,
        storageKey: storedDocument.storageKey,
      },
    })).rejects.toThrow();
    const listedDocuments = await owner.agent.get(`/api/v1/documents?animalId=${animal.id}`).expect(200);
    const listedDocument = listedDocuments.body.documents.find((document: { id: string }) => document.id === docId);
    expect(listedDocument).toBeDefined();
    expect(listedDocument.sizeBytes).toBe(String(pdf.length));
    const docDownload = await other.agent.get(`/api/v1/documents/${docId}/download`).expect(404);
    expect(docDownload.body.code).toBe("DOCUMENT_NOT_FOUND");
    const downloaded = await owner.agent.get(`/api/v1/documents/${docId}/download`).expect(200);
    expect(downloaded.headers["content-type"]).toContain("application/pdf");
    expect(downloaded.body.length).toBe(pdf.length);

    const share = await owner.agent.post(`/api/v1/animals/${animal.id}/public-share`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ visibleFields: ["species", "morph"], publicDescription: "A public description", isEnabled: true })
      .expect(201);
    const publicPath = new URL(share.body.share.url).pathname;
    const publicPage = await request(app).get(`/api/v1${publicPath}`).expect(200);
    expect(publicPage.body.animal).toEqual({ species: "Boa constrictor", morph: "Hypo" });
    expect(JSON.stringify(publicPage.body)).not.toContain("Private name");
    expect(JSON.stringify(publicPage.body)).not.toContain("PRIVATE NOTES");
    await owner.agent.patch(`/api/v1/public-shares/${share.body.share.id}`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ revoke: true })
      .expect(200);
    await request(app).get(`/api/v1${publicPath}`).expect(404);

    const queuedDeletion = await owner.agent.delete(`/api/v1/documents/${docId}`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .expect(202);
    expect(queuedDeletion.body.deletion.status).toBe("queued");
    expect((await owner.agent.get(`/api/v1/documents?animalId=${animal.id}`).expect(200)).body.documents)
      .toHaveLength(0);
    const detailWithoutDocuments = await owner.agent.get(`/api/v1/animals/${animal.id}`).expect(200);
    expect(detailWithoutDocuments.body.animal.hasDocuments).toBe(false);
    const listWithoutDocuments = await owner.agent.get("/api/v1/animals?category=reptiles").expect(200);
    expect(listWithoutDocuments.body.animals.find((item: { id: string }) => item.id === animal.id).hasDocuments).toBe(false);
    const jobs = await owner.agent.get("/api/v1/document-deletions").expect(200);
    const job = jobs.body.deletions.find((entry: { id: string }) => entry.id === queuedDeletion.body.deletion.id);
    expect(job).toBeDefined();
    if (!job) throw new Error("Document deletion job was not returned");
    expect(job.status).toBe("queued");
    expect(await dispatchDocumentDeletionJob(job.id)).toBe(true);
    const completedDeletion = await prisma.documentDeletionJob.findUnique({ where: { id: job.id } });
    expect(completedDeletion?.status).toBe("completed");
    await owner.agent.get(`/api/v1/documents/${docId}/download`).expect(404);
  });

  it("records finance in integer cents, reports summaries, and isolates in-app notifications/preferences", async () => {
    const owner = await account();
    const other = await account();
    const created = await owner.agent.post("/api/v1/finance/entries")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ entryType: "expense", occurredOn: "2026-10-20", amountCents: 1299, currency: "eur", category: "food", description: "Rats for collection" })
      .expect(201);
    expect(created.body.entry.amountCents).toBe("1299");
    await owner.agent.post("/api/v1/finance/entries")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ entryType: "income", occurredOn: "2026-10-21", amountCents: 2500, currency: "EUR", category: "sale", description: "Animal sale" })
      .expect(201);
    const summary = await owner.agent.get("/api/v1/finance/summary?from=2026-10-01&to=2026-10-31").expect(200);
    expect(summary.body.incomeCents).toBe("2500");
    expect(summary.body.expenseCents).toBe("1299");
    expect(summary.body.balanceCents).toBe("1201");
    const denied = await other.agent.patch(`/api/v1/finance/entries/${created.body.entry.id}`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf).send({ description: "hack" }).expect(404);
    expect(denied.body.code).toBe("FINANCE_ENTRY_NOT_FOUND");

    const concurrentPreferences = await Promise.all([
      owner.agent.get("/api/v1/notification-preferences").expect(200),
      owner.agent.get("/api/v1/notification-preferences").expect(200),
    ]);
    expect(concurrentPreferences.every((response) => response.body.preferences.userId === owner.userId)).toBe(true);
    expect(concurrentPreferences[0]!.body.preferences).toMatchObject({
      inAppEnabled: true,
      pushEnabled: true,
      emailEnabled: true,
      serviceEmailEnabled: true,
      reminderMode: "digest",
    });
    expect(concurrentPreferences[0]!.body.preferences.emailEnabledAt).toBeTruthy();
    expect(concurrentPreferences[0]!.body.email.verified).toBe(true);
    expect(concurrentPreferences[0]!.body.email.address).toContain("@example.com");

    const notification = await prisma.notification.create({
      data: { userId: owner.userId, category: "billing", title: "Subscription update", body: "Subscription status updated" },
    });
    const inbox = await owner.agent.get("/api/v1/notifications?page=1&pageSize=25").expect(200);
    expect(inbox.body.notifications.some((item: { id: string }) => item.id === notification.id)).toBe(true);
    expect(inbox.body.unreadCount).toBe(1);
    expect(inbox.headers["cache-control"]).toContain("no-store");

    const otherInbox = await other.agent.get("/api/v1/notifications").expect(200);
    expect(otherInbox.body.notifications.some((item: { id: string }) => item.id === notification.id)).toBe(false);

    const notificationRead = await owner.agent.patch(`/api/v1/notifications/${notification.id}/read`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(200);
    expect(notificationRead.body.notification.readAt).toBeTruthy();
    await other.agent.patch(`/api/v1/notifications/${notification.id}/read`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf).send({}).expect(404);

    await prisma.notification.create({
      data: { userId: owner.userId, category: "system", title: "Second notification", body: "Read-all integration check" },
    });
    const readAll = await owner.agent.post("/api/v1/notifications/read-all")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).expect(200);
    expect(readAll.body.updatedCount).toBe(1);
    const unreadInbox = await owner.agent.get("/api/v1/notifications?unreadOnly=true").expect(200);
    expect(unreadInbox.body.notifications).toHaveLength(0);
    expect(unreadInbox.body.unreadCount).toBe(0);

    const endpoint = `https://fcm.googleapis.com/wp/${randomUUID()}`;
    await owner.agent.post("/api/v1/push-subscriptions")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ endpoint, keys: { p256dh: "abcdefghijklmnop0123456789", auth: "abcdefghijklmnop" }, userAgent: "integration-test" })
      .expect(201);

    await other.agent.post("/api/v1/push-subscriptions")
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .send({ endpoint, keys: { p256dh: "zyxwvutsrqponmlk9876543210", auth: "zyxwvutsrqponmlk" }, userAgent: "other-account" })
      .expect(409);
    const retainedSubscription = await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint } });
    expect(retainedSubscription.userId).toBe(owner.userId);
    expect(retainedSubscription.userAgent).toBe("integration-test");

    const unsupported = await owner.agent.post("/api/v1/push-subscriptions")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        endpoint: "https://attacker.example.test/push",
        keys: { p256dh: "A".repeat(87), auth: "A".repeat(22) },
      })
      .expect(400);
    expect(unsupported.body.code).toBe("INVALID_PUSH_ENDPOINT");

    const prefs = await owner.agent.patch("/api/v1/notification-preferences")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ pushEnabled: true, emailEnabled: true, inAppEnabled: true, reminderMode: "individual", quietHoursStart: "22:00", quietHoursEnd: "07:00", categories: { billing: true } })
      .expect(200);
    expect(prefs.body.preferences.pushEnabled).toBe(true);
    expect(prefs.body.preferences.emailEnabled).toBe(true);
    expect(prefs.body.preferences.reminderMode).toBe("individual");
    expect(prefs.body.preferences.emailEnabledAt).toBeTruthy();
    expect(prefs.body.email.verified).toBe(true);
    expect(prefs.body.preferences.quietHoursStart).toBe("22:00");

    const optInTimestamp = prefs.body.preferences.emailEnabledAt;
    const savedAgain = await owner.agent.patch("/api/v1/notification-preferences")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ emailEnabled: true, reminderMode: "digest", categories: { billing: true } })
      .expect(200);
    expect(savedAgain.body.preferences.emailEnabledAt).toBe(optInTimestamp);
    expect(savedAgain.body.preferences.reminderMode).toBe("digest");

    const emailDisabled = await owner.agent.patch("/api/v1/notification-preferences")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ emailEnabled: false })
      .expect(200);
    expect(emailDisabled.body.preferences.emailEnabled).toBe(false);
    expect(emailDisabled.body.preferences.emailEnabledAt).toBeNull();

    const allDisabled = await owner.agent.patch("/api/v1/notification-preferences")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ inAppEnabled: false, pushEnabled: false, serviceEmailEnabled: false })
      .expect(200);
    expect(allDisabled.body.preferences).toMatchObject({
      inAppEnabled: false,
      pushEnabled: false,
      emailEnabled: false,
      serviceEmailEnabled: false,
    });
  });


  it("manages finance budgets, automatic recurrence generation, linked profitability and CSV export", async () => {
    const owner = await account();
    const other = await account();
    const today = new Date();
    const todayIso = today.toISOString().slice(0, 10);
    const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    const monthStartIso = monthStart.toISOString().slice(0, 10);
    const previousMonthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
    const previousMonthStartIso = previousMonthStart.toISOString().slice(0, 10);

    const animal = await prisma.animal.create({ data: { userId: owner.userId, name: "Finance-linked animal", species: "Python regius" } });
    const cycle = await prisma.reproductionCycle.create({ data: { userId: owner.userId, startedOn: monthStart } });
    const clutch = await prisma.clutch.create({ data: { cycleId: cycle.id, laidOn: monthStart, eggCount: 4 } });
    const batch = await prisma.offspringBatch.create({ data: { cycleId: cycle.id, clutchId: clutch.id, bornOn: monthStart, count: 3 } });

    await owner.agent.post("/api/v1/finance/entries")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        entryType: "expense", occurredOn: todayIso, amountCents: 1200, currency: "EUR",
        category: "breeding", description: "Incubation supplies", animalId: animal.id,
        reproductionCycleId: cycle.id, clutchId: clutch.id, offspringBatchId: batch.id,
      }).expect(201);
    await owner.agent.post("/api/v1/finance/entries")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        entryType: "income", occurredOn: todayIso, amountCents: 5000, currency: "EUR",
        category: "sale", description: "Hatchling sale", animalId: animal.id,
        reproductionCycleId: cycle.id, clutchId: clutch.id, offspringBatchId: batch.id,
      }).expect(201);

    const budget = await owner.agent.post("/api/v1/finance/budgets")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ period: "month", periodStart: monthStartIso, category: "all", amountCents: 10000, currency: "EUR" })
      .expect(200);
    expect(budget.body.budget.amountCents).toBe("10000");
    const duplicateBudget = await owner.agent.post("/api/v1/finance/budgets")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ period: "month", periodStart: monthStartIso, category: "all", amountCents: 15000, currency: "EUR" })
      .expect(200);
    expect(duplicateBudget.body.budget.id).toBe(budget.body.budget.id);
    expect(duplicateBudget.body.budget.amountCents).toBe("15000");

    const recurrence = await owner.agent.post("/api/v1/finance/recurrences")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        entryType: "expense", amountCents: 500, currency: "EUR", category: "utilities",
        description: "Monthly electricity", frequency: "monthly", nextOccurrenceOn: previousMonthStartIso,
      }).expect(201);
    const generated = await owner.agent.post(`/api/v1/finance/recurrences/${recurrence.body.recurrence.id}/generate`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(200);
    expect(generated.body.generated).toBe(2);
    expect(generated.body.nextOccurrenceOn).toBe(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1)).toISOString().slice(0, 10));
    const repeat = await owner.agent.post(`/api/v1/finance/recurrences/${recurrence.body.recurrence.id}/generate`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(200);
    expect(repeat.body.generated).toBe(0);

    const budgets = await owner.agent.get(`/api/v1/finance/budgets?period=month&year=${today.getUTCFullYear()}&month=${today.getUTCMonth() + 1}`).expect(200);
    expect(budgets.body.budgets[0].spentCents).toBe("1700");
    const profitability = await owner.agent.get("/api/v1/finance/profitability").expect(200);
    expect(profitability.body.marginCents).toBe("2800");
    expect(profitability.body.animals).toContainEqual(expect.objectContaining({ id: animal.id, marginCents: "3800" }));
    expect(profitability.body.reproductionCycles).toContainEqual(expect.objectContaining({ id: cycle.id, marginCents: "3800" }));
    expect(profitability.body.clutches).toContainEqual(expect.objectContaining({ id: clutch.id, marginCents: "3800" }));
    expect(profitability.body.offspringBatches).toContainEqual(expect.objectContaining({ id: batch.id, marginCents: "3800" }));

    const csv = await owner.agent.get("/api/v1/finance/export.csv").expect(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).toContain("Incubation supplies");
    expect(csv.text).toContain("offspring_batch_id");

    expect((await other.agent.get("/api/v1/finance/budgets").expect(200)).body.budgets).toHaveLength(0);
    expect((await other.agent.get("/api/v1/finance/recurrences").expect(200)).body.recurrences).toHaveLength(0);
    await other.agent.post(`/api/v1/finance/recurrences/${recurrence.body.recurrence.id}/generate`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf).send({}).expect(404);
  });

  it("includes the full local calendar day when filtering feeding sessions by date", async () => {
    const owner = await account();
    const animal = await prisma.animal.create({
      data: { userId: owner.userId, name: "Date filter animal", species: "Python regius" },
    });
    await prisma.feedingSession.create({
      data: {
        userId: owner.userId,
        performedAt: new Date("2026-10-20T10:00:00.000Z"),
        entries: { create: [{ animalId: animal.id, outcome: "ate" }] },
      },
    });

    const result = await owner.agent.get(
      `/api/v1/feeding-sessions?animalId=${animal.id}&from=2026-10-20&to=2026-10-20`,
    ).expect(200);
    expect(result.body.sessions).toHaveLength(1);
    expect(result.body.pagination.total).toBe(1);
  });

  it("paginates animal history beyond 100 records and reports exact totals", async () => {
    const owner = await account();
    const animal = await prisma.animal.create({
      data: { userId: owner.userId, name: "Long history", species: "Python regius" },
    });
    await prisma.weightMeasurement.createMany({
      data: Array.from({ length: 101 }, (_, index) => ({
        animalId: animal.id,
        measuredAt: new Date(Date.UTC(2026, 0, 1, 0, index)),
        weightG: 100 + index,
      })),
    });

    const page = await owner.agent.get(`/api/v1/animals/${animal.id}/history?page=5&pageSize=25`).expect(200);
    expect(page.body.items).toHaveLength(1);
    expect(page.body.items[0].type).toBe("weight");
    expect(page.body.pagination).toMatchObject({
      page: 5,
      pageSize: 25,
      total: 101,
      totalPages: 5,
      truncated: false,
    });
  });

  it("matches care-import animal identifiers without regard to letter case", async () => {
    const owner = await account();
    const animal = await prisma.animal.create({
      data: { userId: owner.userId, name: "Case-insensitive import", identifier: "ROCCO-123", species: "Python regius" },
    });
    const csv = "animalIdentifier,measuredAt,weightG\nrocco-123,2026-10-20T12:00:00Z,420\n";
    const preview = await owner.agent.post("/api/v1/imports?entity=weights")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv").send(Buffer.from(csv, "utf8")).expect(201);

    expect(preview.body.validRows).toBe(1);
    expect(preview.body.invalidRows).toBe(0);

    await owner.agent.post("/api/v1/imports/" + preview.body.importId + "/confirm")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(202);
    await dispatchImportJob(preview.body.importId);
    const importStatus = await owner.agent.get("/api/v1/imports/" + preview.body.importId).expect(200);
    expect(importStatus.body.status).toBe("completed");
    const measurement = await prisma.weightMeasurement.findFirstOrThrow({
      where: { animalId: animal.id, weightG: 420 },
    });
    expect(measurement.animalId).toBe(animal.id);
  });

  it("exports private data as a downloadable ZIP, controls document attachments, and reports unconfigured billing", async () => {
    const owner = await account();
    const animal = await prisma.animal.create({ data: { userId: owner.userId, name: "Export animal", species: "Python regius" } });
    await prisma.animal.create({
      data: { userId: owner.userId, name: "  =HYPERLINK(\"https://evil.example\")", species: "Python regius" },
    });
    const uploaded = await owner.agent.post("/api/v1/documents")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "application/pdf").set("X-Document-Name", "records.pdf")
      .set("X-Document-Category", "records").set("X-Animal-Id", animal.id)
      .send(pdf).expect(201);
    const documentPath = `documents/${uploaded.body.document.id}_records.pdf`;
    const getZip = async (path: string) => owner.agent.get(path).buffer(true).parse((response, callback) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
      response.on("end", () => callback(null, Buffer.concat(chunks)));
    }).expect(200);

    const noDocumentFiles = await owner.agent.post("/api/v1/exports")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({ includeDocuments: false }).expect(202);
    expect(noDocumentFiles.body.export.status).toBe("pending");
    await dispatchExportJob(noDocumentFiles.body.export.id);
    const noDocumentStatus = await owner.agent.get("/api/v1/exports/" + noDocumentFiles.body.export.id).expect(200);
    expect(noDocumentStatus.body.ready).toBe(true);
    const noDocZip = Buffer.from((await getZip(noDocumentFiles.body.downloadPath)).body as Buffer);
    expect(noDocZip.subarray(0, 2).toString("hex")).toBe("504b");
    expect(noDocZip.includes(Buffer.from("documents.csv"))).toBe(true);
    expect(noDocZip.includes(Buffer.from("finance_entries.csv"))).toBe(true);
    expect(noDocZip.includes(Buffer.from("finance_budgets.csv"))).toBe(true);
    expect(noDocZip.includes(Buffer.from("finance_recurrences.csv"))).toBe(true);
    expect(noDocZip.includes(Buffer.from("'  =HYPERLINK("))).toBe(true);
    expect(noDocZip.includes(Buffer.from(documentPath))).toBe(false);

    const accountExport = await owner.agent.post("/api/v1/account/export")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({ includeDocuments: false }).expect(202);
    await dispatchExportJob(accountExport.body.export.id);
    const accountExportStatus = await owner.agent.get("/api/v1/exports/" + accountExport.body.export.id).expect(200);
    expect(accountExportStatus.body.ready).toBe(true);
    const accountExportZip = Buffer.from((await getZip(accountExport.body.downloadPath)).body as Buffer);
    expect(accountExportZip.subarray(0, 2).toString("hex")).toBe("504b");

    const withDocumentFiles = await owner.agent.post("/api/v1/exports")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({ includeDocuments: true }).expect(202);
    await dispatchExportJob(withDocumentFiles.body.export.id);
    const withDocumentStatus = await owner.agent.get("/api/v1/exports/" + withDocumentFiles.body.export.id).expect(200);
    expect(withDocumentStatus.body.ready).toBe(true);
    const withDocZip = Buffer.from((await getZip(withDocumentFiles.body.downloadPath)).body as Buffer);
    expect(withDocZip.includes(Buffer.from("documents.csv"))).toBe(true);
    expect(withDocZip.includes(Buffer.from(documentPath))).toBe(true);

    const billing = await owner.agent.get("/api/v1/billing/subscription").expect(200);
    expect(billing.body.subscription).toBeNull();
    expect(billing.body.entitlements.paidSubscription).toBe(false);
    const noCredentials = await owner.agent.post("/api/v1/billing/checkout")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(503);
    expect(noCredentials.body.code).toBe("BILLING_NOT_CONFIGURED");
  });

  it("enforces account ownership for inventory, finance, documents, shares, genetic traits and preferences", async () => {
    const owner = await account();
    const other = await account();
    const animal = await prisma.animal.create({
      data: { userId: owner.userId, name: "Owner-only animal", species: "Python regius", notes: "Private owner note" },
    });
    const otherAnimal = await prisma.animal.create({
      data: { userId: other.userId, name: "Other account animal", species: "Boa constrictor" },
    });

    // Inventory list, item detail, updates, stock movements and archive action.
    const inventory = await owner.agent.post("/api/v1/inventory/items")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ name: "Owner food stock", category: "food", unit: "pcs", quantityOnHand: 2, minimumQuantity: 1 })
      .expect(201);
    const itemId = inventory.body.item.id as string;
    const otherInventory = await other.agent.get("/api/v1/inventory/items?active=all").expect(200);
    expect(otherInventory.body.items.some((item: { id: string }) => item.id === itemId)).toBe(false);
    await other.agent.get(`/api/v1/inventory/items/${itemId}`).expect(404);
    await other.agent.patch(`/api/v1/inventory/items/${itemId}`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .send({ name: "Stolen inventory item" }).expect(404);
    await other.agent.post(`/api/v1/inventory/items/${itemId}/movements`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .send({ movementType: "in", quantity: 1, occurredAt: "2026-10-28T10:00:00.000Z" }).expect(404);
    await other.agent.get(`/api/v1/inventory/items/${itemId}/movements`).expect(404);
    await other.agent.post(`/api/v1/inventory/items/${itemId}/archive`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .send({}).expect(404);

    // Finance collection and direct ID operations.
    const finance = await owner.agent.post("/api/v1/finance/entries")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ entryType: "expense", occurredOn: "2026-10-20", amountCents: 990, currency: "EUR", category: "food", description: "Owner-only expense" })
      .expect(201);
    const financeId = finance.body.entry.id as string;
    const otherFinance = await other.agent.get("/api/v1/finance/entries").expect(200);
    expect(otherFinance.body.entries.some((entry: { id: string }) => entry.id === financeId)).toBe(false);
    await other.agent.patch(`/api/v1/finance/entries/${financeId}`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .send({ description: "Unauthorized edit" }).expect(404);
    await other.agent.delete(`/api/v1/finance/entries/${financeId}`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf).expect(404);

    // Private documents and their public-share control plane remain owner-only.
    const upload = await owner.agent.post("/api/v1/documents")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "application/pdf")
      .set("X-Document-Name", "owner-private.pdf")
      .set("X-Document-Category", "records")
      .set("X-Animal-Id", animal.id)
      .send(pdf).expect(201);
    const documentId = upload.body.document.id as string;
    const otherDocuments = await other.agent.get("/api/v1/documents").expect(200);
    expect(otherDocuments.body.documents.some((document: { id: string }) => document.id === documentId)).toBe(false);
    await other.agent.get(`/api/v1/documents/${documentId}/download`).expect(404);
    await other.agent.patch(`/api/v1/documents/${documentId}`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .send({ note: "Unauthorized edit" }).expect(404);
    await other.agent.delete(`/api/v1/documents/${documentId}`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf).expect(404);

    const share = await owner.agent.post(`/api/v1/animals/${animal.id}/public-share`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ visibleFields: ["species"], isEnabled: true }).expect(201);
    await other.agent.get(`/api/v1/animals/${animal.id}/public-share`).expect(404);
    await other.agent.patch(`/api/v1/public-shares/${share.body.share.id}`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .send({ revoke: true }).expect(404);
    const ownerShare = await owner.agent.get(`/api/v1/animals/${animal.id}/public-share`).expect(200);
    expect(ownerShare.body.share.isEnabled).toBe(true);

    // Genetic-trait records are child resources: ownership must be inherited
    // from the parent animal, and source animals must belong to the same user.
    const sourceAnimal = await prisma.animal.create({
      data: { userId: owner.userId, name: "Genetic source animal", species: "Python regius", identifier: "GENETIC-SOURCE-1" },
    });
    const trait = await owner.agent.post(`/api/v1/animals/${animal.id}/genetic-traits`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        traitName: "Pastel",
        traitValue: "Visual",
        sourceAnimalId: sourceAnimal.id,
        confidenceNote: "Breeder records, high confidence",
      }).expect(201);
    const traitId = trait.body.trait.id as string;
    expect(trait.body.trait.sourceAnimal).toMatchObject({
      id: sourceAnimal.id,
      name: "Genetic source animal",
      identifier: "GENETIC-SOURCE-1",
    });
    const updatedTrait = await owner.agent.patch(`/api/v1/genetic-traits/${traitId}`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        traitName: "Pastel proven",
        traitValue: "Het",
        sourceAnimalId: sourceAnimal.id,
        confidenceNote: "Updated origin note",
      }).expect(200);
    expect(updatedTrait.body.trait).toMatchObject({
      traitName: "Pastel proven",
      traitValue: "Het",
      sourceAnimalId: sourceAnimal.id,
      confidenceNote: "Updated origin note",
      sourceAnimal: { id: sourceAnimal.id, name: "Genetic source animal" },
    });
    await other.agent.get(`/api/v1/animals/${animal.id}/genetic-traits`).expect(404);
    await other.agent.patch(`/api/v1/genetic-traits/${traitId}`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .send({ traitValue: "Overwritten" }).expect(404);
    await other.agent.delete(`/api/v1/genetic-traits/${traitId}`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf).expect(404);
    const invalidSource = await other.agent.post(`/api/v1/animals/${otherAnimal.id}/genetic-traits`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .send({ traitName: "Source", traitValue: "Unknown", sourceAnimalId: animal.id }).expect(404);
    expect(invalidSource.body.code).toBe("ANIMAL_NOT_FOUND");

    // Account preferences are separate rows, never a shared global setting.
    await owner.agent.patch("/api/v1/account/preferences")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ theme: "dark", weightUnit: "kg" }).expect(200);
    const otherPreferences = await other.agent.get("/api/v1/account/preferences").expect(200);
    expect(otherPreferences.body.preferences.theme).toBe("system");
    expect(otherPreferences.body.preferences.weightUnit).toBe("g");

    // The denied requests above must not have changed or removed owner's data.
    const stillThere = await owner.agent.get(`/api/v1/inventory/items/${itemId}`).expect(200);
    expect(Number(stillThere.body.item.quantityOnHand)).toBe(2);
    const ownerFinance = await owner.agent.get("/api/v1/finance/entries?page=1&pageSize=100").expect(200);
    expect(ownerFinance.body.entries.some((entry: { id: string }) => entry.id === financeId)).toBe(true);
    await owner.agent.get(`/api/v1/documents/${documentId}/download`).expect(200);
    const ownerTraits = await owner.agent.get(`/api/v1/animals/${animal.id}/genetic-traits`).expect(200);
    expect(ownerTraits.body.traits.map((item: { id: string }) => item.id)).toContain(traitId);
    await owner.agent.delete(`/api/v1/genetic-traits/${traitId}`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).expect(204);
    const traitsAfterDelete = await owner.agent.get(`/api/v1/animals/${animal.id}/genetic-traits`).expect(200);
    expect(traitsAfterDelete.body.traits).toHaveLength(0);
  });


  it("tracks supplier purchases, consumes dated lots FEFO, counts physical stock and rolls back failed feedings", async () => {
    const owner = await account();
    const other = await account();
    const supplier = await owner.agent.post("/api/v1/inventory/suppliers")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ name: "Frozen Prey Ltd", email: "sales@example.com" }).expect(201);
    const supplierId = supplier.body.supplier.id as string;
    await owner.agent.patch("/api/v1/inventory/suppliers/" + supplierId)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ phone: "+390000000" }).expect(200);
    await other.agent.patch("/api/v1/inventory/suppliers/" + supplierId)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .send({ name: "cross-account" }).expect(404);

    const itemResponse = await owner.agent.post("/api/v1/inventory/items")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ name: "Frozen mice FEFO", category: "food", unit: "pcs", quantityOnHand: 0, minimumQuantity: 1 })
      .expect(201);
    const itemId = itemResponse.body.item.id as string;
    const purchase = async (lotCode: string, quantity: number, expiresAt: string) => {
      const response = await owner.agent.post(`/api/v1/inventory/items/${itemId}/lots`)
        .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
        .send({ supplierId, lotCode, quantity, unitCostCents: 125, purchasedAt: "2026-11-01T10:00:00.000Z", expiresAt })
        .expect(201);
      return response.body.lot.id as string;
    };
    const firstLot = await purchase("EARLIEST", 2, "2026-12-01");
    const secondLot = await purchase("LATER", 4, "2027-01-01");
    expect(Number((await prisma.inventoryItem.findUniqueOrThrow({ where: { id: itemId } })).quantityOnHand)).toBe(6);

    const animal = await prisma.animal.create({ data: { userId: owner.userId, name: "FEFO animal", species: "Python regius" } });
    const feed = await owner.agent.post("/api/v1/feeding-sessions")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ performedAt: "2026-11-10T10:00:00.000Z", entries: [{ animalId: animal.id, outcome: "ate", preyState: "thawed", inventoryItemId: itemId, inventoryQuantity: 3 }] })
      .expect(201);
    expect(feed.body.session).toBeDefined();
    const first = await prisma.inventoryLot.findUniqueOrThrow({ where: { id: firstLot } });
    const second = await prisma.inventoryLot.findUniqueOrThrow({ where: { id: secondLot } });
    expect(Number(first.quantityRemaining)).toBe(0);
    expect(Number(second.quantityRemaining)).toBe(3);
    const lotMovements = await prisma.stockMovement.findMany({ where: { itemId, movementType: "out" } });
    expect(lotMovements.map((movement) => movement.lotId).sort()).toEqual([firstLot, secondLot].sort());

    const sessionsBeforeFailure = await prisma.feedingSession.count({ where: { userId: owner.userId } });
    await owner.agent.post("/api/v1/feeding-sessions")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ performedAt: "2026-11-11T10:00:00.000Z", entries: [{ animalId: animal.id, outcome: "ate", inventoryItemId: itemId, inventoryQuantity: 99 }] })
      .expect(409);
    expect(await prisma.feedingSession.count({ where: { userId: owner.userId } })).toBe(sessionsBeforeFailure);
    expect(Number((await prisma.inventoryItem.findUniqueOrThrow({ where: { id: itemId } })).quantityOnHand)).toBe(3);
    expect(Number((await prisma.inventoryLot.findUniqueOrThrow({ where: { id: secondLot } })).quantityRemaining)).toBe(3);

    await owner.agent.patch(`/api/v1/inventory/items/${itemId}/lots/${secondLot}`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ lotCode: "LATER-EDITED", expiresAt: "2027-02-01" }).expect(200);
    await owner.agent.post(`/api/v1/inventory/items/${itemId}/lots/${secondLot}/count`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ countedQuantity: 2.5, occurredAt: "2026-11-12T10:00:00.000Z", notes: "Physical count" }).expect(200);
    expect(Number((await prisma.inventoryItem.findUniqueOrThrow({ where: { id: itemId } })).quantityOnHand)).toBe(2.5);
    expect(await prisma.stockMovement.count({ where: { itemId, lotId: secondLot, movementType: "adjustment" } })).toBe(1);
    await owner.agent.delete(`/api/v1/inventory/items/${itemId}/lots/${secondLot}`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).expect(409);

    const emptyLot = await purchase("UNUSED", 1, "2027-03-01");
    await owner.agent.delete(`/api/v1/inventory/items/${itemId}/lots/${emptyLot}`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).expect(204);
    expect(Number((await prisma.inventoryItem.findUniqueOrThrow({ where: { id: itemId } })).quantityOnHand)).toBe(2.5);
    await owner.agent.delete("/api/v1/inventory/suppliers/" + supplierId)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).expect(204);
    expect((await prisma.inventoryLot.findUniqueOrThrow({ where: { id: secondLot } })).supplierId).toBeNull();
  });

  it("records fish feedings by aquarium or population and tracks fry growth, losses and individual conversion", async () => {
    const owner = await account(["fish"]);
    const other = await account(["fish"]);
    const aquariumResponse = await owner.agent.post("/api/v1/aquariums")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ name: "Fry nursery", waterType: "freshwater", volumeLiters: 80 })
      .expect(201);
    const aquariumId = aquariumResponse.body.aquarium.id as string;

    await owner.agent.post(`/api/v1/aquariums/${aquariumId}/population-movements`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ movementType: "introduction", speciesKey: "poecilia-reticulata", commonName: "Guppy", scientificName: "Poecilia reticulata", quantity: 20, occurredAt: "2026-12-01T10:00:00.000Z" })
      .expect(201);
    const population = await prisma.aquariumPopulation.findFirstOrThrow({ where: { aquariumId, speciesKey: "poecilia-reticulata" } });

    const feed = await owner.agent.post(`/api/v1/aquariums/${aquariumId}/feeding-records`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ populationId: population.id, performedAt: "2026-12-02T08:00:00.000Z", feedType: "Artemia", quantity: 2.5, unit: "g", notes: "Morning feeding" })
      .expect(201);
    expect(feed.body.record.population.id).toBe(population.id);
    expect((await owner.agent.get(`/api/v1/aquariums/${aquariumId}/feeding-records`).expect(200)).body.records).toHaveLength(1);
    await other.agent.get(`/api/v1/aquariums/${aquariumId}/feeding-records`).expect(404);

    const reproduction = await owner.agent.post(`/api/v1/aquariums/${aquariumId}/reproductions`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        speciesKey: "poecilia-reticulata", commonName: "Guppy",
        startedAt: "2026-11-20T08:00:00.000Z", spawnedAt: "2026-11-25T08:00:00.000Z",
        hatchedAt: "2026-12-01T08:00:00.000Z", eggsCount: 20, hatchedCount: 16,
        survivingCount: 12, notes: "First fry batch",
      })
      .expect(201);
    const reproductionId = reproduction.body.reproduction.id as string;
    const batchesResponse = await owner.agent.get(`/api/v1/aquariums/${aquariumId}/fry-batches`).expect(200);
    expect(batchesResponse.body.batches).toHaveLength(1);
    const batchId = batchesResponse.body.batches[0].id as string;
    expect(batchesResponse.body.batches[0]).toMatchObject({ reproductionId, initialCount: 12, currentCount: 12, stage: "larvae" });

    await owner.agent.post(`/api/v1/aquariums/${aquariumId}/fry-batches/${batchId}/observations`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ recordedAt: "2026-12-03T08:00:00.000Z", averageLengthMm: 5.2, averageWeightG: 0.03, notes: "First growth check" })
      .expect(201);
    await owner.agent.post(`/api/v1/aquariums/${aquariumId}/fry-batches/${batchId}/losses`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ lostAt: "2026-12-03T09:00:00.000Z", count: 2, reason: "Natural losses" })
      .expect(201);
    const conversion = await owner.agent.post(`/api/v1/aquariums/${aquariumId}/fry-batches/${batchId}/convert`)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ count: 3, namePrefix: "Guppy fry" })
      .expect(201);
    expect(conversion.body.convertedCount).toBe(3);
    expect(conversion.body.animals).toHaveLength(3);

    const finalBatch = (await owner.agent.get(`/api/v1/aquariums/${aquariumId}/fry-batches`).expect(200)).body.batches[0];
    expect(finalBatch).toMatchObject({ initialCount: 12, currentCount: 7, lostCount: 2, convertedCount: 3 });
    expect(finalBatch.observations).toHaveLength(1);
    expect(finalBatch.losses).toHaveLength(1);
    expect(finalBatch.individuals).toHaveLength(3);
    await other.agent.patch(`/api/v1/aquariums/${aquariumId}/fry-batches/${batchId}`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .send({ stage: "juvenile" })
      .expect(404);
  });

  it("creates and tracks individual puppies from a completed companion delivery", async () => {
    const owner = await account(["dogs_cats"]);
    const other = await account(["dogs_cats"]);
    const mother = await prisma.animal.create({ data: { userId: owner.userId, name: "Mother", species: "Labrador", category: "dogs_cats", sex: "female" }, select: { id: true } });
    const father = await prisma.animal.create({ data: { userId: owner.userId, name: "Father", species: "Labrador", category: "dogs_cats", sex: "male" }, select: { id: true } });
    const response = await owner.agent.post("/api/v1/companion-reproductions")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ femaleAnimalId: mother.id, maleAnimalId: father.id, matedAt: "2026-08-01", pregnancyConfirmedAt: "2026-09-01", deliveredAt: "2026-11-03", status: "delivered", totalBorn: 2, liveBorn: 2, stillborn: 0 })
      .expect(201);
    const reproductionId = response.body.record.id as string;
    const listed = await owner.agent.get("/api/v1/companion-litters").expect(200);
    expect(listed.body.litters).toHaveLength(1);
    const litterId = listed.body.litters[0].id as string;
    const puppies = listed.body.litters[0].puppies;
    expect(puppies).toHaveLength(2);
    await other.agent.get("/api/v1/companion-litters/" + litterId).expect(404);
    const puppyId = puppies[0].id as string;
    await owner.agent.patch("/api/v1/companion-litter-puppies/" + puppyId)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ name: "Luna", sex: "female", stage: "socialization", birthWeightG: 380 })
      .expect(200);
    await owner.agent.post("/api/v1/companion-litter-puppies/" + puppyId + "/weights")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ measuredAt: "2026-11-10T08:00:00.000Z", weightG: 920 })
      .expect(201);
    await owner.agent.post("/api/v1/companion-litter-puppies/" + puppyId + "/events")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ occurredAt: "2026-11-12T10:00:00.000Z", kind: "vet_visit", title: "First visit" })
      .expect(201);
    const converted = await owner.agent.post("/api/v1/companion-litter-puppies/" + puppyId + "/convert")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({})
      .expect(201);
    expect(converted.body.animal).toMatchObject({ name: "Luna", category: "dogs_cats", sex: "female", motherAnimalId: mother.id, fatherAnimalId: father.id });
    await owner.agent.post("/api/v1/companion-litter-puppies/" + puppyId + "/convert")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf).send({}).expect(409);
    await owner.agent.patch("/api/v1/companion-reproductions/" + reproductionId)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ liveBorn: 0 }).expect(409);
    const detail = await owner.agent.get("/api/v1/companion-litters/" + litterId).expect(200);
    expect(detail.body.litter.puppies[0].animal.id).toBe(converted.body.animal.id);
    expect(detail.body.litter.puppies[0].weights).toHaveLength(1);
    expect(detail.body.litter.puppies[0].events).toHaveLength(1);
  });

  it("emails a daily inventory digest when only operational email is enabled", async () => {
    const owner = await account();
    await prisma.notificationPreferences.create({
      data: { userId: owner.userId, inAppEnabled: false, pushEnabled: false, serviceEmailEnabled: true },
    });
    await prisma.inventoryItem.create({
      data: { userId: owner.userId, name: "Email-only inventory food", category: "food", unit: "pcs", quantityOnHand: 0, minimumQuantity: 2 },
    });

    const now = new Date("2026-11-17T12:00:00.000Z");
    const result = await dispatchInventoryNotifications(now);
    expect(result.created).toBeGreaterThanOrEqual(1);
    const attempt = await prisma.emailDeliveryAttempt.findFirstOrThrow({
      where: { userId: owner.userId, emailKind: "inventory_daily_digest" },
    });
    expect(attempt.requiresOptIn).toBe(true);
    expect(attempt.preferenceCategory).toBe("inventory");

    const messages: Array<{ to: string; subject: string; html: string }> = [];
    const delivery = await dispatchEmailDeliveryBatch(now, { async send(message) { messages.push(message); } }, owner.userId);
    expect(delivery.sent).toBe(1);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.subject).toContain("inventario");
    expect(messages[0]?.html).toContain("Email-only inventory food");
  });

  it("creates persistent idempotent inventory notifications for low stock and expiry", async () => {
    const owner = await account();
    const item = await prisma.inventoryItem.create({
      data: { userId: owner.userId, name: "Notification food", category: "food", unit: "pcs", quantityOnHand: 0, minimumQuantity: 2 },
    });
    const lot = await prisma.inventoryLot.create({
      data: { itemId: item.id, lotCode: "EXPIRING", quantityReceived: 2, quantityRemaining: 2, purchasedAt: new Date("2026-11-01T00:00:00.000Z"), expiresAt: new Date("2026-11-20T00:00:00.000Z") },
    });
    const now = new Date("2026-11-16T12:00:00.000Z");
    const first = await dispatchInventoryNotifications(now);
    expect(first.created).toBeGreaterThanOrEqual(2);
    const count = await prisma.notification.count({ where: { userId: owner.userId, category: "inventory" } });
    const second = await dispatchInventoryNotifications(now);
    expect(second.created).toBe(0);
    expect(await prisma.notification.count({ where: { userId: owner.userId, category: "inventory" } })).toBe(count);
    expect(await prisma.notification.findFirst({ where: { userId: owner.userId, category: "inventory", targetPath: { contains: lot.id } } })).not.toBeNull();
  });

});
