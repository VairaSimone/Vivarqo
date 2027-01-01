import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import { env } from "../../config/env.js";

const OUTBOX_KEY = createHmac("sha256", env.CSRF_SECRET)
  .update("vivarqo:email-outbox:payload:v1", "utf8")
  .digest();

export type EmailMessage = { subject: string; html: string };

export type QueueEmailInput = {
  userId: string;
  to: string;
  deliveryKey: string;
  message: EmailMessage;
  requiresOptIn?: boolean;
  preferenceCategory?: "inventory" | "collaboration" | "data_jobs";
  emailKind?: string;
  notificationId?: string | null;
  authTokenId?: string | null;
  scheduledAt?: Date;
};

function encryptMessage(message: EmailMessage): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", OUTBOX_KEY, iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(message), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptEmailMessage(value: string): EmailMessage {
  const [version, ivText, tagText, encryptedText] = value.split(".");
  if (version !== "v1" || !ivText || !tagText || !encryptedText) {
    throw new Error("Unsupported or malformed email outbox payload");
  }
  const decipher = createDecipheriv("aes-256-gcm", OUTBOX_KEY, Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(encryptedText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
  const parsed: unknown = JSON.parse(plain);
  if (
    typeof parsed !== "object" || parsed === null ||
    !("subject" in parsed) || typeof parsed.subject !== "string" ||
    !("html" in parsed) || typeof parsed.html !== "string"
  ) {
    throw new Error("Invalid email outbox message");
  }
  return { subject: parsed.subject, html: parsed.html };
}

export async function queueEmailMessage(
  tx: Pick<Prisma.TransactionClient, "emailDeliveryAttempt" | "notificationPreferences">,
  input: QueueEmailInput,
): Promise<boolean> {
  if (input.requiresOptIn) {
    const preferences = await tx.notificationPreferences.findUnique({
      where: { userId: input.userId },
      select: { serviceEmailEnabled: true, categories: true },
    });
    const categories = preferences?.categories as Record<string, unknown> | null;
    if (
      preferences?.serviceEmailEnabled !== true ||
      (input.preferenceCategory !== undefined && categories?.[input.preferenceCategory] === false)
    ) return false;
  }
  const result = await tx.emailDeliveryAttempt.createMany({
    data: [{
      userId: input.userId,
      notificationId: input.notificationId ?? null,
      authTokenId: input.authTokenId ?? null,
      deliveryKey: input.deliveryKey.slice(0, 180),
      attemptNumber: 1,
      status: "queued",
      scheduledAt: input.scheduledAt ?? new Date(),
      recipientEmail: input.to.trim().toLowerCase(),
      encryptedMessage: encryptMessage(input.message),
      requiresOptIn: input.requiresOptIn ?? false,
      preferenceCategory: input.preferenceCategory ?? null,
      emailKind: input.emailKind?.slice(0, 40) ?? "service",
    }],
    skipDuplicates: true,
  });
  return result.count === 1;
}

export function formatEmailDate(date: Date, locale: string, timeZone = "UTC"): string {
  try {
    return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "it-IT", {
      dateStyle: "long",
      timeStyle: "short",
      timeZone,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character] ?? character);
}

export function createBrandedEmail(input: {
  locale: string;
  title: string;
  paragraphs: string[];
  actionPath?: string;
  actionLabel?: string;
  links?: Array<{ label: string; url: string }>;
}): EmailMessage {
  const english = input.locale === "en";
  const actionUrl = input.actionPath
    ? new URL(input.actionPath.startsWith("/") && !input.actionPath.startsWith("//") ? input.actionPath : "/notifications", env.APP_ORIGIN).toString()
    : null;
  const paragraphs = input.paragraphs.map((paragraph) => (
    '<p style="margin:0 0 14px;font-size:15px;line-height:1.6">' + escapeHtml(paragraph).replace(/\r?\n/g, "<br>") + "</p>"
  )).join("");
  const action = actionUrl
    ? '<p style="margin:22px 0"><a href="' + escapeHtml(actionUrl) + '" style="display:inline-block;padding:12px 18px;border-radius:8px;background:#315b43;color:#ffffff;text-decoration:none;font-weight:700">' +
      escapeHtml(input.actionLabel ?? (english ? "Open Vivarqo" : "Apri Vivarqo")) + "</a></p>"
    : "";
  const links = (input.links ?? []).flatMap((link) => {
    let url: URL;
    try { url = new URL(link.url); } catch { return []; }
    if (url.protocol !== "https:" || !(url.hostname === "stripe.com" || url.hostname.endsWith(".stripe.com"))) return [];
    return ['<p style="margin:8px 0"><a href="' + escapeHtml(url.toString()) + '" style="color:#315b43;text-decoration:underline;font-weight:700">' +
      escapeHtml(link.label) + "</a></p>"];
  }).join("");
  return {
    subject: input.title.replace(/[\r\n\x00-\x1f\x7f]+/g, " ").slice(0, 180),
    html: [
      '<!doctype html><html lang="' + (english ? "en" : "it") + '"><body style="margin:0;padding:24px;background:#f4f6f2;font-family:Arial,sans-serif;color:#24342b">',
      '<main style="max-width:560px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #dfe6df;border-radius:12px">',
      '<p style="margin:0 0 16px;font-size:13px;font-weight:700;letter-spacing:.04em;color:#52735b">VIVARQO</p>',
      '<h1 style="margin:0 0 18px;font-size:22px;line-height:1.3">' + escapeHtml(input.title) + "</h1>",
      paragraphs + action + links,
      '<p style="margin:28px 0 0;font-size:12px;line-height:1.5;color:#68756b">' +
        (english ? "This is an automated service email from Vivarqo." : "Questa è un'email di servizio automatica di Vivarqo.") +
      "</p></main></body></html>",
    ].join(""),
  };
}
