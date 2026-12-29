import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import { snakeBeeImportTaskDescription } from "../src/modules/domain/snakebee-import-format.js";

const integrationEnabled = process.env.RUN_DB_INTEGRATION === "true";
const origin = "http://localhost:5173";
const password = "Correct-Horse-Battery-42!";

function localDate(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function addDate(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year!, month! - 1, day! + days)).toISOString().slice(0, 10);
}

describe.skipIf(!integrationEnabled)("Operations, reminders, Today and calendar PostgreSQL integration", () => {
  const userIds: string[] = [];
  let app: Express;

  beforeAll(() => {
    app = createApp({ checkDatabase: async () => undefined });
  });

  afterAll(async () => {
    if (userIds.length) {
      const inUsers = { in: userIds };
      await prisma.task.deleteMany({ where: { userId: inUsers } });
      await prisma.reminderRule.deleteMany({ where: { userId: inUsers } });
      await prisma.reproductiveEvent.deleteMany({ where: { cycle: { is: { userId: inUsers } } } });
      await prisma.clutch.deleteMany({ where: { cycle: { is: { userId: inUsers } } } });
      await prisma.reproductionCycle.deleteMany({ where: { userId: inUsers } });
      await prisma.auditEvent.deleteMany({ where: { userId: inUsers } });
      await prisma.animal.deleteMany({ where: { userId: inUsers } });
      await prisma.user.deleteMany({ where: { id: inUsers } });
    }
    await prisma.$disconnect();
  });

  async function account() {
    const email = `operations-${randomUUID()}@example.com`;
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await argon2.hash(password, {
          type: argon2.argon2id,
          memoryCost: 19_456,
          timeCost: 2,
          parallelism: 1,
        }),
        displayName: "Operations Integration",
        emailVerifiedAt: new Date(),
        timezone: "Europe/Rome",
      },
    });
    userIds.push(user.id);
    const agent = request.agent(app);
    const csrf = (await agent.get("/api/v1/auth/csrf")).body.csrfToken as string;
    const login = await agent
      .post("/api/v1/auth/login")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({ email, password });
    expect(login.status).toBe(200);
    return { userId: user.id, agent, csrf };
  }

  function task(
    context: Awaited<ReturnType<typeof account>>,
    payload: Record<string, unknown> = {},
  ) {
    return context.agent
      .post("/api/v1/tasks")
      .set("Origin", origin)
      .set("X-CSRF-Token", context.csrf)
      .send({
        title: "Check animal enclosure",
        category: "cleaning",
        dueAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        ...payload,
      });
  }

  async function animal(context: Awaited<ReturnType<typeof account>>, name: string) {
    return prisma.animal.create({
      data: {
        userId: context.userId,
        name,
        species: "Python regius",
        sex: "unknown",
      },
    });
  }

  it("creates, filters, updates and completes tasks with ownership isolation", async () => {
    const owner = await account();
    const other = await account();
    const pet = await animal(owner, "Task animal");
    const assignees = await owner.agent.get("/api/v1/tasks/assignees").expect(200);
    expect(assignees.body.members.some((item: { id: string }) => item.id === owner.userId)).toBe(true);
    const created = await task(owner, { animalId: pet.id, assignedToUserId: owner.userId }).expect(201);
    expect(created.body.task.status).toBe("open");
    expect(created.body.task.animalId).toBe(pet.id);
    expect(created.body.task.assignedToUserId).toBe(owner.userId);
    expect(created.body.task.assignedTo.id).toBe(owner.userId);

    const list = await owner.agent.get("/api/v1/tasks?status=open&category=cleaning&assignedTo=mine").expect(200);
    expect(list.body.tasks.some((item: { id: string; assignedToUserId: string | null }) => item.id === created.body.task.id && item.assignedToUserId === owner.userId)).toBe(true);

    const hidden = await other.agent.get(`/api/v1/tasks/${created.body.task.id}`).expect(404);
    expect(hidden.body.code).toBe("TASK_NOT_FOUND");

    const invalid = await task(owner, { category: "not-a-category" }).expect(400);
    expect(invalid.body.code).toBe("VALIDATION_ERROR");

    const updated = await owner.agent
      .patch(`/api/v1/tasks/${created.body.task.id}`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({ title: "Clean the terrarium" })
      .expect(200);
    expect(updated.body.task.title).toBe("Clean the terrarium");

    await owner.agent
      .post(`/api/v1/tasks/${created.body.task.id}/complete`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({})
      .expect(200);
    const completed = await owner.agent.get("/api/v1/tasks?status=completed").expect(200);
    expect(completed.body.tasks.some((item: { id: string }) => item.id === created.body.task.id)).toBe(true);
    const secondCompletion = await owner.agent
      .post(`/api/v1/tasks/${created.body.task.id}/complete`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({})
      .expect(409);
    expect(secondCompletion.body.code).toBe("TASK_NOT_OPEN");
  });

  it("bulk-cleans only this account's past open SnakeBee feeding reminders", async () => {
    const owner = await account();
    const other = await account();
    const pastDueAt = new Date(Date.now() - 3 * 86_400_000).toISOString();
    const futureDueAt = new Date(Date.now() + 3 * 86_400_000).toISOString();

    const importedPast = await task(owner, {
      title: "Prossima alimentazione",
      category: "feeding",
      description: snakeBeeImportTaskDescription,
      dueAt: pastDueAt,
    }).expect(201);
    const importedFuture = await task(owner, {
      title: "Prossima alimentazione",
      category: "feeding",
      description: snakeBeeImportTaskDescription,
      dueAt: futureDueAt,
    }).expect(201);
    const manualPast = await task(owner, {
      title: "Controllo manuale",
      category: "feeding",
      description: "Promemoria inserito manualmente.",
      dueAt: pastDueAt,
    }).expect(201);
    const otherImportedPast = await task(other, {
      title: "Prossima alimentazione",
      category: "feeding",
      description: snakeBeeImportTaskDescription,
      dueAt: pastDueAt,
    }).expect(201);

    const staleNotification = await prisma.notification.create({
      data: {
        userId: owner.userId,
        category: "care",
        title: "Attività da completare: Prossima alimentazione",
        body: "È scaduta.",
        targetPath: `/tasks/${importedPast.body.task.id}`,
      },
    });
    const queuedPush = await prisma.pushDeliveryAttempt.create({
      data: {
        userId: owner.userId,
        notificationId: staleNotification.id,
        deliveryKey: `snakebee-cleanup:${staleNotification.id}`,
        attemptNumber: 1,
        status: "queued",
        scheduledAt: new Date(),
      },
    });

    const summary = await owner.agent.get("/api/v1/tasks/imports/snakebee/overdue").expect(200);
    expect(summary.body.count).toBe(1);

    const removed = await owner.agent
      .delete("/api/v1/tasks/imports/snakebee/overdue")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .expect(200);
    expect(removed.body.deletedCount).toBe(1);

    expect(await prisma.task.findUnique({ where: { id: importedPast.body.task.id } })).toBeNull();
    expect(await prisma.task.findUnique({ where: { id: importedFuture.body.task.id } })).not.toBeNull();
    expect(await prisma.task.findUnique({ where: { id: manualPast.body.task.id } })).not.toBeNull();
    expect(await prisma.task.findUnique({ where: { id: otherImportedPast.body.task.id } })).not.toBeNull();
    expect(await prisma.notification.findUnique({ where: { id: staleNotification.id } })).toBeNull();
    const cancelledPush = await prisma.pushDeliveryAttempt.findUniqueOrThrow({ where: { id: queuedPush.id } });
    expect(cancelledPush.notificationId).toBeNull();
  });

  it("creates recurring rules, materializes occurrences, and preserves completed history", async () => {
    const owner = await account();
    const pet = await animal(owner, "Recurring snake");
    // A decades-old due date must advance without iterating once per missed occurrence.
    const dueAt = new Date("2000-01-01T10:00:00.000Z");
    const created = await owner.agent
      .post("/api/v1/tasks/reminder-rules")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        title: "Weigh snake",
        category: "weighing",
        intervalDays: 2,
        nextDueAt: dueAt.toISOString(),
        animalId: pet.id,
      })
      .expect(201);
    expect(created.body.task).toBeTruthy();
    expect(created.body.rule.intervalDays).toBe(2);

    const done = await owner.agent
      .post(`/api/v1/tasks/${created.body.task.id}/complete`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({})
      .expect(200);
    expect(done.body.task.status).toBe("completed");
    expect(done.body.nextTask.status).toBe("open");
    expect(new Date(done.body.nextDueAt).getTime()).toBeGreaterThan(Date.now());

    const rules = await owner.agent.get("/api/v1/tasks/reminder-rules?enabled=true").expect(200);
    expect(rules.body.reminderRules.some((rule: { id: string }) => rule.id === created.body.rule.id)).toBe(true);
    const history = await owner.agent.get("/api/v1/tasks?status=completed").expect(200);
    expect(history.body.tasks.some((item: { id: string }) => item.id === created.body.task.id)).toBe(true);

    await owner.agent
      .delete(`/api/v1/tasks/reminder-rules/${created.body.rule.id}`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .expect(200);
    const disabled = await owner.agent.get("/api/v1/tasks/reminder-rules?enabled=false").expect(200);
    expect(disabled.body.reminderRules.some((rule: { id: string }) => rule.id === created.body.rule.id)).toBe(true);
  });

  it("keeps recurring rule templates synchronized and replaces deleted or dismissed occurrences", async () => {
    const owner = await account();
    const pet = await animal(owner, "Recurring edit animal");
    const dueAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const created = await owner.agent
      .post("/api/v1/tasks/reminder-rules")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        title: "Original reminder",
        description: "Original instructions",
        category: "cleaning",
        intervalDays: 3,
        nextDueAt: dueAt.toISOString(),
        animalId: pet.id,
      })
      .expect(201);

    const editedDueAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
    await owner.agent
      .patch(`/api/v1/tasks/${created.body.task.id}`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        title: "Updated reminder",
        description: "Updated instructions",
        category: "weighing",
        dueAt: editedDueAt.toISOString(),
      })
      .expect(200);

    let rules = await owner.agent.get("/api/v1/tasks/reminder-rules?enabled=true").expect(200);
    let rule = rules.body.reminderRules.find((item: { id: string }) => item.id === created.body.rule.id);
    expect(rule).toMatchObject({
      title: "Updated reminder",
      description: "Updated instructions",
      category: "weighing",
      intervalDays: 3,
    });
    expect(new Date(rule.nextDueAt).getTime()).toBe(editedDueAt.getTime());

    await owner.agent
      .delete(`/api/v1/tasks/${created.body.task.id}`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .expect(204);

    let openTasks = await owner.agent.get("/api/v1/tasks?status=open&pageSize=100").expect(200);
    let nextTask = openTasks.body.tasks.find((item: { reminderRuleId: string }) => item.reminderRuleId === created.body.rule.id);
    expect(nextTask).toBeTruthy();
    expect(nextTask).toMatchObject({
      title: "Updated reminder",
      description: "Updated instructions",
      category: "weighing",
    });
    expect(new Date(nextTask.dueAt).getTime()).toBeGreaterThan(editedDueAt.getTime());

    await owner.agent
      .patch(`/api/v1/tasks/${nextTask.id}`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({ status: "dismissed" })
      .expect(200);

    await owner.agent
      .patch(`/api/v1/tasks/${nextTask.id}`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({ status: "open" })
      .expect(409);

    openTasks = await owner.agent.get("/api/v1/tasks?status=open&pageSize=100").expect(200);
    const replacement = openTasks.body.tasks.find((item: { reminderRuleId: string }) => item.reminderRuleId === created.body.rule.id);
    expect(replacement).toBeTruthy();
    expect(replacement.id).not.toBe(nextTask.id);
    rules = await owner.agent.get("/api/v1/tasks/reminder-rules?enabled=true").expect(200);
    rule = rules.body.reminderRules.find((item: { id: string }) => item.id === created.body.rule.id);
    expect(new Date(rule.nextDueAt).getTime()).toBe(new Date(replacement.dueAt).getTime());
  });

  it("builds Today and calendar data in the account timezone and does not leak other accounts' events", async () => {
    const owner = await account();
    const other = await account();
    const now = new Date();
    const today = localDate(now);
    const tomorrow = addDate(today, 1);
    const dueSoonAt = new Date(now.getTime() + 30 * 60 * 1000);
    const dueSoonIsToday = localDate(dueSoonAt) === today;
    const dueSoon = await task(owner, { title: "Due soon", dueAt: dueSoonAt.toISOString() }).expect(201);
    const overdue = await task(owner, { title: "Overdue action", dueAt: new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString() }).expect(201);
    const upcoming = await task(owner, { title: "Upcoming action", dueAt: new Date(now.getTime() + 2 * 86_400_000).toISOString() }).expect(201);
    const otherUpcoming = await task(other, { title: "Private upcoming action", dueAt: new Date(now.getTime() + 2 * 86_400_000).toISOString() }).expect(201);

    const cycle = await prisma.reproductionCycle.create({
      data: {
        userId: owner.userId,
        name: "Calendar cycle",
        startedOn: new Date(`${today}T00:00:00.000Z`),
        status: "active",
      },
    });
    const ownEvent = await prisma.reproductiveEvent.create({
      data: { cycleId: cycle.id, eventType: "laying", occurredAt: new Date(now.getTime() + 2 * 60 * 60 * 1000), details: "Calendar test" },
    });
    // 23:30 UTC is already the following calendar day in Europe/Rome.
    const midnightEvent = await prisma.reproductiveEvent.create({
      data: { cycleId: cycle.id, eventType: "laying", occurredAt: new Date(`${today}T23:30:00.000Z`), details: "Timezone de-duplication test" },
    });
    const midnightClutch = await prisma.clutch.create({
      data: { cycleId: cycle.id, laidOn: new Date(`${tomorrow}T00:00:00.000Z`), eggCount: 1, status: "active" },
    });
    const otherCycle = await prisma.reproductionCycle.create({
      data: {
        userId: other.userId,
        name: "Private cycle",
        startedOn: new Date(`${today}T00:00:00.000Z`),
        status: "active",
      },
    });
    await prisma.reproductiveEvent.create({
      data: { cycleId: otherCycle.id, eventType: "hatch", occurredAt: new Date(now.getTime() + 2 * 60 * 60 * 1000), details: "Should not appear" },
    });

    const home = await owner.agent.get("/api/v1/home/today").expect(200);
    expect(home.body.timezone).toBe("Europe/Rome");
    expect(home.body.tasks.dueToday.some((item: { id: string }) => item.id === dueSoon.body.task.id)).toBe(dueSoonIsToday);
    expect(home.body.tasks.overdue.some((item: { id: string }) => item.id === overdue.body.task.id)).toBe(true);
    expect(home.body.tasks.upcoming.some((item: { id: string }) => item.id === upcoming.body.task.id)).toBe(true);
    expect(home.body.tasks.upcoming.some((item: { id: string }) => item.id === otherUpcoming.body.task.id)).toBe(false);
    expect(home.body.counts.upcoming).toBeGreaterThanOrEqual(1);
    expect(home.body.quickActions.some((item: { key: string }) => item.key === "bulk-feeding")).toBe(true);

    const calendar = await owner.agent
      .get(`/api/v1/calendar?from=${today}&to=${tomorrow}&view=week`)
      .expect(200);
    expect(calendar.body.items.some((item: { id: string }) => item.id === ownEvent.id)).toBe(true);
    expect(calendar.body.items.some((item: { id: string }) => item.id === midnightEvent.id)).toBe(true);
    expect(calendar.body.items.some((item: { id: string }) => item.id === midnightClutch.id)).toBe(false);
    expect(calendar.body.items.some((item: { id: string }) => item.title === "Should not appear")).toBe(false);
    expect(calendar.body.items.some((item: { id: string }) => item.id === dueSoon.body.task.id)).toBe(true);
  });

  it("validates reminder intervals and prevents attaching an animal from another account", async () => {
    const owner = await account();
    const other = await account();
    const foreignAnimal = await animal(other, "Foreign task animal");

    const invalid = await owner.agent
      .post("/api/v1/tasks/reminder-rules")
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        title: "Bad interval",
        category: "feeding",
        intervalDays: 0,
        nextDueAt: new Date().toISOString(),
      })
      .expect(400);
    expect(invalid.body.code).toBe("VALIDATION_ERROR");

    const forbidden = await task(owner, { animalId: foreignAnimal.id }).expect(404);
    expect(forbidden.body.code).toBe("ANIMAL_NOT_FOUND");
  });

  it("returns a seven-day activity trend scoped to the signed-in account", async () => {
    const owner = await account();
    const other = await account();

    const ownTask = await task(owner, { title: "Complete dashboard task" }).expect(201);
    await owner.agent
      .post(`/api/v1/tasks/${ownTask.body.task.id}/complete`)
      .set("Origin", origin)
      .set("X-CSRF-Token", owner.csrf)
      .send({})
      .expect(200);

    const otherTask = await task(other, { title: "Private dashboard task" }).expect(201);
    await other.agent
      .post(`/api/v1/tasks/${otherTask.body.task.id}/complete`)
      .set("Origin", origin)
      .set("X-CSRF-Token", other.csrf)
      .send({})
      .expect(200);

    const ownActivity = await owner.agent.get("/api/v1/home/today/activity").expect(200);
    const otherActivity = await other.agent.get("/api/v1/home/today/activity").expect(200);
    const today = localDate(new Date());
    const todayRow = ownActivity.body.days.find((day: { date: string }) => day.date === today);

    expect(ownActivity.body.days).toHaveLength(7);
    expect(ownActivity.body.days[0].date < ownActivity.body.days[6].date).toBe(true);
    expect(todayRow.completedTasks).toBe(1);
    expect(ownActivity.body.totals.completedTasks).toBe(1);
    expect(ownActivity.body.totals.total).toBe(1);
    expect(otherActivity.body.totals.completedTasks).toBe(1);
    expect(otherActivity.body.totals.total).toBe(1);
  });

});
