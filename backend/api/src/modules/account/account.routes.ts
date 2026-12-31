import { Router } from "express";
import type { Response } from "express";
import { z } from "zod";
import { AppError } from "../../errors/app-error.js";
import { prisma } from "../../db/prisma.js";
import { requireSession, clearSessionCookie, type AuthContext } from "../auth/session.js";
import { createConfiguredEmailSender, type EmailSender } from "../auth/email-sender.js";
import { accountPatchSchema } from "../auth/auth.schemas.js";
import { patchAccount } from "../auth/auth.service.js";
import { deleteUserAccount } from "./account-deletion.service.js";

function requestId(res: Response): string {
  return typeof res.locals.requestId === "string" ? res.locals.requestId : "unknown";
}

function parseBody<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new AppError(400, "VALIDATION_ERROR", "Request validation failed", {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        message: issue.message,
      })),
    });
  }
  return parsed.data;
}

const CURRENT_TERMS_VERSION = "2026-12-31" as const;
const termsAcceptanceSchema = z.object({
  accepted: z.literal(true),
  termsVersion: z.literal(CURRENT_TERMS_VERSION),
}).strict();

const preferencesPatchSchema = z.object({
  weightUnit: z.enum(["g", "kg", "oz", "lb"]).optional(),
  temperatureUnit: z.enum(["c", "f"]).optional(),
  dateFormat: z.enum(["locale", "dd/MM/yyyy", "yyyy-MM-dd"]).optional(),
  defaultLandingPage: z.enum(["today", "animals", "calendar"]).optional(),
  compactTables: z.boolean().optional(),
  theme: z.enum(["system", "light", "dark"]).optional(),
  dashboardLayout: z.object({
    order: z.array(z.enum(["priorities", "quickActions", "feedingAlerts", "reminders", "recent", "summary", "onboarding", "plan"])).max(8),
    visibility: z.record(z.enum(["priorities", "quickActions", "feedingAlerts", "reminders", "recent", "summary", "onboarding", "plan"]), z.boolean()),
  }).strict().refine((layout) => new Set(layout.order).size === layout.order.length, "Widget order must not contain duplicates").optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one preference is required");

export function createAccountRouter(sender?: EmailSender) {
  const router = Router();
  const emailSender = sender ?? createConfiguredEmailSender();

  router.get("/preferences", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    const preferences = await prisma.userPreference.upsert({
      where: { userId: auth.userId },
      create: { userId: auth.userId },
      update: {},
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({ preferences });
  });

  router.patch("/preferences", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parseBody(preferencesPatchSchema, req.body);
    const preferences = await prisma.userPreference.upsert({
      where: { userId: auth.userId },
      create: { userId: auth.userId, ...input },
      update: input,
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({ preferences });
  });

  router.patch("/", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const result = await patchAccount(auth.userId, parseBody(accountPatchSchema, req.body), emailSender, requestId(res));
    res.locals.responseLocale = result.user.locale;

    if (result.emailChanged || result.passwordChanged) {
      clearSessionCookie(res);
    }

    if (result.emailChanged) {
      res.status(202).json({
        message: "Email change requested. Verify the new address before signing in again.",
      });
      return;
    }

    if (result.passwordChanged) {
      res.status(200).json({ message: "Password updated. Sign in again with the new password." });
      return;
    }

    res.status(200).json({ user: result.user });
  });

  router.post("/terms-acceptance", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    parseBody(termsAcceptanceSchema, req.body);
    const acceptedAt = new Date();
    await prisma.$transaction(async (tx) => {
      const user = await tx.user.updateMany({
        where: { id: auth.userId, deletedAt: null, accountStatus: "active" },
        data: { termsAcceptedAt: acceptedAt, termsVersion: CURRENT_TERMS_VERSION },
      });
      if (user.count !== 1) throw new AppError(404, "ACCOUNT_NOT_FOUND", "Account not found");
      await tx.termsAcceptance.create({
        data: { userId: auth.userId, termsVersion: CURRENT_TERMS_VERSION, source: "existing_account_reacceptance", acceptedAt },
      });
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({ accepted: true, termsVersion: CURRENT_TERMS_VERSION, acceptedAt });
  });

  router.delete("/", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parseBody(z.object({
      currentPassword: z.string().min(1).max(256),
      confirmation: z.literal("DELETE"),
    }).strict(), req.body);
    await deleteUserAccount(auth.userId, input.currentPassword);
    clearSessionCookie(res);
    res.status(204).send();
  });

  return router;
}
