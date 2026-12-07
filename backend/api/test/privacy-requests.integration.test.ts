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

describe.skipIf(!integrationEnabled)("privacy request tracking PostgreSQL integration", () => {
  let app: Express;
  const userIds: string[] = [];

  beforeAll(() => {
    app = createApp({ checkDatabase: async () => undefined });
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
    return { agent, csrf };
  }

  it("creates a request and lists only requests belonging to the authenticated account", async () => {
    const first = await createAuthenticatedAgent("privacy-first-" + randomUUID() + "@example.com");
    const second = await createAuthenticatedAgent("privacy-second-" + randomUUID() + "@example.com");

    await first.agent.post("/api/v1/privacy-requests")
      .set("Origin", origin)
      .set("X-CSRF-Token", first.csrf)
      .send({ requestType: "access", message: "I would like to receive a copy of my personal data." })
      .expect(201)
      .expect((response) => {
        expect(response.body.request).toMatchObject({
          requestType: "access",
          status: "received",
          message: "I would like to receive a copy of my personal data.",
        });
        expect(response.body.request.id).toMatch(/^[0-9a-f-]{36}$/i);
        expect(response.body.request.createdAt).toBeTruthy();
      });

    await first.agent.get("/api/v1/privacy-requests")
      .expect(200)
      .expect((response) => {
        expect(response.body.requests).toHaveLength(1);
        expect(response.body.requests[0].requestType).toBe("access");
      });

    await second.agent.get("/api/v1/privacy-requests")
      .expect(200)
      .expect((response) => expect(response.body.requests).toEqual([]));
  });

  it("rejects malformed or too-short privacy requests", async () => {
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
  });
});
