import { Router } from "express";
import { z } from "zod";
import { AppError } from "../../errors/app-error.js";
import { persistentRateLimit } from "../../middleware/persistent-rate-limit.js";
import { prisma } from "../../db/prisma.js";
import { requireSession, type AuthContext } from "../auth/session.js";

export const createPrivacyRequestSchema = z.object({
  requestType: z.enum([
    "access",
    "rectification",
    "erasure",
    "restriction",
    "portability",
    "objection",
    "consent_withdrawal",
    "other",
  ]),
  message: z.string().trim().min(10).max(5000),
}).strict();

function parseBody(value: unknown): z.infer<typeof createPrivacyRequestSchema> {
  const parsed = createPrivacyRequestSchema.safeParse(value);
  if (!parsed.success) {
    throw new AppError(400, "VALIDATION_ERROR", "Privacy request validation failed", {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        message: issue.message,
      })),
    });
  }
  return parsed.data;
}

export function createPrivacyRequestsRouter() {
  const router = Router();

  router.get("/", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    const requests = await prisma.privacyRequest.findMany({
      where: { userId: auth.userId },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        requestType: true,
        message: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        resolvedAt: true,
      },
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({ requests });
  });

  router.post("/", requireSession, persistentRateLimit(5, "privacy-request-submit"), async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parseBody(req.body);
    const privacyRequest = await prisma.privacyRequest.create({
      data: {
        userId: auth.userId,
        requestType: input.requestType,
        message: input.message,
      },
      select: {
        id: true,
        requestType: true,
        message: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        resolvedAt: true,
      },
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.status(201).json({ request: privacyRequest });
  });

  return router;
}
