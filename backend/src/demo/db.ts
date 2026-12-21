import type postgres from 'postgres';
import { Buffer } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { listTicketsSchema, ticketIdSchema } from '../module/ticket/ticket.schema';

export type Transaction = postgres.TransactionSql;
export interface Actor {
  tenant_id: string;
  id: string;
}
export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export async function reserve(tx: Transaction, key: string, limit: number, period: 'minute' | 'hour' | 'day') {
  const [slot] = await tx`select nexus.reserve(${key}, date_trunc(${period}, now()), ${limit}) as ok`;
  if (!slot?.ok) throw new HttpError(429, 'Workspace request limit reached. Please try again later.');
}

export async function openGuest(tx: Transaction, token: string, provision: boolean) {
  if (provision) await reserve(tx, 'workspace:new', 300, 'hour');
  const [actor] = await tx<Actor[]>`select * from nexus.open_guest(${digest(token)}, ${provision})`;
  if (!actor) throw new HttpError(401, 'Your workspace session has ended. Reopen the workspace.');
  return actor;
}

const columns = {
  tickets: ['customer_name', 'customer_email', 'subject', 'description', 'status', 'resolution',
    'assigned_to', 'sla_due_at', 'created_at', 'updated_at', 'priority', 'category', 'triage_reason',
    'sentiment', 'sentiment_score', 'sentiment_reason', 'escalation_risk', 'escalation_reason'],
  notes: ['ticket_id', 'author_id', 'content', 'created_at', 'updated_at'],
  calls: ['ticket_id', 'agent_id', 'customer_name', 'customer_email', 'simulated', 'status',
    'started_at', 'ended_at', 'duration_seconds'],
  audit: ['actor_id', 'action', 'entity_type', 'entity_id', 'ticket_id', 'created_at'],
};
type Entity = keyof typeof columns;
const identifiers = { tickets: 'ticketId', notes: 'noteId', calls: 'callId', audit: 'logId' };

// Only the fields in the browser contract leave this service.
export function present(entity: Entity, row: postgres.Row | undefined) {
  if (!row) throw new HttpError(404, 'Record not found.');
  const item: Record<string, unknown> = { [identifiers[entity]]: row.id };
  for (const column of columns[entity]) {
    if (row[column] != null) item[column.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())] = row[column];
  }
  return item;
}

export async function audit(tx: Transaction, actor: Actor, action: string, entityId: string, ticketId: string) {
  const type = action.split('.')[0]!;
  await tx`insert into nexus.audit (tenant_id,id,actor_id,action,entity_type,entity_id,ticket_id,created_at)
    values (${actor.tenant_id},${randomUUID()},${actor.id},${action},${type},${entityId},${ticketId},clock_timestamp())`;
}

const activityQuery = listTicketsSchema.pick({ limit: true, nextToken: true })
  .extend({ ticketId: ticketIdSchema.optional() }).strict();
const cursorSchema = z.strictObject({ key: z.string(), time: z.iso.datetime(), id: ticketIdSchema });

export async function list(tx: Transaction, actor: Actor, entity: Entity, search: URLSearchParams) {
  const query = Object.fromEntries(search);
  const tickets = entity === 'tickets' ? listTicketsSchema.parse(query) : undefined;
  const activity = !tickets ? activityQuery.parse(query) : undefined;
  if (entity === 'notes' && !activity?.ticketId) throw new HttpError(400, 'Choose a ticket.');
  const { limit, nextToken } = tickets ?? activity!;
  const key = digest(JSON.stringify([actor.tenant_id, entity, tickets?.status, tickets?.assignedTo, activity?.ticketId]));
  const time = entity === 'calls' ? 'started_at' : 'created_at';
  let cursor = tx``;
  if (nextToken) {
    try {
      const data = cursorSchema.parse(JSON.parse(Buffer.from(nextToken, 'base64url').toString()));
      if (data.key !== key) throw new Error();
      cursor = tx`and (${tx(time)}, id) < (${data.time}::timestamptz, ${data.id})`;
    } catch { throw new HttpError(400, 'Invalid pagination token.'); }
  }
  const rows = await tx`select ${tx(['id', ...columns[entity]])} from ${tx('nexus.' + entity)}
    where tenant_id = ${actor.tenant_id}
    ${tickets?.status ? tx`and status = ${tickets.status}` : tx``}
    ${tickets?.assignedTo ? tx`and assigned_to = ${ticketIdSchema.parse(tickets.assignedTo)}` : tx``}
    ${activity?.ticketId ? tx`and ticket_id = ${activity.ticketId}` : tx``}
    ${cursor} order by ${tx(time)} desc, id desc limit ${limit + 1}`;
  const last = rows[limit - 1];
  return {
    items: rows.slice(0, limit).map(row => present(entity, row)),
    nextToken: last && rows.length > limit
      ? Buffer.from(JSON.stringify({ key, time: last[time], id: last.id })).toString('base64url') : null,
  };
}
