import type { User } from '../types/user';
import type { Call } from '../types/call';
import type { Log, Note } from '../types/log';
import type { Page, Ticket, TicketFilters, CreateTicketInput, UpdateTicketInput } from '../types/ticket';
import { createTicketStore } from '../store/createTicketStore';

type Guest = Pick<User, 'id' | 'name' | 'role'>;

export type CaseId = 'payment' | 'signin' | 'unknown';
export type ShowcaseResult = {
  caseId: CaseId;
  mode: 'live' | 'cached' | 'example' | 'insufficient';
  reply: string | null;
  sourceIds: string[];
  sources: { id: string; subject: string; body: string; reason: string }[];
};

export function showcase(caseId: CaseId) {
  return request<ShowcaseResult>('POST', '/showcase', { caseId });
}

// Only the HttpOnly cookie survives navigation. No browser database, AWS
// tokens, Supabase credentials or pre-populated records are used here.
async function request<T>(method: string, path: string, body?: unknown, version?: string): Promise<T> {
  const response = await fetch('/api' + path, {
    method, credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.timeout(20000),
    headers: {
      'x-nexusdesk': 'workspace',
      ...(body !== undefined && { 'content-type': 'application/json' }),
      ...(version && { 'if-match': version }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => { throw new Error('Cannot reach the workspace. Check your connection and try again.'); });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Error(typeof data?.message === 'string' ? data.message : 'The workspace API is unavailable. Please try again.');
  }
  return data as T;
}

function page<T>(path: string, nextToken?: string, filters: Record<string, string | undefined> = {}) {
  const query = new URLSearchParams({ limit: '25' });
  for (const [name, value] of Object.entries(filters)) if (value) query.set(name, value);
  if (nextToken) query.set('nextToken', nextToken);
  return request<Page<T>>('GET', path + '?' + query);
}

const ticketService = {
  listTickets: (filters: TicketFilters = {}, nextToken?: string) => page<Ticket>('/tickets', nextToken, { ...filters }),
  getTicket: (id: string) => request<Ticket>('GET', '/ticket/' + encodeURIComponent(id)),
  createTicket: (input: CreateTicketInput) => request<Ticket>('POST', '/ticket', input),
  updateTicket: (id: string, input: UpdateTicketInput, version?: string) =>
    request<Ticket>('PUT', '/ticket/' + encodeURIComponent(id), input, version),
  deleteTicket: (id: string) => request<{ message: string }>('DELETE', '/ticket/' + encodeURIComponent(id), {}),
};
const logs: typeof import('../services/logService') = {
  listLogs: nextToken => page<Log>('/logs', nextToken),
  listNotes: (ticketId, nextToken) => page<Note>('/notes', nextToken, { ticketId }),
  createNote: (ticketId, content) => request('POST', '/notes', { ticketId, content }),
  updateNote: (id, content) => request('PUT', '/notes/' + encodeURIComponent(id), { content }),
  deleteNote: id => request('DELETE', '/notes/' + encodeURIComponent(id), {}),
};
const calls: typeof import('../services/callService') = {
  listCalls: (ticketId, nextToken) => page<Call>('/calls', nextToken, { ticketId }),
  startCall: ticketId => request('POST', '/call', { ticketId }),
  endCall: id => request('PUT', '/call/' + encodeURIComponent(id), { status: 'ended' }),
};

async function connect() {
  const user = await request<Guest>('POST', '/workspace', {});
  if (!user.id || user.role !== 'supervisor') throw new Error('Cannot open this workspace.');
  return {
    trial: true,
    user,
    tickets: createTicketStore(ticketService),
    calls, logs,
    clear: () => request('DELETE', '/workspace', { confirm: true }),
  };
}

// Coalesce simultaneous mounts before the browser receives its first cookie.
let opening: ReturnType<typeof connect> | undefined;
export function openWorkspace() {
  opening ??= connect().finally(() => { opening = undefined; });
  return opening;
}
