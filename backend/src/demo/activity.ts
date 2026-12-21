import { randomUUID } from 'node:crypto';
import { noteCreateSchema, noteUpdateSchema, startCallSchema, updateCallSchema } from '../module/activity.schema';
import { ticketIdSchema } from '../module/ticket/ticket.schema';
import { audit, HttpError, present, type Actor, type Transaction } from './db';

export async function createNote(tx: Transaction, actor: Actor, body: unknown) {
  const { ticketId, content } = noteCreateSchema.parse(body);
  ticketIdSchema.parse(ticketId);
  const id = randomUUID();
  const [row] = await tx`insert into nexus.notes (tenant_id,id,ticket_id,author_id,content)
    values (${actor.tenant_id},${id},${ticketId},${actor.id},${content}) returning *`;
  await audit(tx, actor, 'note.created', id, ticketId);
  return present('notes', row);
}

export async function changeNote(tx: Transaction, actor: Actor, id: string, body: unknown, remove: boolean) {
  const [row] = remove
    ? await tx`delete from nexus.notes where tenant_id = ${actor.tenant_id} and id = ${id}
        and author_id = ${actor.id} returning *`
    : await tx`update nexus.notes set content = ${noteUpdateSchema.parse(body).content},
        version = version + 1, updated_at = clock_timestamp()
        where tenant_id = ${actor.tenant_id} and id = ${id} and author_id = ${actor.id} returning *`;
  if (!row) throw new HttpError(404, 'Note not found.');
  await audit(tx, actor, remove ? 'note.deleted' : 'note.updated', id, row.ticket_id);
  return remove ? { message: 'Note deleted.' } : present('notes', row);
}

export async function startCall(tx: Transaction, actor: Actor, body: unknown) {
  const ticketId = ticketIdSchema.parse(startCallSchema.parse(body).ticketId);
  const id = randomUUID();
  const [row] = await tx`insert into nexus.calls (tenant_id,id,ticket_id,agent_id,customer_name,customer_email)
    select tenant_id,${id},id,${actor.id},customer_name,customer_email from nexus.tickets
      where tenant_id = ${actor.tenant_id} and id = ${ticketId} returning *`;
  if (!row) throw new HttpError(404, 'Ticket not found.');
  await audit(tx, actor, 'call.started', id, ticketId);
  return present('calls', row);
}

export async function endCall(tx: Transaction, actor: Actor, id: string, body: unknown) {
  updateCallSchema.parse(body);
  const [row] = await tx`update nexus.calls set status = 'ended', ended_at = now(),
    duration_seconds = greatest(0,floor(extract(epoch from now() - started_at)))::int
    where tenant_id = ${actor.tenant_id} and id = ${id} and agent_id = ${actor.id}
      and status = 'active' returning *`;
  if (!row) {
    const [found] = await tx`select 1 from nexus.calls where tenant_id = ${actor.tenant_id} and id = ${id}`;
    if (found) throw new HttpError(409, 'Call has already ended.');
    throw new HttpError(404, 'Call not found.');
  }
  await audit(tx, actor, 'call.ended', id, row.ticket_id);
  return present('calls', row);
}
