import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

// Bundle only our shared TypeScript. Deno resolves the exact npm versions
// tested by the backend from the lockfile, with no copied node_modules or .env.
const root = fileURLToPath(new URL('../../', import.meta.url));
const dir = join(root, 'tmp/edge/supabase/functions/nexusdesk');
const revision = process.env.GITHUB_SHA ?? 'local';
if (revision !== 'local' && !/^[a-f0-9]{40}$/.test(revision)) throw new Error('Invalid build revision');
const { packages } = JSON.parse(await readFile(join(root, 'backend/package-lock.json'), 'utf8'));
const aliases = Object.fromEntries(['postgres', 'zod'].map(name =>
  [name, 'npm:' + name + '@' + packages['node_modules/' + name].version]));
await mkdir(dir, { recursive: true });
await build({
  entryPoints: [join(root, 'supabase/functions/nexusdesk/index.ts')],
  bundle: true, platform: 'neutral', format: 'esm', target: 'es2022',
  define: { NEXUS_BUILD_REVISION: JSON.stringify(revision) },
  external: ['npm:*', 'node:*'], alias: aliases, outfile: join(dir, 'index.ts'),
});
await writeFile(join(dir, '../../config.toml'), 'project_id = "nexusdesk_demo"\n[functions.nexusdesk]\nverify_jwt = false\n');
console.log(dir);
