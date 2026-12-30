import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { parseHTML } from 'linkedom';

const { window, document } = parseHTML('<html><body><main></main></body></html>');
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
const requests = [];
window.fetch = globalThis.fetch = async url => { requests.push(String(url)); };
window.XMLHttpRequest = globalThis.XMLHttpRequest = class {
  open(method, url) { requests.push(`${method} ${url}`); }
};

const frontend = fileURLToPath(new URL('../', import.meta.url));
const directory = await mkdtemp(join(frontend, 'node_modules', '.landing-'));
try {
  const outfile = join(directory, 'landing.cjs');
  await build({
    stdin: {
      contents: `
        import { createRoot } from 'react-dom/client';
        import { MemoryRouter } from 'react-router-dom';
        import LandingPage from './src/pages/LandingPage';
        export { act } from 'react';
        const root = createRoot(document.querySelector('main'));
        export const render = signedIn => root.render(
          <MemoryRouter><LandingPage signedIn={signedIn} /></MemoryRouter>
        );
        export const unmount = () => root.unmount();
      `,
      resolveDir: frontend,
      loader: 'tsx',
    },
    outfile, bundle: true, platform: 'node', packages: 'external', jsx: 'automatic', loader: { '.css': 'empty' },
  });
  const { act, render, unmount } = createRequire(import.meta.url)(outfile);
  const text = selector => document.querySelector(selector)?.textContent.trim();
  const click = async label => {
    const button = [...document.querySelectorAll('button')].find(b => b.textContent.includes(label));
    assert.ok(button, `Missing button: ${label}`);
    await act(() => button.click());
  };
  const links = () => [...document.querySelectorAll('a[href^="/"]')].map(a => a.getAttribute('href'));

  await act(() => render(false));
  assert.equal(text('h1'), 'What needs attention?');
  for (const region of ['header', 'footer']) {
    const repo = document.querySelector(region + ' a[href="https://github.com/itsmeGl3nn/NexusDesk"]');
    assert.ok(repo, 'Missing GitHub link in ' + region);
    assert.match(repo.getAttribute('aria-label'), /GitHub/);
    assert.equal(repo.target, '_blank');
    assert.match(repo.rel, /noopener/);
  }
  assert.deepEqual(links(), ['/try/tickets', '/try/showcase', '/try/tickets']);
  assert.doesNotMatch(document.body.textContent, /E4021|Team locked out|Maya Chen|\/100|sign in|log in/i);
  assert.match(document.body.textContent, /Save and open ticket/);
  assert.match(document.body.textContent, /fictional details.*Supabase.*24 hours/);
  assert.ok(document.querySelector('a[href="/try/showcase"]'));
  for (const name of ['customerName','customerEmail','subject','description']) {
    const field = document.querySelector('[name="' + name + '"]');
    assert.ok(field && field.hasAttribute('required'), name);
    assert.ok(!field.value, 'Ticket fields start empty');
  }
  await click('Escalation risk');
  assert.match(text('.explanation'), /deadline/);
  await click('Past resolutions');
  assert.match(text('.explanation'), /resolved tickets/);
  await act(() => render(true));
  assert.deepEqual(links(), ['/dashboard', '/dashboard']);
  assert.equal(document.querySelector('form'), null, 'Signed-in users stay in the private workspace');
  await act(unmount);
  assert.deepEqual(requests, [], 'Loading the landing page never creates guest accounts');
  console.log('PASS landing intake, AI capability explanations and no pre-filled customer or AI data');
} finally {
  await rm(directory, { recursive: true, force: true });
}
