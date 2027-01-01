import assert from 'node:assert/strict';
import postgres from 'postgres';
import { checkTicketDrafts } from './ticket-drafts.test.mjs';

const url = new URL(process.env.NEXUS_TEST_DATABASE_URL ?? 'http://missing');
assert.ok(['127.0.0.1','localhost'].includes(url.hostname) && url.port === '55422' &&
  ['postgres:', 'postgresql:'].includes(url.protocol) && !url.search, 'Local Supabase tests only');
const sql = postgres(url.href, { max: 4, prepare: false, fetch_types: false });
const claim = async (id, version = 'mock') => (await sql.begin(async tx => {
  await tx`set local role nexus_showcase`;
  return tx`select * from nexus.showcase_claim(${id},${version})`;
}))[0];
async function resetTestSlots() {
  await sql`delete from nexus.rate_buckets where bucket in ('showcase:day','showcase:minute')`;
  await sql`update nexus.showcase_state set claim_day=null, dataset=null, result=null`;
}
let isolated = false;
try {
  assert.equal((await sql`select * from nexus.rate_buckets where bucket like 'showcase:%'`).length, 0,
    'Use a disposable local database without an active showcase budget');
  assert.equal((await sql`select * from nexus.showcase_state where claim_day is not null`).length, 0);
  isolated = true;
  await sql`insert into nexus.rate_buckets values ('showcase:day',date_trunc('day',now(),'UTC'),9)`;
  const race = await Promise.all([claim('payment'), claim('signin')]);
  assert.equal(race.filter(x => x.state === 'claimed').length, 1);
  assert.equal(race.filter(x => x.state === 'unavailable').length, 1);
  assert.equal((await sql`select used from nexus.rate_buckets where bucket='showcase:minute'`)[0].used,1);
  await resetTestSlots();
  const duplicate = await Promise.all([claim('payment'), claim('payment')]);
  assert.equal(duplicate.filter(x => x.state === 'claimed').length,1);
  assert.equal((await claim('payment','replacement')).state,'unavailable');
  assert.equal((await claim('unknown')).state,'unavailable');
  assert.equal((await sql`select nexus.showcase_finish('payment','mock',current_date-1,'{}') as ok`)[0].ok,false);
  assert.equal((await sql`select nexus.showcase_finish('payment','mock',current_date,'{}') as ok`)[0].ok,true);
  assert.equal((await sql`select nexus.showcase_finish('payment','mock',current_date,'{}') as ok`)[0].ok,false);
  assert.equal((await claim('payment')).state,'cached');
  assert.equal((await claim('payment','replacement')).state,'unavailable');
  await sql`update nexus.showcase_state set claim_day=current_date-1 where case_id='payment'`;
  assert.equal((await claim('payment')).state,'claimed');
  assert.equal((await sql`select nexus.showcase_finish('payment','mock',current_date-1,'{}') as ok`)[0].ok,false);
  console.log('PASS last slot race, duplicate claim, cache, version and stale writes');
  await resetTestSlots();
  await checkTicketDrafts(sql);
} finally {
  if (isolated) await resetTestSlots();
  await sql.end();
}
