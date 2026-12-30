import type postgres from 'postgres';
import { z } from 'zod';
import { cases, dataset, exampleFixes, type CaseId } from './showcaseCases';
import { buildPrompt, type Generate } from './showcaseProvider';

export type ShowcaseOptions = { generate?: Generate; mock?: boolean };
type Hit = {id: string; subject: string; body: string; code_match: boolean;
  vector_rank: string | null; keyword_rank: string | null};

const draft = z.strictObject({
  reply: z.string().trim().max(2000),
  insufficientEvidence: z.boolean(),
  sourceIds: z.array(z.string()).max(3),
});

function matchReason(row: Hit) {
  if (row.code_match) return 'Exact error code';
  if (row.vector_rank && row.keyword_rank) return 'Keywords and meaning';
  return row.vector_rank ? 'Similar meaning' : 'Matching keywords';
}

export async function runShowcase(pool: postgres.Sql, caseId: CaseId, options: ShowcaseOptions) {
  const sample = cases[caseId];
  const approved: string[] = sample.approved;
  const insufficient = {caseId, mode: 'insufficient', reply: null, sources: [], sourceIds: []};
  if (!approved.length) return insufficient;
  const fallback = {
    caseId, mode: 'example', reply: sample.example, sourceIds: approved,
    sources: approved.map(id => ({id, ...exampleFixes[id], reason: 'Sample resolution'})),
  };
  if (!options.generate) return fallback;
  const name = options.mock ? 'mock-' + dataset : dataset;
  const transaction = <T>(operation: (tx: postgres.TransactionSql) => Promise<T>) =>
    pool.begin(async tx => {
      await tx`set local role nexus_showcase`;
      await tx`set local statement_timeout = '3s'`;
      return operation(tx);
    });
  try {
    const rows = await transaction(tx => tx<Hit[]>`select * from nexus.showcase_search(${caseId},${name})
      order by final_rank limit 3`);
    if (!rows.length) return fallback;
    const sources = rows.filter(r => approved.includes(r.id)).map(r =>
      ({id:r.id, subject:r.subject, body:r.body, reason:matchReason(r)}));
    if (!sources.length) return insufficient;

    const prompt = buildPrompt(sample.subject + '\n' + sample.body, sources.map(({id,body}) => ({id,body})));
    if (new TextEncoder().encode(prompt).length > 3500) return fallback;
    // Claim and commit both counters before starting the only paid operation.
    const [slot] = await transaction(tx => tx`select * from nexus.showcase_claim(${caseId},${name})`);
    if (!slot || !['cached','claimed'].includes(slot.state)) return fallback;
    const cached = slot.state === 'cached';
    const result = draft.parse(cached ? slot.cached_result : await options.generate(prompt, AbortSignal.timeout(8000)));
    if (result.insufficientEvidence) return insufficient;
    const {reply, sourceIds} = result;
    // Only the UI may render fix references from validated sourceIds.
    if (/\bfix[-\s]*\d+/i.test(reply)) return fallback;
    if (!reply || !sourceIds.length || !sourceIds.every(id => sources.some(s => s.id === id))) return fallback;
    if (!cached) {
      const [saved] = await transaction(tx => tx`select nexus.showcase_finish(
        ${caseId},${name},${slot.day_key}::date,${tx.json(result)}) as ok`);
      if (!saved?.ok) return fallback;
    }
    return {caseId, mode: cached ? 'cached' : 'live', sources, reply, sourceIds: [...new Set(sourceIds)]};
  } catch {
    // Do not expose provider errors, data, credentials or reservation state.
    return fallback;
  }
}
