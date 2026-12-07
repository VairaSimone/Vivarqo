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
const staffEmail = "privacy-staff-" + randomUUID() + "@example.com";

describe.skipIf(!integrationEnabled)("privacy request tracking and staff backoffice PostgreSQL integration", () => {
  let app: Express;
  const userIds: string[] = [];

  beforeAll(() => {
    app = createApp({
      checkDatabase: async () => undefined,
      privacyAdminEmails: [staffEmail],
      privacyContactEmail: "simonevairavs@gmail.com",
    });
  });

  afterAll(async () => {
    if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  async function createAuthenticatedAgent(email: string) {
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await argon2.hash(password, {
          type: argon2.argon2id,
          memoryCost: 19_456,
          timeCost: 2,
          parallelism: 1,
        }),
        displayName: "Privacy Request Tester",
        emailVerifiedAt: new Date(),
      },
      select: { id: true },
    });
    userIds.push(user.id);

    const agent = request.agent(app);
    const csrf = (await agent.get("/api/v1/auth/csrf").expect(200)).body.csrfToken as string;
    await agent.post("/api/v1/auth/login")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({ email, password })
      .expect(200);
    return { agent, csrf, userId: user.id };
  }

  it("publishes the configured privacy contact without requiring authentication", async () => {
    await request(app)
      .get("/api/v1/privacy-requests/contact")
      .expect(200)
      .expect("Cache-Control", "public, max-age=300")
      .expect((response) => {
        expect(response.body).toEqual({ email: "simonevairavs@gmail.com" });
      });
  });

  it("creates requests, keeps them account-scoped and denies backoffice access to ordinary users", async () => {
    const first = await createAuthenticatedAgent("privacy-first-" + randomUUID() + "@example.com");
    const second = await createAuthenticatedAgent("privacy-second-" + randomUUID() + "@example.com");

    const created = await first.agent.post("/api/v1/privacy-requests")
      .set("Origin", origin)
      .set("X-CSRF-Token", first.csrf)
      .send({ requestType: "access", message: "I would like to receive a copy of my personal data." })
      .expect(201);

    expect(created.body.request).toMatchObject({
      requestType: "access",
      status: "received",
      message: "I would like to receive a copy of my personal data.",
    });
    expect(created.body.request.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(created.body.request.createdAt).toBeTruthy();

    await first.agent.get("/api/v1/privacy-requests")
      .expect(200)
      .expect((response) => {
        expect(response.body.requests).toHaveLength(1);
        expect(response.body.requests[0].requestType).toBe("access");
        expect(response.body.requests[0].events).toEqual([]);
      });

    await second.agent.get("/api/v1/privacy-requests")
      .expect(200)
      .expect((response) => expect(response.body.requests).toEqual([]));

    await second.agent.get("/api/v1/privacy-requests/admin/access")
      .expect(200)
      .expect((response) => expect(response.body.isPrivacyAdmin).toBe(false));
    await second.agent.get("/api/v1/privacy-requests/admin").expect(403);
  });

  it("allows allowlisted staff to take ownership, update status and keep private notes separate from requester-visible history", async () => {
    const staff = await createAuthenticatedAgent(staffEmail);
    const requester = await createAuthenticatedAgent("privacy-requester-" + randomUUID() + "@example.com");
    const created = await requester.agent.post("/api/v1/privacy-requests")
      .set("Origin", origin)
      .set("X-CSRF-Token", requester.csrf)
      .send({ requestType: "erasure", message: "Please review my account erasure request." })
      .expect(201);
    const requestId = created.body.request.id as string;

    await staff.agent.patch("/api/v1/privacy-requests/admin/" + randomUUID())
      .set("Origin", origin)
      .set("X-CSRF-Token", staff.csrf)
      .send({})
      .expect(400);

    await staff.agent.get("/api/v1/privacy-requests/admin/access")
      .expect(200)
      .expect((response) => {
        expect(response.body.isPrivacyAdmin).toBe(true);
        expect(response.body.userId).toBe(staff.userId);
      });

    await staff.agent.get("/api/v1/privacy-requests/admin")
      .expect(200)
      .expect((response) => {
        expect(response.body.requests.some((item: { id: string }) => item.id === requestId)).toBe(true);
      });

    await staff.agent.patch("/api/v1/privacy-requests/admin/" + requestId)
      .set("Origin", origin)
      .set("X-CSRF-Token", staff.csrf)
      .send({ status: "in_review" })
      .expect(409);

    await staff.agent.patch("/api/v1/privacy-requests/admin/" + requestId)
      .set("Origin", origin)
      .set("X-CSRF-Token", staff.csrf)
      .send({ assignedToMe: true })
      .expect(200)
      .expect((response) => {
        expect(response.body.request.assignedTo.id).toBe(staff.userId);
        expect(response.body.request.events.some((event: { eventType: string }) => event.eventType === "assigned")).toBe(true);
      });

    await staff.agent.patch("/api/v1/privacy-requests/admin/" + requestId)
      .set("Origin", origin)
      .set("X-CSRF-Token", staff.csrf)
      .send({
        status: "waiting_for_information",
        responseMessage: "Please provide the additional details needed to verify this request.",
        internalNote: "Identity verification is still outstanding; do not share this note with the requester.",
      })
      .expect(200)
      .expect((response) => {
        expect(response.body.request.status).toBe("waiting_for_information");
        expect(response.body.request.events.some((event: { internalNote?: string }) => event.internalNote?.includes("Identity verification"))).toBe(true);
      });

    await requester.agent.get("/api/v1/privacy-requests")
      .expect(200)
      .expect((response) => {
        const item = response.body.requests.find((value: { id: string }) => value.id === requestId);
        expect(item.status).toBe("waiting_for_information");
        expect(item.events).toEqual(expect.arrayContaining([
          expect.objectContaining({
            eventType: "status_changed",
            newStatus: "waiting_for_information",
          }),
          expect.objectContaining({
            eventType: "public_response",
            publicMessage: "Please provide the additional details needed to verify this request.",
          }),
        ]));
        expect(JSON.stringify(item)).not.toContain("Identity verification");
        expect(JSON.stringify(item)).not.toContain("internalNote");
      });

    await requester.agent.patch("/api/v1/privacy-requests/admin/" + requestId)
      .set("Origin", origin)
      .set("X-CSRF-Token", requester.csrf)
      .send({ status: "completed" })
      .expect(403);

    await staff.agent.patch("/api/v1/privacy-requests/admin/" + requestId)
      .set("Origin", origin)
      .set("X-CSRF-Token", staff.csrf)
      .send({ status: "completed" })
      .expect(200)
      .expect((response) => expect(response.body.request.resolvedAt).toBeTruthy());

    await staff.agent.get("/api/v1/privacy-requests/admin")
      .expect(200)
      .expect((response) => {
        const item = response.body.requests.find((value: { id: string }) => value.id === requestId);
        expect(JSON.stringify(item)).toContain("Identity verification");
        expect(item.status).toBe("completed");
      });
  });

  it("rejects malformed or too-short privacy requests and empty staff updates", async () => {
    const account = await createAuthenticatedAgent("privacy-invalid-" + randomUUID() + "@example.com");
    await account.agent.post("/api/v1/privacy-requests")
      .set("Origin", origin)
      .set("X-CSRF-Token", account.csrf)
      .send({ requestType: "unknown", message: "Too short" })
      .expect(400);

  });

  it("does not allow privacy requests to be accessed without an authenticated account", async () => {
    const anonymous = request.agent(app);
    await anonymous.get("/api/v1/privacy-requests").expect(401);
    await anonymous.get("/api/v1/privacy-requests/admin").expect(401);
  });
});
