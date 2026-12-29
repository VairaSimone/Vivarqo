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

    return { agent, csrf, id: user.id };
  }

  function post(agent: ReturnType<typeof request.agent>, csrf: string, payload: Record<string, unknown>) {
    return agent.post("/api/v1/onboarding/tutorial")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send(payload);
  }

  it("returns independent milestone maps for each animal category", async () => {
    const fishAndBirds = await account("onboarding-fish-birds", ["fish", "birds"]);
    const dogsAndCats = await account("onboarding-dogs-cats", ["dogs_cats"]);
    const notConfigured = await account("onboarding-not-configured");

    const fishAndBirdsResponse = await fishAndBirds.agent
      .get("/api/v1/onboarding/progress")
      .expect(200);
    expect(fishAndBirdsResponse.body.categories).toEqual(["fish", "birds"]);
    expect(fishAndBirdsResponse.body.completed).toMatchObject({
      reptiles: { animal: false, feeding: false, weight: false, shed: false, reminder: false, clutch: false, egg: false },
      fish: { aquarium: false, reading: false, population: false },
      birds: { aviary: false, bird: false, assignment: false, pair: false },
      dogs_cats: { animal: false, care: false, reproduction: false },
    });
    expect(fishAndBirdsResponse.body.dismissedSuggestions).toEqual([]);

    const dogsAndCatsResponse = await dogsAndCats.agent
      .get("/api/v1/onboarding/progress")
      .expect(200);
    expect(dogsAndCatsResponse.body.categories).toEqual(["dogs_cats"]);
    expect(dogsAndCatsResponse.body.completed.dogs_cats).toEqual({
      animal: false,
      care: false,
      reproduction: false,
    });

    const notConfiguredResponse = await notConfigured.agent
      .get("/api/v1/onboarding/progress")
      .expect(200);
    expect(notConfiguredResponse.body.categories).toEqual([]);
  });

  it("persists tutorial lifecycle and resumes the last saved step", async () => {
    const { agent, csrf, id } = await account("onboarding-tutorial-state", ["reptiles", "fish", "birds", "dogs_cats"]);

    const initial = await agent.get("/api/v1/onboarding/tutorial").expect(200);
    expect(initial.body).toMatchObject({ status: "not_started", step: 0, version: 1 });

    const started = await post(agent, csrf, { action: "start" }).expect(200);
    expect(started.body).toMatchObject({ status: "in_progress", step: 0, version: 2 });

    const progressed = await post(agent, csrf, { action: "progress", step: 13 }).expect(200);
    expect(progressed.body).toMatchObject({ status: "in_progress", step: 13, version: 2 });
    await post(agent, csrf, { action: "progress", step: 14 }).expect(400);

    const interrupted = await post(agent, csrf, { action: "interrupt", step: 13 }).expect(200);
    expect(interrupted.body).toMatchObject({ status: "interrupted", step: 13 });
    expect(interrupted.body.interruptedAt).toEqual(expect.any(String));

    const resumed = await post(agent, csrf, { action: "start" }).expect(200);
    expect(resumed.body).toMatchObject({ status: "in_progress", step: 13, version: 2 });
    expect(resumed.body.interruptedAt).toBeNull();

    const skipped = await post(agent, csrf, { action: "skip", step: 13 }).expect(200);
    expect(skipped.body).toMatchObject({ status: "skipped", step: 13 });
    expect(skipped.body.skippedAt).toEqual(expect.any(String));

    // A deliberate review after skipping starts from the beginning.
    const restarted = await post(agent, csrf, { action: "start" }).expect(200);
    expect(restarted.body).toMatchObject({ status: "in_progress", step: 0 });
    expect(restarted.body.skippedAt).toBeNull();

    const completed = await post(agent, csrf, { action: "complete", step: 13 }).expect(200);
    expect(completed.body).toMatchObject({ status: "completed", step: 13, version: 2 });
    expect(completed.body.completedAt).toEqual(expect.any(String));

    // The persistent Tour button can open a fresh review after completion.
    const reviewed = await post(agent, csrf, { action: "start" }).expect(200);
    expect(reviewed.body).toMatchObject({ status: "in_progress", step: 0, version: 2 });
    expect(reviewed.body.completedAt).toBeNull();

    // A user who completed the previous guide version must be restarted on the new version.
    await prisma.accountConfiguration.update({
      where: { userId: id },
      data: {
        tutorialStatus: "completed",
        tutorialStep: 9,
        tutorialVersion: 1,
        tutorialCompletedAt: new Date(),
      },
    });
    const restartedAfterUpgrade = await post(agent, csrf, { action: "start" }).expect(200);
    expect(restartedAfterUpgrade.body).toMatchObject({ status: "in_progress", step: 0, version: 2 });
    expect(restartedAfterUpgrade.body.completedAt).toBeNull();
  });

  it("does not allow starting the tutorial before initial workspace setup", async () => {
    const { agent, csrf } = await account("onboarding-tutorial-no-setup");
    await post(agent, csrf, { action: "start" }).expect(409);
  });
});
