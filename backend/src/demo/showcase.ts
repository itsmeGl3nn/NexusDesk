import type postgres from 'postgres';
import { z } from 'zod';
import { ticketIdSchema } from '../module/ticket/ticket.schema';
import { HttpError, openGuest, reserve } from './db';
import { buildPrompt, type Generate } from './showcaseProvider';

export type ShowcaseOptions = { generate?: Generate };
const request = z.strictObject({ ticketId: ticketIdSchema, updatedAt: z.iso.datetime() });
const draft = z.strictObject({ reply: z.string().trim().min(1).max(2000) });

export async function runShowcase(pool: postgres.Sql, token: string, body: unknown, { generate }: ShowcaseOptions) {
  const { ticketId, updatedAt } = request.parse(body);
  const ready = await pool.begin(async tx => {
    await tx`set local role nexus_guest`;
    await tx`set local statement_timeout = '5s'`;
    await tx`set local time zone 'UTC'`;
    const actor = await openGuest(tx, token, false);
    const [ticket] = await tx`select subject, description, status, resolution, updated_at
      from nexus.tickets where tenant_id = ${actor.tenant_id} and id = ${ticketId}`;
    if (!ticket) throw new HttpError(404, 'Ticket not found in this workspace.');
    if (ticket.updated_at.toISOString() !== updatedAt) {
      throw new HttpError(409, 'Ticket changed. Refresh and review it before drafting.');
    }
    if (!generate) throw new HttpError(503, 'AI drafts are disabled for this workspace.');
    const input = buildPrompt(ticket.subject, ticket.description, ticket.status, ticket.resolution);
    if (new TextEncoder().encode(input).length > 16000) {
      throw new HttpError(413, 'This ticket is too long for an AI draft. Shorten the ticket text first.');
    }

    // Commit all limits before provider I/O. No ticket text or draft enters a shared cache.
    await reserve(tx, 'showcase:minute', 4, 'minute');
    await reserve(tx, 'showcase:day', 10, 'day');
    await reserve(tx, 'workspace:draft:' + actor.id, 2, 'minute');
    return { generate, input };
  });

  try {
    const { reply } = draft.parse(await ready.generate(ready.input, AbortSignal.timeout(15000)));
    return { ticketId, updatedAt, reply };
  } catch {
    throw new HttpError(502, 'OpenAI could not generate a draft. Please try again later.');
  }
}
