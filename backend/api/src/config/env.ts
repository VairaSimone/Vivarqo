import dotenv from "dotenv";
import { resolveSecretEnvironment } from "./secret-files.js";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

dotenv.config({
  path: resolve(dirname(fileURLToPath(import.meta.url)), "../../../../.env"),
  override: false,
});

const originSchema = z.string().url().refine((value) => {
  try {
    const parsed = new URL(value);
    return parsed.origin === value.replace(/\/$/, "") &&
      parsed.pathname === "/" &&
      parsed.search === "" &&
      parsed.hash === "" &&
      parsed.username === "" &&
      parsed.password === "";
  } catch {
    return false;
  }
}, "must be an origin only, without a path, query, credentials or fragment").transform((value) => new URL(value).origin);

const emptyStringToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;
const optionalString = z.preprocess(emptyStringToUndefined, z.string().optional());
const optionalEmail = z.preprocess(emptyStringToUndefined, z.string().email().optional());

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  // Worker liveness is independent from the Dev Manager's HTTP health checks.
  WORKER_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(1_000).max(60_000).default(10_000),
  // Only set TRUST_PROXY_HOPS when the deployment topology has a known number
  // of trusted reverse proxies; never blindly trust all X-Forwarded-* headers.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(3).default(0),
  APP_ORIGIN: originSchema.default("http://localhost:5173"),
  API_ORIGIN: originSchema.default("http://localhost:3000"),
  DATABASE_URL: z.string().url().refine(
    (value) => value.startsWith("postgresql://") || value.startsWith("postgres://"),
    { message: "must be a PostgreSQL connection URL" },
  ),
  CSRF_SECRET: z.string().min(32),
  EMAIL_PROVIDER: z.enum(["brevo", "resend"]).default("resend"),
  RESEND_API_KEY: optionalString,
  BREVO_API_KEY: optionalString,
  EMAIL_FROM: optionalEmail,
  SUPPORT_INBOX_EMAIL: optionalEmail,
  // Public contact address for privacy and data-subject-rights requests.
  PRIVACY_CONTACT_EMAIL: optionalEmail,
  // Platform staff accounts permitted to access the privacy-request backoffice.
  PRIVACY_ADMIN_EMAILS: z.preprocess((value) => {
    if (typeof value !== "string" || !value.trim()) return [];
    return value.split(",").map((email) => email.trim().toLowerCase()).filter(Boolean);
  }, z.array(z.string().email()).max(50).default([])),
  STRIPE_SECRET_KEY: optionalString,
  STRIPE_WEBHOOK_SECRET: optionalString,
  STRIPE_PRICE_MONTHLY_ID: optionalString,
  STRIPE_PRICE_ANNUAL_ID: optionalString,
  STRIPE_PRICE_ID: optionalString,
  BILLING_ACCESS_MODE: z.enum(["unrestricted", "subscription_required"]).default("unrestricted"),
  BILLING_PAST_DUE_GRACE_DAYS: z.coerce.number().int().min(0).max(30).default(7),
  // Zero means unlimited; the finite defaults provide a usable free-first plan.
  BILLING_FREE_MAX_ANIMALS: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(15),
  BILLING_FREE_MAX_DOCUMENTS: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(30),
  BILLING_FREE_MAX_STORAGE_BYTES: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(536_870_912),
  // Premium removes record-count quotas but retains a finite private-storage allowance.
  BILLING_PREMIUM_MAX_STORAGE_BYTES: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(2_147_483_648),
  BILLING_PREMIUM_MAX_COLLABORATORS: z.coerce.number().int().min(0).max(100).default(2),
  VAPID_PUBLIC_KEY: optionalString,
  VAPID_PRIVATE_KEY: optionalString,
  VAPID_SUBJECT: optionalString,
  PRIVATE_STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  S3_ENDPOINT: z.preprocess((value) => typeof value === "string" && !value.trim() ? undefined : value, z.string().url().optional()),
  S3_REGION: optionalString,
  S3_BUCKET: optionalString,
  S3_ACCESS_KEY_ID: optionalString,
  S3_SECRET_ACCESS_KEY: optionalString,
  SENTRY_DSN: z.preprocess(emptyStringToUndefined, z.string().url().optional()),
  // Prometheus scraping is opt-in and remains disabled unless the monitoring stack is ready.
  METRICS_ENABLED: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  METRICS_BEARER_TOKEN: z.preprocess(emptyStringToUndefined, z.string().min(32).optional()),
  PRIVATE_STORAGE_PATH: z.string().min(1).default("./var/private"),
  EXPORT_MAX_ARCHIVE_BYTES: z.coerce.number().int().min(1024 * 1024).max(Number.MAX_SAFE_INTEGER).default(20 * 1024 * 1024 * 1024),
  EXPORT_MAX_ENTRIES: z.coerce.number().int().min(1).max(1_000_000).default(100_000),
});

const parsedEnvironment = environmentSchema.safeParse(resolveSecretEnvironment(process.env));
if (!parsedEnvironment.success) {
  const issues = parsedEnvironment.error.issues
    .map((issue) => `${issue.path.join(".") || "environment"}: ${issue.message}`)
    .join("; ");
  throw new Error(`Invalid environment configuration: ${issues}`);
}

const runtimeEnvironment = parsedEnvironment.data;
if (runtimeEnvironment.METRICS_ENABLED && !runtimeEnvironment.METRICS_BEARER_TOKEN) {
  throw new Error("Invalid environment configuration: METRICS_BEARER_TOKEN is required when METRICS_ENABLED=true");
}
const deployedEnvironment = runtimeEnvironment.NODE_ENV === "production" || runtimeEnvironment.NODE_ENV === "staging";
if (deployedEnvironment) {
  const deploymentProblems: string[] = [];
  const stripeMode = runtimeEnvironment.NODE_ENV === "production" ? "live" : "test";
  if (new URL(runtimeEnvironment.APP_ORIGIN).protocol !== "https:") deploymentProblems.push("APP_ORIGIN must use HTTPS in deployed environments");
  if (new URL(runtimeEnvironment.API_ORIGIN).protocol !== "https:") deploymentProblems.push("API_ORIGIN must use HTTPS in deployed environments");
  if (
    new URL(runtimeEnvironment.APP_ORIGIN).hostname.endsWith(".example.com") ||
    new URL(runtimeEnvironment.API_ORIGIN).hostname.endsWith(".example.com")
  ) {
    deploymentProblems.push("APP_ORIGIN and API_ORIGIN must use real deployment hostnames, not example.com placeholders");
  }
  if (
    runtimeEnvironment.CSRF_SECRET.length < 32 ||
    /replace|change[-_ ]?me|example/i.test(runtimeEnvironment.CSRF_SECRET)
  ) {
    deploymentProblems.push("CSRF_SECRET must be a unique random secret with at least 32 characters");
  }
  const emailProviderKey = runtimeEnvironment.EMAIL_PROVIDER === "brevo"
    ? runtimeEnvironment.BREVO_API_KEY
    : runtimeEnvironment.RESEND_API_KEY;
  if (!runtimeEnvironment.PRIVACY_CONTACT_EMAIL) {
    deploymentProblems.push("PRIVACY_CONTACT_EMAIL is required in deployed environments");
  }
  if (!emailProviderKey || !runtimeEnvironment.EMAIL_FROM) {
    deploymentProblems.push(`${runtimeEnvironment.EMAIL_PROVIDER === "brevo" ? "BREVO_API_KEY" : "RESEND_API_KEY"} and EMAIL_FROM are required for the selected email provider in deployed environments`);
  } else if (runtimeEnvironment.EMAIL_FROM.toLowerCase().includes("example.com")) {
    deploymentProblems.push("EMAIL_FROM must use a verified sender domain, not example.com");
  }
  const monthlyPriceId = runtimeEnvironment.STRIPE_PRICE_MONTHLY_ID ?? runtimeEnvironment.STRIPE_PRICE_ID;
  if (!runtimeEnvironment.STRIPE_SECRET_KEY || !runtimeEnvironment.STRIPE_WEBHOOK_SECRET || !monthlyPriceId || !runtimeEnvironment.STRIPE_PRICE_ANNUAL_ID) {
    deploymentProblems.push("STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_MONTHLY_ID and STRIPE_PRICE_ANNUAL_ID are required in deployed environments");
  } else {
    const expectedStripePrefix = stripeMode === "live" ? "sk_live_" : "sk_test_";
    if (!runtimeEnvironment.STRIPE_SECRET_KEY.startsWith(expectedStripePrefix)) {
      deploymentProblems.push(`STRIPE_SECRET_KEY must use Stripe ${stripeMode.toUpperCase()} credentials in this environment`);
    }
    if (!/^whsec_[A-Za-z0-9]+$/.test(runtimeEnvironment.STRIPE_WEBHOOK_SECRET)) {
      deploymentProblems.push("STRIPE_WEBHOOK_SECRET must be a valid Stripe webhook signing secret");
    }
    if (!/^price_[A-Za-z0-9]+$/.test(monthlyPriceId)) {
      deploymentProblems.push("STRIPE_PRICE_MONTHLY_ID must be a real Stripe Price identifier");
    }
    if (!/^price_[A-Za-z0-9]+$/.test(runtimeEnvironment.STRIPE_PRICE_ANNUAL_ID ?? "")) {
      deploymentProblems.push("STRIPE_PRICE_ANNUAL_ID must be a real Stripe Price identifier");
    }
  }
  if (!runtimeEnvironment.VAPID_PUBLIC_KEY || !runtimeEnvironment.VAPID_PRIVATE_KEY || !runtimeEnvironment.VAPID_SUBJECT) {
    deploymentProblems.push("VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT are required in deployed environments");
  } else if (/replace|example/i.test(runtimeEnvironment.VAPID_PUBLIC_KEY) || runtimeEnvironment.VAPID_SUBJECT.toLowerCase().includes("example.com")) {
    deploymentProblems.push("VAPID_PUBLIC_KEY and VAPID_SUBJECT must contain real environment-specific values");
  }
  if (runtimeEnvironment.PRIVATE_STORAGE_DRIVER === "s3") {
    if (!runtimeEnvironment.S3_BUCKET || !runtimeEnvironment.S3_ACCESS_KEY_ID || !runtimeEnvironment.S3_SECRET_ACCESS_KEY || !runtimeEnvironment.S3_REGION) {
      deploymentProblems.push("S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are required when PRIVATE_STORAGE_DRIVER=s3");
    } else if (/replace|example/i.test(runtimeEnvironment.S3_BUCKET)) {
      deploymentProblems.push("S3_BUCKET must identify a real private bucket");
    }
    if (runtimeEnvironment.S3_ENDPOINT && new URL(runtimeEnvironment.S3_ENDPOINT).protocol !== "https:") {
      deploymentProblems.push("S3_ENDPOINT must use HTTPS in deployed environments");
    }
  }
  if (deploymentProblems.length) {
    throw new Error(`Invalid ${runtimeEnvironment.NODE_ENV} environment: ${deploymentProblems.join("; ")}`);
  }
}
const vapidValues = [
  runtimeEnvironment.VAPID_PUBLIC_KEY,
  runtimeEnvironment.VAPID_PRIVATE_KEY,
  runtimeEnvironment.VAPID_SUBJECT,
];
if (vapidValues.some(Boolean) && !vapidValues.every(Boolean)) {
  throw new Error("Invalid environment configuration: configure VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT together");
}

export const env = runtimeEnvironment;
export type Environment = z.infer<typeof environmentSchema>;
