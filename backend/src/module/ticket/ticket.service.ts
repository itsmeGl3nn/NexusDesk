import { randomUUID } from "node:crypto";
import { hasRole, type Role } from "../../core/auth/roles";
import { logger } from "../../utils/logger";
import { auditPut } from "../log/log.service";
import * as repo from "./ticket.repository";
import { TicketStatus, assertTransition } from "./ticket.status";
import { ValidationError } from "./ticket.schema";
import type { Ticket, CreateTicketInput, ListTicketsInput, TicketPage, UpdateTicketInput } from "./ticket.types";
import { analyzeCreatedTicket, analyzeUpdatedTicket, indexResolvedTicket } from "./ticket.ai";

export { TicketConflictError } from "./ticket.repository";

export class TicketNotFoundError extends Error {
  constructor() {
    super("Ticket not found");
    this.name = "TicketNotFoundError";
  }
}

export class TicketPermissionError extends Error {}

export class AssignmentPermissionError extends TicketPermissionError {
  constructor() {
    super("Agents can only assign tickets to themselves or unassign their own tickets");
    this.name = "AssignmentPermissionError";
  }
}

async function validateAssignment(tenantId: string, assignedTo: string | null | undefined, actorId: string, role: Role, previousAssignedTo?: string): Promise<void> {
  if (assignedTo === undefined) return;
  if (role === "agent" && (assignedTo !== null ? assignedTo !== actorId : Boolean(previousAssignedTo && previousAssignedTo !== actorId))) {
    throw new AssignmentPermissionError();
  }
  if (assignedTo !== null && !await repo.hasActiveAssignee(tenantId, assignedTo)) {
    throw new ValidationError("assignedTo must identify an active user in this tenant");
  }
}

export async function createTicket(tenantId: string, input: CreateTicketInput, actorId: string, role: Role): Promise<Ticket> {
  await validateAssignment(tenantId, input.assignedTo, actorId, role);
  const now = new Date().toISOString();
  const ticketId = randomUUID();
  const ticket: Ticket = {
    PK: `TENANT#${tenantId}`,
    SK: `TICKET#${ticketId}`,
    ticketId,
    tenantId,
    ...input,
    status: TicketStatus.OPEN,
    createdAt: now,
    updatedAt: now,
  };
  await repo.putTicket(ticket, auditPut({
    tenantId, actorId, action: "ticket.created", entityType: "ticket", entityId: ticketId,
    details: { status: ticket.status, assignedTo: ticket.assignedTo ?? null },
  }));
  return await saveAnalysis(ticket, () => analyzeCreatedTicket(ticket)) ?? ticket;
}

async function saveAnalysis(ticket: Ticket, analyze: () => Promise<Partial<Ticket>>): Promise<Ticket | undefined> {
  const { tenantId, ticketId } = ticket;
  try {
    const analysis = await analyze();
    if (Object.keys(analysis).length === 0) return ticket;
    const enriched = { ...ticket, ...analysis, updatedAt: nextUpdatedAt(ticket.updatedAt) };
    await repo.putTicket(enriched, auditPut({
      tenantId, actorId: "system:ai", action: "ticket.analyzed", entityType: "ticket", entityId: ticketId,
      details: { fields: Object.keys(analysis) },
    }), ticket.updatedAt);
    return enriched;
  } catch (error) {
    if (error instanceof repo.TicketConflictError) {
      try {
        return await repo.getTicket(tenantId, ticketId);
      } catch {
        logger.warn("Could not reload ticket after concurrent edit", { tenantId, ticketId });
        return ticket;
      }
    }
    logger.warn("Failed to save ticket AI analysis", { tenantId, ticketId });
    return ticket;
  }
}

function nextUpdatedAt(previous: string): string {
  return new Date(Math.max(Date.now(), Date.parse(previous) + 1)).toISOString();
}

export async function getTicket(tenantId: string, ticketId: string): Promise<Ticket | undefined> {
  return repo.getTicket(tenantId, ticketId);
}

export async function listTickets(tenantId: string, input: ListTicketsInput): Promise<TicketPage> {
  return repo.listTickets(tenantId, input);
}

export async function updateTicket(tenantId: string, ticketId: string, input: UpdateTicketInput, actorId: string, role: Role): Promise<Ticket> {
  const current = await repo.getTicket(tenantId, ticketId);
  if (!current) throw new TicketNotFoundError();
  await validateAssignment(tenantId, input.assignedTo, actorId, role, current.assignedTo);
  if (input.status !== undefined) assertTransition(current.status, input.status);
  if (input.slaDueAt !== undefined && !hasRole(role, "supervisor")) {
    throw new TicketPermissionError("Only supervisors and admins can change the SLA deadline");
  }
  const { assignedTo, slaDueAt, ...fields } = input;
  const ticket: Ticket = {
    ...current,
    ...fields,
    updatedAt: nextUpdatedAt(current.updatedAt),
  };
  if (slaDueAt === null) delete ticket.slaDueAt;
  else if (slaDueAt !== undefined) ticket.slaDueAt = slaDueAt;
  if (assignedTo === null) delete ticket.assignedTo;
  else if (assignedTo !== undefined) ticket.assignedTo = assignedTo;

  const customerChanged = current.customerEmail.trim().toLowerCase() !== ticket.customerEmail.trim().toLowerCase();
  const refreshSentiment = customerChanged || current.subject !== ticket.subject || current.description !== ticket.description;
  if (refreshSentiment) {
    delete ticket.sentiment;
    delete ticket.sentimentScore;
    delete ticket.sentimentReason;
    delete ticket.previousSentimentScore;
  }
  delete ticket.escalationRisk;
  delete ticket.escalationReason;

  await repo.putTicket(ticket, auditPut({
    tenantId, actorId, action: "ticket.updated", entityType: "ticket", entityId: ticketId,
    details: { fields: Object.keys(input), previousStatus: current.status, status: ticket.status },
  }), current.updatedAt);

  if (input.status === TicketStatus.RESOLVED && current.status !== TicketStatus.RESOLVED) {
    try {
      await indexResolvedTicket(ticket);
    } catch (error) {
      logger.error("Failed to index resolved ticket", { tenantId, ticketId, error });
    }
  }
  if (ticket.status === TicketStatus.RESOLVED || ticket.status === TicketStatus.CLOSED) return ticket;
  const lastScore = customerChanged ? undefined : current.sentimentScore;
  const saved = await saveAnalysis(ticket, () => analyzeUpdatedTicket(ticket, refreshSentiment, lastScore));
  if (!saved) throw new TicketNotFoundError();
  return saved;
}

export async function deleteTicket(tenantId: string, ticketId: string, actorId: string): Promise<void> {
  const ticket = await repo.getTicket(tenantId, ticketId);
  if (!ticket) throw new TicketNotFoundError();
  await repo.deleteTicket(ticket, auditPut({
    tenantId, actorId, action: "ticket.deleted", entityType: "ticket", entityId: ticketId,
  }));
}
