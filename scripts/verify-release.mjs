import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { json } from 'node:stream/consumers';

// Extend this list only after reviewing a migration for compatibility with
// the running Edge Function and the previous public frontend.
const versions = ['20261221080529', '20261221080658', '20261229234402', '20261230120000'];

export function checkHistory(rows, applied) {
  assert.deepEqual(rows.map(row => row.local), versions, 'Unexpected local migration or remote drift');
  const remote = rows.map(row => row.remote);
  // The hosted guest baseline already has core and guest_workspaces.
  // Only these two reviewed upgrades may be pending, in order.
  if (!applied) {
    for (const version of ['20261230120000', '20261229234402']) {
      if (versions[remote.length - 1] !== version || remote.at(-1) !== '') break;
      remote.pop();
    }
  }
  assert.deepEqual(remote, versions.slice(0, remote.length), 'Unexpected migration history');
}

export async function checkCandidate(get, files, revision) {
  assert.match(revision, /^[0-9a-f]{40}$/);
  const index = files.get('/index.html');
  assert.ok(index && files.size > 1, 'Missing public build');
  for (const [path, expected] of [...files, ['/try/tickets', index], ['/try/showcase', index], ['/login', index]]) {
    const response = await get(path === '/index.html' ? '/' : path);
    assert.equal(response.status, 200, path);
    assert.ok(expected.equals(Buffer.from(await response.arrayBuffer())), 'Unexpected deployment file ' + path);
  }
  const ping = await get('/api/ping');
  assert.equal(ping.status, 200, 'Staged Supabase route');
  const state = await ping.json();
  assert.deepEqual(state, state.aiEnabled
    ? { status: 'ok', database: 'supabase', aiEnabled: true, aiMode: 'manual' }
    : { status: 'ok', database: 'supabase', aiEnabled: false });
  assert.equal(ping.headers.get('x-nexusdesk-revision'), revision, 'Edge revision mismatch');
  const denied = await get('/api/tickets', { 'x-nexusdesk': 'workspace' });
  assert.equal(denied.status, 401, 'Missing cookie must prevent ticket access');
  assert.match((await denied.json()).message, /Open a workspace/);
  // No cookie and no ticket ID. This check must never spend a provider request.
  const sample = await get('/api/showcase', {'x-nexusdesk':'workspace', 'content-type':'application/json'},
    {method:'POST', body:'{}'});
  assert.equal(sample.status, 401, 'Anonymous showcase requests must fail');
  assert.match((await sample.json()).message, /Open a workspace/);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, target] = process.argv.slice(2);
  if (mode === 'history') {
    assert.ok(['before', 'after'].includes(target));
    const { migrations } = await json(process.stdin);
    checkHistory(migrations, target === 'after');
  } else {
    assert.equal(mode, 'stage');
    assert.match(target, /^https:\/\/[a-z0-9-]+\.vercel\.app$/);
    const root = 'tmp/site/.vercel/output/static';
    const files = new Map([['/index.html', await readFile(root + '/index.html')]]);
    for (const name of await readdir(root + '/assets')) {
      files.set('/assets/' + name, await readFile(root + '/assets/' + name));
    }
    const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
    const get = (path, headers, options) => fetch(target + path, {
      ...options,
      redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { ...headers, ...(bypass && { 'x-vercel-protection-bypass': bypass }) },
    });
    await checkCandidate(get, files, process.env.GITHUB_SHA);
  }
}
