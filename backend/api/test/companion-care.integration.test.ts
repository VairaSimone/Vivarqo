import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";

const integrationEnabled = process.env.RUN_DB_INTEGRATION === "true";
const origin = "http://localhost:5173";
const password = "Correct-Horse-Battery-42!";

describe.skipIf(!integrationEnabled)("Companion care recurrence PostgreSQL integration", () => {
  const userIds: string[] = [];
  let app: Express;

  beforeAll(() => {
    app = createApp({ checkDatabase: async () => undefined });
  });

  afterAll(async () => {
    if (userIds.length) {
      const inUsers = { in: userIds };
      await prisma.task.deleteMany({ where: { userId: inUsers } });
      await prisma.companionCareRecord.deleteMany({ where: { userId: inUsers } });
      await prisma.reminderRule.deleteMany({ where: { userId: inUsers } });
      await prisma.animal.deleteMany({ where: { userId: inUsers } });
      await prisma.accountConfiguration.deleteMany({ where: { userId: inUsers } });
      await prisma.auditEvent.deleteMany({ where: { userId: inUsers } });
      await prisma.user.deleteMany({ where: { id: inUsers } });
    }
    await prisma.$disconnect();
  });

  it("updates the already-scheduled recurrence after its first care task is completed", async () => {
    const email = "companion-care-" + randomUUID() + "@example.com";
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await argon2.hash(password, {
          type: argon2.argon2id,
          memoryCost: 19_456,
          timeCost: 2,
          parallelism: 1,
        }),
        displayName: "Companion Care Integration",
        emailVerifiedAt: new Date(),
        timezone: "Europe/Rome",
      },
      select: { id: true },
    });
    userIds.push(user.id);

    await prisma.accountConfiguration.create({
      data: { userId: user.id, animalCategories: ["dogs_cats"] },
    });
    const animal = await prisma.animal.create({
      data: {
        userId: user.id,
        name: "Care recurrence dog",
        species: "Canis lupus familiaris",
        category: "dogs_cats",
        sex: "female",
      },
      select: { id: true },
    });

    const agent = request.agent(app);
    const csrf = (await agent.get("/api/v1/auth/csrf").expect(200)).body.csrfToken as string;
    await agent
      .post("/api/v1/auth/login")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({ email, password })
      .expect(200);

    const created = await agent
      .post("/api/v1/companion-care")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({
        animalId: animal.id,
        kind: "vaccination",
        title: "Initial vaccination",
        occurredAt: new Date().toISOString(),
        nextDueAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        recurrenceIntervalDays: 30,
      })
      .expect(201);

    const recordId = created.body.record.id as string;
    const initialTask = await prisma.task.findFirstOrThrow({
      where: { userId: user.id, companionCareRecordId: recordId, status: "open" },
      select: { id: true },
    });
    const completed = await agent
      .post("/api/v1/tasks/" + initialTask.id + "/complete")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({})
      .expect(200);
    const nextTaskId = completed.body.nextTask.id as string;
    const reminderRuleId = created.body.record.reminderRuleId as string;

    const revisedDueAt = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    await agent
      .patch("/api/v1/companion-care/" + recordId)
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({
        title: "Updated vaccination",
        nextDueAt: revisedDueAt.toISOString(),
      })
      .expect(200);

    const scheduledTask = await prisma.task.findUniqueOrThrow({ where: { id: nextTaskId } });
    expect(scheduledTask).toMatchObject({
      status: "open",
      title: "Updated vaccination",
      reminderRuleId,
    });
    expect(scheduledTask.dueAt.getTime()).toBe(revisedDueAt.getTime());
    expect(await prisma.task.count({
      where: { userId: user.id, reminderRuleId, status: "open" },
    })).toBe(1);
  }, 45_000);
});
