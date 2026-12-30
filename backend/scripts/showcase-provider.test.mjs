import assert from 'node:assert/strict';
import test from 'node:test';
import { provider, buildPrompt } from '../src/demo/showcaseProvider.ts';

test('the Edge provider requires all three settings, handles refusal, and never retries', async t => {
  const settings = {SHOWCASE_ENABLED:'true', SHOWCASE_SPEND_LIMIT_CONFIRMED:'true', SHOWCASE_OPENAI_KEY:'fake-key'};
  for (const key of Object.keys(settings)) {
    assert.equal(provider(k => k === key ? undefined : settings[k]).generate,undefined);
  }
  const generate = provider(k => settings[k]).generate;
  const body = buildPrompt('sample',[{id:'fix-01',body:'sample evidence'}]);
  const request = JSON.parse(body);
  assert.equal(request.store,false);
  assert.equal(request.max_output_tokens,500);
  assert.equal(request.model,'gpt-6-luna');
  const message = {type:'message',content:[{type:'output_text',text:'{"reply":"test"}'}]};
  const responses = [
    {status:'completed',output:[message]},
    {status:'incomplete',output:[message]},
    {status:'completed',output:[{type:'message',content:[{type:'refusal'}]}]},
    {status:'completed',output:[]},
  ];
  const fetchMock = t.mock.method(globalThis,'fetch',async (url, options) => {
    assert.equal(url,'https://api.openai.com/v1/responses');
    assert.equal(options.redirect,'error');
    return Response.json(responses.shift());
  });
  assert.deepEqual(await generate(body,AbortSignal.timeout(8000)),{reply:'test'});
  for (let i=0;i<3;i++) await assert.rejects(generate(body,AbortSignal.timeout(8000)));
  assert.equal(fetchMock.mock.callCount(),4);
});
