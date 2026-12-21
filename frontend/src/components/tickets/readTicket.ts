import type { CreateTicketInput } from '../../types/ticket';

export function readTicket(form: HTMLFormElement): CreateTicketInput {
  const fields = new FormData(form);
  const read = (name: string) => String(fields.get(name) ?? '').trim();
  const ticket = {
    customerName: read('customerName'), customerEmail: read('customerEmail'),
    subject: read('subject'), description: read('description'),
  };
  if (Object.values(ticket).some(value => !value)) throw new Error('Fill in each ticket field.');
  return ticket;
}
