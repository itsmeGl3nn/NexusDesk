import postgres from 'postgres';
import { createApi } from '../../../backend/src/demo/router.ts';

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
Deno.serve(createApi(sql, Deno.env.get('NEXUS_WORKSPACE_ORIGIN')));
