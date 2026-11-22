import { z } from "zod";
import { logger } from "../../utils/logger";
import type { Ticket } from "./ticket.types";

const triageSchema = z.strictObject({
  priority: z.enum(["low", "medium", "high", "urgent"]),
  category: z.enum(["technical", "billing", "account", "general"]),
  reason: z.string(),
});
const sentimentSchema = z.strictObject({
  sentiment: z.enum(["positive", "neutral", "negative"]),
  score: z.number().int().min(0).max(100),
  reason: z.string(),
});
export type TriageResult = z.infer<typeof triageSchema>;
export type SentimentResult = z.infer<typeof sentimentSchema>;

function ticketContext(ticket: Ticket) {
  return {
    tenant_id: ticket.tenantId,
    ticket_id: ticket.ticketId,
    customer_email: ticket.customerEmail,
    subject: ticket.subject,
    description: ticket.description,
  };
}

async function postToAi(endpoint: string, body: Record<string, string>) {
  const serviceUrl = process.env.AI_SERVICE_URL?.replace(/\/+$/, "");
  const token = process.env.AI_SERVICE_TOKEN;
  if (!serviceUrl || !token) return;

  return fetch(`${serviceUrl}/ai/${endpoint}`, {
    method: "POST",
    signal: AbortSignal.timeout(5000),
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

async function readAnalysis<T>(endpoint: string, context: ReturnType<typeof ticketContext>, schema: z.ZodType<T>) {
  try {
    const response = await postToAi(endpoint, context);
    if (!response) return;
    if (!response.ok) throw new Error();
    return schema.parse(await response.json());
  } catch {
    logger.warn("Ticket AI analysis unavailable", { endpoint, tenantId: context.tenant_id, ticketId: context.ticket_id });
  }
}

export async function analyzeCreatedTicket(ticket: Ticket) {
  const context = ticketContext(ticket);
  const [triage, sentiment] = await Promise.all([
    readAnalysis("triage", context, triageSchema),
    readAnalysis("sentiment", context, sentimentSchema),
  ]);
  return {
    ...(triage && { priority: triage.priority, category: triage.category, triageReason: triage.reason }),
    ...(sentiment && { sentiment: sentiment.sentiment, sentimentScore: sentiment.score, sentimentReason: sentiment.reason }),
  };
}

export async function indexResolvedTicket(ticket: Ticket): Promise<void> {
  if (!ticket.resolution) return;
  const response = await postToAi("resolved-tickets", {
    ...ticketContext(ticket), resolution: ticket.resolution, resolved_at: ticket.updatedAt,
  });
  if (response && !response.ok) {
    throw new Error(`AI indexing failed with status ${response.status}`);
  }
}
