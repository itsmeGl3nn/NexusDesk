import assert from 'node:assert/strict';
import { localGuestApi } from './local-guest.mjs';

// The caller supplies the same disposable database used by localGuestApi.
export async function checkTicketDrafts(sql) {
  const local = await localGuestApi({ isolatedDrafts: true });
  const origin = 'https://nexusdesk-ebon.vercel.app';
  const cookies = [];
  const prompts = [];
  let output = {reply:'Which date range did you export?'};
  const api = local.create(origin, {generate: async input => {
    prompts.push(JSON.parse(input));
    if (output instanceof Error) throw output;
    return output;
  }});
  const send = (cookie, body, path='/showcase', handler=api, source=origin, method='POST') =>
    handler(new Request(origin + '/api' + path, {
      method, headers:{cookie, origin:source, 'content-type':'application/json', 'x-nexusdesk':'workspace'},
      body:JSON.stringify(body),
    }));
  try {
    for (let i=0; i<2; i++) {
      const session = await send('',{},'/workspace');
      cookies.push(session.headers.get('set-cookie').split(';')[0]);
    }
    const [a,b] = cookies;
    assert.equal((await (await send(a,{},'/workspace')).json()).draftsEnabled,true);
    assert.equal((await (await send(a,{},'/workspace',local.create())).json()).draftsEnabled,false);
    const data = {customerName:'Private Name',customerEmail:'private@example.test',
      subject:'Missing orders',description:'I cannot export the last week.'};
    const {ticketId,updatedAt} = await (await send(a,data,'/ticket')).json();
    const request = {ticketId,updatedAt};
    assert.equal((await send(a,{ticketId,content:'Internal note'},'/notes')).status,201);
    assert.equal((await send('',request)).status,401);
    assert.equal((await send('__Host-nexusdesk='+'a'.repeat(64),request)).status,401);
    assert.equal((await send(a,request,'/showcase',api,'https://unrelated.example')).status,403);
    assert.equal((await send(b,request)).status,404);
    assert.equal((await send(a,{caseId:'payment'})).status,400);
    for (const extra of [{text:'private'},{model:'other'},{tenantId:'other'},{caseId:'payment'}])
      assert.equal((await send(a,{...request,...extra})).status,400);
    assert.equal((await send(a,request,'/showcase?ticketId=other')).status,400);
    assert.equal((await send(a,{...request,updatedAt:new Date(0).toISOString()})).status,409);
    assert.equal((await send(a,request,'/showcase',local.create())).status,503);
    assert.equal(prompts.length,0);

    const live = await send(a,request);
    assert.match(live.headers.get('cache-control'),/no-store/);
    assert.deepEqual(await live.json(), {...request,...output});
    assert.deepEqual(JSON.parse(prompts[0].input), {subject:data.subject,description:data.description,status:'open'});
    assert.equal(prompts[0].model,'gpt-6.2-sol');
    assert.doesNotMatch(JSON.stringify(prompts),/Private Name|private@example|Internal note/);
    assert.equal((await send(b,request)).status,404);
    assert.equal(prompts.length,1);

    const resolve = async (cookie, email, resolution) => {
      const created = await (await send(cookie,{...data,customerEmail:email},'/ticket')).json();
      const update = body => send(cookie,body,'/ticket/'+created.ticketId,api,origin,'PUT');
      assert.equal((await update({status:'in_progress'})).status,200);
      return (await (await update({status:'resolved',resolution})).json());
    };
    const analysis = {
      priority:'urgent',category:'technical',triageReason:'Blocked export',
      sentiment:'negative',frustration:86,sentimentReason:'Repeated failure',
      risk:'high',riskReason:'Deadline approaching',matchReason:'Same export problem',
    };
    const analyze = {...request,analyze:true};
    const fix = await resolve(a,data.customerEmail,'Removed the paid filter');
    await resolve(b,data.customerEmail,'Other tenant fix');
    await resolve(a,'other@example.test','Other customer fix');
    await local.resetDrafts();
    assert.equal((await send(b,analyze)).status,404);
    assert.equal((await send(a,{...analyze,history:[fix]})).status,400);
    assert.equal((await send(a,request)).status,200);
    assert.equal(JSON.parse(prompts.at(-1).input).history,undefined);
    output = {...analysis,source:1,reply:'Which rows are missing?'};
    const result = await (await send(a,analyze)).json();
    assert.deepEqual(result,{...request,reply:output.reply,analysis:{...analysis,
      match:{ticketId:fix.ticketId,subject:fix.subject,resolution:fix.resolution}}});
    const prompt = prompts.at(-1);
    assert.equal(prompt.text.format.strict,true);
    assert.deepEqual(prompt.text.format.schema.required.sort(),Object.keys(output).sort());
    assert.deepEqual(JSON.parse(prompt.input).history,[{source:1,subject:fix.subject,resolution:fix.resolution}]);
    assert.doesNotMatch(prompt.input,/private@example|Private Name|Internal note|Other tenant|Other customer|ticketId/);
    assert.equal((await send(a,analyze)).status,429);
    await local.resetDrafts();
    const resolved = {ticketId:fix.ticketId,updatedAt:fix.updatedAt,analyze:true};
    assert.equal((await send(a,resolved)).status,502,'Reject an invented citation');
    assert.deepEqual(JSON.parse(prompts.at(-1).input).history,[]);
    assert.equal(JSON.parse(prompts.at(-1).input).resolution,fix.resolution);
    output = {...output,source:0,matchReason:'No earlier match'};
    assert.equal((await (await send(a,resolved)).json()).analysis.match,null);
    await local.resetDrafts();
    output = {...output,frustration:101};
    assert.equal((await send(a,analyze)).status,502);

    for (output of [{reply:'  '},{reply:'Hello',extra:1},null,new Error('secret provider detail')]) {
      await local.resetDrafts();
      const failed = await send(a,request);
      assert.equal(failed.status,502);
      assert.doesNotMatch(await failed.text(),/secret provider detail/);
      assert.equal((await sql`select used from nexus.rate_buckets where bucket='showcase:day'`)[0].used,1);
    }
    await local.resetDrafts();
    await sql`insert into nexus.rate_buckets values ('showcase:day',date_trunc('day',now(),'UTC'),9)`;
    output = {reply:'Please confirm the export dates.'};
    const before = prompts.length;
    const race = await Promise.all([send(a,request),send(a,request)]);
    assert.deepEqual(race.map(r => r.status).sort(),[200,429]);
    assert.equal(prompts.length,before+1);
    assert.equal((await send(a,{},'/ticket/'+ticketId,api,origin,'DELETE')).status,200);
    assert.equal((await send(a,request)).status,404);
    assert.equal(prompts.length,before+1);
    console.log('PASS ticket isolation, version, prompt fields, provider failures and last-slot race');
  } finally {
    for (const cookie of cookies) await send(cookie,{confirm:true},'/workspace',api,origin,'DELETE');
    await local.close();
  }
}
