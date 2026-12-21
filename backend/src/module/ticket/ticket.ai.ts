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
const escalationSchema = z.strictObject({
  risk: z.number().int().min(0).max(100),
  reason: z.string().trim().min(1).max(2000),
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

async function postToAi(endpoint: string, body: Record<string, unknown>) {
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

async function readAnalysis<T>(endpoint: string, context: ReturnType<typeof ticketContext>, schema: z.ZodType<T>, body: Record<string, unknown> = context) {
  try {
    const response = await postToAi(endpoint, body);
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

export async function analyzeUpdatedTicket(ticket: Ticket, refreshSentiment: boolean, lastScore?: number) {
  const context = ticketContext(ticket);
  const sentiment = refreshSentiment ? await readAnalysis("sentiment", context, sentimentSchema) : undefined;
  const trend = sentiment && lastScore !== undefined ? { previousSentimentScore: lastScore } : {};
  const analysis = sentiment ? {
    sentiment: sentiment.sentiment, sentimentScore: sentiment.score, sentimentReason: sentiment.reason, ...trend,
  } : {};
  const escalation = await readAnalysis("escalation-risk", context, escalationSchema, {
    ticket: context,
    status: ticket.status,
    priority: ticket.priority,
    sentiment_score: sentiment?.score ?? ticket.sentimentScore,
    previous_sentiment_score: trend.previousSentimentScore ?? ticket.previousSentimentScore,
    sla_due_at: ticket.slaDueAt,
  });
  return { ...analysis, ...(escalation && { escalationRisk: escalation.risk, escalationReason: escalation.reason }) };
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
