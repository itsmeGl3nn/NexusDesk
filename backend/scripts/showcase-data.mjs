import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import postgres from 'postgres';
import fixtures from './showcase-fixtures.json' with {type: 'json'};
// Offline retrieval benchmark only. The workspace never imports these fixtures.
const dataset = 'support-52fd57aed9761e01';

const model = 'text-embedding-3-small';
const fixes = {};
for (const [id,[subject,body]] of Object.entries(fixtures.fixes)) fixes[id] = {subject,body};
const queries = {};
for (const [id,[subject,body,approved]] of Object.entries(fixtures.queries)) queries[id] = {subject,body,approved};
export const samples = [fixes,queries].flatMap((items,i) =>
  Object.entries(items).map(([id,{subject,body}]) => ({kind:i ? 'query' : 'fix',id,subject,body})));
assert.equal(new Set(samples.map(s => s.id)).size,28);
for (const q of Object.values(queries)) assert.ok(q.approved.every(id => Object.hasOwn(fixes,id)));
export const version = 'support-' + createHash('sha256').update(JSON.stringify({model,samples})).digest('hex').slice(0,16);

export function batches(rows) {
  const groups = [];
  let bytes = 0;
  for (const {subject,body} of rows) {
    const text = subject + '\n' + body;
    const size = Buffer.byteLength(text);
    assert.ok(size <= 4000, 'Oversized sample');
    if (!groups.length || groups.at(-1).length === 8 || bytes + size > 4000) {
      groups.push([]);
      bytes = 0;
    }
    groups.at(-1).push(text);
    bytes += size;
  }
  return groups;
}

// Deterministic token overlap for exercising vector plumbing in tests only.
export function mockVector(text) {
  const v = Array(1536).fill(0);
  for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    v[createHash('sha256').update(word).digest().readUInt16BE() % v.length]++;
  }
  return v;
}

export async function seed({current,reserve,generate}) {
  if (current) return [];
  const vectors = [];
  for (const input of batches(samples)) {
    if (!await reserve()) throw Error('Showcase quota exhausted');
    const data = await generate(input);
    if (!Array.isArray(data) || data.length !== input.length ||
      !data.every((row,i) => row?.index === i && Array.isArray(row.embedding) &&
        row.embedding.length === 1536 && row.embedding.every(Number.isFinite) && row.embedding.some(x => x !== 0))) {
      throw Error('Invalid embedding response');
    }
    vectors.push(...data.map(r => JSON.stringify(r.embedding)));
  }
  return vectors;
}

export function reciprocalRank(ids, relevant) {
  const index = ids.slice(0,3).findIndex(id => relevant.includes(id));
  return index === -1 ? 0 : 1/(1+index);
}

async function evaluate(sql, name) {
  const records = [];
  for (const [id,q] of Object.entries(queries)) {
    const rows = await sql`select * from nexus.showcase_search(${id},${name})`;
    for (const method of ['keyword_rank','vector_rank','rrf','final_rank']) {
      const ids = rows.filter(r => r[method] != null).sort((a,b) =>
        (a[method]-b[method]) * (method === 'rrf' ? -1 : 1) || a.id.localeCompare(b.id))
        .slice(0,3).map(r => r.id);
      const hits = ids.filter(fix => q.approved.includes(fix)).length;
      records.push({id,method,ids:ids.join(', '),recall:q.approved.length ? hits/q.approved.length : null,
        rr:reciprocalRank(ids,q.approved)});
    }
  }
  console.table(records);
  if (name.startsWith('mock-')) return console.log('Mock vectors only. No retrieval quality claims.');
  for (const method of new Set(records.map(x => x.method))) {
    const answerable = records.filter(x => x.method === method && x.recall !== null);
    const mean = field => answerable.reduce((sum,r) => sum+r[field],0)/answerable.length;
    console.log({method,n:answerable.length,recallAt3:mean('recall'),mrrAt3:mean('rr')});
  }
  console.log('Unanswerable queries', Object.keys(queries).filter(id => !queries[id].approved.length));
}

async function run([action, mode, ...extra]) {
  assert.ok(['seed','evaluate'].includes(action) && ['--mock','--live'].includes(mode) && !extra.length,
    'Use seed or evaluate with --mock or --live');
  assert.equal(dataset,version,'Pin the reviewed corpus digest in showcase-data.mjs');
  const mock = mode === '--mock';
  const name = mock ? 'mock-' + dataset : dataset;
  const env = process.env;
  if (!mock && action === 'seed') {
    assert.ok(env.SHOWCASE_SEED_ENABLED === 'true' && env.SHOWCASE_SPEND_LIMIT_CONFIRMED === 'true'
      && env.SHOWCASE_OPENAI_KEY?.trim(), 'Live seeding disabled');
  }
  const url = new URL((mock ? env.NEXUS_TEST_DATABASE_URL : env.SHOWCASE_SEED_DATABASE_URL) || 'http://missing');
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol) && !url.search);
  if (mock) assert.ok(['127.0.0.1','localhost'].includes(url.hostname) && url.port === '55422');
  const db = postgres(url.href,{ssl:mock ? false : 'verify-full', prepare:false, fetch_types:false, max:1});
  try {
    const restricted = fn => db.begin(async tx => {
      await tx`set local role nexus_showcase_seed`;
      return fn(tx);
    });
    const [{count}] = await restricted(tx => tx`select count(*)::int as count from nexus.showcase_items
      where dataset=${name} and model=${model} and embedding is not null`);
    if (action === 'evaluate') {
      assert.equal(count,28,'Seed this dataset first');
      return await restricted(tx => evaluate(tx,name));
    }
    assert.ok(!count || count === samples.length,'Incomplete dataset');
    const vectors = await seed({
      current:count === samples.length,
      reserve:async () => mock || (await restricted(tx => tx`select nexus.showcase_reserve_index() as ok`))[0].ok,
      generate:async input => {
        if (mock) return input.map((text,index) => ({index,embedding:mockVector(text)}));
        const res = await fetch('https://api.openai.com/v1/embeddings',{
          method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
          headers:{Authorization:'Bearer ' + env.SHOWCASE_OPENAI_KEY,'Content-Type':'application/json'},
          body:JSON.stringify({model,input,encoding_format:'float'}),
        });
        if (!res.ok) throw Error('Embedding provider unavailable');
        return (await res.json()).data;
      },
    });
    if (vectors.length) await restricted(tx => tx`insert into nexus.showcase_items ${tx(samples.map((s,i) =>
      ({...s,dataset:name,model,embedding:vectors[i]})))}`);
    console.log(name, vectors.length ? 'Seeded 28 samples' : 'Unchanged, zero calls');
  } finally { await db.end(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run(process.argv.slice(2)).catch(error => {
    console.error(error.code === 'ERR_ASSERTION' ? error.message : 'Showcase operation failed. Check data, limits and connection.');
    process.exitCode = 1;
  });
}
