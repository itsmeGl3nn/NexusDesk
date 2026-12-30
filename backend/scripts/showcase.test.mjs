import assert from 'node:assert/strict';
import postgres from 'postgres';
import { localGuestApi } from './local-guest.mjs';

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
  await checkApi();
} finally {
  if (isolated) await resetTestSlots();
  await sql.end();
}

async function checkApi() {
  const local = await localGuestApi();
  const origin = 'https://nexusdesk-ebon.vercel.app';
  const cookies = [];
  const beforeVisitors = await sql`select count(*)::int as n from nexus.rate_buckets where bucket like 'workspace:showcase:%'`;
  const draft = {reply:'Check your billing postcode.',sourceIds:['fix-01'],insufficientEvidence:false};
  let output = draft;
  const prompts = [];
  const api = local.create(origin,{mock:true,generate:async input => {
    prompts.push(input);
    if (output instanceof Error) throw output;
    return output;
  }});
  const payment = {caseId:'payment'};
  const send = (cookie,body=payment,path='/showcase',handler=api,source=origin) =>
    handler(new Request(origin + '/api' + path, {
      method:path === '/ping' ? 'GET' : 'POST',
      headers:{cookie,origin:source,'content-type':'application/json','x-nexusdesk':'workspace'},
      ...(path !== '/ping' && {body:JSON.stringify(body)}),
    }));
  try {
    for (let i=0;i<2;i++) {
      const session = await send('',{},'/workspace');
      cookies.push(session.headers.get('set-cookie').split(';')[0]);
    }
    const [a,b] = cookies;
    assert.equal((await send('')).status,401);
    assert.equal((await send('__Host-nexusdesk='+'a'.repeat(64))).status,401);
    assert.equal((await send(a,payment,'/showcase',api,'https://unrelated.example')).status,403);
    for (const extra of [{text:'private'},{ticketId:'ticket'},{model:'other'},{caseId:'random'}])
      assert.equal((await send(a,{...payment,...extra})).status,400);
    assert.equal((await send(a,payment,'/showcase?caseId=signin')).status,400);
    assert.equal((await send(a,{},'/ping')).status,200);
    assert.equal((await send(a,{customerName:'Local',customerEmail:'a@example.test',subject:'Private marker',description:'No AI'},'/ticket')).status,201);
    assert.equal((await (await send(a,{caseId:'unknown'})).json()).mode,'insufficient');
    assert.equal((await (await send(a,payment,'/showcase',local.create())).json()).mode,'example');
    assert.equal(prompts.length,0);
    const live = await (await send(a)).json();
    assert.equal(live.mode,'live');
    assert.equal(live.sources[0].id,'fix-01');
    const saved = await (await send(b)).json();
    assert.equal(saved.mode,'cached');
    assert.deepEqual(saved.sourceIds,live.sourceIds);
    assert.equal(prompts.length,1);
    assert.doesNotMatch(JSON.stringify(prompts),/Private marker|a@example|E40210/);
    output = {...draft, reply:'Use a recovery code.', sourceIds:['fix-04']};
    assert.equal((await (await send(a,{caseId:'signin'})).json()).mode,'live');
    await sql`update nexus.showcase_state set result='{"reply":"See FIX-02.","sourceIds":["fix-01"],"insufficientEvidence":false}' where case_id='payment'`;
    assert.equal((await (await send(a)).json()).mode,'example');
    assert.equal(prompts.length,2);
    for (output of [{...draft,sourceIds:[]},{...draft,sourceIds:['fix-02']},
      {...draft,reply:'See fix-02 for details.'},null,new Error('timeout')]) {
      await resetTestSlots();
      const before = prompts.length;
      assert.equal((await (await send(a)).json()).mode,'example');
      assert.equal((await (await send(b)).json()).mode,'example');
      assert.equal(prompts.length,before+1);
      assert.equal((await sql`select * from nexus.showcase_state where result is not null`).length,0);
    }
    await resetTestSlots();
    await sql`insert into nexus.rate_buckets values ('showcase:day',date_trunc('day',now(),'UTC'),10)`;
    const before = prompts.length;
    assert.equal((await (await send(a)).json()).mode,'example');
    assert.equal(prompts.length,before);
    console.log('PASS case allowlist, guest boundaries, cache reuse, citations, failures and quota fallback');
  } finally {
    for (const cookie of cookies) await api(new Request(origin+'/api/workspace',{method:'DELETE',
      headers:{cookie,origin,'content-type':'application/json','x-nexusdesk':'workspace'},body:'{"confirm":true}'}));
    await local.close();
    assert.deepEqual(await sql`select count(*)::int as n from nexus.rate_buckets where bucket like 'workspace:showcase:%'`,
      beforeVisitors, 'No visitor records after showcase access');
  }
}
