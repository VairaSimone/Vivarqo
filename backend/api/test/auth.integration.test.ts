import { createHash, randomUUID } from "node:crypto";
import argon2 from "argon2";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import type { EmailSender, TransactionalEmail } from "../src/modules/auth/email-sender.js";
import { dispatchEmailDeliveryBatch } from "../src/modules/domain/email-delivery-worker.js";

const integrationEnabled = process.env.RUN_DB_INTEGRATION === "true";

describe.skipIf(!integrationEnabled)("Authentication and account integration", () => {
  const emails: TransactionalEmail[] = [];
  const testEmails = new Set<string>();
  const sender: EmailSender = {
    async send(message) {
      emails.push(message);
    },
  };
  let app: Express;

  beforeAll(() => {
    app = createApp({ checkDatabase: async () => undefined, emailSender: sender, privacyContactEmail: "privacy@example.com", enforceTermsReacceptance: true });
  });

  async function deliverPendingEmails(email: string): Promise<void> {
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) throw new Error("Test user for queued email was not found");
    for (let batch = 0; batch < 5; batch += 1) {
      const result = await dispatchEmailDeliveryBatch(new Date(), sender, user.id);
      if (result.processed === 0) break;
    }
  }

  afterAll(async () => {
    if (testEmails.size > 0) {
      const testUsers = await prisma.user.findMany({ where: { email: { in: [...testEmails] } }, select: { id: true } });
      const testUserIds = testUsers.map((user) => user.id);
      if (testUserIds.length > 0) {
        await prisma.termsAcceptance.deleteMany({ where: { userId: { in: testUserIds } } });
        await prisma.consumerWithdrawal.deleteMany({ where: { userId: { in: testUserIds } } });
        await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
      }
    }
    await prisma.$disconnect();
  });

  async function newAccount(agent: ReturnType<typeof request.agent>) {
    const email = `auth-${randomUUID()}@example.com`;
    const password = "Correct-Horse-Battery-42!";
    testEmails.add(email);

    const csrfResponse = await agent.get("/api/v1/auth/csrf");
    expect(csrfResponse.status).toBe(200);
    const csrfToken = csrfResponse.body.csrfToken as string;
    const origin = "http://localhost:5173";

    const registerResponse = await agent
      .post("/api/v1/auth/register")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrfToken)
      .send({ displayName: "Integration Breeder", email, password, termsAccepted: true, termsVersion: "2026-12-31-v1.2" });
    expect(registerResponse.status).toBe(202);
    await deliverPendingEmails(email);

    const verificationEmail = [...emails].reverse().find((message) =>
      message.to === email && message.subject.includes("Verifica"),
    );
    expect(verificationEmail).toBeDefined();
    const href = verificationEmail?.html.match(/href="([^"]+)"/)?.[1];
    expect(href).toBeDefined();
    const token = new URL(href!).searchParams.get("token");
    expect(token).toBeTruthy();

    const verifyResponse = await agent
      .post("/api/v1/auth/verify-email")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrfToken)
      .send({ token });
    expect(verifyResponse.status).toBe(200);

    return { email, password, csrfToken, origin, agent };
  }

  it("blocks protected API access until an existing account re-accepts the current Terms", async () => {
    const agent = request.agent(app);
    const account = await newAccount(agent);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: account.email }, select: { id: true } });

    const login = await agent.post("/api/v1/auth/login")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({ email: account.email, password: account.password })
      .expect(200);
    expect(login.headers["set-cookie"]).toBeDefined();

    await prisma.user.update({ where: { id: user.id }, data: { termsVersion: "2026-01-01" } });

    // Existing sessions must be able to refresh their CSRF token while the
    // Terms gate is active; otherwise the acceptance endpoint deadlocks.
    const csrfRefresh = await agent.get("/api/v1/auth/csrf").expect(200);
    const refreshedCsrfToken = csrfRefresh.body.csrfToken as string;

    const blocked = await agent.get("/api/v1/account/preferences").expect(409);
    expect(blocked.body.code).toBe("TERMS_REACCEPTANCE_REQUIRED");
    expect(blocked.body.details).toMatchObject({ requiredTermsVersion: "2026-12-31-v1.2" });

    const me = await agent.get("/api/v1/auth/me").expect(200);
    expect(me.body.user.termsVersion).toBe("2026-01-01");
    await agent.get("/api/v1/account/withdrawals/contracts").expect(200);

    const accepted = await agent.post("/api/v1/account/terms-acceptance")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", refreshedCsrfToken)
      .send({ accepted: true, termsVersion: "2026-12-31-v1.2" })
      .expect(200);
    expect(accepted.body).toMatchObject({ accepted: true, termsVersion: "2026-12-31-v1.2" });

    const preferences = await agent.get("/api/v1/account/preferences").expect(200);
    expect(preferences.body).toBeDefined();
    const evidence = await prisma.termsAcceptance.findFirstOrThrow({
      where: { userId: user.id, termsVersion: "2026-12-31-v1.2", source: "existing_account_reacceptance" },
    });
    expect(evidence.acceptedAt).toBeInstanceOf(Date);
  });
  it("registers, verifies, authenticates, updates account settings and revokes session", async () => {
    const agent = request.agent(app);
    const account = await newAccount(agent);

    const registeredUser = await prisma.user.findUniqueOrThrow({
      where: { email: account.email },
      select: { id: true },
    });
    const initialNotifications = await prisma.notificationPreferences.findUniqueOrThrow({
      where: { userId: registeredUser.id },
    });
    expect(initialNotifications).toMatchObject({
      inAppEnabled: true,
      pushEnabled: true,
      emailEnabled: true,
      serviceEmailEnabled: true,
    });
    expect(initialNotifications.emailEnabledAt).toBeInstanceOf(Date);

    const verifiedUser = await prisma.user.findUnique({ where: { email: account.email } });
    expect(verifiedUser?.emailVerifiedAt).toBeInstanceOf(Date);
    expect(verifiedUser?.passwordHash.startsWith("$argon2id$")).toBe(true);
    expect(verifiedUser?.termsAcceptedAt).toBeInstanceOf(Date);
    expect(verifiedUser?.termsVersion).toBe("2026-12-31-v1.2");

    const loginResponse = await account.agent
      .post("/api/v1/auth/login")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({ email: account.email, password: account.password });
    expect(loginResponse.status).toBe(200);

    const cookieHeader = (loginResponse.headers["set-cookie"] as string[]).find((value) =>
      value.startsWith("vivarqo_session="),
    );
    expect(cookieHeader).toBeDefined();
    expect(cookieHeader).toContain("HttpOnly");
    const rawSessionToken = cookieHeader!.split(";")[0]!.slice("vivarqo_session=".length);
    const tokenHash = createHash("sha256").update(rawSessionToken).digest("hex");
    const storedSession = await prisma.userSession.findUnique({ where: { tokenHash } });
    expect(storedSession).not.toBeNull();
    expect(storedSession?.tokenHash).not.toBe(rawSessionToken);

    const meResponse = await account.agent.get("/api/v1/auth/me");
    expect(meResponse.status).toBe(200);
    expect(meResponse.body.user).toMatchObject({
      email: account.email,
      displayName: "Integration Breeder",
      locale: "it",
      timezone: "Europe/Rome",
      emailVerifiedAt: verifiedUser!.emailVerifiedAt!.toISOString(),
    });

    const accountResponse = await account.agent
      .patch("/api/v1/account")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({ displayName: "Updated Breeder", locale: "en", timezone: "Europe/London" });
    expect(accountResponse.status).toBe(200);
    expect(accountResponse.body.user).toMatchObject({
      displayName: "Updated Breeder",
      locale: "en",
      timezone: "Europe/London",
      emailVerifiedAt: meResponse.body.user.emailVerifiedAt,
    });

    const logoutResponse = await account.agent
      .post("/api/v1/auth/logout")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({});
    expect(logoutResponse.status).toBe(200);
    expect(await prisma.userSession.findUnique({ where: { tokenHash } })).toBeNull();
    expect((await account.agent.get("/api/v1/auth/me")).status).toBe(401);
  });

  it("resets a password with a one-time token and revokes all sessions", async () => {
    const agent = request.agent(app);
    const account = await newAccount(agent);

    const loginResponse = await agent
      .post("/api/v1/auth/login")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({ email: account.email, password: account.password });
    expect(loginResponse.status).toBe(200);

    const forgotResponse = await agent
      .post("/api/v1/auth/forgot-password")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({ email: account.email });
    expect(forgotResponse.status).toBe(202);
    await deliverPendingEmails(account.email);

    const resetEmail = [...emails].reverse().find((message) =>
      message.to === account.email && message.subject.includes("Reimposta"),
    );
    expect(resetEmail).toBeDefined();
    const href = resetEmail?.html.match(/href="([^"]+)"/)?.[1];
    const resetToken = new URL(href!).searchParams.get("token");
    expect(resetToken).toBeTruthy();

    const newPassword = "Different-Correct-Horse-43!";
    const resetResponse = await agent
      .post("/api/v1/auth/reset-password")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({ token: resetToken, password: newPassword });
    expect(resetResponse.status).toBe(200);
    await deliverPendingEmails(account.email);
    expect((await agent.get("/api/v1/auth/me")).status).toBe(401);

    const oldPasswordResponse = await agent
      .post("/api/v1/auth/login")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({ email: account.email, password: account.password });
    expect(oldPasswordResponse.status).toBe(401);

    const newPasswordResponse = await agent
      .post("/api/v1/auth/login")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({ email: account.email, password: newPassword });
    expect(newPasswordResponse.status).toBe(200);
  });
  it("requires the current password to change email/password and re-verifies a new email", async () => {
    const agent = request.agent(app);
    const account = await newAccount(agent);
    const newEmail = `auth-changed-${randomUUID()}@example.com`;
    const newPassword = "New-Strong-Passphrase-45!";
    testEmails.add(newEmail);

    const loginResponse = await agent
      .post("/api/v1/auth/login")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({ email: account.email, password: account.password });
    expect(loginResponse.status).toBe(200);

    const changeWithoutPassword = await agent
      .patch("/api/v1/account")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({ email: newEmail });
    expect(changeWithoutPassword.status).toBe(400);

    const emailChangeResponse = await agent
      .patch("/api/v1/account")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({ email: newEmail, currentPassword: account.password });
    expect(emailChangeResponse.status).toBe(202);
    await deliverPendingEmails(newEmail);
    expect((await agent.get("/api/v1/auth/me")).status).toBe(401);

    const oldAddressNotice = [...emails].reverse().find((message) =>
      message.to === account.email && message.subject.includes("modificato"),
    );
    expect(oldAddressNotice).toBeDefined();

    const verificationEmail = [...emails].reverse().find((message) =>
      message.to === newEmail && message.subject.includes("Conferma"),
    );
    expect(verificationEmail).toBeDefined();
    const href = verificationEmail?.html.match(/href="([^"]+)"/)?.[1];
    const verificationToken = new URL(href!).searchParams.get("token");
    expect(verificationToken).toBeTruthy();

    const verifyResponse = await agent
      .post("/api/v1/auth/verify-email")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({ token: verificationToken });
    expect(verifyResponse.status).toBe(200);

    const loginAfterEmailChange = await agent
      .post("/api/v1/auth/login")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({ email: newEmail, password: account.password });
    expect(loginAfterEmailChange.status).toBe(200);

    const passwordChangeResponse = await agent
      .patch("/api/v1/account")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({ currentPassword: account.password, newPassword });
    expect(passwordChangeResponse.status).toBe(200);
    await deliverPendingEmails(newEmail);
    expect((await agent.get("/api/v1/auth/me")).status).toBe(401);

    const oldPasswordResponse = await agent
      .post("/api/v1/auth/login")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({ email: newEmail, password: account.password });
    expect(oldPasswordResponse.status).toBe(401);

    const newPasswordResponse = await agent
      .post("/api/v1/auth/login")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({ email: newEmail, password: newPassword });
    expect(newPasswordResponse.status).toBe(200);
  });

  it("blocks legacy accounts until the current Terms are explicitly re-accepted", async () => {
    const email = `auth-old-terms-${randomUUID()}@example.com`;
    const password = "Correct-Horse-Battery-42!";
    testEmails.add(email);
    const acceptedAt = new Date("2026-10-01T10:00:00.000Z");
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 }),
        displayName: "Legacy Terms",
        emailVerifiedAt: new Date(),
        termsAcceptedAt: acceptedAt,
        termsVersion: "2026-12-12",
      },
    });
    await prisma.termsAcceptance.create({
      data: { userId: user.id, termsVersion: "2026-12-12", source: "legacy_registration", acceptedAt },
    });

    const agent = request.agent(app);
    const csrf = (await agent.get("/api/v1/auth/csrf").expect(200)).body.csrfToken as string;
    const origin = "http://localhost:5173";
    await agent.post("/api/v1/auth/login")
      .set("Origin", origin).set("X-CSRF-Token", csrf)
      .send({ email, password }).expect(200);

    const me = await agent.get("/api/v1/auth/me").expect(200);
    expect(me.body.user.termsVersion).toBe("2026-12-12");
    expect(me.body.user.requiredTermsVersion).toBe("2026-12-31-v1.2");
    const blocked = await agent.get("/api/v1/billing/subscription").expect(409);
    expect(blocked.body.code).toBe("TERMS_REACCEPTANCE_REQUIRED");

    // Statutory withdrawal access must remain available while re-acceptance is pending.
    const withdrawalContracts = await agent.get("/api/v1/account/withdrawals/contracts").expect(200);
    expect(withdrawalContracts.body).toMatchObject({
      identity: { email, name: "Legacy Terms" },
      contracts: [],
    });

    const acceptance = await agent.post("/api/v1/account/terms-acceptance/?source=terms-page")
      .set("Origin", origin).set("X-CSRF-Token", csrf)
      .send({ accepted: true, termsVersion: "2026-12-31-v1.2" }).expect(200);
    expect(acceptance.body).toMatchObject({ accepted: true, termsVersion: "2026-12-31-v1.2" });

    const updatedMe = await agent.get("/api/v1/auth/me").expect(200);
    expect(updatedMe.body.user.termsVersion).toBe("2026-12-31-v1.2");
    expect(updatedMe.body.user.requiredTermsVersion).toBe("2026-12-31-v1.2");
    await agent.get("/api/v1/billing/subscription").expect(200);
    const history = await prisma.termsAcceptance.findMany({
      where: { userId: user.id },
      orderBy: { acceptedAt: "asc" },
    });
    expect(history).toHaveLength(2);
    expect(history[1]).toMatchObject({ termsVersion: "2026-12-31-v1.2", source: "existing_account_reacceptance" });
  });

  it("submits a consumer withdrawal declaration and queues its durable receipt", async () => {
    const agent = request.agent(app);
    const account = await newAccount(agent);
    await agent.post("/api/v1/auth/login")
      .set("Origin", account.origin)
      .set("X-CSRF-Token", account.csrfToken)
      .send({ email: account.email, password: account.password })
      .expect(200);
    const purchase = await prisma.qrTemplatePurchase.create({
      data: {
        userId: (await prisma.user.findUniqueOrThrow({ where: { email: account.email }, select: { id: true } })).id,
        templateId: "classic",
        status: "paid",
        amountTotal: 149,
        currency: "eur",
        stripePaymentIntentId: "pi_withdraw_" + randomUUID(),
        unlockedAt: new Date(),
      },
    });

    const contracts = await agent.get("/api/v1/account/withdrawals/contracts").expect(200);
    expect(contracts.body.identity).toMatchObject({ email: account.email, name: "Integration Breeder" });
    expect(contracts.body.contracts).toContainEqual(expect.objectContaining({
      contractType: "qr_template",
      contractReference: purchase.id,
      contractDescription: "Modello QR Classica",
    }));

    const submitted = await agent.post("/api/v1/account/withdrawals")
      .set("Origin", account.origin).set("X-CSRF-Token", account.csrfToken)
      .send({
        contractType: "qr_template",
        contractReference: purchase.id,
        isConsumer: true,
        confirmIdentity: true,
      }).expect(202);
    expect(submitted.body.withdrawal).toMatchObject({
      status: "received",
      confirmationEmail: account.email,
      contractDescription: "Modello QR Classica",
    });

    const stored = await prisma.consumerWithdrawal.findUniqueOrThrow({
      where: { id: submitted.body.withdrawal.id },
    });
    expect(stored).toMatchObject({
      userId: expect.any(String),
      contractType: "qr_template",
      contractReference: purchase.id,
      requesterName: "Integration Breeder",
      confirmationEmail: account.email,
      status: "received",
    });
    expect(stored.declarationText).toBe(
  "Dichiaro espressamente di agire in qualità di consumatore, confermo il nome e l'indirizzo email indicati di seguito ed esercito il diritto di recedere dal contratto a distanza selezionato: "
    + "Modello QR Classica. Riferimento contratto: " + purchase.id + ".",
);

    const queued = await prisma.emailDeliveryAttempt.findMany({
      where: { userId: stored.userId!, emailKind: { in: ["consumer_withdrawal_receipt", "consumer_withdrawal_alert"] } },
    });
    expect(queued).toHaveLength(2);
    await deliverPendingEmails(account.email);
    expect(emails.some((message) => message.to === account.email && message.subject.includes("recesso"))).toBe(true);
    expect(emails.some((message) => message.to === "privacy@example.com" && message.subject.includes("recesso"))).toBe(true);

    const duplicate = await agent.post("/api/v1/account/withdrawals")
      .set("Origin", account.origin).set("X-CSRF-Token", account.csrfToken)
      .send({
        contractType: "qr_template",
        contractReference: purchase.id,
        isConsumer: true,
        confirmIdentity: true,
      }).expect(409);
    expect(duplicate.body.code).toBe("WITHDRAWAL_ALREADY_SUBMITTED");
  });

  it("preserves the selected Premium billing interval in the email verification link", async () => {
    const agent = request.agent(app);
    const email = `auth-premium-${randomUUID()}@example.com`;
    const password = "Correct-Horse-Battery-42!";
    testEmails.add(email);
    const origin = "http://localhost:5173";
    const csrfResponse = await agent.get("/api/v1/auth/csrf").expect(200);
    const csrfToken = csrfResponse.body.csrfToken as string;

    const registerResponse = await agent
      .post("/api/v1/auth/register")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrfToken)
      .send({
        displayName: "Premium Selection",
        email,
        password,
        termsAccepted: true,
        termsVersion: "2026-12-31-v1.2",
        premiumBillingInterval: "annual",
      });
    expect(registerResponse.status).toBe(202);
    await deliverPendingEmails(email);

    const verificationEmail = [...emails].reverse().find((message) =>
      message.to === email && message.subject.includes("Verifica"),
    );
    expect(verificationEmail).toBeDefined();
    const href = verificationEmail?.html.match(/href="([^"]+)"/)?.[1];
    expect(href).toBeDefined();
    const verificationUrl = new URL(href!);
    expect(verificationUrl.searchParams.get("plan")).toBe("annual");

    const verifyResponse = await agent
      .post("/api/v1/auth/verify-email")
      .set("Origin", origin)
      .set("X-CSRF-Token", csrfToken)
      .send({ token: verificationUrl.searchParams.get("token") });
    expect(verifyResponse.status).toBe(200);
  });

});
