import type postgres from 'postgres';
import { z } from 'zod';
import { ticketIdSchema } from '../module/ticket/ticket.schema';
import { HttpError, openGuest, reserve, type Transaction } from './db';
import { assessment, buildPrompt, draft, type Generate } from './showcaseProvider';

export type ShowcaseOptions = { generate?: Generate };
const request = z.strictObject({
  ticketId: ticketIdSchema, updatedAt: z.iso.datetime(), analyze: z.literal(true).optional(),
});

type PriorFix = { ticketId: string; subject: string; resolution: string };

// Guest tickets never enter the shared search index. Rank exact subjects first,
// then overlapping terms. Only the model's numbered choice can become a citation.
async function findFixes(tx: Transaction, tenant: string, ticketId: string) {
  return tx<PriorFix[]>`
    with current_case as (
      select subject, customer_email,
        tsvector_to_array(to_tsvector('english', subject || ' ' || description)) as words
      from nexus.tickets where tenant_id = ${tenant} and id = ${ticketId}
    ), candidates as (
      select t.id, t.subject, t.resolution, t.updated_at,
        lower(t.subject) = lower(c.subject) as exact_subject,
        (select count(*) from unnest(tsvector_to_array(to_tsvector('english', t.subject || ' ' || t.description))) as w
          where w = any(c.words)) as matches
      from nexus.tickets t cross join current_case c
      where t.tenant_id = ${tenant} and t.id <> ${ticketId}
        and lower(t.customer_email) = lower(c.customer_email)
        and t.status in ('resolved', 'closed') and length(trim(t.resolution)) > 0
    )
    select id as "ticketId", subject, left(resolution, 500) as resolution from candidates
    where exact_subject or matches > 0
    order by exact_subject desc, matches desc, updated_at desc, id limit 3`;
}

export async function runShowcase(pool: postgres.Sql, token: string, body: unknown, { generate }: ShowcaseOptions) {
  const { ticketId, updatedAt, analyze } = request.parse(body);
  const ready = await pool.begin(async tx => {
    await tx`set local role nexus_guest`;
    await tx`set local statement_timeout = '5s'`;
    await tx`set local time zone 'UTC'`;
    const actor = await openGuest(tx, token, false);
    const [ticket] = await tx`select subject, description, status, resolution, updated_at,
      case when status in ('resolved','closed') then 'inactive'
        when sla_due_at is null then 'not set'
        when sla_due_at <= now() then 'overdue'
        when sla_due_at <= now() + interval '4 hours' then 'within four hours'
        else 'more than four hours away' end as deadline
      from nexus.tickets where tenant_id = ${actor.tenant_id} and id = ${ticketId}`;
    if (!ticket) throw new HttpError(404, 'Ticket not found in this workspace.');
    if (ticket.updated_at.toISOString() !== updatedAt) {
      throw new HttpError(409, 'Ticket changed. Refresh and review it before drafting.');
    }
    if (!generate) throw new HttpError(503, 'AI drafts are disabled for this workspace.');
    const history = analyze ? await findFixes(tx, actor.tenant_id, ticketId) : [];
    const input = buildPrompt(ticket.subject, ticket.description, ticket.status, ticket.resolution,
      analyze ? { history, serviceDeadline: ticket.deadline } : undefined);
    if (new TextEncoder().encode(input).length > 16000) {
      throw new HttpError(413, 'This ticket is too long for an AI draft. Shorten the ticket text first.');
    }

    // Commit all limits before provider I/O. No ticket text or draft enters a shared cache.
    await reserve(tx, 'showcase:minute', 4, 'minute');
    await reserve(tx, 'showcase:day', 10, 'day');
    await reserve(tx, 'workspace:draft:' + actor.id, 2, 'minute');
    return { generate, input, history };
  });

  try {
    const result = await ready.generate(ready.input, AbortSignal.timeout(15000));
    if (!analyze) return { ticketId, updatedAt, ...draft.parse(result) };
    const { reply, source, ...insights } = assessment.parse(result);
    const match = ready.history[source - 1];
    if (source && !match) throw new Error('Unknown resolution');
    return { ticketId, updatedAt, reply, analysis: { ...insights, match: match ?? null } };
  } catch {
    throw new HttpError(502, 'OpenAI could not complete this request. Please try again later.');
  }
}
