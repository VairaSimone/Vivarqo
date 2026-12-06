import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";

const enabled = process.env.RUN_DB_INTEGRATION === "true";
const origin = "http://localhost:5173";
const password = "Onboarding-E2E-Only-2026!";
const userIds: string[] = [];

describe.skipIf(!enabled)("Onboarding progress PostgreSQL integration", () => {
  let app: Express;

  beforeAll(() => {
    app = createApp({ checkDatabase: async () => undefined });
  });

  afterAll(async () => {
    if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  async function account(prefix: string, categories?: string[]) {
    const email = `${prefix}-${randomUUID()}@example.com`;
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await argon2.hash(password, {
          type: argon2.argon2id,
          memoryCost: 19_456,
          timeCost: 2,
          parallelism: 1,
        }),
        displayName: prefix,
        emailVerifiedAt: new Date(),
        accountConfiguration: categories
          ? { create: { animalCategories: categories } }
          : undefined,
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

    return { agent, id: user.id };
  }

  it("returns each authenticated account's configured categories and an empty array when not configured", async () => {
    const fishAndBirds = await account("onboarding-fish-birds", ["fish", "birds"]);
    const dogsAndCats = await account("onboarding-dogs-cats", ["dogs_cats"]);
    const notConfigured = await account("onboarding-not-configured");

    const fishAndBirdsResponse = await fishAndBirds.agent
      .get("/api/v1/onboarding/progress")
      .expect(200);
    expect(fishAndBirdsResponse.body.categories).toEqual(["fish", "birds"]);
    expect(fishAndBirdsResponse.body.completed).toMatchObject({
      animal: false,
      feeding: false,
      weight: false,
      shed: false,
      reminder: false,
      clutch: false,
      egg: false,
    });
    expect(fishAndBirdsResponse.body.dismissedSuggestions).toEqual([]);

    const dogsAndCatsResponse = await dogsAndCats.agent
      .get("/api/v1/onboarding/progress")
      .expect(200);
    expect(dogsAndCatsResponse.body.categories).toEqual(["dogs_cats"]);

    const notConfiguredResponse = await notConfigured.agent
      .get("/api/v1/onboarding/progress")
      .expect(200);
    expect(notConfiguredResponse.body.categories).toEqual([]);
  });
});
