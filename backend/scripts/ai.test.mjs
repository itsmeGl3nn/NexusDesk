import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const directory = await mkdtemp(join(tmpdir(), 'nexusdesk-ai-'));
const previousFetch = globalThis.fetch;
const original = Object.fromEntries(['AI_SERVICE_URL', 'AI_SERVICE_TOKEN'].map(key => [key, process.env[key]]));
try {
  const outfile = join(directory, 'ai.cjs');
  await build({ entryPoints: [resolve('src/module/ticket/ticket.ai.ts')], outfile, bundle: true, platform: 'node', format: 'cjs' });
  const { indexResolvedTicket } = createRequire(import.meta.url)(outfile);
  const ticket = { tenantId:'tenant-1', ticketId:'ticket-1', customerEmail:'a@b.com', subject:'Help', description:'Issue', resolution:'Fixed', updatedAt:'2026-11-16T00:00:00Z' };
  let calls = [];
  globalThis.fetch = async (...args) => { calls.push(args); return new Response(null, { status:204 }); };
  delete process.env.AI_SERVICE_URL;
  delete process.env.AI_SERVICE_TOKEN;
  await indexResolvedTicket(ticket);
  assert.equal(calls.length, 0, 'Unconfigured AI must not make an HTTP call');
  process.env.AI_SERVICE_URL = 'http://ai-service:8000/';
  process.env.AI_SERVICE_TOKEN = 'internal-test';
  await indexResolvedTicket(ticket);
  assert.equal(calls[0][0], 'http://ai-service:8000/ai/resolved-tickets');
  assert.equal(calls[0][1].headers.authorization, 'Bearer internal-test');
  assert.equal(JSON.parse(calls[0][1].body).tenant_id, 'tenant-1');
  assert.ok(calls[0][1].signal instanceof AbortSignal);
  await indexResolvedTicket({ ...ticket, resolution: undefined });
  assert.equal(calls.length, 1);
  globalThis.fetch = async () => new Response('private provider error', { status:503 });
  await assert.rejects(indexResolvedTicket(ticket), /AI indexing failed with status 503/);
  console.log('PASS: AI client disabled configuration, service authentication, trusted tenant payload, timeout signal, error contract');
} finally {
  globalThis.fetch = previousFetch;
  for (const [key, value] of Object.entries(original)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  await rm(directory, { recursive:true, force:true });
}
