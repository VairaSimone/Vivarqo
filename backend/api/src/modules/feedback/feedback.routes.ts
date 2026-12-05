import { Router } from "express";
import { z } from "zod";
import { AppError } from "../../errors/app-error.js";
import { persistentRateLimit } from "../../middleware/persistent-rate-limit.js";
import { requireSession, type AuthContext } from "../auth/session.js";
import { createConfiguredEmailSender, type EmailSender } from "../auth/email-sender.js";

const feedbackSchema = z.object({
  type: z.enum(["suggestion", "bug", "other"]),
  message: z.string().trim().min(10).max(5000),
  page: z.string().trim().max(300).optional(),
}).strict();

type FeedbackType = z.infer<typeof feedbackSchema>["type"];

function escapeHtml(value: string): string {
  const entities: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  return value.replace(/[&<>"']/g, (character) => entities[character] ?? character);
}

function parseFeedback(body: unknown): z.infer<typeof feedbackSchema> {
  const result = feedbackSchema.safeParse(body);
  if (!result.success) {
    throw new AppError(400, "VALIDATION_ERROR", "Feedback validation failed", {
      issues: result.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        message: issue.message,
      })),
    });
  }
  return result.data;
}

const feedbackLabels: Record<FeedbackType, string> = {
  suggestion: "Suggestion",
  bug: "Bug report",
  other: "Other",
};

export function createFeedbackRouter(sender?: EmailSender, inboxEmail?: string | null) {
  const router = Router();
  const emailSender = sender ?? createConfiguredEmailSender();
  const candidateInbox = typeof inboxEmail === "string" ? inboxEmail.trim() : "";
  const recipient = z.string().email().safeParse(candidateInbox).success ? candidateInbox : null;

  router.get("/status", requireSession, (_req, res) => {
    res.status(200).json({ enabled: recipient !== null });
  });

  router.post("/", requireSession, persistentRateLimit(5, "feedback-submit"), async (req, res) => {
    if (!recipient) throw new AppError(503, "FEEDBACK_UNAVAILABLE", "Feedback submission is not configured");
    const input = parseFeedback(req.body);
    const auth = res.locals.auth as AuthContext;
    const message = [
      "<h2>Vivarqo feedback</h2>",
      "<p><strong>Type:</strong> " + escapeHtml(feedbackLabels[input.type]) + "</p>",
      "<p><strong>From:</strong> " + escapeHtml(auth.displayName) + " &lt;" + escapeHtml(auth.email) + "&gt;</p>",
      "<p><strong>Locale:</strong> " + escapeHtml(auth.locale) + "</p>",
      input.page ? "<p><strong>Page:</strong> " + escapeHtml(input.page) + "</p>" : "",
      "<p><strong>Message:</strong></p>",
      '<pre style="white-space:pre-wrap;font-family:inherit">' + escapeHtml(input.message) + "</pre>",
    ].filter(Boolean).join("\n");

    try {
      await emailSender.send({
        to: recipient,
        subject: "[Vivarqo] " + feedbackLabels[input.type],
        html: message,
      });
    } catch {
      throw new AppError(502, "FEEDBACK_DELIVERY_FAILED", "Feedback could not be delivered");
    }

    res.status(202).json({ message: "Feedback accepted" });
  });

  return router;
}
