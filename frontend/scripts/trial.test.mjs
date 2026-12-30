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
const actor = { id: 'd9f06e0c-16d3-458a-a267-6164dea135f4', name: 'Guest', role: 'supervisor' };
let online = true;
let reply;
const submissions = [];
globalThis.fetch = window.fetch = async (path, options) => {
  const { method, credentials, headers } = options;
  assert.equal(credentials, 'same-origin');
  assert.equal(new Headers(headers).get('x-nexusdesk'), 'workspace');
  requests.push(method + ' ' + path);
  if (!online) return Response.json({ message: 'Database is unavailable.' }, { status: 503 });
  if (path === '/api/workspace' && method === 'POST') return Response.json(actor);
  if (path.startsWith('/api/tickets?')) return Response.json({ items: [], nextToken: null });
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
        import Showcase from './src/trial/Showcase';
        export { openWorkspace } from './src/trial/createTrial';
        export { act } from 'react';
        const root = createRoot(document.getElementById('root'));
        export const demo = () => root.render(<Showcase />);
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
  const action = 'Show suggested reply';
  await click(action);
  assert.ok([...document.querySelectorAll('button')].some(b => b.disabled && b.textContent.includes('Checking')));
  await click('Checking past fixes');
  assert.deepEqual(submissions,[{caseId:'payment'}]);
  await click('I changed phones');
  await act(async () => reply({caseId:'payment',mode:'live',reply:'old draft',sourceIds:[],sources:[]}));
  assert.doesNotMatch(document.body.textContent,/old draft/);
  assert.equal(submissions.length,1);
  for (const [mode,label] of [['live','Generated now'],['cached','Saved AI draft'],['example','Prewritten example']]) {
    await click(action);
    assert.deepEqual(submissions.at(-1),{caseId:'signin'});
    await act(async () => reply({caseId:'signin',mode,reply:'Use your recovery code.',sourceIds:['fix-04'],
      sources:[{id:'fix-04',subject:'Phone',body:'Use recovery',reason:'Similar meaning'}]}));
    assert.ok(document.body.textContent.includes(label));
    assert.ok(document.querySelector('a[href="#fix-04"]'));
    assert.ok(document.getElementById('fix-04'));
  }
  await click('bicycle parking');
  await click(action);
  await act(async () => reply({caseId:'unknown',mode:'insufficient',reply:null,sourceIds:[],sources:[]}));
  assert.match(document.body.textContent,/Insufficient evidence/);
  assert.doesNotMatch(document.body.textContent,/Use your recovery code|Send reply/);
  assert.equal(document.querySelectorAll('input, textarea').length,0);
  await act(unmount);
  assert.deepEqual(unexpected, []);
  console.log('PASS same-origin guest API, empty queue, reload, outage and browser storage isolation');
} finally {
  await rm(directory, { recursive: true, force: true });
}
