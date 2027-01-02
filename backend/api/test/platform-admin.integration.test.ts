import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";

const integrationEnabled = process.env.RUN_DB_INTEGRATION === "true";

describe.skipIf(!integrationEnabled)("Platform administrator support console", () => {
  const emailSuffix = randomUUID();
  const testEmails = [
    `platform-admin-${emailSuffix}@example.com`,
    `platform-target-${emailSuffix}@example.com`,
  ];
  const password = "Correct-Horse-Battery-42!";
  const origin = "http://localhost:5173";
  let app: Express;
  let adminId = "";
  let targetId = "";

  beforeAll(async () => {
    app = createApp({
      checkDatabase: async () => undefined,
      enforceTermsReacceptance: false,
    });
    const passwordHash = await argon2.hash(password);
    const [admin, target] = await Promise.all([
      prisma.user.create({
        data: {
          email: testEmails[0]!,
          passwordHash,
          displayName: "Platform Admin Integration",
          emailVerifiedAt: new Date(),
          termsAcceptedAt: new Date(),
          termsVersion: "2026-12-31-v1.2",
          isPlatformAdmin: true,
        },
        select: { id: true },
      }),
      prisma.user.create({
        data: {
          email: testEmails[1]!,
          passwordHash,
          displayName: "Target Breeder Integration",
          emailVerifiedAt: new Date(),
          termsAcceptedAt: new Date(),
          termsVersion: "2026-12-31-v1.2",
        },
        select: { id: true },
      }),
    ]);
    adminId = admin.id;
    targetId = target.id;
    const fixtureAnimal = await prisma.animal.create({
      data: {
        userId: targetId,
        name: "Boa Support Fixture",
        species: "Boa constrictor",
        category: "reptiles",
        identifier: "SUPPORT-" + emailSuffix.slice(0, 8),
      },
      select: { id: true },
    });
    await prisma.animalLocationMove.create({
      data: {
        userId: targetId,
        animalId: fixtureAnimal.id,
        movedAt: new Date("2026-12-30T12:00:00.000Z"),
        reason: "Support dossier integration fixture",
      },
    });
  });

  afterAll(async () => {
    if (adminId || targetId) {
      await prisma.user.deleteMany({ where: { id: { in: [adminId, targetId].filter(Boolean) } } });
    }
  });

  async function signIn(email: string) {
    const agent = request.agent(app);
    const csrf = await agent.get("/api/v1/auth/csrf");
    expect(csrf.status).toBe(200);
    const response = await agent
      .post("/api/v1/auth/login")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf.body.csrfToken as string)
      .send({ email, password });
    expect(response.status).toBe(200);
    return { agent, csrfToken: csrf.body.csrfToken as string };
  }

  it("lists all accounts, exposes support data, grants entitlements, and controls account access", async () => {
    const admin = await signIn(testEmails[0]!);
    const target = await signIn(testEmails[1]!);

    const denied = await target.agent.get("/api/v1/admin/users");
    expect(denied.status).not.toBe(200);

    const list = await admin.agent.get("/api/v1/admin/users?page=1&pageSize=50&status=all");
    expect(list.status).toBe(200);
    expect(list.body.actorUserId).toBe(adminId);
    expect(list.body.users.some((user: { id: string }) => user.id === targetId)).toBe(true);

    const detail = await admin.agent.get("/api/v1/admin/users/" + targetId);
    expect(detail.status).toBe(200);
    expect(detail.body.user.email).toBe(testEmails[1]);
    expect(detail.body.animals).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "Boa Support Fixture", species: "Boa constrictor", hasPhoto: false }),
    ]));
    expect(detail.body.animals[0]).not.toHaveProperty("photoKey");

    const fixtureAnimal = await prisma.animal.findFirstOrThrow({
      where: { userId: targetId, name: "Boa Support Fixture" },
      select: { id: true },
    });
    const animalDossier = await admin.agent.get(
      "/api/v1/admin/users/" + targetId + "/animals/" + fixtureAnimal.id,
    );
    expect(animalDossier.status).toBe(200);
    expect(animalDossier.body.animal.name).toBe("Boa Support Fixture");
    expect(animalDossier.body.records.locationMoves).toEqual([
      expect.objectContaining({
        reason: "Support dossier integration fixture",
        movedAt: "2026-12-30T12:00:00.000Z",
      }),
    ]);
    expect(await prisma.auditEvent.count({
      where: { userId: adminId, action: "platform_admin.user_viewed", entityId: targetId },
    })).toBeGreaterThan(0);

    const promoted = await admin.agent
      .patch("/api/v1/admin/users/" + targetId + "/role")
      .set("Origin", origin)
      .set("X-CSRF-Token", admin.csrfToken)
      .send({ isPlatformAdmin: true });
    expect(promoted.status).toBe(200);
    expect(promoted.body.user.isPlatformAdmin).toBe(true);

    const refreshedTarget = await target.agent.get("/api/v1/auth/me");
    expect(refreshedTarget.status).toBe(200);
    expect(refreshedTarget.body.user.isPlatformAdmin).toBe(true);

    const collaborators = await target.agent.get("/api/v1/collaborators");
    expect(collaborators.status).toBe(200);
    expect(collaborators.body.premiumEnabled).toBe(true);
    expect(collaborators.body.collaboratorLimit).toBeNull();

    const subscription = await target.agent.get("/api/v1/billing/subscription");
    expect(subscription.status).toBe(200);
    expect(subscription.body.entitlements).toMatchObject({
      isPlatformAdmin: true,
      paidSubscription: false,
      accessAllowed: true,
      maxAnimals: null,
      maxDocuments: null,
      maxStorageBytes: null,
    });

    const templates = await target.agent.get("/api/v1/billing/qr-templates");
    expect(templates.status).toBe(200);
    expect(templates.body.templates.length).toBeGreaterThan(0);
    expect(templates.body.templates.every((template: { unlocked: boolean }) => template.unlocked)).toBe(true);

    const noCheckout = await target.agent
      .post("/api/v1/billing/qr-templates/classic/checkout")
      .set("Origin", origin)
      .set("X-CSRF-Token", target.csrfToken)
      .send({ returnPath: "/animals" });
    expect(noCheckout.status).toBe(200);
    expect(noCheckout.body.alreadyUnlocked).toBe(true);
    expect(noCheckout.body.url).toBeNull();

    const cannotBlockAdmin = await admin.agent
      .patch("/api/v1/admin/users/" + targetId + "/status")
      .set("Origin", origin)
      .set("X-CSRF-Token", admin.csrfToken)
      .send({ accountStatus: "blocked" });
    expect(cannotBlockAdmin.status).toBe(409);
    expect(cannotBlockAdmin.body.code).toBe("DEMOTE_ADMIN_BEFORE_BLOCKING");

    const revokedRole = await admin.agent
      .patch("/api/v1/admin/users/" + targetId + "/role")
      .set("Origin", origin)
      .set("X-CSRF-Token", admin.csrfToken)
      .send({ isPlatformAdmin: false });
    expect(revokedRole.status).toBe(200);
    expect(revokedRole.body.user.isPlatformAdmin).toBe(false);

    const blocked = await admin.agent
      .patch("/api/v1/admin/users/" + targetId + "/status")
      .set("Origin", origin)
      .set("X-CSRF-Token", admin.csrfToken)
      .send({ accountStatus: "blocked", reason: "Integration test block" });
    expect(blocked.status).toBe(200);
    expect(blocked.body.user.accountStatus).toBe("blocked");

    const invalidatedSession = await target.agent.get("/api/v1/auth/me");
    expect(invalidatedSession.status).toBe(401);

    const blockedLoginAgent = request.agent(app);
    const blockedLoginCsrf = await blockedLoginAgent.get("/api/v1/auth/csrf");
    const deniedLogin = await blockedLoginAgent
      .post("/api/v1/auth/login")
      .set("Origin", origin)
      .set("X-CSRF-Token", blockedLoginCsrf.body.csrfToken as string)
      .send({ email: testEmails[1], password });
    expect(deniedLogin.status).toBe(401);

    const unblocked = await admin.agent
      .patch("/api/v1/admin/users/" + targetId + "/status")
      .set("Origin", origin)
      .set("X-CSRF-Token", admin.csrfToken)
      .send({ accountStatus: "active", reason: "Integration test restore" });
    expect(unblocked.status).toBe(200);
    expect(unblocked.body.user.accountStatus).toBe("active");

    const selfRoleChange = await admin.agent
      .patch("/api/v1/admin/users/" + adminId + "/role")
      .set("Origin", origin)
      .set("X-CSRF-Token", admin.csrfToken)
      .send({ isPlatformAdmin: false });
    expect(selfRoleChange.status).toBe(409);
    expect(selfRoleChange.body.code).toBe("PLATFORM_ADMIN_SELF_CHANGE_DISABLED");
  });
  it("previews a filtered audience and queues an admin announcement", async () => {
    await prisma.notificationPreferences.upsert({
      where: { userId: targetId },
      create: { userId: targetId, serviceEmailEnabled: true },
      update: { serviceEmailEnabled: true },
    });
    const admin = await signIn(testEmails[0]!);
    const filters = {
      locale: "it",
      subscription: "all",
      hasAnimals: "yes",
      emailVerification: "verified",
      includePlatformAdmins: false,
    };
    const preview = await admin.agent
      .post("/api/v1/admin/broadcasts/preview")
      .set("Origin", origin)
      .set("X-CSRF-Token", admin.csrfToken)
      .send({ channel: "email", filters });
    expect(preview.status).toBe(200);
    expect(preview.body.matchedUsers).toBeGreaterThanOrEqual(1);
    expect(preview.body.emailRecipients).toBeGreaterThanOrEqual(1);
    expect(preview.body.pushRecipients).toBe(0);

    const queued = await admin.agent
      .post("/api/v1/admin/broadcasts")
      .set("Origin", origin)
      .set("X-CSRF-Token", admin.csrfToken)
      .send({
        channel: "email",
        filters,
        italian: { title: "Aggiornamento Vivarqo", body: "Una comunicazione di prova." },
        english: { title: "Vivarqo update", body: "A test announcement." },
      });
    expect(queued.status).toBe(202);
    expect(queued.body.campaign).toMatchObject({ status: "queued" });
    expect(queued.body.audience.matchedUsers).toBeGreaterThanOrEqual(1);
    const stored = await prisma.platformBroadcast.findUnique({
      where: { id: queued.body.campaign.id as string },
    });
    expect(stored?.createdByUserId).toBe(adminId);
    expect(stored?.titleIt).toBe("Aggiornamento Vivarqo");
  });

});
