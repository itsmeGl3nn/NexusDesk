import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { parseHTML } from 'linkedom';
import { isPrivateModule } from './public-modules.mjs';

const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>');
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
const requests = [];
const unexpected = [];
for (const store of ['localStorage', 'sessionStorage']) {
  const forbidden = new Proxy({}, { get(_, name) { unexpected.push(String(name)); throw Error('No browser records'); } });
  window[store] = globalThis[store] = forbidden;
}
const actor = { id: 'd9f06e0c-16d3-458a-a267-6164dea135f4', name: 'Guest', role: 'supervisor', draftsEnabled: true };
let online = true;
let reply;
const submissions = [];
const updatedAt = '2026-12-30T12:00:00.000Z';
const items = [];
const first = {ticketId:'fe88ecec-53a6-4012-b4cd-6fa5148b4b30',updatedAt};
const second = {ticketId:'0425f624-94c8-4ceb-8821-f4879b577e74',updatedAt};
globalThis.fetch = window.fetch = async (path, options) => {
  const { method, credentials, headers } = options;
  assert.equal(credentials, 'same-origin');
  assert.equal(new Headers(headers).get('x-nexusdesk'), 'workspace');
  requests.push(method + ' ' + path);
  if (!online) return Response.json({ message: 'Database is unavailable.' }, { status: 503 });
  if (path === '/api/workspace' && method === 'POST') return Response.json(actor);
  if (path.startsWith('/api/tickets?')) return Response.json({ items, nextToken: null });
  if (path === '/api/ticket' && method === 'POST') {
    items.push({...JSON.parse(options.body), ...first, status:'open'});
    return Response.json(items[0], {status:201});
  }
  if (path === '/api/showcase' && method === 'POST') {
    submissions.push(JSON.parse(options.body));
    return new Promise(resolve => { reply = data => resolve(Response.json(data)); });
  }
  throw Error('Unexpected API path');
};

const frontend = fileURLToPath(new URL('../', import.meta.url));
const forbidden = inputs => Object.keys(inputs).filter(isPrivateModule);
for (const id of ['src/App.tsx', 'D:\\web\\src\\App.tsx?import', 'src/services/api.ts', 'src/store/authStore.ts', 'src/pages/LoginPage.tsx']) {
  assert.ok(isPrivateModule(id), id);
}
assert.ok(!isPrivateModule('src/PublicApp.tsx'));
const standalone = await build({
  entryPoints: [join(frontend, 'src/main.tsx')],
  bundle: true, packages: 'external', jsx: 'automatic', metafile: true, write: false,
  loader: { '.css': 'empty', '.png': 'empty' },
  define: { 'import.meta.env.VITE_PUBLIC_TRIAL_ONLY': '"true"', 'import.meta.env.VITE_API_URL': '""' },
});
assert.deepEqual(forbidden(standalone.metafile.inputs), [], 'Exclude the AWS session and client modules');

const directory = await mkdtemp(join(frontend, 'node_modules', '.trial-'));
try {
  const outfile = join(directory, 'trial.cjs');
  const { metafile } = await build({
    stdin: {
      contents: `
        import { createRoot } from 'react-dom/client';
        import { MemoryRouter } from 'react-router-dom';
        import TrialApp from './src/trial/TrialApp';
        export { openWorkspace } from './src/trial/createTrial';
        export { act } from 'react';
        const root = createRoot(document.getElementById('root'));
        export const demo = () => root.render(
          <MemoryRouter key="demo" basename="/try" initialEntries={['/try/showcase']}><TrialApp /></MemoryRouter>
        );
        export const render = () => root.render(
          <MemoryRouter basename="/try" initialEntries={['/try/tickets']}><TrialApp /></MemoryRouter>
        );
        export const unmount = () => root.unmount();
      `,
      resolveDir: frontend,
      loader: 'tsx',
    },
    outfile, bundle: true, platform: 'node', packages: 'external', jsx: 'automatic', metafile: true,
  });
  // The guest component tree must never import the authenticated store or HTTP services.
  assert.deepEqual(forbidden(metafile.inputs), []);
  const { act, render, unmount, openWorkspace, demo } = createRequire(import.meta.url)(outfile);
  await act(async () => { render(); });
  assert.match(document.body.textContent, /No tickets/i);
  assert.match(document.body.textContent, /Supabase/);
  assert.doesNotMatch(document.body.textContent, /E4021|Maya Chen|sign in|log in|in this tab/i);
  assert.deepEqual(requests, ['POST /api/workspace', 'GET /api/tickets?limit=25']);
  for (const path of ['/', '/try/tickets', '/try/calls', '/try/audit', '/try/showcase']) {
    assert.ok(document.querySelector(`a[href="${path}"]`), path);
  }
  online = false;
  await assert.rejects(openWorkspace(), /Database is unavailable/);
  await act(async () => {
    window.dispatchEvent(Object.assign(new window.Event('pageshow'), { persisted: true }));
  });
  assert.match(document.body.textContent, /Database is unavailable/);
  assert.doesNotMatch(document.body.textContent, /No tickets|Maya Chen/);
  online = true;
  await act(async () => { demo(); });
  const click = async name => act(async () => {
    const target = [...document.querySelectorAll('button')].find(b => b.textContent.includes(name));
    assert.ok(target,name);
    target.click();
  });
  assert.equal(submissions.length,0);
  assert.match(document.body.textContent,/No tickets yet/);
  assert.doesNotMatch(document.body.textContent,/E4021|bicycle parking|Prewritten example/);
  await click('Create practice ticket');
  assert.equal(items.length,1);
  assert.match(document.body.textContent,/Missing rows in a monthly export/);
  assert.match(document.body.textContent,/OpenAI/);
  items.push({...second,subject:'New request',description:'Import question',status:'open'});
  await click('Refresh tickets');
  assert.equal(submissions.length,0);
  await click('Draft reply');
  await click('Drafting');
  assert.deepEqual(submissions,[first]);
  await click('New request');
  await act(async () => reply({...first,reply:'old draft'}));
  assert.doesNotMatch(document.body.textContent,/old draft/);
  await click('Draft reply');
  assert.deepEqual(submissions.at(-1),second);
  await act(async () => reply({...first,reply:'wrong ticket'}));
  assert.match(document.body.textContent,/does not match/);
  assert.doesNotMatch(document.body.textContent,/wrong ticket/);
  await click('Draft reply');
  await act(async () => reply({...second,reply:'Which file format are you importing?'}));
  assert.match(document.body.textContent,/Which file format/);
  assert.doesNotMatch(document.body.textContent,/Send reply|Prewritten/);
  await click('Missing rows');
  assert.doesNotMatch(document.body.textContent,/Which file format/);
  await click('Analyze and draft reply');
  await click('Analyzing');
  assert.deepEqual(submissions.at(-1),{...first,analyze:true});
  assert.equal(submissions.length,4);
  await act(async () => reply({...first,reply:'What filters were active?',analysis:{
    priority:'urgent',category:'technical',triageReason:'Blocked export',
    sentiment:'negative',frustration:85,sentimentReason:'Repeated failure',
    risk:'high',riskReason:'Deadline approaching',matchReason:'Same export',
    match:{ticketId:second.ticketId,subject:'Earlier case',resolution:'Restored all statuses'},
  }}));
  for (const text of ['urgent · technical','negative · 85/100','Deadline approaching','Restored all statuses','What filters were active?']) {
    assert.ok(document.body.textContent.includes(text), text);
  }
  await click('Clear results');
  assert.doesNotMatch(document.body.textContent,/Restored all statuses|What filters were active/);
  actor.draftsEnabled = false;
  await act(async () => {
    window.dispatchEvent(Object.assign(new window.Event('pageshow'), { persisted: true }));
  });
  assert.match(document.body.textContent,/AI drafting is off/);
  assert.doesNotMatch(document.body.textContent,/Draft reply/);
  await act(unmount);
  assert.deepEqual(unexpected, []);
  console.log('PASS same-origin guest API, empty queue, reload, outage and browser storage isolation');
} finally {
  await rm(directory, { recursive: true, force: true });
}
