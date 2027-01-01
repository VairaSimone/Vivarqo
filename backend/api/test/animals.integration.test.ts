import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import { dispatchImportJob } from "../src/modules/domain/data-jobs-worker.js";

const integrationEnabled = process.env.RUN_DB_INTEGRATION === "true";
const origin = "http://localhost:5173";
const password = "Correct-Horse-Battery-42!";

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeZip(files: Array<{ name: string; data: string }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let localOffset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, "utf8");
    const data = Buffer.from(file.data, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(localOffset, 42);
    centrals.push(central, name);
    localOffset += local.length + name.length + data.length;
  }
  const centralBuffer = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuffer.length, 12);
  eocd.writeUInt32LE(localOffset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, centralBuffer, eocd]);
}

function makeXlsx(rows: string[][]): Buffer {
  const columnName = (column: number) => {
    let result = "";
    let value = column + 1;
    while (value > 0) {
      const remainder = (value - 1) % 26;
      result = String.fromCharCode(65 + remainder) + result;
      value = Math.floor((value - 1) / 26);
    }
    return result;
  };
  const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const sheetRows = rows.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) =>
      `<c r="${columnName(columnIndex)}${rowIndex + 1}" t="inlineStr"><is><t>${escape(value)}</t></is></c>`,
    ).join("");
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join("");
  return makeZip([
    {
      name: "xl/workbook.xml",
      data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Animals" sheetId="1" r:id="rId1"/></sheets></workbook>',
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    },
    {
      name: "xl/worksheets/sheet1.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`,
    },
  ]);
}

describe.skipIf(!integrationEnabled)("Animals and care records PostgreSQL integration", () => {
  const userIds: string[] = [];
  const agents: Array<ReturnType<typeof request.agent>> = [];
  let app: Express;

  beforeAll(() => {
    app = createApp({ checkDatabase: async () => undefined });
  });

  afterAll(async () => {
    if (userIds.length) {
      const sessions = await prisma.feedingSession.findMany({ where: { userId: { in: userIds } }, select: { id: true } });
      const sessionIds = sessions.map((session) => session.id);
      await prisma.feedingEntry.deleteMany({ where: { sessionId: { in: sessionIds } } });
      await prisma.feedingSession.deleteMany({ where: { userId: { in: userIds } } });
      const animals = await prisma.animal.findMany({ where: { userId: { in: userIds } }, select: { id: true } });
      const animalIds = animals.map((animal) => animal.id);
      await prisma.weightMeasurement.deleteMany({ where: { animalId: { in: animalIds } } });
      await prisma.shedRecord.deleteMany({ where: { animalId: { in: animalIds } } });
      await prisma.animalNote.deleteMany({ where: { animalId: { in: animalIds } } });
      await prisma.publicShare.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.importJob.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.auditEvent.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.animal.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.$disconnect();
  });

  async function account() {
    const email = `animals-${randomUUID()}@example.com`;
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 }),
        displayName: "Animal Integration",
        emailVerifiedAt: new Date(),
        accountConfiguration: { create: { animalCategories: ["reptiles"] } },
      },
    });
    userIds.push(user.id);
    const agent = request.agent(app);
    agents.push(agent);
    const csrf = (await agent.get("/api/v1/auth/csrf")).body.csrfToken as string;
    const login = await agent
      .post("/api/v1/auth/login")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({ email, password });
    expect(login.status).toBe(200);
    return { userId: user.id, agent, csrf };
  }

  async function createAnimal(accountInfo: Awaited<ReturnType<typeof account>>, name: string, identifier = `id-${randomUUID()}`) {
    const result = await accountInfo.agent
      .post("/api/v1/animals")
      .set("Origin", origin)
      .set("X-CSRF-Token", accountInfo.csrf)
      .send({
        name, species: "Python regius", category: "reptiles", identifier, sex: "female",
        domainProfile: { brumation: "not_applicable" },
      });
    expect(result.status).toBe(201);
    return result.body.animal as { id: string; name: string; identifier: string };
  }

  it("prints batches of internal or public QR labels without crossing account boundaries", async () => {
    const owner=await account();
    const other=await account();
    const first=await createAnimal(owner,"QR batch alpha");
    const second=await createAnimal(owner,"QR batch beta");
    const foreign=await createAnimal(other,"QR batch foreign");

    const internal=await owner.agent.post("/api/v1/animals/qr/bulk")
      .set("Origin",origin).set("X-CSRF-Token",owner.csrf)
      .send({animalIds:[first.id,second.id],kind:"internal"}).expect(200);
    expect(internal.body).toMatchObject({kind:"internal"});
    expect(internal.body.items).toHaveLength(2);
    expect(internal.body.items.map((item:{animalId:string})=>item.animalId)).toEqual([first.id,second.id]);
    expect(internal.body.items.map((item:{path:string})=>item.path)).toEqual([
      expect.stringMatching(/^\/animals\/qr\/[A-Za-z0-9_-]{32}$/),
      expect.stringMatching(/^\/animals\/qr\/[A-Za-z0-9_-]{32}$/),
    ]);
    expect(internal.body.items[0].path).not.toBe(internal.body.items[1].path);
    expect(await prisma.animal.count({where:{id:{in:[first.id,second.id]},qrToken:{not:null}}})).toBe(2);

    await owner.agent.post("/api/v1/animals/qr/bulk")
      .set("Origin",origin).set("X-CSRF-Token",owner.csrf)
      .send({animalIds:[first.id,first.id]}).expect(400);
    await other.agent.post("/api/v1/animals/qr/bulk")
      .set("Origin",origin).set("X-CSRF-Token",other.csrf)
      .send({animalIds:[first.id,foreign.id]}).expect(404);
    await owner.agent.post("/api/v1/animals/qr/bulk")
      .set("Origin",origin).set("X-CSRF-Token",owner.csrf)
      .send({animalIds:[first.id,second.id],kind:"public"}).expect(409)
      .expect((response)=>expect(response.body.code).toBe("PUBLIC_QR_UNAVAILABLE"));

    await prisma.publicShare.create({data:{
      userId:owner.userId,animalId:first.id,slug:"qr-bulk-"+randomUUID().replace(/-/g,""),
      isEnabled:true,visibleFields:["name","species"]
    }});
    await prisma.publicShare.create({data:{
      userId:owner.userId,animalId:second.id,slug:"qr-bulk-"+randomUUID().replace(/-/g,""),
      isEnabled:true,visibleFields:["name"]
    }});
    const publicBatch=await owner.agent.post("/api/v1/animals/qr/bulk")
      .set("Origin",origin).set("X-CSRF-Token",owner.csrf)
      .send({animalIds:[first.id,second.id],kind:"public"}).expect(200);
    expect(publicBatch.body.items[0].path).toMatch(/^\/public\/animals\//);
    expect(publicBatch.body.items[0].visibleFields).toEqual(["name","species"]);
    expect(publicBatch.body.items[1].visibleFields).toEqual(["name"]);
    expect(publicBatch.body.items[0]).not.toHaveProperty("notes");
    expect(publicBatch.body.items[0]).not.toHaveProperty("healthRecords");
    expect(publicBatch.body.items[0]).not.toHaveProperty("location");
  });

  it("omits internal BigInt photo storage metadata from animal list and detail responses", async () => {
    const owner = await account();
    const animal = await createAnimal(owner, "Photographed animal");

    await prisma.animal.update({
      where: { id: animal.id },
      data: {
        photoKey: "animal-photos/integration-photo.jpg",
        photoSizeBytes: 128n,
      },
    });

    const list = await owner.agent
      .get("/api/v1/animals?page=1&pageSize=1&status=all")
      .expect(200);
    expect(list.body.animals).toHaveLength(1);
    expect(list.body.animals[0]).toMatchObject({
      id: animal.id,
      photoUrl: expect.stringContaining(`/animals/${animal.id}/photo?`),
    });
    expect(list.body.animals[0]).not.toHaveProperty("photoSizeBytes");

    const detail = await owner.agent.get(`/api/v1/animals/${animal.id}`).expect(200);
    expect(detail.body.animal).toMatchObject({ id: animal.id });
    expect(detail.body.animal).not.toHaveProperty("photoSizeBytes");
  });

  it("creates, searches, filters, edits and archives animals without exposing other accounts", async () => {
    const owner = await account();
    const other = await account();
    const animal = await createAnimal(owner, "Nala", "NALA-1");
    const otherAnimal = await createAnimal(other, "Nala", "NALA-1");

    const search = await owner.agent.get("/api/v1/animals?q=NALA-1").expect(200);
    expect(search.body.animals.map((item: { id: string }) => item.id)).toContain(animal.id);
    expect(search.body.animals.map((item: { id: string }) => item.id)).not.toContain(otherAnimal.id);

    const hidden = await other.agent.get(`/api/v1/animals/${animal.id}`).expect(404);
    expect(hidden.body.code).toBe("ANIMAL_NOT_FOUND");

    const edited = await owner.agent
      .patch(`/api/v1/animals/${animal.id}`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({ locationLabel: "Rack A" })
      .expect(200);
    expect(edited.body.animal.locationLabel).toBe("Rack A");

    await owner.agent
      .post(`/api/v1/animals/${animal.id}/archive`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({})
      .expect(200);
    const active = await owner.agent.get("/api/v1/animals").expect(200);
    expect(active.body.animals.some((item: { id: string }) => item.id === animal.id)).toBe(false);
    const archived = await owner.agent.get("/api/v1/animals?status=archived").expect(200);
    expect(archived.body.animals.some((item: { id: string }) => item.id === animal.id)).toBe(true);
  });

  it("exports a private dossier without creating or widening a public share", async () => {
    const owner = await account();
    const other = await account();
    const animal = await createAnimal(owner, "Dossier animal", "DOSSIER-01");

    const dossier = await owner.agent.get(`/api/v1/animals/${animal.id}/dossier`).expect(200);
    expect(dossier.body.animal).toMatchObject({ id: animal.id, name: "Dossier animal", species: "Python regius" });
    expect(dossier.body.publicShare).toBeNull();
    expect(dossier.body.recordLimits).toMatchObject({ feedings: 100, weights: 100, sheds: 100, documents: 100, healthRecords: 100, geneticTraits: 100, ancestors: 6 });
    expect(await prisma.publicShare.findFirst({ where: { userId: owner.userId, animalId: animal.id } })).toBeNull();

    await other.agent.get(`/api/v1/animals/${animal.id}/dossier`).expect(404);
  });

  it("searches the species catalogue and creates animal identity, location and growth history atomically", async () => {
    const owner = await account();
    const other = await account();

    const scientificSearch = await owner.agent.get("/api/v1/species?q=Python%20regius&category=reptiles").expect(200);
    const python = scientificSearch.body.species.find((item: { scientificName: string }) => item.scientificName === "Python regius");
    expect(python).toBeDefined();
    expect(python.commonName).toBe("Pitone reale");

    const commonSearch = await owner.agent.get("/api/v1/species?q=pitone%20reale&category=reptiles").expect(200);
    expect(commonSearch.body.species.some((item: { id: string }) => item.id === python.id)).toBe(true);
    const synonymSearch = await owner.agent.get("/api/v1/species?q=Royal%20python&category=reptiles").expect(200);
    expect(synonymSearch.body.species.some((item: { id: string }) => item.id === python.id)).toBe(true);

    function createLocation(agent: ReturnType<typeof request.agent>, csrf: string, kind: string, name: string, parentId?: string) {
      return agent.post("/api/v1/animals/locations")
        .set("Origin", origin)
        .set("X-CSRF-Token", csrf)
        .send({ kind, name, ...(parentId ? { parentId } : {}) });
    }
    const room = await createLocation(owner.agent, owner.csrf, "room", "Breeding room").expect(201);
    const rack = await createLocation(owner.agent, owner.csrf, "rack", "Rack 03", room.body.location.id).expect(201);
    const shelf = await createLocation(owner.agent, owner.csrf, "shelf", "Ripiano 04", rack.body.location.id).expect(201);
    const box = await createLocation(owner.agent, owner.csrf, "container", "Box 12", shelf.body.location.id).expect(201);

    const created = await owner.agent.post("/api/v1/animals")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        name: "Royal",
        identifier: "VRQ-ROYAL-01",
        species: "Pitone palla",
        speciesId: python.id,
        category: "reptiles",
        sex: "male",
        domainProfile: { brumation: "not_applicable" },
        identifiers: [
          { type: "microchip", value: "IT-000123456789" },
          { type: "cites", value: "IT-CITES-2026-001" },
        ],
        locationId: box.body.location.id,
        birthDate: "2025-01-15",
        birthDateEstimated: true,
        acquiredDate: "2026-02-01",
        collectionEntryDate: "2026-02-03",
        originType: "purchased",
        originPlace: "Torino",
        previousBreeder: "Allevamento precedente",
        previousOwner: "Primo proprietario",
        initialWeight: {
          weightG: 780,
          measuredAt: "2026-11-29T12:00:00.000Z",
          notes: "Peso iniziale",
        },
        initialMeasurements: [{
          type: "length",
          value: 48,
          unit: "cm",
          measuredAt: "2026-11-29T12:00:00.000Z",
          notes: "Lunghezza iniziale",
        }],
      })
      .expect(201);

    const animalId = created.body.animal.id as string;
    expect(created.body.animal.species).toBe("Python regius");
    expect(created.body.animal.speciesId).toBe(python.id);
    expect(created.body.animal.identifier).toBe("VRQ-ROYAL-01");
    expect(created.body.animal.identifiers).toEqual(expect.arrayContaining([
      expect.objectContaining({ identifierType: "internal_code", value: "VRQ-ROYAL-01" }),
      expect.objectContaining({ identifierType: "microchip", value: "IT-000123456789" }),
      expect.objectContaining({ identifierType: "cites", value: "IT-CITES-2026-001" }),
    ]));
    expect(created.body.animal.locationLabel).toBe("Breeding room / Rack 03 / Ripiano 04 / Box 12");
    expect(created.body.animal.birthDateEstimated).toBe(true);
    expect(created.body.animal.collectionEntryDate).toContain("2026-02-03");

    const [weights, measures, locationMoves] = await Promise.all([
      prisma.weightMeasurement.findMany({ where: { animalId } }),
      prisma.animalMeasurement.findMany({ where: { animalId } }),
      prisma.animalLocationMove.findMany({ where: { animalId } }),
    ]);
    expect(weights).toHaveLength(1);
    expect(Number(weights[0]!.weightG)).toBe(780);
    expect(weights[0]!.notes).toBe("Peso iniziale");
    expect(measures).toHaveLength(1);
    expect(Number(measures[0]!.value)).toBe(48);
    expect(locationMoves).toHaveLength(1);
    expect(locationMoves[0]!.toLocationId).toBe(box.body.location.id);

    // CITES references may legitimately be shared by multiple specimens.
    const sharedCertificate = await owner.agent.post("/api/v1/animals")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        name: "Royal sibling", species: "Python regius", category: "reptiles",
        domainProfile: { brumation: "not_applicable" },
        identifiers: [{ type: "cites", value: "IT-CITES-2026-001" }],
      }).expect(201);
    expect(sharedCertificate.body.animal.id).not.toBe(animalId);

    // A structured location must be owned by the account and remain active.
    await other.agent.post("/api/v1/animals")
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .send({
        name: "Foreign location attempt", species: "Python regius", category: "reptiles",
        domainProfile: { brumation: "not_applicable" }, locationId: box.body.location.id,
      })
      .expect(400).expect((res) => expect(res.body.code).toBe("LOCATION_NOT_FOUND"));

    await owner.agent.patch("/api/v1/animals/locations/" + rack.body.location.id)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ isActive: false }).expect(200);
    const beforeInvalidPlacement = await prisma.animal.count({ where: { userId: owner.userId } });
    await owner.agent.post("/api/v1/animals")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        name: "Inactive location attempt", species: "Python regius", category: "reptiles",
        domainProfile: { brumation: "not_applicable" }, locationId: box.body.location.id,
      })
      .expect(400).expect((res) => expect(res.body.code).toBe("LOCATION_INACTIVE"));
    expect(await prisma.animal.count({ where: { userId: owner.userId } })).toBe(beforeInvalidPlacement);
    expect(await prisma.weightMeasurement.count({ where: { animalId: animalId } })).toBe(1);

    // The existing inactive position remains visible when editing the profile.
    await owner.agent.patch("/api/v1/animals/" + animalId)
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ notes: "Aggiornamento profilo" }).expect(200);

    const duplicateMicrochip = await owner.agent.post("/api/v1/animals")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        name: "Duplicate microchip", species: "Python regius", category: "reptiles",
        domainProfile: { brumation: "not_applicable" },
        identifiers: [{ type: "microchip", value: "IT-000123456789" }],
      }).expect(409);
    expect(duplicateMicrochip.body.code).toBe("ANIMAL_IDENTIFIER_CONFLICT");

    // Category-specific trees are enforced in the database as well as in the API.
    await prisma.accountConfiguration.update({
      where: { userId: owner.userId },
      data: { animalCategories: ["reptiles", "birds", "fish", "dogs_cats"] },
    });
    const structure = await createLocation(owner.agent, owner.csrf, "structure", "Bird structure").expect(201);
    const aviary = await createLocation(owner.agent, owner.csrf, "aviary", "Outdoor aviary", structure.body.location.id).expect(201);
    const cage = await createLocation(owner.agent, owner.csrf, "cage", "Cage 02", aviary.body.location.id).expect(201);
    const bird = await owner.agent.post("/api/v1/animals")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        name: "Cockatiel", species: "Nymphicus hollandicus", category: "birds",
        domainProfile: { flightStatus: "unknown" }, locationId: cage.body.location.id,
      }).expect(201);
    expect(bird.body.animal.locationLabel).toBe("Bird structure / Outdoor aviary / Cage 02");

    const aquariumRoom = await createLocation(owner.agent, owner.csrf, "room", "Aquarium room").expect(201);
    const aquarium = await createLocation(owner.agent, owner.csrf, "aquarium", "Aquarium 01", aquariumRoom.body.location.id).expect(201);
    const tank = await createLocation(owner.agent, owner.csrf, "tank", "Tank A", aquarium.body.location.id).expect(201);
    const fish = await owner.agent.post("/api/v1/animals")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        name: "Betta", species: "Betta splendens", category: "fish",
        domainProfile: { waterType: "freshwater" }, locationId: tank.body.location.id,
      }).expect(201);
    expect(fish.body.animal.locationLabel).toBe("Aquarium room / Aquarium 01 / Tank A");

    const home = await createLocation(owner.agent, owner.csrf, "home", "Home").expect(201);
    const area = await createLocation(owner.agent, owner.csrf, "area", "Living room", home.body.location.id).expect(201);
    const dog = await owner.agent.post("/api/v1/animals")
      .set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        name: "Dog", species: "Dog", category: "dogs_cats",
        domainProfile: { animalType: "dog", breed: "Meticcio", activityLevel: "high" },
        locationId: area.body.location.id,
      }).expect(201);
    expect(dog.body.animal.species).toBe("Canis lupus familiaris");
    expect(dog.body.animal.domainProfile.breed).toBe("Meticcio");
    expect(dog.body.animal.locationLabel).toBe("Home / Living room");
  });

  it("rejects genealogy links to a different animal category or species on create and update", async () => {
    const owner = await account();
    await prisma.accountConfiguration.update({
      where: { userId: owner.userId },
      data: { animalCategories: ["reptiles", "fish"] },
    });
    const mother = await createAnimal(owner, "Boa mother", "PARENT-BOA-1");
    const fatherResult = await owner.agent.post("/api/v1/animals").set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        name: "Boa father", species: "Python regius", category: "reptiles",
        identifier: "PARENT-BOA-2", sex: "male", domainProfile: { brumation: "not_applicable" },
      }).expect(201);
    const fishParent = await owner.agent.post("/api/v1/animals").set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        name: "Fish parent", species: "Betta splendens", category: "fish", sex: "female",
        domainProfile: { waterType: "freshwater" },
      }).expect(201);

    await owner.agent.post("/api/v1/animals").set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        name: "Invalid offspring", species: "Python regius", category: "reptiles",
        domainProfile: { brumation: "not_applicable" }, motherAnimalId: fishParent.body.animal.id,
      })
      .expect(400).expect((res) => expect(res.body.error?.code ?? res.body.code).toBe("INCOMPATIBLE_ANIMAL_PARENT"));

    const offspring = await owner.agent.post("/api/v1/animals").set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({
        name: "Boa offspring", species: "Python regius", category: "reptiles",
        domainProfile: { brumation: "not_applicable" }, motherAnimalId: mother.id, fatherAnimalId: fatherResult.body.animal.id,
      })
      .expect(201);
    await owner.agent.patch(`/api/v1/animals/${offspring.body.animal.id}`).set("Origin", origin).set("X-CSRF-Token", owner.csrf)
      .send({ species: "Boa constrictor" })
      .expect(400).expect((res) => expect(res.body.error?.code ?? res.body.code).toBe("INCOMPATIBLE_ANIMAL_PARENT"));
  });

  it("enforces case-insensitive animal identifier uniqueness in PostgreSQL", async () => {
    const owner = await account();
    await createAnimal(owner, "Case original", "Nala-01");

    const duplicate = await owner.agent
      .post("/api/v1/animals")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        name: "Case duplicate", species: "Python regius", category: "reptiles",
        identifier: "nALA-01", sex: "female", domainProfile: { brumation: "not_applicable" },
      })
      .expect(409);

    expect(duplicate.body.code).toBe("ANIMAL_IDENTIFIER_CONFLICT");
  });

  it("creates multiple animals atomically and rejects invalid or duplicated data", async () => {
    const owner = await account();
    const bulk = await owner.agent
      .post("/api/v1/animals/bulk")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        animals: [
          { name: "Bulk one", species: "Boa constrictor", category: "reptiles", identifier: "BULK-1", domainProfile: { brumation: "not_applicable" } },
          { name: "Bulk two", species: "Boa constrictor", category: "reptiles", identifier: "BULK-2", sex: "male", domainProfile: { brumation: "not_applicable" } },
        ],
      })
      .expect(201);
    expect(bulk.body.createdCount).toBe(2);

    const invalid = await owner.agent
      .post("/api/v1/animals/bulk")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        animals: [
          { name: "Valid", species: "Boa constrictor", category: "reptiles", identifier: "BULK-3", domainProfile: { brumation: "not_applicable" } },
          { name: "", species: "Boa constrictor", category: "reptiles", identifier: "BULK-4", domainProfile: { brumation: "not_applicable" } },
        ],
      })
      .expect(400);
    expect(invalid.body.code).toBe("VALIDATION_ERROR");

    const duplicate = await owner.agent
      .post("/api/v1/animals/bulk")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        animals: [
          { name: "Duplicate 1", species: "Boa constrictor", category: "reptiles", identifier: "SAME", domainProfile: { brumation: "not_applicable" } },
          { name: "Duplicate 2", species: "Boa constrictor", category: "reptiles", identifier: "SAME", domainProfile: { brumation: "not_applicable" } },
        ],
      })
      .expect(400);
    expect(duplicate.body.code).toBe("DUPLICATE_IDENTIFIERS_IN_REQUEST");
  });

  it("imports CSV and XLSX through a private preview and explicit atomic confirmation", async () => {
    const owner = await account();
    const csv = Buffer.from([
      "Nome,Specie,Identificativo,Sesso,Data di nascita,Posizione,Categoria,Profilo categoria (JSON)",
      'CSV animal,Python regius,CSV-1,female,2024-03-01,Rack 1,reptiles,{"brumation":"not_applicable"}',
      'Invalid animal,,CSV-2,male,,Rack 2,reptiles,{"brumation":"not_applicable"}',
    ].join("\n"));
    const preview = await owner.agent
      .post("/api/v1/imports?entity=animals")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv")
      .send(csv)
      .expect(201);
    expect(preview.body.validRows).toBe(1);
    expect(preview.body.invalidRows).toBe(1);
    expect(preview.body.errors[0].row).toBe(3);

    const queued = await owner.agent
      .post(`/api/v1/imports/${preview.body.importId}/confirm`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({})
      .expect(202);
    expect(queued.body.status).toBe("queued");
    await dispatchImportJob(preview.body.importId);
    const completed = await owner.agent.get(`/api/v1/imports/${preview.body.importId}`).expect(200);
    expect(completed.body.status).toBe("completed");
    expect(completed.body.createdCount).toBe(1);
    expect(completed.body.errorCount).toBe(1);

    const xlsx = makeXlsx([
      ["name", "species", "identifier", "sex", "category", "domainProfile"],
      ["XLSX animal", "Boa constrictor", "XLSX-1", "male", "reptiles", '{"brumation":"not_applicable"}'],
    ]);
    const xlsxPreview = await owner.agent
      .post("/api/v1/imports?entity=animals")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
      .send(xlsx)
      .expect(201);
    expect(xlsxPreview.body.fileType).toBe("xlsx");
    expect(xlsxPreview.body.selectedSheet).toBe("Animals");
    expect(xlsxPreview.body.validRows).toBe(1);
    await owner.agent
      .post(`/api/v1/imports/${xlsxPreview.body.importId}/confirm`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({})
      .expect(202);
    await dispatchImportJob(xlsxPreview.body.importId);
    const xlsxCompleted = await owner.agent.get(`/api/v1/imports/${xlsxPreview.body.importId}`).expect(200);
    expect(xlsxCompleted.body.status).toBe("completed");
    expect(xlsxCompleted.body.createdCount).toBe(1);

    const tooManyColumns = makeXlsx([Array.from({ length: 257 }, (_, index) => index === 0 ? "name" : `col${index}`), Array(257).fill("value")]);
    const rejected = await owner.agent
      .post("/api/v1/imports?entity=animals")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
      .send(tooManyColumns)
      .expect(413);
    expect(rejected.body.code).toBe("IMPORT_TOO_MANY_COLUMNS");
  });

  it("allows manual mapping for animal imports and keeps explicitly ignored columns unmapped", async () => {
    const owner = await account();
    const csv = Buffer.from([
      'Nome rettile,Specie animale,Identificativo,Colonna extra,Categoria,Profilo categoria (JSON)',
      'Manual mapped animal,Python regius,MANUAL-IMPORT-1,ignore me,reptiles,{"brumation":"not_applicable"}',
    ].join("\n"));

    const incomplete = await owner.agent
      .post("/api/v1/imports?entity=animals")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv")
      .send(csv)
      .expect(201);
    expect(incomplete.body.validRows).toBe(0);
    expect(incomplete.body.missingFields).toEqual([["name"]]);
    await owner.agent
      .post("/api/v1/imports/" + incomplete.body.importId + "/confirm")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({})
      .expect(409);

    const mapping = {
      fields: {
        name: "Nome rettile",
        species: "Specie animale",
        category: "Categoria",
        domainProfile: "Profilo categoria (JSON)",
      },
      ignoredHeaders: ["Identificativo"],
    };
    const preview = await owner.agent
      .post("/api/v1/imports?entity=animals&mapping=" + encodeURIComponent(JSON.stringify(mapping)))
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv")
      .send(csv)
      .expect(201);
    expect(preview.body.validRows).toBe(1);
    expect(preview.body.missingFields).toEqual([]);
    expect(preview.body.mappedHeaders).toMatchObject({
      name: "Nome rettile",
      species: "Specie animale",
      category: "Categoria",
      domainProfile: "Profilo categoria (JSON)",
    });
    expect(preview.body.unmappedHeaders).toContain("Identificativo");

    await owner.agent
      .post("/api/v1/imports/" + preview.body.importId + "/confirm")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({})
      .expect(202);
    await dispatchImportJob(preview.body.importId);
    const completed = await owner.agent.get("/api/v1/imports/" + preview.body.importId).expect(200);
    expect(completed.body.status).toBe("completed");
    const imported = await prisma.animal.findFirstOrThrow({
      where: { userId: owner.userId, name: "Manual mapped animal" },
    });
    expect(imported.identifier).toBeNull();

    // Species stays required for reptiles, but is validated per row after the
    // category has been mapped instead of being a universal mapping requirement.
    const missingSpecies = await owner.agent
      .post("/api/v1/imports?entity=animals")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv")
      .send(Buffer.from("name,category\nReptile without species,reptiles\n"))
      .expect(201);
    expect(missingSpecies.body.missingFields).toEqual([]);
    expect(missingSpecies.body.validRows).toBe(0);
    expect(missingSpecies.body.invalidRows).toBe(1);
    expect(missingSpecies.body.errors[0]).toMatchObject({ column: "species" });
    await owner.agent
      .post("/api/v1/imports/" + missingSpecies.body.importId + "/confirm")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({})
      .expect(409);
  });

  it("allows manual mapping for animal care imports before validating and confirming", async () => {
    const owner = await account();
    const animal = await createAnimal(owner, "Care mapping target", "CARE-MAP-1");
    const csv = Buffer.from([
      "Codice custodia,Quando,Grammatura,Annotazione",
      "CARE-MAP-1,2026-10-15T10:00:00.000Z,345,Manual weigh-in",
    ].join("\n"));
    const mapping = {
      fields: {
        animalIdentifier: "Codice custodia",
        measuredAt: "Quando",
        weightG: "Grammatura",
        notes: "Annotazione",
      },
      ignoredHeaders: [],
    };
    const preview = await owner.agent
      .post("/api/v1/imports?entity=weights&mapping=" + encodeURIComponent(JSON.stringify(mapping)))
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv")
      .send(csv)
      .expect(201);
    expect(preview.body.validRows).toBe(1);
    expect(preview.body.missingFields).toEqual([]);
    await owner.agent
      .post("/api/v1/imports/" + preview.body.importId + "/confirm")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({})
      .expect(202);
    await dispatchImportJob(preview.body.importId);
    const weight = await prisma.weightMeasurement.findFirstOrThrow({
      where: { animalId: animal.id, notes: "Manual weigh-in" },
    });
    expect(Number(weight.weightG)).toBe(345);

    const missingOutcome = await owner.agent
      .post("/api/v1/imports?entity=feedings")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .set("Content-Type", "text/csv")
      .send(Buffer.from("animalIdentifier,performedAt\nCARE-MAP-1,2026-10-16T10:00:00.000Z\n", "utf8"))
      .expect(201);
    expect(missingOutcome.body.validRows).toBe(0);
    expect(missingOutcome.body.missingFields).toContainEqual(["outcome"]);
    await owner.agent
      .post("/api/v1/imports/" + missingOutcome.body.importId + "/confirm")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({})
      .expect(409);
  });

  it("commits bulk feedings in one transaction and forbids cross-account animals", async () => {
    const owner = await account();
    const other = await account();
    const first = await createAnimal(owner, "Feed one");
    const second = await createAnimal(owner, "Feed two");
    const foreign = await createAnimal(other, "Foreign");

    const session = await owner.agent
      .post("/api/v1/feeding-sessions")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        performedAt: "2026-10-28T09:00:00.000Z",
        entries: [
          { animalId: first.id, outcome: "ate", foodType: "rat", foodWeightG: 120 },
          { animalId: second.id, outcome: "refused", foodType: "mouse" },
        ],
      })
      .expect(201);
    expect(session.body.createdCount).toBe(2);
    expect(session.body.session.entries.map((entry: { outcome: string }) => entry.outcome)).toEqual(["ate", "refused"]);

    const countBefore = await prisma.feedingSession.count({ where: { userId: owner.userId } });
    await owner.agent
      .post("/api/v1/feeding-sessions")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        performedAt: "2026-10-28T10:00:00.000Z",
        entries: [
          { animalId: first.id, outcome: "ate" },
          { animalId: foreign.id, outcome: "ate" },
        ],
      })
      .expect(404);
    const countAfter = await prisma.feedingSession.count({ where: { userId: owner.userId } });
    expect(countAfter).toBe(countBefore);

    const otherHistory = await other.agent.get(`/api/v1/animals/${first.id}/history`).expect(404);
    expect(otherHistory.body.code).toBe("ANIMAL_NOT_FOUND");
  });

  it("paginates per-animal feeding history and edits one bulk entry without moving sibling entries", async () => {
    const owner = await account();
    const other = await account();
    const animal = await createAnimal(owner, "Feeding history animal");
    const companion = await createAnimal(owner, "Feeding history companion");

    const createSession = async (performedAt: string, entries: Array<Record<string, unknown>>, notes: string | null = null) => {
      const result = await owner.agent
        .post("/api/v1/feeding-sessions")
        .set("Origin", origin)
        .set("X-CSRF-Token", owner.csrf)
        .send({ performedAt, entries, notes })
        .expect(201);
      return result.body.session as { id: string; entries: Array<{ id: string; animalId: string }>; performedAt: string };
    };

    const shared = await createSession("2026-10-28T09:00:00.000Z", [
      { animalId: animal.id, outcome: "ate", foodType: "rat", foodSize: "medium", foodWeightG: 120, notes: "Entry note" },
      { animalId: companion.id, outcome: "refused", foodType: "mouse" },
    ], "Shared session note");
    const targetEntry = shared.entries.find((entry) => entry.animalId === animal.id)!;
    await createSession("2026-10-29T09:00:00.000Z", [{ animalId: animal.id, outcome: "ate" }]);
    await createSession("2026-10-27T09:00:00.000Z", [{ animalId: animal.id, outcome: "refused" }]);

    const firstPage = await owner.agent.get("/api/v1/feeding-sessions?animalId=" + animal.id + "&page=1&pageSize=2").expect(200);
    expect(firstPage.body.pagination).toMatchObject({ page: 1, pageSize: 2, total: 3, totalPages: 2 });
    expect(firstPage.body.sessions.map((session: { performedAt: string }) => session.performedAt)).toEqual([
      "2026-10-29T09:00:00.000Z",
      "2026-10-28T09:00:00.000Z",
    ]);
    expect(firstPage.body.sessions.every((session: { entries: Array<{ animalId: string }> }) =>
      session.entries.length === 1 && session.entries[0].animalId === animal.id,
    )).toBe(true);
    const secondPage = await owner.agent.get("/api/v1/feeding-sessions?animalId=" + animal.id + "&page=2&pageSize=2").expect(200);
    expect(secondPage.body.sessions.map((session: { performedAt: string }) => session.performedAt)).toEqual(["2026-10-27T09:00:00.000Z"]);

    const updated = await owner.agent
      .patch("/api/v1/feeding-entries/" + targetEntry.id)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        performedAt: "2026-10-30T11:30:00.000Z",
        outcome: "refused",
        foodType: "rat XL",
        foodSize: "large",
        foodWeightG: 160,
        notes: "Updated entry note",
      })
      .expect(200);
    expect(updated.body.entry.session.performedAt).toBe("2026-10-30T11:30:00.000Z");
    expect(updated.body.entry).toMatchObject({
      outcome: "refused",
      foodType: "rat XL",
      foodSize: "large",
      notes: "Updated entry note",
    });

    const companionHistory = await owner.agent.get("/api/v1/feeding-sessions?animalId=" + companion.id).expect(200);
    expect(companionHistory.body.sessions).toHaveLength(1);
    expect(companionHistory.body.sessions[0].performedAt).toBe("2026-10-28T09:00:00.000Z");
    expect(companionHistory.body.sessions[0].notes).toBe("Shared session note");
    expect(companionHistory.body.sessions[0].entries).toHaveLength(1);
    expect(companionHistory.body.sessions[0].entries[0].animalId).toBe(companion.id);

    const otherPatch = await other.agent
      .patch("/api/v1/feeding-entries/" + targetEntry.id)
      .set("Origin", origin)
      .set("X-CSRF-Token", other.csrf)
      .send({ outcome: "ate" })
      .expect(404);
    expect(otherPatch.body.code).toBe("FEEDING_ENTRY_NOT_FOUND");
    await other.agent
      .delete("/api/v1/feeding-entries/" + targetEntry.id)
      .set("Origin", origin)
      .set("X-CSRF-Token", other.csrf)
      .expect(404);

    await owner.agent
      .delete("/api/v1/feeding-entries/" + targetEntry.id)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .expect(204);
    const remaining = await owner.agent.get("/api/v1/feeding-sessions?animalId=" + animal.id).expect(200);
    expect(remaining.body.pagination.total).toBe(2);
    const companionAfterDelete = await owner.agent.get("/api/v1/feeding-sessions?animalId=" + companion.id).expect(200);
    expect(companionAfterDelete.body.sessions).toHaveLength(1);
  });

  it("validates weights, records care history, and isolates updates to record owners", async () => {
    const owner = await account();
    const other = await account();
    const animal = await createAnimal(owner, "Weight snake");
    const foreignAnimal = await createAnimal(other, "Other snake");

    const invalid = await owner.agent
      .post(`/api/v1/animals/${animal.id}/weights`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({ measuredAt: "2026-10-28T10:00:00.000Z", weightG: 0 })
      .expect(400);
    expect(invalid.body.code).toBe("VALIDATION_ERROR");

    const weight = await owner.agent
      .post(`/api/v1/animals/${animal.id}/weights`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({ measuredAt: "2026-10-28T10:00:00.000Z", weightG: 2580, notes: "Routine check" })
      .expect(201);

    const shed = await owner.agent
      .post(`/api/v1/animals/${animal.id}/sheds`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({ occurredAt: "2026-10-27T10:00:00.000Z", outcome: "partial", notes: "Tip of tail retained" })
      .expect(201);

    const note = await owner.agent
      .post(`/api/v1/animals/${animal.id}/notes`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({ occurredAt: "2026-10-26T10:00:00.000Z", category: "observation", title: "Activity", body: "Normal activity" })
      .expect(201);

    const history = await owner.agent.get(`/api/v1/animals/${animal.id}/history`).expect(200);
    expect(history.body.items.map((item: { type: string }) => item.type)).toEqual(["weight", "shed", "note"]);

    const denied = await other.agent
      .patch(`/api/v1/weights/${weight.body.weight.id}`)
      .set("Origin", origin)
      .set("X-CSRF-Token", other.csrf)
      .send({ weightG: 3000 })
      .expect(404);
    expect(denied.body.code).toBe("WEIGHT_NOT_FOUND");

    const foreignResponse = await other.agent.get(`/api/v1/animals/${animal.id}/weights`).expect(404);
    expect(foreignResponse.body.code).toBe("ANIMAL_NOT_FOUND");
    expect(foreignAnimal.id).not.toBe(animal.id);
    expect(shed.body.shed.outcome).toBe("partial");

    // Ownership must be checked on direct resource IDs as well as parent
    // animal routes. A different account must not read, mutate, archive or
    // delete any of the owner's records.
    const foreignAnimalRead = await other.agent.get(`/api/v1/animals/${animal.id}`).expect(404);
    expect(foreignAnimalRead.body.code).toBe("ANIMAL_NOT_FOUND");
    await other.agent
      .patch(`/api/v1/animals/${animal.id}`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .send({ notes: "cross-account write" }).expect(404);
    await other.agent
      .post(`/api/v1/animals/${animal.id}/archive`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .send({}).expect(404);
    await other.agent
      .delete(`/api/v1/animals/${animal.id}`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .expect(404);

    await other.agent
      .delete(`/api/v1/weights/${weight.body.weight.id}`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .expect(404);
    await other.agent
      .patch(`/api/v1/sheds/${shed.body.shed.id}`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .send({ outcome: "complete" }).expect(404);
    await other.agent
      .delete(`/api/v1/sheds/${shed.body.shed.id}`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .expect(404);
    await other.agent
      .patch(`/api/v1/animal-notes/${note.body.note.id}`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .send({ body: "cross-account write" }).expect(404);
    await other.agent
      .delete(`/api/v1/animal-notes/${note.body.note.id}`)
      .set("Origin", origin).set("X-CSRF-Token", other.csrf)
      .expect(404);

    const stillOwned = await owner.agent.get(`/api/v1/animals/${animal.id}/history`).expect(200);
    expect(stillOwned.body.items).toHaveLength(3);
  });

  it("allows permanent deletion of a newly created animal with no historical dependencies", async () => {
    const owner = await account();
    const animal = await createAnimal(owner, "Fresh animal deletion");
    await owner.agent
      .delete(`/api/v1/animals/${animal.id}`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .expect(204);
    expect(await prisma.animal.findFirst({ where: { id: animal.id, userId: owner.userId } })).toBeNull();
  });

  it("explains automatically-created reminder links and allows deletion after removing the rule", async () => {
    const owner = await account();
    const created = await owner.agent
      .post("/api/v1/animals")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        name: "Animal with initial reminder",
        species: "Python regius",
        category: "reptiles",
        identifier: `reminder-${randomUUID()}`,
        sex: "female",
        domainProfile: { brumation: "not_applicable" },
        initialReminders: [{ title: "Initial health check", category: "health", intervalDays: 30 }],
      })
      .expect(201);
    const animalId = created.body.animal.id as string;
    const rule = await prisma.reminderRule.findFirstOrThrow({
      where: { userId: owner.userId, animalId },
      select: { id: true },
    });

    const blocked = await owner.agent
      .delete(`/api/v1/animals/${animalId}`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .expect(409);
    expect(blocked.body.code).toBe("ANIMAL_HAS_HISTORY");
    expect(blocked.body.details.blockers).toEqual(expect.arrayContaining([
      { key: "reminderRules", count: 1 },
      { key: "tasks", count: 1 },
    ]));

    await owner.agent
      .delete(`/api/v1/tasks/reminder-rules/${rule.id}`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .expect(200);

    const detachedRule = await prisma.reminderRule.findUniqueOrThrow({ where: { id: rule.id } });
    expect(detachedRule.animalId).toBeNull();
    const detachedTasks = await prisma.task.findMany({ where: { reminderRuleId: rule.id } });
    expect(detachedTasks.length).toBeGreaterThan(0);
    expect(detachedTasks.every((task) => task.animalId === null)).toBe(true);
    expect(detachedTasks.every((task) => task.status !== "open")).toBe(true);

    await owner.agent
      .delete(`/api/v1/animals/${animalId}`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .expect(204);
  });

  it("returns actionable details when historical care records prevent permanent deletion", async () => {
    const owner = await account();
    const animal = await createAnimal(owner, "History protected");
    await owner.agent
      .post(`/api/v1/animals/${animal.id}/weights`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({ measuredAt: "2026-10-28T10:00:00.000Z", weightG: 100 })
      .expect(201);
    const deletion = await owner.agent
      .delete(`/api/v1/animals/${animal.id}`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .expect(409);
    expect(deletion.body.code).toBe("ANIMAL_HAS_HISTORY");
    expect(deletion.body.details.blockers).toEqual([
      { key: "weightMeasurements", count: 1 },
    ]);
  });

  it("creates different weights for each animal in one atomic bulk request", async () => {
    const owner = await account();
    const first = await createAnimal(owner, "Individual bulk weight first");
    const second = await createAnimal(owner, "Individual bulk weight second");
    const result = await owner.agent
      .post("/api/v1/care-records/bulk")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        kind: "weight",
        entries: [
          { animalId: first.id, weightG: 875 },
          { animalId: second.id, weightG: 1325 },
        ],
        measuredAt: "2026-11-18T12:00:00.000Z",
        notes: "Individual weigh-in",
      })
      .expect(201);

    expect(result.body.createdCount).toBe(2);
    const records = await prisma.weightMeasurement.findMany({
      where: { animalId: { in: [first.id, second.id] }, notes: "Individual weigh-in" },
      select: { animalId: true, weightG: true },
    });
    expect(records.map((record) => ({ animalId: record.animalId, weightG: Number(record.weightG) })))
      .toEqual(expect.arrayContaining([
        { animalId: first.id, weightG: 875 },
        { animalId: second.id, weightG: 1325 },
      ]));
  });

  it("rejects duplicated animal IDs in individual bulk weight entries", async () => {
    const owner = await account();
    const animal = await createAnimal(owner, "Duplicate individual weight");
    await owner.agent
      .post("/api/v1/care-records/bulk")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        kind: "weight",
        entries: [
          { animalId: animal.id, weightG: 875 },
          { animalId: animal.id, weightG: 900 },
        ],
        measuredAt: "2026-11-18T12:00:00.000Z",
      })
      .expect(400);
    expect(await prisma.weightMeasurement.count({ where: { animalId: animal.id } })).toBe(0);
  });

  it("creates bulk care records atomically and rejects mixed active/archived selections", async () => {
    const owner = await account();
    const first = await createAnimal(owner, "Bulk care first");
    const second = await createAnimal(owner, "Bulk care second");
    const third = await createAnimal(owner, "Bulk care third");

    const weight = await owner.agent
      .post("/api/v1/care-records/bulk")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        kind: "weight",
        animalIds: [first.id, second.id],
        measuredAt: "2026-11-16T12:00:00.000Z",
        weightG: 1450,
        notes: "Bulk weigh-in",
      })
      .expect(201);
    expect(weight.body.createdCount).toBe(2);
    expect(weight.body.records).toHaveLength(2);

    const shed = await owner.agent
      .post("/api/v1/care-records/bulk")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        kind: "shed",
        animalIds: [first.id, second.id],
        occurredAt: "2026-11-15T12:00:00.000Z",
        outcome: "partial",
      })
      .expect(201);
    expect(shed.body.createdCount).toBe(2);

    await owner.agent
      .post(`/api/v1/animals/${second.id}/archive`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({})
      .expect(200);

    await owner.agent
      .post("/api/v1/care-records/bulk")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        kind: "weight",
        animalIds: [first.id, second.id, third.id],
        measuredAt: "2026-11-17T12:00:00.000Z",
        weightG: 1500,
      })
      .expect(409);

    expect(await prisma.weightMeasurement.count({
      where: { animalId: third.id, measuredAt: new Date("2026-11-17T12:00:00.000Z") },
    })).toBe(0);
    expect(await prisma.weightMeasurement.count({
      where: { animalId: { in: [first.id, second.id] }, notes: "Bulk weigh-in" },
    })).toBe(2);
  });

});
