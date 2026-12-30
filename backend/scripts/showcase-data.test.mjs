import test from 'node:test';
import assert from 'node:assert/strict';
import { samples, batches, reciprocalRank, seed, mockVector } from './showcase-data.mjs';

test('bounded batches, precomputed queries and ranking cutoff', () => {
  assert.equal(samples.filter(s => s.kind === 'query').length,12);
  assert.deepEqual(batches(samples).map(x => x.length), [8,8,8,4]);
  assert.throws(() => batches([{subject:'🧭'.repeat(1100),body:''}]));
  assert.equal(reciprocalRank(['a','b'], ['b']), 0.5);
  assert.equal(reciprocalRank(['a','b','c','d'], ['d']), 0);
});

test('unchanged data skips all work and failed reservations prevent network access', async () => {
  let calls = 0;
  const generate = async () => { calls++; throw Error('unexpected'); };
  await seed({current:true, generate});
  await assert.rejects(seed({current:false, reserve:async () => false, generate}), /quota/i);
  assert.equal(calls,0);
});

test('only complete ordered finite 1536-dimensional responses are accepted', async () => {
  const reserve = async () => true;
  for (const change of [a => a.pop(), a => a[1].index=0, a => a[0].embedding.pop(),
    a => a[0].embedding[1]=Infinity, a => a[1].embedding.fill(0)]) {
    const generate = async input => {
      const data = input.map((s,index) => ({index, embedding:mockVector(s)}));
      change(data);
      return data;
    };
    await assert.rejects(seed({current:false,reserve,generate}), /invalid embedding/i);
  }
});
