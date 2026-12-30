import assert from 'node:assert/strict';
import { localGuestApi } from './local-guest.mjs';

const local = await localGuestApi();
const sessions = new Set();
try {
  const api = local.create();
  const origin = 'https://nexusdesk-ebon.vercel.app';
  const visitor = () => {
    let cookie = '';
    const send = async (method, path, body, expected = 200, extra = {}) => {
      const response = await api(new Request(origin + '/api' + path, {
        method, headers: { origin, 'x-nexusdesk': 'workspace', 'content-type': 'application/json', cookie, ...extra },
        body: body === undefined ? undefined : JSON.stringify(body),
      }));
      const result = await response.json();
      assert.match(response.headers.get('cache-control'), /no-store/);
      const issued = response.headers.get('set-cookie');
      if (issued) {
        assert.match(issued, /HttpOnly/i);
        assert.match(issued, /SameSite=Strict/i);
        assert.match(issued, /Secure/i);
        cookie = issued.includes('Max-Age=0') ? '' : issued.split(';')[0];
        assert.ok(issued.includes(cookie ? '; Max-Age=86400;' : '; Max-Age=0;'), 'expire after one day or clear');
      } else if (path === '/workspace' && method === 'POST' && response.ok) {
        assert.ok(cookie, 'a new workspace needs a cookie');
      }
      assert.equal(response.status, expected, method + ' ' + path + ' ' + JSON.stringify(result));
      return result;
    };
    sessions.add(send);
    return send;
  };
  const first = visitor();
  assert.deepEqual(await first('GET', '/ping'), { status: 'ok', database: 'supabase', aiEnabled: false });
  await first('POST', '/workspace', {}, 403, { origin: 'https://unrelated.example' });
  await first('POST', '/workspace', {}, 403, { 'x-nexusdesk': '' });
  await first('POST', '/workspace', {}, 403, { 'sec-fetch-site': 'cross-site' });
  await first('POST', '/workspace', {}, 415, { 'content-type': 'text/plain' });
  await first('POST', '/workspace', { tenant: 'not-trusted' }, 400);
  await first('POST', '/workspace', { data: 'x'.repeat(100001) }, 413);
  await first('POST', '/workspace', {}, 401, { cookie: '__Host-nexusdesk=' + 'e'.repeat(64) });
  await first('GET', '/tickets', undefined, 401);
  const user = await first('POST', '/workspace', {});
  assert.ok(user.id);
  assert.equal((await first('POST', '/workspace', {})).id, user.id);
  assert.deepEqual(await first('GET', '/tickets'), { items: [], nextToken: null });
  console.log('PASS isolated guest session and empty queue');

  const input = { customerName: 'Local test', customerEmail: 'local@example.test',
    subject: 'Connection check', description: 'Saved through the API' };
  const second = visitor();
  const other = await second('POST', '/workspace', {});
  await first('POST', '/ticket', { ...input, tenantId: other.id }, 400);
  await first('POST', '/ticket', { ...input, assignedTo: other.id }, 403);
  const ticket = await first('POST', '/ticket', { ...input, assignedTo: user.id }, 201);
  const path = '/ticket/' + ticket.ticketId;
  assert.equal(ticket.status, 'open');
  assert.equal(ticket.assignedTo, user.id);
  assert.ok(ticket.createdAt && ticket.updatedAt);
  assert.ok(!('tenant_id' in ticket || 'tenantId' in ticket || 'escalationRisk' in ticket));
  assert.deepEqual((await first('GET', '/tickets')).items, [ticket]);
  assert.deepEqual((await second('GET', '/tickets')).items, []);
  await second('GET', path, undefined, 404);
  await second('PUT', path, { description: 'Other workspace' }, 404);
  await second('DELETE', path, {}, 404);
  await first('PUT', path, { status: 'closed' }, 409);
  const updated = await first('PUT', path, { status: 'in_progress', slaDueAt: '2031-01-01T12:00:00Z' }, 200,
    { 'if-match': ticket.updatedAt });
  assert.equal(updated.status, 'in_progress');
  await first('PUT', path, { description: 'Old edit' }, 409, { 'if-match': ticket.updatedAt });
  assert.deepEqual(await first('GET', path), updated);
  assert.equal((await first('GET', '/tickets?status=open')).items.length, 0);
  const logs = await first('GET', '/logs');
  assert.deepEqual(logs.items.map(row => row.action), ['ticket.updated', 'ticket.created']);
  assert.deepEqual((await second('GET', '/logs')).items, []);
  console.log('PASS persisted ticket, scoped reads, transitions, stale writes and audit atomicity');
  const ticketId = ticket.ticketId;
  await second('POST', '/notes', { ticketId, content: 'Other' }, 404);
  await second('POST', '/call', { ticketId }, 404);
  const note = await first('POST', '/notes', { ticketId, content: 'Check status' }, 201);
  const notePath = '/notes/' + note.noteId;
  await second('PUT', notePath, { content: 'Other' }, 404);
  await second('DELETE', notePath, {}, 404);
  assert.equal((await first('PUT', notePath, { content: 'Checked' })).content, 'Checked');
  assert.equal((await first('GET', '/notes?ticketId=' + ticketId)).items[0].content, 'Checked');
  await first('DELETE', notePath, {});
  assert.deepEqual((await first('GET', '/notes?ticketId=' + ticketId)).items, []);
  const call = await first('POST', '/call', { ticketId }, 201);
  const callPath = '/call/' + call.callId;
  assert.equal(call.simulated, true);
  assert.equal(call.agentId, user.id);
  await first('POST', '/call', { ticketId }, 409);
  await second('PUT', callPath, { status: 'ended' }, 404);
  assert.equal((await first('PUT', callPath, { status: 'ended' })).status, 'ended');
  await first('PUT', callPath, { status: 'ended' }, 409);
  assert.equal((await first('GET', '/calls')).items[0].status, 'ended');
  assert.deepEqual((await second('GET', '/calls')).items, []);
  const page = await first('GET', '/logs?limit=2');
  assert.deepEqual(page.items.map(entry => entry.action), ['call.ended', 'call.started']);
  const more = '/logs?limit=3&nextToken=' + page.nextToken;
  assert.deepEqual((await first('GET', more)).items.map(entry => entry.action),
    ['note.deleted', 'note.updated', 'note.created']);
  await second('GET', more, undefined, 400);
  await first('GET', more.replace('logs', 'calls'), undefined, 400);
  assert.equal((await first('GET', '/logs')).items.length, 7, 'failed operations have no audit entry');
  await first('PUT', path, { status: 'resolved' }, 400);
  await first('PUT', path, { status: 'resolved', resolution: 'Fixed' });
  await first('DELETE', path, {});
  assert.equal((await first('GET', '/tickets')).items.length, 0);
  console.log('PASS note editing, simulated calls, scoped pagination and audit history');
  await first('DELETE', '/workspace', {}, 400);
  await first('DELETE', '/workspace', { confirm: true });
  sessions.delete(first);
  await second('DELETE', '/workspace', { confirm: true });
  sessions.delete(second);
  console.log('PASS origin, session integrity, bounded payloads and explicit deletion');
} finally {
  for (const send of sessions) await send('DELETE', '/workspace', { confirm: true }).catch(() => {});
  await local.close();
}
