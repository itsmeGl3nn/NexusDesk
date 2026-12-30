# Interactive public AI showcase implementation plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans for implementation. Track each step below. Leave all work unstaged for Joyce.

**Goal:** Let visitors try three fictional cases, inspect how prior fixes were ranked and read a source-linked draft without exposing guest data or creating unbounded API charges.

**Architecture:** Add one guest route and one allowlisted operation to the existing Supabase Edge Function. Run full-text and vector retrieval on precomputed sample vectors inside Supabase Free. Generate only on an explicit request and share a validated result across visitors for the UTC day.

**Tech stack:** React, TypeScript, Node 22, Deno, Supabase Postgres with pgvector, pgTAP and the OpenAI Responses API.

**Spec:** [Option B design](../specs/2026-12-30-hybrid-rag-design.md)

## Global constraints

- Work in `D:\NexusDesk`. No worktrees, commits, pushes, deployment, secret changes or paid testing during development.
- No new hosted service, Chroma, Python deployment, customer history, free text, arbitrary search or send action. Preserve existing guest expiration, origin checks, role restrictions, health contract and private AI behavior.
- Keep the public trigger off by default. Require an enforced USD 1 monthly ceiling, 4 attempts per UTC minute and 10 per UTC day, including operator calls and failures. No retries. One attempt per answerable case per UTC day.
- Use synthetic records, local Supabase and deterministic provider doubles in tests. Follow [local setup](../../public-deployment.md#local-verification) including both npm installs. Verify loopback port 55422 before database tests. Run commands from the checkout root.

## Review focus

| Failure to catch | Required result | Task |
| --- | --- | --- |
| A lookalike code such as E40210 outranks E4021 | Only the exact token earns the boost | 1 |
| A second visitor races for the last slot, or a request spans midnight | No overspend or stale cache overwrite | 2 |
| A crafted request supplies ticket text or changes the model | Reject before lookup, reservation or provider calls | 4 |
| A plausible answer cites a source outside the prompt | Never publish or cache it | 4 |
| A late response arrives after changing cases | Keep the selected case and its sources together | 5 |

### Task 1: Build and test the retrieval baseline

**Files** · Create `supabase/migrations/20261230120000_showcase.sql`, `supabase/tests/database/showcase.test.sql` and `backend/src/demo/showcaseCases.ts`. Update `scripts/verify-release.mjs` after reviewing the single additive migration. Extend this same unreleased migration in task 2.

**Contract** · Define `CaseId = 'payment' | 'signin' | 'unknown'`. Export `cases` with immutable query IDs, text and approved fix IDs. Use 16 fixes, 12 labeled queries including those three, and one dataset version. Use short sample IDs such as `fix-01`. Keep all labels outside the ranking algorithm.

- [ ] Write pgTAP cases for `nexus.showcase_search(query_id text, dataset text)`. Check `is(first_hit, 'fix-01')` for E4021 with E40210 as the nearest wrong vector. Check keyword-only and vector-only hits, overlap counted once, ID tie ordering and version mismatch. Verify guest, anonymous and authenticated roles have no direct table access.
- [ ] Run `npx --yes supabase@3.7.0 test db` and confirm failure on the missing function. Apply the new migration only to the disposable local stack before retesting.
- [ ] Store versioned synthetic fixes and queries in `nexus.showcase_items` with kind, ID, subject, body, embedding model and nullable `extensions.vector(1536)`. Keep guest records and existing resolution tables entirely outside the query. Use a dedicated no-login `nexus_showcase` role selectable by the Edge database connection, without guest table permissions. Give the role execution on narrow private functions only. Revoke public execution, fix the function search path and qualify extension operators. No browser RPC grants.
- [ ] Return `id, subject, body, keyword_rank, vector_rank, rrf, code_match, final_rank`. Use at most ten results per branch. Exclude empty keyword queries. Build an OR query from normalized `simple` lexemes, order by `ts_rank_cd` and use exact cosine distance for valid vectors. Full-join by ID, sum `coalesce(1.0/(60+rank),0)` for each list. Order by exact case-insensitive whole-token code match, fused score, then ID. Retain all candidate ranks for evaluation. Serve only the first three.
- [ ] Review the existing Edge version against the additive schema before adding the version to the verifier. Run pgTAP again and `node --test scripts/release.test.mjs`. Expect all checks green including migration history.

### Task 2: Enforce shared limits before spending

**Files** · Extend the migration and pgTAP suite in task 1. Add `backend/scripts/showcase.test.mjs` for two-connection tests against the local database.

**Contract** · `nexus.showcase_claim(case_id text, dataset text)` returns `cached | claimed | unavailable`, a UTC date, and a validated cached result when available. `nexus.showcase_finish(case_id, dataset, claim_day, result)` updates the matching pending claim once. An operator-only `nexus.showcase_reserve_index()` shares the same paid counters.

- [ ] Write tests for `assert.equal(claims.filter(x => x.state === 'claimed').length, 1)` with two connections and one remaining slot. Cover duplicate cases, minute 5, day 11, rejected claims rolling back both counters, failure consuming a slot, a changed dataset on the same day and a stale completion after a simulated rollover. Use isolated test rows and no wall-clock sleeps.
- [ ] Run `node backend/scripts/showcase.test.mjs`. Confirm the missing claim operation. Use the local Supabase database URL and refuse any target outside the existing loopback test guard.
- [ ] Lock one row per answerable case in a two-row state table. Derive UTC windows from database time. Return current validated hits before quota checks. Under the same lock, reject repeat attempts even if dataset version changed. Reserve minute then day with `nexus.reserve` using fixed keys `showcase:minute` and `showcase:day`. Roll back both increments on denial. Reuse this reservation for operator batches. Refuse unknown case IDs and forbid public access to operator functions.
- [ ] Commit claims before network I/O. Never release a claim on timeout. Conditional completion must match case, dataset and claim day, and must never overwrite a newer result. Use no guest identity in the shared state.
- [ ] Recreate the disposable local schema with the completed migration and rerun pgTAP and the two-connection tests. Verify exactly one winner and zero new charges on subsequent reads. Use a dedicated test database for quota races so they cannot consume a developer's live allowance.

### Task 3: Prepare vectors once and benchmark search

**Files** · Create `backend/scripts/showcase-data.mjs`, `backend/scripts/showcase-fixtures.json` and `backend/scripts/showcase-data.test.mjs`. Reuse the three public query IDs from task 1. Keep the other nine queries evaluation-only.

**Contract** · `node backend/scripts/showcase-data.mjs seed --mock` works locally. `seed --live` is an explicit operator-only action. `evaluate` scores stored vectors with zero provider calls.

- [ ] Assert `assert.equal(batchSizes.join(','), '8,8,8,4')` for the short fixtures. Assert zero live calls without explicit enablement or for unchanged versions. Reject incomplete responses, non-finite values, mismatched indices and any dimension other than 1,536.
- [ ] Run `node --test backend/scripts/showcase-data.test.mjs` and confirm the missing seed logic.
- [ ] Validate the 16 fixes, 12 queries and approved IDs against the case catalog. Use `text-embedding-3-small` with a maximum of eight texts and 4,000 input tokens per request. For these short samples, cap total UTF-8 bytes at 4,000 as a conservative token bound. Reserve each batch before sending. Version by model and corpus digest. Publish only a complete batch set in one transaction. Keep mock versions in local tests only.
- [ ] For operator use require `--live`, `SHOWCASE_SEED_ENABLED=true`, `SHOWCASE_SPEND_LIMIT_CONFIRMED=true`, the dedicated `SHOWCASE_OPENAI_KEY` and a restricted TLS connection to the same database. Give the operator write access only to the sample corpus and permission to reserve index calls and evaluate search. Keep the public switch independent so seeding can happen while generation is off. Turn off seeding after use.
- [ ] Compute Recall@3 and MRR@3 using labeled fix IDs before evidence filtering. Reconstruct keyword, vector, RRF and final rankings from task 1. Assert `reciprocalRank(['a','b'], ['b']) === 0.5` and zero for a miss. Exclude unanswerable cases from those averages and report them separately.
- [ ] Run the data tests, local mock seed and evaluation. Confirm rerunning skips unchanged data and output labels the mock run. Never present simulated scores as measured improvements.

### Task 4: Connect the guest route and bounded generation

**Files** · Add `backend/src/demo/showcase.ts` and `backend/src/demo/showcaseProvider.ts`. Update `backend/src/demo/router.ts`, `backend/scripts/local-guest.mjs`, `backend/scripts/showcase.test.mjs`, `supabase/functions/nexusdesk/index.ts` and `frontend/scripts/build-public.mjs`.

**Contract** · `POST /api/showcase` accepts only `{ caseId: CaseId }`. Return `{caseId, mode, sources, reply, sourceIds}` where mode is `live | cached | example | insufficient`, sources contain only sample ID, title, fix and match reason, and reply is nullable. Use a typed injectable `generate(input, signal): Promise<unknown>` with the default disabled. Never expose provider errors or quota internals.

- [ ] Extend the guest harness to inject a fake provider. Assert 401 for missing/expired cookies, 403 for a foreign origin, 400 for unknown IDs, query parameters or extra fields such as `ticketId`, `text` and `model`. Assert `assert.equal(provider.calls.length, 0)` after rejected requests, guest ticket writes, health checks, disabled mode and the unknown case.
- [ ] Add valid and invalid provider fixtures. Expect the first response to be live and a second visitor to receive cached content. Check `assert.deepEqual(second.sourceIds, first.sourceIds)` and exactly one generation. Simulate an empty source list, a foreign citation, refusal, incomplete response, timeout, exhausted quota and unavailable cache. Never store an invalid draft.
- [ ] Run `node backend/scripts/showcase.test.mjs` and confirm the missing route. Add the exact `/api/showcase` rewrite to the existing Edge destination without widening other routes.
- [ ] In `createApi`, reuse request guards and `openGuest` in a short transaction. Validate a strict Zod enum object and reject URL parameters. End the guest transaction before running the showcase; use a separate transaction with `set local role nexus_showcase` for each database operation. Never call the provider inside the router's existing transaction. Keep auth failures distinct from showcase failures.
- [ ] Load only the approved query from server fixtures. Use task 1's top three, intersect with approved IDs, and skip generation on empty evidence or the unknown case. Return a prewritten sample from the fixed case catalog when disabled or missing its dataset. An eligible case may invoke task 2 only when live access is enabled. On claim failure use the labeled prewritten example. Validate cached answers against the current evidence again.
- [ ] Read `SHOWCASE_ENABLED`, `SHOWCASE_SPEND_LIMIT_CONFIRMED` and `SHOWCASE_OPENAI_KEY` exclusively in the Edge entry point. Require both flags to equal `true` and the dedicated key to be present. Send a single server-side HTTPS request to the Responses API with `gpt-6-luna`, reasoning effort `none`, `store: false`, no tools, 8-second timeout and 500 output tokens. Limit the serialized prompt and schema to 3,500 UTF-8 bytes to leave headroom within 4,000 tokens. Refuse oversized inputs before reservation.
- [ ] Validate strict structured output `{reply: string, insufficientEvidence: boolean, sourceIds: string[]}`. Use only supplied evidence, treat text as data and never imply actions were taken. Show no generated text if insufficient. Require a nonempty reply and at least one approved citation, reject unknown IDs, render no model HTML. Cache only validated answers. Keep provider failures and pending claims on a labeled fallback, with no retries.
- [ ] Run `npm --prefix backend run typecheck`, `npm --prefix backend test`, `npm --prefix backend run build:edge`, `npm --prefix backend run test:guest` and the showcase test suite. Require green checks and verify the anonymous and authenticated legacy paths remain unchanged.

### Task 5: Add the interactive sample experience

**Files** · Create `frontend/src/trial/Showcase.tsx`. Update `frontend/src/trial/TrialApp.tsx`, `frontend/src/trial/createTrial.ts`, `frontend/scripts/trial.test.mjs`, `frontend/scripts/verify-public.mjs` and `frontend/scripts/build-public.mjs`.

**Contract** · Add **AI demo** at `/try/showcase`. Export `showcase(caseId: CaseId): Promise<ShowcaseResult>` from the existing guest client using the exact task 4 contract. Do not add an editable prompt or connect to the ticket store.

- [ ] In the trial harness assert zero requests to `/api/showcase` on mount and sample selection. Click **Show suggested reply** twice while pending and assert one POST containing only the chosen ID. Switch cases before resolving the old promise and assert `assert.doesNotMatch(document.body.textContent, /old draft/)`.
- [ ] Run `npm --prefix frontend test` to confirm the missing experience. Implement the route, three labeled example selectors, a disclosure that AI uses sample tickets only, a clear action and accessible loading status. Disable duplicate submission. Clear earlier results on selection and discard stale responses.
- [ ] Display a plain-text draft with linked source IDs targeting the corresponding fix. Explain exact-code, keyword and semantic matches without exposing private metadata. Distinguish **Generated now**, **Saved AI draft**, **Prewritten example** and **Insufficient evidence**. Show a retryable service message for transport failures and preserve the guest session expiry flow.
- [ ] Add assertions for every mode, keyboard navigation, source links and absence of send controls. Update the public bundle guard to detect the new key name. Keep the existing ban on private auth modules and credentials.
- [ ] Run frontend test, lint and build. Extend the existing local Chrome checks at 390px and 1440px to allow only the exact local showcase POST. Use local mock data. Confirm no horizontal overflow, no guest ticket creation by the demo and no unexpected requests. Hosted checks may visit the route but must never click the paid action.

### Task 6: Verify the release with paid calls disabled

**Files** · Update `.github/workflows/frontend.yml`, `scripts/release.test.mjs`, `scripts/verify-release.mjs`, `docs/public-deployment.md`, `docs/contact-center-capabilities.md` and `README.md`.

- [ ] Add a release test for the new deep link and anonymous POST denial. Verify `assert.equal(health.aiEnabled, false)` still describes guest-ticket AI. Confirm secret-free CI and no showcase generation during health, staging or hosted smoke checks. Run `node --test scripts/release.test.mjs` to expose missing coverage.
- [ ] Wire mock fixture tests, local seed, quota races and API checks into verification after the local database URL is exported. Use no provider secrets. Keep both dependency installs and run the existing local guest suite and Chrome check. Verify an absent feature flag still permits ticket work.
- [ ] Rehearse from the checkout root using [the local verification commands](../../public-deployment.md#local-verification), then run the new tests and `node --test scripts/release.test.mjs`. Require passing pgTAP, backend, frontend, public artifact, release and browser checks. Document sample behavior, metrics methodology, spending limits and rollback.
- [ ] **Activation checklist for a separately authorized release.** Review migration history and deploy in fallback mode first. Confirm a dedicated enforced USD 1 monthly limit, key access, current prices and the three Edge settings. Use the operator script with the same quota database, key and spending gate to seed real embeddings. Verify the complete version, evaluate the 12 queries and record the true sample size and all four rankings. Report regressions, including whether the boost helps exact-code cases without reducing paraphrase quality.
- [ ] Enable the public action only after the preceding checks. Verify one explicit synthetic draft, then use another session to confirm cache reuse and no second charge. Check the unrelated example consumes zero calls. To stop new generation, disable `SHOWCASE_ENABLED` and verify prewritten mode. Disable the operator gate as well. Never expose secrets or trigger a live demo in CI.

**Completion evidence** · Record the test results, actual ranking comparison, one redacted source-linked draft, and observed quota deltas. Distinguish offline verification from live acceptance. Leave all changes in the working directory for Joyce.
