import argon2 from "argon2";
import { env } from "../../config/env.js";
import { prisma } from "../../db/prisma.js";
import { AppError } from "../../errors/app-error.js";
import { logger } from "../../logger.js";
import type {
  AccountPatchInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
} from "./auth.schemas.js";
import type { EmailSender } from "./email-sender.js";
import { createBrandedEmail, formatEmailDate, queueEmailMessage } from "./email-outbox.js";
import { createOpaqueToken, hashOpaqueToken } from "./token-utils.js";
import type { Locale } from "../../i18n/localization.js";

const VERIFY_EMAIL_TTL_MS = 24 * 60 * 60 * 1000;

const RESET_PASSWORD_TTL_MS = 60 * 60 * 1000;

function verificationEmail(locale: string, link: string): { subject: string; html: string } {
  if (locale === "en") {
    return {
      subject: "Verify your email address — Vivarqo",
      html: "<p>To verify your email address, open this link:</p><p><a href=\"" + link + "\">Verify email</a></p><p>The link expires in 24 hours. If you did not request a Vivarqo account, ignore this email.</p>",
    };
  }
  return {
    subject: "Verifica il tuo indirizzo email — Vivarqo",
    html: "<p>Per verificare il tuo indirizzo email, apri questo link:</p><p><a href=\"" + link + "\">Verifica email</a></p><p>Il link scade tra 24 ore. Se non hai richiesto un account Vivarqo, ignora questa email.</p>",
  };
}

function passwordResetEmail(locale: string, link: string): { subject: string; html: string } {
  if (locale === "en") {
    return {
      subject: "Reset your password — Vivarqo",
      html: "<p>To set a new password, open this link:</p><p><a href=\"" + link + "\">Reset password</a></p><p>The link expires in 60 minutes. If you did not request a reset, ignore this email.</p>",
    };
  }
  return {
    subject: "Reimposta la password — Vivarqo",
    html: "<p>Per impostare una nuova password, apri questo link:</p><p><a href=\"" + link + "\">Reimposta password</a></p><p>Il link scade tra 60 minuti. Se non hai richiesto il reset, ignora questa email.</p>",
  };
}

function changedEmailVerification(locale: string, link: string): { subject: string; html: string } {
  if (locale === "en") {
    return {
      subject: "Confirm your new email address — Vivarqo",
      html: "<p>To confirm your new email address, open this link:</p><p><a href=\"" + link + "\">Verify email</a></p><p>The link expires in 24 hours.</p>",
    };
  }
  return {
    subject: "Conferma il nuovo indirizzo email — Vivarqo",
    html: "<p>Per confermare il nuovo indirizzo email, apri questo link:</p><p><a href=\"" + link + "\">Verifica email</a></p><p>Il link scade tra 24 ore.</p>",
  };
}

function makeLink(path: string, token: string, premiumBillingInterval?: "monthly" | "annual"): string {
  const url = new URL(path, env.APP_ORIGIN);
  url.searchParams.set("token", token);
  if (premiumBillingInterval) url.searchParams.set("plan", premiumBillingInterval);
  return url.toString();
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code?: string }).code === "P2002";
}

function invalidTokenError(): AppError {
  return new AppError(400, "INVALID_OR_EXPIRED_TOKEN", "The token is invalid or has expired");
}

function isUsableAccount(user: { deletedAt: Date | null; accountStatus: string }): boolean {
  return user.deletedAt === null && user.accountStatus === "active";
}

export async function registerAccount(
  input: RegisterInput,
  _sender: EmailSender,
  requestId: string,
): Promise<void> {
  const passwordHash = await argon2.hash(input.password, {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });
  const rawToken = createOpaqueToken();
  const now = new Date();

  let userId: string;
  try {
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: input.email,
          displayName: input.displayName,
          passwordHash,
          locale: input.locale ?? "it",
          timezone: "Europe/Rome",
          termsAcceptedAt: now,
          termsVersion: input.termsVersion,
        },
      });
      await tx.notificationPreferences.create({ data: { userId: user.id } });
      await tx.termsAcceptance.create({
        data: { userId: user.id, termsVersion: input.termsVersion, source: "registration", acceptedAt: now },
      });
      const authToken = await tx.authToken.create({
        data: {
          userId: user.id,
          tokenHash: hashOpaqueToken(rawToken),
          tokenType: "verify_email",
          expiresAt: new Date(now.getTime() + VERIFY_EMAIL_TTL_MS),
        },
      });
      await queueEmailMessage(tx, {
        userId: user.id,
        to: user.email,
        authTokenId: authToken.id,
        deliveryKey: "auth:verify:" + user.id + ":" + hashOpaqueToken(rawToken),
        emailKind: "auth_verification",
        message: verificationEmail(user.locale, makeLink("/verify-email", rawToken, input.premiumBillingInterval)),
      });
      return user;
    });
    userId = created.id;
  } catch (error) {
    if (isUniqueConstraintError(error)) return;
    throw error;
  }

  logger.info({ requestId, userId }, "Account registration created");
}

export async function verifyEmail(rawToken: string): Promise<Locale> {
  const tokenHash = hashOpaqueToken(rawToken);
  const now = new Date();
  const token = await prisma.authToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (
    !token ||
    token.tokenType !== "verify_email" ||
    token.consumedAt !== null ||
    token.expiresAt <= now ||
    !isUsableAccount(token.user)
  ) {
    throw invalidTokenError();
  }

  await prisma.$transaction(async (tx) => {
    const consumed = await tx.authToken.updateMany({
      where: {
        id: token.id,
        tokenType: "verify_email",
        consumedAt: null,
        expiresAt: { gt: now },
      },
      data: { consumedAt: now },
    });
    if (consumed.count !== 1) throw invalidTokenError();

    await tx.user.update({
      where: { id: token.userId },
      data: { emailVerifiedAt: now },
    });
    await tx.authToken.updateMany({
      where: {
        userId: token.userId,
        tokenType: "verify_email",
        consumedAt: null,
      },
      data: { consumedAt: now },
    });
  });
  return token.user.locale === "en" ? "en" : "it";
}

export async function resendVerification(
  email: string,
  _sender: EmailSender,
  _requestId: string,
): Promise<void> {
  const user = await prisma.user.findFirst({
    where: { email, emailVerifiedAt: null, deletedAt: null, accountStatus: "active" },
    select: { id: true, email: true, locale: true },
  });

  if (!user) return;

  const rawToken = createOpaqueToken();
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.authToken.updateMany({
      where: { userId: user.id, tokenType: "verify_email", consumedAt: null },
      data: { consumedAt: now },
    });
    const authToken = await tx.authToken.create({
      data: {
        userId: user.id,
        tokenHash: hashOpaqueToken(rawToken),
        tokenType: "verify_email",
        expiresAt: new Date(now.getTime() + VERIFY_EMAIL_TTL_MS),
      },
    });
    await queueEmailMessage(tx, {
      userId: user.id,
      to: user.email,
      authTokenId: authToken.id,
      deliveryKey: "auth:verify:" + user.id + ":" + hashOpaqueToken(rawToken),
      emailKind: "auth_verification",
      message: verificationEmail(user.locale, makeLink("/verify-email", rawToken)),
    });
  });
}

export async function authenticate(input: LoginInput): Promise<{ id: string; locale: Locale }> {
  const user = await prisma.user.findFirst({
    where: { email: input.email, deletedAt: null },
    select: {
      id: true,
      passwordHash: true,
      emailVerifiedAt: true,
      deletedAt: true,
      accountStatus: true,
      locale: true,
    },
  });

  let validPassword = false;
  if (user) {
    try {
      validPassword = await argon2.verify(user.passwordHash, input.password);
    } catch {
      validPassword = false;
    }
  }

  if (!user || !validPassword || !isUsableAccount(user)) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Email or password is incorrect");
  }
  if (user.emailVerifiedAt === null) {
    throw new AppError(403, "EMAIL_NOT_VERIFIED", "Verify your email before signing in");
  }

  return { id: user.id, locale: user.locale === "en" ? "en" : "it" };
}

export async function requestPasswordReset(
  email: string,
  _sender: EmailSender,
  _requestId: string,
): Promise<void> {
  const user = await prisma.user.findFirst({
    where: {
      email,
      emailVerifiedAt: { not: null },
      deletedAt: null,
      accountStatus: "active",
    },
    select: { id: true, email: true, locale: true },
  });
  if (!user) return;

  const rawToken = createOpaqueToken();
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.authToken.updateMany({
      where: { userId: user.id, tokenType: "reset_password", consumedAt: null },
      data: { consumedAt: now },
    });
    const authToken = await tx.authToken.create({
      data: {
        userId: user.id,
        tokenHash: hashOpaqueToken(rawToken),
        tokenType: "reset_password",
        expiresAt: new Date(now.getTime() + RESET_PASSWORD_TTL_MS),
      },
    });
    await queueEmailMessage(tx, {
      userId: user.id,
      to: user.email,
      authTokenId: authToken.id,
      deliveryKey: "auth:password-reset:" + user.id + ":" + hashOpaqueToken(rawToken),
      emailKind: "auth_password_reset",
      message: passwordResetEmail(user.locale, makeLink("/reset-password", rawToken)),
    });
  });
}

export async function resetPassword(input: ResetPasswordInput): Promise<Locale> {
  const now = new Date();
  const token = await prisma.authToken.findUnique({
    where: { tokenHash: hashOpaqueToken(input.token) },
    include: { user: true },
  });

  if (
    !token ||
    token.tokenType !== "reset_password" ||
    token.consumedAt !== null ||
    token.expiresAt <= now ||
    !isUsableAccount(token.user) ||
    token.user.emailVerifiedAt === null
  ) {
    throw invalidTokenError();
  }

  const passwordHash = await argon2.hash(input.password, {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });

  await prisma.$transaction(async (tx) => {
    const consumed = await tx.authToken.updateMany({
      where: {
        id: token.id,
        tokenType: "reset_password",
        consumedAt: null,
        expiresAt: { gt: now },
      },
      data: { consumedAt: now },
    });
    if (consumed.count !== 1) throw invalidTokenError();

    await tx.user.update({ where: { id: token.userId }, data: { passwordHash } });
    await tx.userSession.deleteMany({ where: { userId: token.userId } });
    await tx.authToken.updateMany({
      where: {
        userId: token.userId,
        tokenType: "reset_password",
        consumedAt: null,
      },
      data: { consumedAt: now },
    });
    const english = token.user.locale === "en";
    const occurredAt = formatEmailDate(now, token.user.locale, "UTC");
    await queueEmailMessage(tx, {
      userId: token.userId,
      to: token.user.email,
      deliveryKey: "security:password-reset-completed:" + token.userId + ":" + token.id,
      emailKind: "security_password_changed",
      message: createBrandedEmail({
        locale: token.user.locale,
        title: english ? "Your Vivarqo password was changed" : "La password Vivarqo è stata modificata",
        paragraphs: english
          ? ["Your account password was successfully reset.", "Date and time: " + occurredAt + " UTC.", "If you did not make this change, contact Vivarqo support immediately and secure your email account."]
          : ["La password del tuo account è stata reimpostata correttamente.", "Data e ora: " + occurredAt + " UTC.", "Se non hai richiesto questa modifica, contatta subito l'assistenza Vivarqo e proteggi anche il tuo account email."],
        actionPath: "/settings",
      }),
    });
  });
  return token.user.locale === "en" ? "en" : "it";
}

export async function patchAccount(
  userId: string,
  input: AccountPatchInput,
  _sender: EmailSender,
  _requestId: string,
): Promise<{ user: { id: string; email: string; displayName: string; locale: string; timezone: string; emailVerifiedAt: Date | null }; emailChanged: boolean; passwordChanged: boolean }> {
  const current = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
  if (!current || current.accountStatus !== "active") {
    throw new AppError(401, "AUTHENTICATION_REQUIRED", "Authentication required");
  }

  const normalizedEmail = input.email?.toLowerCase();
  const emailChanged = normalizedEmail !== undefined && normalizedEmail !== current.email.toLowerCase();
  const passwordChanged = input.newPassword !== undefined;

  if (emailChanged || passwordChanged) {
    if (!input.currentPassword) {
      throw new AppError(400, "CURRENT_PASSWORD_REQUIRED", "Current password is required");
    }

    let passwordIsValid = false;
    try {
      passwordIsValid = await argon2.verify(current.passwordHash, input.currentPassword);
    } catch {
      passwordIsValid = false;
    }
    if (!passwordIsValid) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Current password is incorrect");
    }
  }

  const newPasswordHash = input.newPassword
    ? await argon2.hash(input.newPassword, {
        type: argon2.argon2id,
        memoryCost: 19_456,
        timeCost: 2,
        parallelism: 1,
      })
    : undefined;

  const rawVerificationToken = emailChanged ? createOpaqueToken() : undefined;
  const now = new Date();
  let updatedUser: { id: string; email: string; displayName: string; locale: string; timezone: string; emailVerifiedAt: Date | null };

  try {
    updatedUser = await prisma.$transaction(async (tx) => {
      let verificationTokenId: string | null = null;
      const updated = await tx.user.update({
        where: { id: userId },
        data: {
          ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
          ...(input.locale !== undefined ? { locale: input.locale } : {}),
          ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
          ...(emailChanged ? { email: normalizedEmail!, emailVerifiedAt: null } : {}),
          ...(newPasswordHash ? { passwordHash: newPasswordHash } : {}),
        },
        select: { id: true, email: true, displayName: true, locale: true, timezone: true, emailVerifiedAt: true },
      });

      if (emailChanged || passwordChanged) {
        await tx.userSession.deleteMany({ where: { userId } });
      }
      if (emailChanged && rawVerificationToken) {
        await tx.authToken.updateMany({
          where: { userId, consumedAt: null },
          data: { consumedAt: now },
        });
        const verificationTokenRecord = await tx.authToken.create({
          data: {
            userId,
            tokenHash: hashOpaqueToken(rawVerificationToken),
            tokenType: "verify_email",
            expiresAt: new Date(now.getTime() + VERIFY_EMAIL_TTL_MS),
          },
        });
        verificationTokenId = verificationTokenRecord.id;
      }
      if (passwordChanged) {
        await tx.authToken.updateMany({
          where: { userId, tokenType: "reset_password", consumedAt: null },
          data: { consumedAt: now },
        });
      }
      if (emailChanged && rawVerificationToken) {
        await queueEmailMessage(tx, {
          userId,
          to: updated.email,
          authTokenId: verificationTokenId,
          deliveryKey: "auth:verify-email-change:" + userId + ":" + hashOpaqueToken(rawVerificationToken),
          emailKind: "auth_email_verification",
          message: changedEmailVerification(updated.locale, makeLink("/verify-email", rawVerificationToken)),
        });
        const english = current.locale === "en";
        const occurredAt = formatEmailDate(now, current.locale, current.timezone);
        await queueEmailMessage(tx, {
          userId,
          to: current.email,
          deliveryKey: "security:email-changed:" + userId + ":" + hashOpaqueToken(rawVerificationToken),
          emailKind: "security_email_changed",
          message: createBrandedEmail({
            locale: current.locale,
            title: english ? "Your Vivarqo email address was changed" : "L'indirizzo email Vivarqo è stato modificato",
            paragraphs: english
              ? ["A request was made to change the email address on your Vivarqo account.", "Date and time: " + occurredAt + ".", "The new address must be verified before it can be used to sign in. If you did not request this change, contact support immediately."]
              : ["È stata richiesta la modifica dell'indirizzo email associato al tuo account Vivarqo.", "Data e ora: " + occurredAt + ".", "Il nuovo indirizzo deve essere verificato prima di poter essere usato per accedere. Se non hai richiesto la modifica, contatta subito l'assistenza."],
            actionPath: "/help",
          }),
        });
      }
      if (passwordChanged) {
        const english = current.locale === "en";
        const occurredAt = formatEmailDate(now, current.locale, current.timezone);
        await queueEmailMessage(tx, {
          userId,
          to: current.email,
          deliveryKey: "security:password-changed:" + userId + ":" + now.getTime(),
          emailKind: "security_password_changed",
          message: createBrandedEmail({
            locale: current.locale,
            title: english ? "Your Vivarqo password was changed" : "La password Vivarqo è stata modificata",
            paragraphs: english
              ? ["The password on your Vivarqo account was successfully changed.", "Date and time: " + occurredAt + ".", "If you did not make this change, contact support immediately and secure your email account."]
              : ["La password del tuo account Vivarqo è stata modificata correttamente.", "Data e ora: " + occurredAt + ".", "Se non hai richiesto questa modifica, contatta subito l'assistenza e proteggi anche il tuo account email."],
            actionPath: "/settings",
          }),
        });
      }
      return updated;
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new AppError(409, "EMAIL_IN_USE", "An account with this email already exists");
    }
    throw error;
  }

  return { user: updatedUser, emailChanged, passwordChanged };
}
