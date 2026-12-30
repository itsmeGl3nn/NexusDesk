import postgres from 'postgres';
import { createApi } from '../../../backend/src/demo/router.ts';
import { provider } from '../../../backend/src/demo/showcaseProvider.ts';

// Supabase supplies the database URL to the Edge runtime. Vercel and the
// browser only need the URL of this function. Scope every query in createApi.
const database = Deno.env.get('SUPABASE_DB_URL');
if (!database) throw new Error('Missing Supabase database connection');
const sql = postgres(database, {
  prepare: false,
  max: 2,
  fetch_types: false,
  idle_timeout: 10,
  connect_timeout: 6,
  ssl: 'verify-full',
});
declare const NEXUS_BUILD_REVISION: string;
const api = createApi(sql, Deno.env.get('NEXUS_WORKSPACE_ORIGIN'), provider(key => Deno.env.get(key)));
Deno.serve(async request => {
  const response = await api(request);
  if (response.ok && new URL(request.url).pathname.endsWith('/ping')) {
    response.headers.set('x-nexusdesk-revision', NEXUS_BUILD_REVISION);
  }
  return response;
});
