import { randomBytes } from 'node:crypto';
import { Buffer } from 'node:buffer';
import type postgres from 'postgres';
import { z } from 'zod';
import { ticketIdSchema } from '../module/ticket/ticket.schema';
import { HttpError, list, openGuest, reserve } from './db';
import { createTicket, ticketById } from './tickets';
import { changeNote, createNote, endCall, startCall } from './activity';
import { runShowcase, type ShowcaseOptions } from './showcase';

const cookieName = '__Host-nexusdesk';
const cookieFlags = '; Path=/; Secure; HttpOnly; SameSite=Strict';
const maxBody = 100_000;

function json(body: unknown, status = 200, cookie?: string) {
  return Response.json(body, { status, headers: {
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
    ...(cookie && { 'set-cookie': cookieName + '=' + cookie + cookieFlags }),
  } });
}

function readToken(request: Request) {
  const matches = (request.headers.get('cookie') ?? '').split(';')
    .map(part => part.trim()).filter(part => part.startsWith(cookieName + '='));
  if (!matches.length) return;
  const token = matches[0]!.slice(cookieName.length + 1);
  if (matches.length !== 1 || !/^[a-f0-9]{64}$/.test(token)) throw new HttpError(401, 'Invalid workspace cookie.');
  return token;
}

async function readBody(request: Request) {
  if (request.method === 'GET') return;
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    throw new HttpError(415, 'Expected a JSON request.');
  }
  const stream = request.body?.getReader();
  if (!stream) throw new HttpError(400, 'Request body is required.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await stream.read();
    if (done) break;
    size += value.length;
    if (size > maxBody) {
      await stream.cancel();
      throw new HttpError(413, 'Request is too large.');
    }
    chunks.push(value);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown; }
  catch { throw new HttpError(400, 'Invalid JSON request.'); }
}

// The same Fetch handler serves local integration tests and Supabase Edge.
// No public request can choose a tenant, role, database or model provider.
export function createApi(pool: postgres.Sql, publicOrigin = 'https://nexusdesk-ebon.vercel.app', showcase: ShowcaseOptions = {}) {
  return async (request: Request): Promise<Response> => {
    try {
      const url = new URL(request.url);
      const path = url.pathname.replace(/^\/(?:functions\/v1\/)?(?:nexusdesk|api)(?=\/)/, '');
      const method = request.method;
      const ping = method === 'GET' && path === '/ping';
      const origin = request.headers.get('origin');
      if (!ping && (request.headers.get('x-nexusdesk') !== 'workspace'
        || (origin && origin !== publicOrigin)
        || ['cross-site', 'same-site'].includes(request.headers.get('sec-fetch-site') ?? ''))) {
        throw new HttpError(403, 'Use the NexusDesk workspace to make this request.');
      }
      if (!['GET', 'POST', 'PUT', 'DELETE'].includes(method)) throw new HttpError(405, 'Method not allowed.');
      const start = method === 'POST' && path === '/workspace';
      const token = ping ? undefined : readToken(request);
      if (!ping && !start && !token) throw new HttpError(401, 'Open a workspace first. Allow cookies to save changes.');
      const body = await readBody(request);
      if (start) z.strictObject({}).parse(body);
      if (method === 'POST' && path === '/showcase' && token) {
        if (url.search) throw new HttpError(400, 'Select one sample case.');
        const { caseId } = z.strictObject({caseId: z.enum(['payment', 'signin', 'unknown'])}).parse(body);
        // Authenticate before reading shared results. Never hold a guest
        // transaction open across provider I/O or pass its contents to AI.
        await pool.begin(async tx => {
          await tx`set local role nexus_guest`;
          await tx`set local statement_timeout = '5s'`;
          await openGuest(tx, token, false);
        });
        return json(await runShowcase(pool, caseId, showcase));
      }
      return await pool.begin(async tx => {
        await tx`set local role nexus_guest`;
        await tx`set local statement_timeout = '5s'`;
        if (ping) {
          await tx`select 1 from nexus.tickets limit 0`;
          const [policy] = await tx`select nexus.guest_session_seconds() as seconds`;
          if (policy?.seconds !== 86400) throw new HttpError(503, 'Guest policy unavailable.');
          return json({ status: 'ok', database: 'supabase', aiEnabled: false });
        }
        const key = token ?? randomBytes(32).toString('hex');
        const actor = await openGuest(tx, key, !token);
        if (start) {
          return json({ id: actor.id, name: 'Guest', role: 'supervisor' }, 200,
            token ? undefined : key + '; Max-Age=86400');
        }
        if (method === 'DELETE' && path === '/workspace') {
          z.strictObject({ confirm: z.literal(true) }).parse(body);
          await tx`select nexus.erase_guest()`;
          return json({ message: 'Workspace cleared.' }, 200, '; Max-Age=0');
        }
        if (method !== 'GET') {
          await reserve(tx, 'workspace:day', 3000, 'day');
          await reserve(tx, 'workspace:write:' + actor.id, 40, 'minute');
        }
        if (method === 'GET') {
          if (path === '/tickets') return json(await list(tx, actor, 'tickets', url.searchParams));
          if (path === '/logs') return json(await list(tx, actor, 'audit', url.searchParams));
          if (path === '/notes') return json(await list(tx, actor, 'notes', url.searchParams));
          if (path === '/calls') return json(await list(tx, actor, 'calls', url.searchParams));
        }
        if (method === 'POST' && path === '/ticket') return json(await createTicket(tx, actor, body), 201);
        if (method === 'POST' && path === '/notes') return json(await createNote(tx, actor, body), 201);
        if (method === 'POST' && path === '/call') return json(await startCall(tx, actor, body), 201);
        const note = /^\/notes\/([^/]+)$/.exec(path);
        if (note && (method === 'PUT' || method === 'DELETE')) {
          return json(await changeNote(tx, actor, ticketIdSchema.parse(note[1]), body, method === 'DELETE'));
        }
        const call = /^\/call\/([^/]+)$/.exec(path);
        if (call && method === 'PUT') return json(await endCall(tx, actor, ticketIdSchema.parse(call[1]), body));
        const ticket = /^\/ticket\/([^/]+)$/.exec(path);
        if (ticket && ['GET', 'PUT', 'DELETE'].includes(method)) {
          return json(await ticketById(tx, actor, ticketIdSchema.parse(ticket[1]), method, body, request.headers.get('if-match')));
        }
        throw new HttpError(404, 'Route not found.');
      });
    } catch (error) {
      if (error instanceof HttpError) return json({ message: error.message }, error.status,
        error.status === 401 && request.method === 'POST' ? '; Max-Age=0' : undefined);
      if (error instanceof z.ZodError) return json({ message: 'Check the submitted fields and try again.' }, 400);
      const code = (error as { code?: string })?.code;
      if (code === '23505') return json({ message: 'That record already exists.' }, 409);
      if (code === '23503') return json({ message: 'Linked record not found.' }, 404);
      // Avoid leaking connection strings, parameter values or customer text.
      console.error('Workspace request failed', code && /^[A-Z0-9_]{3,30}$/.test(code) ? code : 'unavailable');
      return json({ message: 'Cannot reach the workspace database. Please try again.' }, 503);
    }
  };
}
