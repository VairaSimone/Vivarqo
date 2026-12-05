import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import type { EmailSender, TransactionalEmail } from "../src/modules/auth/email-sender.js";

const enabled = process.env.RUN_DB_INTEGRATION === "true";
const origin = "http://localhost:5173";
const password = "Correct-Horse-Battery-42!";
const sentEmails: TransactionalEmail[] = [];
const userIds: string[] = [];
const sender: EmailSender = { send: async (message) => { sentEmails.push(message); } };

describe.skipIf(!enabled)("in-app feedback PostgreSQL integration", () => {
  let app: Express;
  let agent: ReturnType<typeof request.agent>;
  let csrf: string;

  beforeAll(async () => {
    app = createApp({
      checkDatabase: async () => undefined,
      emailSender: sender,
      feedbackInboxEmail: "feedback@example.com",
    });
    const email = "feedback-" + randomUUID() + "@example.com";
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 }),
        displayName: "Feedback tester",
        emailVerifiedAt: new Date(),
      },
    });
    userIds.push(user.id);
    agent = request.agent(app);
    csrf = (await agent.get("/api/v1/auth/csrf").expect(200)).body.csrfToken as string;
    await agent.post("/api/v1/auth/login")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({ email, password })
      .expect(200);
  });

  afterAll(async () => {
    if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it("reports configuration and delivers authenticated feedback safely", async () => {
    await agent.get("/api/v1/feedback/status").expect(200).expect((response) => {
      expect(response.body).toEqual({ enabled: true });
    });

    await agent.post("/api/v1/feedback")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({
        type: "bug",
        message: "The settings page shows <script>alert(1)</script> in the wrong place.",
        page: "/settings/notifications",
      })
      .expect(202)
      .expect((response) => expect(response.body.message).toBe("Feedback accepted"));

    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]).toMatchObject({
      to: "feedback@example.com",
      subject: "[Vivarqo] Bug report",
    });
    expect(sentEmails[0]!.html).toContain("&lt;script&gt;");
    expect(sentEmails[0]!.html).not.toContain("<script>");
    expect(sentEmails[0]!.html).toContain("/settings/notifications");
    expect(sentEmails[0]!.html).toContain("Feedback tester");
  });

  it("rejects feedback shorter than the minimum message length", async () => {
    await agent.post("/api/v1/feedback")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrf)
      .send({ type: "suggestion", message: "Too short" })
      .expect(400);
  });
});
