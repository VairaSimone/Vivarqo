import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";

const enabled = process.env.RUN_DB_INTEGRATION === "true";
const origin = "http://localhost:5173";
const password = "Correct-Horse-Battery-42!";

describe.skipIf(!enabled)("Account preferences PostgreSQL integration", () => {
  const userIds: string[] = [];
  let app: Express;

  beforeAll(() => {
    app = createApp({ checkDatabase: async () => undefined });
  });

  afterAll(async () => {
    if (userIds.length > 0) {
      await prisma.userPreference.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.$disconnect();
  });

  it("persists breeder profile data for CITES transfer documents", async () => {
    const email = `breeder-profile-${randomUUID()}@example.com`;
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await argon2.hash(password, {
          type: argon2.argon2id,
          memoryCost: 19_456,
          timeCost: 2,
          parallelism: 1,
        }),
        displayName: "Breeder Profile Integration",
        emailVerifiedAt: new Date(),
        accountConfiguration: { create: { animalCategories: ["reptiles"] } },
      },
    });
    userIds.push(user.id);

    const agent = request.agent(app);
    const csrf = (await agent.get("/api/v1/auth/csrf").expect(200)).body.csrfToken as string;
    await agent.post("/api/v1/auth/login")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({ email, password })
      .expect(200);

    const initial = await agent.get("/api/v1/account/breeder-profile").expect(200);
    expect(initial.body.profile.fullName).toBe("Breeder Profile Integration");
    expect(initial.body.profile.email).toBe(email);
    expect(initial.body.profile.taxCode).toBe("");

    const payload = {
      fullName: "Mario Rossi",
      taxCode: "RSSMRA80A01L219X",
      address: "Via Roma 10",
      postalCode: "10100",
      city: "Torino",
      province: "TO",
      phone: "+39 011 1234567",
      breederName: "Allevamento Rossi",
      facilityAddress: "Via delle Serre 4",
    };
    const saved = await agent.patch("/api/v1/account/breeder-profile")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send(payload)
      .expect(200);

    expect(saved.body.profile).toMatchObject({ ...payload, email });
    const persisted = await prisma.breederProfile.findUnique({ where: { userId: user.id } });
    expect(persisted).toMatchObject({
      fullName: payload.fullName,
      taxCode: payload.taxCode,
      address: payload.address,
      postalCode: payload.postalCode,
      city: payload.city,
      province: payload.province,
      phone: payload.phone,
      breederName: payload.breederName,
      facilityAddress: payload.facilityAddress,
    });

    await agent.patch("/api/v1/account/breeder-profile")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({ unexpected: "field" })
      .expect(400);
  });

  it("persists the operational dashboard widget and still rejects duplicate order entries", async () => {
    const email = `dashboard-layout-${randomUUID()}@example.com`;
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await argon2.hash(password, {
          type: argon2.argon2id,
          memoryCost: 19_456,
          timeCost: 2,
          parallelism: 1,
        }),
        displayName: "Dashboard Layout Integration",
        emailVerifiedAt: new Date(),
        accountConfiguration: { create: { animalCategories: ["reptiles"] } },
      },
    });
    userIds.push(user.id);

    const agent = request.agent(app);
    const csrf = (await agent.get("/api/v1/auth/csrf").expect(200)).body.csrfToken as string;
    await agent.post("/api/v1/auth/login")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({ email, password })
      .expect(200);

    const order = [
      "operations",
      "priorities",
      "quickActions",
      "feedingAlerts",
      "reminders",
      "summary",
      "recent",
      "onboarding",
    ];
    const visibility = {
      operations: true,
      priorities: true,
      quickActions: true,
      feedingAlerts: true,
      reminders: true,
      recent: true,
      summary: true,
      onboarding: true,
      plan: false,
    };

    const saved = await agent.patch("/api/v1/account/preferences")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({ dashboardLayout: { order, visibility } })
      .expect(200);

    expect(saved.body.preferences.dashboardLayout).toEqual({ order, visibility });
    const persisted = await prisma.userPreference.findUnique({
      where: { userId: user.id },
      select: { dashboardLayout: true },
    });
    expect(persisted?.dashboardLayout).toEqual({ order, visibility });

    const duplicateOrder = ["operations", "operations"];
    const rejected = await agent.patch("/api/v1/account/preferences")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({ dashboardLayout: { order: duplicateOrder, visibility } })
      .expect(400);
    expect(rejected.body.code).toBe("VALIDATION_ERROR");
  });
});
