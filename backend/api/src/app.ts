import cors from "cors";
import express from "express";
import type { Express, Request, Response, NextFunction } from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { AppError } from "./errors/app-error.js";
import { checkDatabaseConnection } from "./db/prisma.js";
import { errorHandler } from "./middleware/error-handler.js";
import { requestContext } from "./middleware/request-context.js";
import { apiGlobalRateLimit, apiGlobalRateLimitKey, persistentRateLimit } from "./middleware/persistent-rate-limit.js";
import { requestMetrics, metricsHandler } from "./middleware/observability.js";
import { localizationMiddleware } from "./i18n/localization.js";
import { csrfProtection } from "./modules/auth/csrf.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import { createCollaboratorRouter } from "./modules/auth/collaborators.routes.js";
import { createWorkspaceAccessGuard } from "./modules/auth/workspace-access.js";
import { createOnboardingRouter } from "./modules/onboarding/onboarding.routes.js";
import { loadOptionalSession, type AuthContext } from "./modules/auth/session.js";
import { CURRENT_TERMS_VERSION } from "./modules/auth/auth.schemas.js";
import { createAccountRouter } from "./modules/account/account.routes.js";
import { createPrivacyRequestsRouter } from "./modules/account/privacy-requests.routes.js";
import { createPlatformAdminRouter } from "./modules/account/platform-admin.routes.js";
import { createFeedbackRouter } from "./modules/feedback/feedback.routes.js";
import type { EmailSender } from "./modules/auth/email-sender.js";
import { createAnimalRouter } from "./modules/animals/animals.routes.js";
import { createAnimalProductivityRouter } from "./modules/animals/animal-productivity.routes.js";
import { createSpeciesCatalogRouter } from "./modules/animals/species-catalog.routes.js";
import { createAnimalManagementRouter } from "./modules/animals/animal-management.routes.js";
import { createCareRouter } from "./modules/animals/care.routes.js";
import { createWeightGrowthRouter } from "./modules/animals/weight-growth.routes.js";
import { createHealthRouter } from "./modules/animals/health.routes.js";
import { createReptileCareRouter } from "./modules/animals/reptile-care.routes.js";
import { createImportRouter } from "./modules/animals/import.routes.js";
import { createTasksRouter } from "./modules/operations/tasks.routes.js";
import { createHomeCalendarRouter } from "./modules/operations/home-calendar.routes.js";
import { createReproductionRouter } from "./modules/domain/reproduction.routes.js";
import { createInventoryRouter } from "./modules/domain/inventory.routes.js";
import { createDocumentShareRouter } from "./modules/domain/documents-shares.routes.js";
import { createAnimalPhotoRouter } from "./modules/domain/animal-photos.routes.js";
import { createEggPhotoRouter } from "./modules/domain/egg-photos.routes.js";
import { createFinanceRouter, createNotificationRouter } from "./modules/domain/finance-notifications.routes.js";
import { createBillingRouter, type BillingRouterOptions } from "./modules/domain/billing.routes.js";
import { subscriptionAccessGuard } from "./modules/domain/billing-entitlements.js";
import { createExportRouter } from "./modules/domain/exports.routes.js";
import { createBackupRestoreRouter } from "./modules/domain/backup-restore.routes.js";
import { createCareImportRouter } from "./modules/domain/care-import.routes.js";
import { createIntelligentImportRouter } from "./modules/domain/intelligent-import.routes.js";
import { createDomainImportRouter } from "./modules/domain/domain-import.routes.js";
import { createSpecialistImportRouter } from "./modules/domain/specialist-import.routes.js";
import { createSnakeBeeImportRouter } from "./modules/domain/snakebee-import.routes.js";
import { createExtendedImportRouter } from "./modules/domain/extended-import.routes.js";
import { createGeneticTraitsRouter } from "./modules/domain/genetic-traits.routes.js";
import { createEcosystemRouter } from "./modules/domain/ecosystems.routes.js";
import { createAquariumManagementRouter } from "./modules/domain/aquarium-management.routes.js";
import { createAquariumCareRouter } from "./modules/domain/aquarium-care.routes.js";
import { createBirdManagementRouter } from "./modules/domain/bird-management.routes.js";
import { createCompanionCareRouter } from "./modules/domain/companion-care.routes.js";
import { createCompanionReproductionRouter } from "./modules/domain/companion-reproduction.routes.js";
import { createCompanionLitterRouter } from "./modules/domain/companion-litter.routes.js";
import { createCompanionCareExtrasRouter } from "./modules/domain/companion-care-extras.routes.js";
import { animalDomainAccessGuard } from "./modules/domain/animal-domain-access.js";

function normalizeApiRoutePath(value: string): string {
  const pathname = value.split("?", 1)[0] ?? "/";
  const withoutApiPrefix = pathname.replace(/^\/api\/v1(?=\/|$)/, "");
  return withoutApiPrefix.replace(/\/+$/, "") || "/";
}

export interface AppDependencies {
  checkDatabase?: () => Promise<void>;
  emailSender?: EmailSender;
  billing?: BillingRouterOptions;
  /** Internal entitlement seam for deterministic integration tests; production uses Stripe-backed entitlements. */
  premiumEntitlement?: (ownerUserId: string) => Promise<boolean>;
  /** Optional inbox for authenticated in-app feedback submissions. */
  feedbackInboxEmail?: string | null;
  /** Explicit allowlist of platform staff emails for privacy request management. */
  privacyAdminEmails?: string[];
  /** Public mailbox for privacy and data-subject-rights requests. */
  privacyContactEmail?: string | null;
  /** Test seam for the Terms gate; enabled by default outside NODE_ENV=test. */
  enforceTermsReacceptance?: boolean;
}

export function createApp(dependencies: AppDependencies = {}): Express {
  const app = express();
  const checkDatabase = dependencies.checkDatabase ?? checkDatabaseConnection;
  const enforceTermsReacceptance = dependencies.enforceTermsReacceptance ?? env.NODE_ENV !== "test";

  app.disable("x-powered-by");
  // Express must only trust a proxy chain explicitly configured by the operator.
  // Default 0 avoids trusting attacker-controlled X-Forwarded-* headers.
  app.set("trust proxy", env.TRUST_PROXY_HOPS);
  app.use(requestContext);
  app.use(requestMetrics);
  app.use(localizationMiddleware);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: "same-site" },
    }),
  );
  // API responses can contain account, animal, financial and document metadata.
  // Do not permit shared/browser caches to retain private API responses.
  app.use("/api/v1", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  app.use(
    cors({
      origin: env.APP_ORIGIN,
      credentials: true,
      methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "X-CSRF-Token", "X-Request-Id", "X-Document-Name", "X-Document-Category", "X-Document-Note", "X-Document-Expires-At", "X-Document-Reminder-Days", "X-Animal-Id", "X-Cycle-Id"],
      maxAge: 600,
    }),
  );
  app.use("/api/v1/webhooks/stripe", express.raw({ type: "application/json", limit: "1mb" }));


  // Keep request bodies bounded before authentication and application routing.
  app.use(express.json({ limit: "1mb", strict: true }));

  // Validate browser intent before touching a server-side session.
  app.use("/api/v1", csrfProtection);
  app.use("/api/v1", loadOptionalSession);
  // Existing accounts must accept the current Terms before using protected
  // product APIs. Keep authentication, erasure, data access and this endpoint
  // available so the user is never locked out of mandatory account rights.
  app.use("/api/v1", (req, res, next) => {
    const auth = res.locals.auth as AuthContext | undefined;
    if (!enforceTermsReacceptance || !auth || auth.termsVersion === CURRENT_TERMS_VERSION) {
      next();
      return;
    }
    const routes = new Set([
      normalizeApiRoutePath(req.path),
      normalizeApiRoutePath(req.originalUrl),
    ]);
    const matches = (path: string) => routes.has(path);
    const matchesPrefix = (prefix: string) =>
      [...routes].some((route) => route === prefix || route.startsWith(prefix + "/"));
    const allowed =
      // The CSRF bootstrap must remain available so legacy sessions can obtain
      // the token required by POST /account/terms-acceptance.
      (req.method === "GET" && matches("/auth/csrf")) ||
      (req.method === "GET" && matches("/auth/me")) ||
      (req.method === "POST" && matches("/auth/logout")) ||
      (req.method === "POST" && matches("/account/terms-acceptance")) ||
      (req.method === "GET" && matches("/account/withdrawals/contracts")) ||
      (req.method === "POST" && matches("/account/withdrawals")) ||
      (req.method === "DELETE" && matches("/account")) ||
      matchesPrefix("/privacy-requests") ||
      matchesPrefix("/exports") ||
      matchesPrefix("/account/export");
    if (allowed) {
      next();
      return;
    }
    next(new AppError(
      409,
      "TERMS_REACCEPTANCE_REQUIRED",
      "Accept the current Terms and Conditions to continue",
      { requiredTermsVersion: CURRENT_TERMS_VERSION },
    ));
  });

  // Shared PostgreSQL counters: authenticated traffic is keyed by account,
  // while anonymous traffic stays IP-limited. Public VPN egress IPs therefore
  // cannot make independent signed-in accounts consume each other's budget.
  app.use("/api/v1", persistentRateLimit(300, "api-global", 15 * 60 * 1000, {
    limit: apiGlobalRateLimit,
    keyGenerator: apiGlobalRateLimitKey,
  }));

  app.use("/api/v1", createCollaboratorRouter(dependencies.emailSender, dependencies.premiumEntitlement));
  // Resolve the effective workspace identity before checking account-scoped animal categories.
  app.use("/api/v1", createWorkspaceAccessGuard(dependencies.premiumEntitlement));
  app.use("/api/v1", animalDomainAccessGuard);
  app.use("/api/v1", subscriptionAccessGuard);
  app.use("/api/v1/auth", createAuthRouter(dependencies.emailSender));
  app.use("/api/v1/account", createAccountRouter(
    dependencies.emailSender,
    dependencies.privacyContactEmail === undefined ? env.PRIVACY_CONTACT_EMAIL ?? null : dependencies.privacyContactEmail,
    dependencies.privacyAdminEmails ?? env.PRIVACY_ADMIN_EMAILS,
  ));
  app.use("/api/v1/privacy-requests", createPrivacyRequestsRouter(
    dependencies.privacyAdminEmails,
    dependencies.privacyContactEmail === undefined ? env.PRIVACY_CONTACT_EMAIL ?? null : dependencies.privacyContactEmail,
  ));
  app.use("/api/v1/admin", createPlatformAdminRouter());
  app.use("/api/v1/feedback", createFeedbackRouter(
    dependencies.emailSender,
    dependencies.feedbackInboxEmail === undefined ? env.SUPPORT_INBOX_EMAIL ?? null : dependencies.feedbackInboxEmail,
  ));
  app.use("/api/v1/onboarding", createOnboardingRouter());
  app.use("/api/v1", createAnimalManagementRouter());
  app.use("/api/v1/animals", createAnimalRouter());
  app.use("/api/v1/animal-productivity", createAnimalProductivityRouter());
  app.use("/api/v1/species", createSpeciesCatalogRouter());
  app.use("/api/v1", createAnimalPhotoRouter());
  app.use("/api/v1", createEggPhotoRouter());
  app.use("/api/v1", createCareRouter());
  app.use("/api/v1", createWeightGrowthRouter());
  app.use("/api/v1", createHealthRouter());
  app.use("/api/v1", createReptileCareRouter());
  // Extended imports must run first so their undo handler can claim its entity types.
  // Unsupported types call next() and continue through the existing import routers.
  app.use("/api/v1/imports", createIntelligentImportRouter());
  app.use("/api/v1/imports", createSnakeBeeImportRouter());
  app.use("/api/v1/imports", createExtendedImportRouter());
  app.use("/api/v1/imports", createImportRouter());
  app.use("/api/v1/imports", createDomainImportRouter());
  app.use("/api/v1/imports", createCareImportRouter());
  app.use("/api/v1/imports", createSpecialistImportRouter());
  app.use("/api/v1/tasks", createTasksRouter());
  app.use("/api/v1", createHomeCalendarRouter());
  app.use("/api/v1", createReproductionRouter());
  app.use("/api/v1", createInventoryRouter());
  app.use("/api/v1", createDocumentShareRouter());
  app.use("/api/v1", createGeneticTraitsRouter());
  app.use("/api/v1", createEcosystemRouter());
  app.use("/api/v1", createAquariumManagementRouter());
  app.use("/api/v1", createAquariumCareRouter());
  app.use("/api/v1", createBirdManagementRouter());
  app.use("/api/v1", createCompanionCareRouter());
  app.use("/api/v1", createCompanionReproductionRouter());
  app.use("/api/v1", createCompanionLitterRouter());
  app.use("/api/v1", createCompanionCareExtrasRouter());
  app.use("/api/v1", createFinanceRouter());
  app.use("/api/v1", createNotificationRouter());
  app.use("/api/v1", createBillingRouter(dependencies.billing));
  const exportRouter = createExportRouter();
  app.use("/api/v1/exports", exportRouter);
  app.use("/api/v1/exports", createBackupRestoreRouter());
  // Compatibility route required by the product specification; both paths share capacity controls.
  app.use("/api/v1/account/export", exportRouter);

  app.get("/healthz", (_req, res) => {
    res.status(200).json({ status: "ok", requestId: res.locals.requestId });
  });

  app.get("/readyz", async (_req, res, next) => {
    try {
      await checkDatabase();
      res.status(200).json({ status: "ready", requestId: res.locals.requestId });
    } catch {
      next(new AppError(503, "SERVICE_UNAVAILABLE", "Service temporarily unavailable"));
    }
  });

  // Disabled by default; the endpoint also requires a strong bearer token when enabled.
  app.get("/metrics", metricsHandler);

  app.use((_req, _res, next) => {
    next(new AppError(404, "NOT_FOUND", "Route not found"));
  });
  app.use(errorHandler);
  return app;
}
