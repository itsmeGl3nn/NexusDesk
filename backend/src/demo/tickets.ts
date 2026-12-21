import { randomUUID } from 'node:crypto';
import { createTicketSchema, updateTicketSchema } from '../module/ticket/ticket.schema';
import { canTransition } from '../module/ticket/ticket.status';
import { audit, HttpError, present, type Actor, type Transaction } from './db';

function validateOwner(actor: Actor, assignee: string | null | undefined) {
  if (assignee && assignee !== actor.id) throw new HttpError(403, 'Choose a member of this workspace.');
}

export async function createTicket(tx: Transaction, actor: Actor, body: unknown) {
  const input = createTicketSchema.parse(body);
  validateOwner(actor, input.assignedTo);
  const id = randomUUID();
  const [row] = await tx`insert into nexus.tickets
    (tenant_id, id, customer_name, customer_email, subject, description, assigned_to)
    values (${actor.tenant_id}, ${id}, ${input.customerName}, ${input.customerEmail}, ${input.subject},
      ${input.description}, ${input.assignedTo ?? null}) returning *`;
  await audit(tx, actor, 'ticket.created', id, id);
  return present('tickets', row);
}

export async function ticketById(tx: Transaction, actor: Actor, id: string, method: string, body: unknown, version: string | null) {
  const [current] = await tx`select * from nexus.tickets where tenant_id = ${actor.tenant_id} and id = ${id}
    ${method === 'GET' ? tx`` : tx`for update`}`;
  if (!current) throw new HttpError(404, 'Ticket not found.');
  if (method === 'GET') return present('tickets', current);
  if (version && version !== current.updated_at.toISOString()) throw new HttpError(409, 'Ticket changed. Reload before saving.');
  if (method === 'DELETE') {
    await tx`delete from nexus.tickets where tenant_id = ${actor.tenant_id} and id = ${id}`;
    await audit(tx, actor, 'ticket.deleted', id, id);
    return { message: 'Ticket deleted.' };
  }
  const patch = updateTicketSchema.parse(body);
  validateOwner(actor, patch.assignedTo);
  if (patch.status && patch.status !== current.status && !canTransition(current.status, patch.status)) {
    throw new HttpError(409, 'Invalid ticket status transition.');
  }
  const [row] = await tx`update nexus.tickets set
    customer_name = ${patch.customerName ?? current.customer_name},
    customer_email = ${patch.customerEmail ?? current.customer_email},
    subject = ${patch.subject ?? current.subject},
    description = ${patch.description ?? current.description},
    status = ${patch.status ?? current.status},
    resolution = ${patch.resolution ?? current.resolution},
    assigned_to = ${patch.assignedTo === undefined ? current.assigned_to : patch.assignedTo},
    sla_due_at = ${patch.slaDueAt === undefined ? current.sla_due_at : patch.slaDueAt},
    updated_at = greatest(clock_timestamp(), updated_at + interval '1 millisecond')
    where tenant_id = ${actor.tenant_id} and id = ${id} returning *`;
  await audit(tx, actor, 'ticket.updated', id, id);
  return present('tickets', row);
}
