import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { isPrivateModule } from './public-modules.mjs';

// Build in a fresh directory outside the checkout's source tree. Never copy
// local project links, environment files, old dist contents or backend code.
const root = fileURLToPath(new URL('../', import.meta.url));
const staging = resolve(root, '../tmp');
await mkdir(staging, { recursive: true });
const project = await mkdtemp(join(staging, 'nexusdesk-public-'));
const output = join(project, '.vercel/output');
const outDir = join(output, 'static');

await build({
  root,
  envFile: false,
  publicDir: false,
  logLevel: 'error',
  define: { 'import.meta.env.VITE_PUBLIC_TRIAL_ONLY': JSON.stringify('true') },
  build: { outDir, sourcemap: false },
  plugins: [{
    name: 'public-guest-only',
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type !== 'chunk') continue;
        if (item.moduleIds.some(isPrivateModule)) this.error('The guest build included an authenticated module');
      }
    },
  }],
});

for (const file of await readdir(outDir, { recursive: true, withFileTypes: true })) {
  if (file.isDirectory()) continue;
  if (!file.isFile() || !/^(index\.html|[\w.-]+\.(?:js|css|woff2|svg|png))$/.test(file.name)) {
    throw new Error('Unexpected public output type');
  }
  const body = await readFile(join(file.parentPath, file.name), 'utf8');
    if (/OPENAI_API_KEY|SHOWCASE_OPENAI_KEY|AI_SERVICE_TOKEN|SUPABASE_(?:SERVICE_ROLE_KEY|DB_URL)|postgres(?:ql)?:\/\/|sk-[\w-]{30,}|\/auth\/(?:login|refresh)|nexusdesk\.trial\.v1|Team locked out|Maya Chen|Payment failed with E4021|Prewritten example/.test(body)) {
    throw new Error('The public output failed the credential and authentication check');
  }
}

await writeFile(join(output, 'config.json'), JSON.stringify({
  version: 3,
  routes: [
    {
      src: '/(.*)',
      headers: {
        'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
      },
      continue: true,
    },
    // Only forward the workspace contract. Never expose an arbitrary Supabase proxy.
    {
      src: '/api/showcase$',
      dest: 'https://gtnxotjiycufmqywlyrw.supabase.co/functions/v1/nexusdesk/showcase',
    },
    {
      src: '/api/((?:ping|workspace|tickets|ticket|notes|logs|calls|call)(?:/[0-9a-f-]{36})?)$',
      dest: 'https://gtnxotjiycufmqywlyrw.supabase.co/functions/v1/nexusdesk/$1',
    },
    { handle: 'filesystem' },
    { src: '/(try(/.*)?|login|dashboard|tickets|contact|calls|audit|customers|analytics)/?', dest: '/index.html' },
  ],
}));
// Only this path goes to stdout, for the verification and deployment steps.
console.log(project);
