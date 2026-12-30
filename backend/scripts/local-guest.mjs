import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import postgres from 'postgres';

// Test writes and browser fixtures are restricted to the local Supabase stack.
export async function localGuestApi() {
  const url = new URL(process.env.NEXUS_TEST_DATABASE_URL ?? 'http://missing');
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname) && url.port === '55422' &&
    ['postgres:', 'postgresql:'].includes(url.protocol) && !url.search,
    'Point NEXUS_TEST_DATABASE_URL at the local NexusDesk Supabase instance.');
  const root = fileURLToPath(new URL('../', import.meta.url));
  const dir = await mkdtemp(join(root, 'node_modules', '.guest-'));
  const sql = postgres(url.href, { prepare: false, fetch_types: false, max: 4, connect_timeout: 5 });
  try {
    const outfile = join(dir, 'api.cjs');
    await build({ entryPoints: [join(root, 'src/demo/router.ts')], outfile, bundle: true, platform: 'node', packages: 'external' });
    const { createApi } = createRequire(import.meta.url)(outfile);
    return { create: (origin, showcase) => createApi(sql, origin, showcase), close: () => sql.end() };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
