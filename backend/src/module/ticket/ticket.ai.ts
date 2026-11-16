import type { Ticket } from "./ticket.types";

export async function indexResolvedTicket(ticket: Ticket): Promise<void> {
  const serviceUrl = process.env.AI_SERVICE_URL?.replace(/\/+$/, "");
  const token = process.env.AI_SERVICE_TOKEN;
  if (!ticket.resolution || !serviceUrl || !token) return;

  const response = await fetch(`${serviceUrl}/ai/resolved-tickets`, {
    method: "POST",
    signal: AbortSignal.timeout(5000),
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({
      tenant_id: ticket.tenantId,
      ticket_id: ticket.ticketId,
      customer_email: ticket.customerEmail,
      subject: ticket.subject,
      description: ticket.description,
      resolution: ticket.resolution,
      resolved_at: ticket.updatedAt,
    }),
  });

  if (!response.ok) {
    throw new Error(`AI indexing failed with status ${response.status}`);
  }
}
