import { Router } from "express";
import type { Response } from "express";
import { z } from "zod";
import { AppError } from "../../errors/app-error.js";
import { env } from "../../config/env.js";
import { prisma } from "../../db/prisma.js";
import { requireSession, clearSessionCookie, type AuthContext } from "../auth/session.js";
import { createConfiguredEmailSender, type EmailSender } from "../auth/email-sender.js";
import { accountPatchSchema, CURRENT_TERMS_VERSION } from "../auth/auth.schemas.js";
import { patchAccount } from "../auth/auth.service.js";
import { createBrandedEmail, formatEmailDate, queueEmailMessage } from "../auth/email-outbox.js";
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

const breederProfilePatchSchema = z.object({
  fullName: z.string().trim().max(120).nullable().optional(),
  taxCode: z.string().trim().max(16).nullable().optional(),
  address: z.string().trim().max(240).nullable().optional(),
  postalCode: z.string().trim().max(16).nullable().optional(),
  city: z.string().trim().max(120).nullable().optional(),
  province: z.string().trim().max(80).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  breederName: z.string().trim().max(160).nullable().optional(),
  facilityAddress: z.string().trim().max(240).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one breeder profile field is required");

const termsAcceptanceSchema = z.object({
  accepted: z.literal(true),
  termsVersion: z.literal(CURRENT_TERMS_VERSION),
}).strict();

const consumerWithdrawalSchema = z.object({
  contractType: z.enum(["qr_template", "premium_subscription"]),
  contractReference: z.string().trim().min(1).max(128),
  isConsumer: z.literal(true),
  confirmIdentity: z.literal(true),
}).strict();

const dashboardWidgetKeys = ["operations", "priorities", "quickActions", "feedingAlerts", "reminders", "recent", "summary", "onboarding", "plan"] as const;

const preferencesPatchSchema = z.object({
  weightUnit: z.enum(["g", "kg", "oz", "lb"]).optional(),
  temperatureUnit: z.enum(["c", "f"]).optional(),
  dateFormat: z.enum(["locale", "dd/MM/yyyy", "yyyy-MM-dd"]).optional(),
  defaultLandingPage: z.enum(["today", "animals", "calendar"]).optional(),
  compactTables: z.boolean().optional(),
  theme: z.enum(["system", "light", "dark"]).optional(),
  dashboardLayout: z.object({
    order: z.array(z.enum(dashboardWidgetKeys)).max(8),
    visibility: z.record(z.enum(dashboardWidgetKeys), z.boolean()),
  }).strict().refine((layout) => new Set(layout.order).size === layout.order.length, "Widget order must not contain duplicates").optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one preference is required");

export function createAccountRouter(
  sender?: EmailSender,
  withdrawalContactEmail: string | null = env.PRIVACY_CONTACT_EMAIL ?? null,
  privacyAdminEmails: string[] = env.PRIVACY_ADMIN_EMAILS,
) {
  const router = Router();
  const emailSender = sender ?? createConfiguredEmailSender();

  router.get("/breeder-profile", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    const [user, savedProfile] = await Promise.all([
      prisma.user.findUnique({
        where: { id: auth.userId },
        select: { displayName: true, email: true },
      }),
      prisma.breederProfile.findUnique({ where: { userId: auth.userId } }),
    ]);
    if (!user) throw new AppError(404, "ACCOUNT_NOT_FOUND", "Account not found");

    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({
      profile: {
        fullName: savedProfile?.fullName ?? user.displayName,
        email: user.email,
        taxCode: savedProfile?.taxCode ?? "",
        address: savedProfile?.address ?? "",
        postalCode: savedProfile?.postalCode ?? "",
        city: savedProfile?.city ?? "",
        province: savedProfile?.province ?? "",
        phone: savedProfile?.phone ?? "",
        breederName: savedProfile?.breederName ?? "",
        facilityAddress: savedProfile?.facilityAddress ?? "",
      },
    });
  });

  router.patch("/breeder-profile", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parseBody(breederProfilePatchSchema, req.body);
    const data = {
      ...(input.fullName !== undefined ? { fullName: input.fullName?.trim() || null } : {}),
      ...(input.taxCode !== undefined ? { taxCode: input.taxCode?.trim() || null } : {}),
      ...(input.address !== undefined ? { address: input.address?.trim() || null } : {}),
      ...(input.postalCode !== undefined ? { postalCode: input.postalCode?.trim() || null } : {}),
      ...(input.city !== undefined ? { city: input.city?.trim() || null } : {}),
      ...(input.province !== undefined ? { province: input.province?.trim() || null } : {}),
      ...(input.phone !== undefined ? { phone: input.phone?.trim() || null } : {}),
      ...(input.breederName !== undefined ? { breederName: input.breederName?.trim() || null } : {}),
      ...(input.facilityAddress !== undefined ? { facilityAddress: input.facilityAddress?.trim() || null } : {}),
    };
    const [savedProfile, user] = await Promise.all([
      prisma.breederProfile.upsert({
        where: { userId: auth.userId },
        create: { userId: auth.userId, ...data },
        update: data,
      }),
      prisma.user.findUnique({
        where: { id: auth.userId },
        select: { displayName: true, email: true },
      }),
    ]);
    if (!user) throw new AppError(404, "ACCOUNT_NOT_FOUND", "Account not found");

    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({
      profile: {
        fullName: savedProfile.fullName ?? user.displayName,
        email: user.email,
        taxCode: savedProfile.taxCode ?? "",
        address: savedProfile.address ?? "",
        postalCode: savedProfile.postalCode ?? "",
        city: savedProfile.city ?? "",
        province: savedProfile.province ?? "",
        phone: savedProfile.phone ?? "",
        breederName: savedProfile.breederName ?? "",
        facilityAddress: savedProfile.facilityAddress ?? "",
      },
    });
  });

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


  router.get("/withdrawals/contracts", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    const [purchases, subscriptionContracts, withdrawals] = await Promise.all([
      prisma.qrTemplatePurchase.findMany({
        where: { userId: auth.userId, status: "paid" },
        select: { id: true, templateId: true, createdAt: true, paidAt: true, unlockedAt: true, amountTotal: true, currency: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
      prisma.subscriptionContract.findMany({
        where: { userId: auth.userId },
        select: {
          stripeSubscriptionId: true,
          status: true,
          contractConcludedAt: true,
          stripePriceId: true,
        },
        orderBy: [{ contractConcludedAt: "desc" }, { stripeSubscriptionId: "desc" }],
      }),
      prisma.consumerWithdrawal.findMany({
        where: { userId: auth.userId },
        select: { id: true, contractType: true, contractReference: true, status: true, submittedAt: true },
        orderBy: { submittedAt: "desc" },
      }),
    ]);
    const withdrawalByContract = new Map(
      withdrawals.map((item) => [item.contractType + ":" + item.contractReference, item]),
    );
    const templateNames: Record<string, string> = {
      classic: auth.locale === "en" ? "Classic QR layout" : "Modello QR Classica",
      breeder: auth.locale === "en" ? "Breeder QR layout" : "Modello QR Allevatore",
      botanical: auth.locale === "en" ? "Botanical QR layout" : "Modello QR Botanica",
      registry: auth.locale === "en" ? "Registry QR layout" : "Modello QR Registro",
      expo: auth.locale === "en" ? "Fair / Expo QR flyer" : "Scheda QR Fiera / Expo",
    };
    const contracts: Array<{
      contractType: "qr_template" | "premium_subscription";
      contractReference: string;
      contractDescription: string;
      contractConcludedAt: Date;
      state: string;
      amountTotal: number | null;
      currency: string | null;
      withdrawal: typeof withdrawals[number] | null;
    }> = purchases.map((purchase) => {
      const contractType = "qr_template" as const;
      const contractReference = purchase.id;
      const withdrawal = withdrawalByContract.get(contractType + ":" + contractReference) ?? null;
      return {
        contractType,
        contractReference,
        contractDescription: templateNames[purchase.templateId] ?? purchase.templateId,
        contractConcludedAt: purchase.paidAt ?? purchase.unlockedAt ?? purchase.createdAt,
        state: "paid",
        amountTotal: purchase.amountTotal,
        currency: purchase.currency,
        withdrawal,
      };
    });
    for (const subscription of subscriptionContracts) {
      const contractType = "premium_subscription" as const;
      const contractReference = subscription.stripeSubscriptionId;
      contracts.push({
        contractType,
        contractReference,
        contractDescription: auth.locale === "en" ? "Vivarqo Premium subscription" : "Abbonamento Vivarqo Premium",
        contractConcludedAt: subscription.contractConcludedAt,
        state: subscription.status,
        amountTotal: null,
        currency: "eur",
        withdrawal: withdrawalByContract.get(contractType + ":" + contractReference) ?? null,
      });
    }
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({
      identity: { name: auth.displayName, email: auth.email },
      contracts,
    });
  });

  router.post("/withdrawals", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parseBody(consumerWithdrawalSchema, req.body);
    if (!withdrawalContactEmail) {
      throw new AppError(503, "WITHDRAWAL_CONTACT_NOT_CONFIGURED", "Online withdrawal is temporarily unavailable; contact the published contractual address");
    }

    const submittedAt = new Date();
    const retentionExpiresAt = new Date(submittedAt);
    retentionExpiresAt.setUTCFullYear(retentionExpiresAt.getUTCFullYear() + 10);

    try {
      const withdrawal = await prisma.$transaction(async (tx) => {
        const account = await tx.user.findFirst({
          where: { id: auth.userId, deletedAt: null, accountStatus: "active", emailVerifiedAt: { not: null } },
          select: { displayName: true, email: true, locale: true, timezone: true },
        });
        if (!account) throw new AppError(404, "ACCOUNT_NOT_FOUND", "Account not found");

        let contractDescription: string;
        let contractConcludedAt: Date;
        if (input.contractType === "qr_template") {
          const purchase = await tx.qrTemplatePurchase.findFirst({
            where: { id: input.contractReference, userId: auth.userId, status: "paid" },
            select: { id: true, templateId: true, createdAt: true, paidAt: true, unlockedAt: true },
          });
          if (!purchase) throw new AppError(404, "WITHDRAWAL_CONTRACT_NOT_FOUND", "The selected purchase contract was not found");
          const templateNames: Record<string, string> = {
            classic: account.locale === "en" ? "Classic QR layout" : "Modello QR Classica",
            breeder: account.locale === "en" ? "Breeder QR layout" : "Modello QR Allevatore",
            botanical: account.locale === "en" ? "Botanical QR layout" : "Modello QR Botanica",
            registry: account.locale === "en" ? "Registry QR layout" : "Modello QR Registro",
            expo: account.locale === "en" ? "Fair / Expo QR flyer" : "Scheda QR Fiera / Expo",
          };
          contractDescription = templateNames[purchase.templateId] ?? purchase.templateId;
          contractConcludedAt = purchase.paidAt ?? purchase.unlockedAt ?? purchase.createdAt;
        } else {
          const subscription = await tx.subscriptionContract.findFirst({
            where: { userId: auth.userId, stripeSubscriptionId: input.contractReference },
            select: { contractConcludedAt: true },
          });
          if (!subscription) throw new AppError(404, "WITHDRAWAL_CONTRACT_NOT_FOUND", "The selected subscription contract was not found");
          contractDescription = account.locale === "en" ? "Vivarqo Premium subscription" : "Abbonamento Vivarqo Premium";
          contractConcludedAt = subscription.contractConcludedAt;
        }

        const existing = await tx.consumerWithdrawal.findFirst({
          where: {
            userId: auth.userId,
            contractType: input.contractType,
            contractReference: input.contractReference,
          },
          select: { id: true },
        });
        if (existing) throw new AppError(409, "WITHDRAWAL_ALREADY_SUBMITTED", "A withdrawal declaration has already been submitted for this contract");

        const english = account.locale === "en";
        const declarationText = english
          ? "I expressly declare that I am acting as a consumer, confirm the name and email address shown below, and exercise my right to withdraw from the selected distance contract: " + contractDescription + ". Contract reference: " + input.contractReference + "."
          : "Dichiaro espressamente di agire in qualità di consumatore, confermo il nome e l'indirizzo email indicati di seguito ed esercito il diritto di recedere dal contratto a distanza selezionato: " + contractDescription + ". Riferimento contratto: " + input.contractReference + ".";
        const created = await tx.consumerWithdrawal.create({
          data: {
            userId: auth.userId,
            contractType: input.contractType,
            contractReference: input.contractReference,
            contractDescription,
            contractConcludedAt,
            requesterName: account.displayName,
            confirmationEmail: account.email,
            declarationText,
            submittedAt,
            retentionExpiresAt,
          },
        });

        const submittedLabel = formatEmailDate(submittedAt, account.locale, account.timezone);
        const concludedLabel = formatEmailDate(contractConcludedAt, account.locale, account.timezone);
        const receipt = createBrandedEmail({
          locale: account.locale,
          title: english ? "Withdrawal declaration received" : "Dichiarazione di recesso ricevuta",
          paragraphs: english
            ? [
                "We confirm receipt of your online withdrawal declaration on a durable medium.",
                "Name: " + account.displayName,
                "Confirmation email: " + account.email,
                "Contract: " + contractDescription,
                "Contract reference: " + input.contractReference,
                "Contract conclusion date: " + concludedLabel,
                "Declaration sent on: " + submittedLabel,
                "Your declaration: " + declarationText,
                "The withdrawal declaration is recorded with the date and time shown above. This receipt confirms transmission; any payment adjustment or refund is handled separately under the applicable law.",
              ]
            : [
                "Confermiamo la ricezione della tua dichiarazione di recesso online su supporto durevole.",
                "Nome: " + account.displayName,
                "Email per la conferma: " + account.email,
                "Contratto: " + contractDescription,
                "Riferimento contratto: " + input.contractReference,
                "Data di conclusione del contratto: " + concludedLabel,
                "Dichiarazione trasmessa il: " + submittedLabel,
                "La tua dichiarazione: " + declarationText,
                "La dichiarazione è registrata con la data e l'ora sopra indicate. Questa ricevuta conferma la trasmissione; gli eventuali conguagli o rimborsi sono gestiti separatamente secondo la normativa applicabile.",
              ],
          actionPath: "/billing",
        });
        const receiptQueued = await queueEmailMessage(tx, {
          userId: auth.userId,
          to: account.email,
          deliveryKey: "consumer-withdrawal:receipt:" + created.id,
          emailKind: "consumer_withdrawal_receipt",
          message: receipt,
        });
        if (!receiptQueued) {
          throw new AppError(503, "WITHDRAWAL_RECEIPT_NOT_QUEUED", "The withdrawal declaration could not be confirmed by email; retry the submission");
        }

        const alert = createBrandedEmail({
          locale: "it",
          title: "Nuova dichiarazione online di recesso",
          paragraphs: [
            "Una dichiarazione di recesso è stata trasmessa tramite Vivarqo.",
            "Nome: " + account.displayName,
            "Email: " + account.email,
            "Tipo contratto: " + input.contractType,
            "Contratto: " + contractDescription,
            "Riferimento: " + input.contractReference,
            "Concluso il: " + concludedLabel,
            "Trasmissione: " + submittedLabel,
            "Dichiarazione: " + declarationText,
            "Withdrawal record ID: " + created.id,
          ],
        });
        const recipients = [...new Set(
          [withdrawalContactEmail, ...privacyAdminEmails]
            .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
            .map((value) => value.trim().toLowerCase()),
        )];
        for (const recipient of recipients) {
          await queueEmailMessage(tx, {
            userId: auth.userId,
            to: recipient,
            deliveryKey: "consumer-withdrawal:operator:" + created.id + ":" + recipient,
            emailKind: "consumer_withdrawal_alert",
            message: alert,
          });
        }
        return created;
      }, { maxWait: 5_000, timeout: 10_000 });

      res.setHeader("Cache-Control", "private, no-store");
      res.status(202).json({
        withdrawal: {
          id: withdrawal.id,
          status: withdrawal.status,
          submittedAt: withdrawal.submittedAt,
          confirmationEmail: withdrawal.confirmationEmail,
          contractDescription: withdrawal.contractDescription,
        },
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "P2002") {
        throw new AppError(409, "WITHDRAWAL_ALREADY_SUBMITTED", "A withdrawal declaration has already been submitted for this contract");
      }
      throw error;
    }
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
