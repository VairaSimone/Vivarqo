import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { Options } from "express-rate-limit";
import { PostgresRateLimitStore } from "./postgres-rate-limit-store.js";

function rateLimitedResponse(res: Response): void {
  const requestId = typeof res.locals.requestId === "string" ? res.locals.requestId : "unknown";
  res.status(429).json({
    code: "RATE_LIMITED",
    message: "Too many requests",
    details: null,
    requestId,
  });
}

type RateLimitAuth = { userId?: unknown };

function authenticatedUserId(res: Response): string | null {
  const userId = (res.locals.auth as RateLimitAuth | undefined)?.userId;
  return typeof userId === "string" && userId.length > 0 ? userId : null;
}

/**
 * The general API budget belongs to an authenticated account, not its public IP.
 * Anonymous requests remain IP-limited; IPv6 addresses are grouped with the
 * library's safe subnet helper rather than trusting arbitrary forwarded headers.
 */
export function apiGlobalRateLimitKey(req: Request, res: Response): string {
  const userId = authenticatedUserId(res);
  if (userId) return `user:${userId}`;
  return `ip:${ipKeyGenerator(req.ip || "127.0.0.1")}`;
}

/** 3,000 requests/account or 300 anonymous requests/IP in each 15-minute window. */
export function apiGlobalRateLimit(_req: Request, res: Response): number {
  return authenticatedUserId(res) ? 3_000 : 300;
}

/**
 * Shared PostgreSQL fixed-window limits. Every key (account ID or IP-derived
 * identifier) is HMACed before persistence, so neither raw IPs nor account IDs
 * are stored in the rate-limit table.
 */
export function persistentRateLimit(
  limit: number,
  namespace: string,
  windowMs = 15 * 60 * 1000,
  overrides: Partial<Pick<Options, "keyGenerator" | "limit">> = {},
): RequestHandler {
  return rateLimit({
    windowMs,
    ...overrides,
    limit: overrides.limit ?? limit,
    skip: () => process.env.NODE_ENV === "test",
    store: new PostgresRateLimitStore(namespace),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req: Request, res: Response, _next: NextFunction, _options: Options) => rateLimitedResponse(res),
  });
}
