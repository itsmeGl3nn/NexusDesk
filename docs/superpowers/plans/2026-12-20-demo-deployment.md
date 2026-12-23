# NexusDesk demo and continuous delivery implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a second, isolated deployment of the existing workspace on Vercel and Supabase with automatic tested releases from GitHub.

**Architecture:** Keep Lambda and local Compose entry points. Share service logic between explicitly constructed AWS and demo adapters. Deploy the React build with one Node function and deploy the Python API separately.

**Tech Stack:** Node 22, TypeScript, Vite, FastAPI, Python 3.12, Supabase Auth, Postgres, pgvector, Vercel Hobby and GitHub Actions.

**Spec:** [Approved design](../specs/2026-12-20-demo-deployment-design.md). The public landing page is independent of this plan.

## Global Constraints

- Work in `D:\NexusDesk`. Preserve the pending escalation edits and current AWS defaults. Joyce owns every commit and push. Leave changes unstaged.
- Use synthetic records and mocks. No external deployment, paid resources, account changes or live OpenAI usage during implementation.
- Never mix identity, data, credentials, vectors or sessions between deployments. No dual writes. Preserve each existing HTTP contract except demo-specific auth and disabled signup.
- Keep public entry points, browsers, test output and build artifacts free of secrets. External release activation needs configured projects, billing limits and operator authorization.

## Review Focus

- A client replays a revoked or inactive user's bearer token. Reject access even if its signature and expiry are valid.
- An agent changes a ticket's tenant, assignee or pagination token. No cross-tenant reads, writes or partial audit entries result.
- A delayed embedding completes after reopen, delete, edit or closure. Preserve only the current eligible resolution.
- Multiple short-lived workers race for the final quota slot. Authorize one provider request.
- The web release fails after Python promotion. Restore the prior verified deployment pair without undoing compatible database changes.

---

## File boundaries and order

Keep `backend/src/module` as the source of ticket, call, note and role rules. Put Postgres integrations and HTTP composition in `backend/src/demo`, with Lambda exports still under their existing paths. Put schema changes in `supabase/migrations`, Python adapters under `ai-service/app/services`, browser session parsing in `frontend/src/services`, and release-only code under `scripts`. Run each failing test before its change. Record the passing check for Joyce in place of a commit.

### Task 1. Isolated Postgres schema

**Files:** Create `supabase/config.toml`, `supabase/migrations/20261221080529_nexusdesk_core.sql` and `supabase/tests/database/demo.test.sql`.

**Interfaces:** An unexposed `nexus` schema with tenants, profiles, tickets, notes, calls, audit, revoked sessions, rate buckets and resolution vectors. Each tenant-owned object uses `(tenant_id, id)`. Profiles bind a unique Auth subject. Define restricted roles `nexus_api` and `nexus_ai` without passwords in source. Use `vector(1536)`, versioned by resolution revision, model and document version.

- [ ] Add pgTAP assertions `ok(not has_schema_privilege('anon', 'nexus', 'usage'))`, identical for `authenticated`, and `ok(not has_table_privilege('nexus_api','nexus.audit','UPDATE'))`. Assert tenant-crossing references fail and deleting a ticket removes its vector.
- [ ] Run `supabase test db` against a disposable local stack. Expect missing schema failures.
- [ ] Implement additive SQL, disabled public signup, tenant constraints, transactional resolution invalidation and a bounded atomic counter `nexus.reserve(bucket text, window_start timestamptz, ceiling int) returns boolean`. No login credentials in migrations. Restrict access and revoke default grants.
- [ ] Rebuild the disposable schema and run `supabase test db`. Expect all assertions to pass.

### Task 2. Shared ticket, call and note behavior

**Files:** Refactor `backend/src/module/ticket/ticket.service.ts`, `ticket.repository.ts`, `backend/src/module/log/log.service.ts` and `backend/src/module/call/call.service.ts`. Create `backend/src/demo/db.ts`, `tickets.ts`, `activity.ts`, service factories alongside existing AWS bindings and `backend/scripts/demo-data.test.mjs`. Update backend package manifests.

**Interfaces:** Service factories `createTicketService(store, ai)` and `createActivityService(store)` return existing operation signatures. Pass plain `AuditInput` objects to storage. Keep AWS transaction construction in AWS adapters. Demo repositories use a small server-side pool and a single client per transaction.

- [ ] Assert `await assert.rejects(staleWrite, TicketConflictError)`, `assert.deepEqual(await readOtherTenant(), [])` and `assert.equal(await auditCount(), before)` after an injected rollback. Test ticket assignment, status, filters, cursor scope, note ownership, double call termination and immutable logs.
- [ ] Run `node backend/scripts/demo-data.test.mjs`. Expect missing adapter failures.
- [ ] Implement parameterized tenant-scoped reads, owner checks and versioned writes. Keep existing Lambda exports and domain errors. Commit each mutation and its audit together. Preserve the conditional AI save against concurrent edits.
- [ ] Run the new suite, `npm --prefix backend test`, `npm --prefix backend run typecheck` and `npm --prefix backend run build`. Require both providers' cases to pass.

### Task 3. Invite-only identity and API routing

**Files:** Create `backend/src/demo/auth.ts`, `users.ts`, `router.ts`, `backend/scripts/seed-demo.mjs`, `backend/scripts/demo-http.test.mjs`, `api/index.ts` and `vercel.json`. Reuse `backend/src/core/auth/roles.ts` and existing request schemas.

**Interfaces:** `handle(request: Request): Promise<Response>` maps same-origin `/api` routes to the services. Supply `{accessToken, refreshToken, expiresIn, user}` for demo login and refresh. `user` comes from the active profile and uses the browser's `User` shape.

- [ ] Assert `assert.equal(revoked.status, 401)`, `assert.equal(inactive.status, 403)` and `assert.equal(otherTenant.status, 404)`. Test each registration alias, repeated seed, profile creation rollback, role changes, authorization across every business route, throttling and invalid JSON.
- [ ] Run `node backend/scripts/demo-http.test.mjs` and verify the missing router failure.
- [ ] Implement server-only Auth calls and authoritative membership checks. Verify session identity before use, revoke sessions on logout and enforce request limits in Postgres. Disable registration and confirmation in the demo. Seed exactly two synthetic tenants with role fixtures from operator-only credentials. Route API paths ahead of the SPA fallback, including unknown API paths returning JSON 404.
- [ ] Run the HTTP suite against local Supabase and the Task 2 checks. Require no AWS endpoint or credentials in the demo process.

### Task 4. Browser sessions

**Files:** Modify `frontend/src/services/authService.ts`, `session.ts`, `frontend/src/store/authStore.ts`, `frontend/.env.example` and `frontend/scripts/auth.test.mjs`.

**Interfaces:** Use `VITE_AUTH_PROVIDER=supabase` only at demo build time. Keep Cognito as default. Demo access tokens have a subject and expiry. Use the server profile returned in Task 3 for display and `GET /me` for revalidation. Do not synthesize an ID token.

- [ ] Test `session.user.role === 'supervisor'` from a matching profile, rejection of mismatched subject, expiry, cross-provider storage and a late 401 after a new login. Verify both storage choices and logout.
- [ ] Run `npm --prefix frontend test` and observe the missing demo session failure.
- [ ] Implement explicitly separated session parsing and cache keys. Keep the current request interceptor and stale-response checks. Reset ticket state when identity changes.
- [ ] Run the frontend tests and production builds in both modes. Check that no server key is in the generated JavaScript.

### Task 5. Python retrieval and bounded AI calls

**Files:** Update `ai-service/app/config.py`, `dependencies.py`, `services/rag_service.py`, `services/openai_service.py`, `requirements.txt` and `backend/src/module/ticket/ticket.ai.ts`. Add `ai-service/app/services/postgres.py`, `ai-service/requirements-demo.txt`, `ai-service/scripts/reindex.py`, `ai-service/tests/test_demo.py` and `ai-service/tests/test_postgres.py`.

**Interfaces:** Keep `RagService` method signatures for both adapters. Demo SQL filters candidates before cosine ordering, joins current resolution revisions, and excludes the active ticket. `reserve_call() -> None` raises `AIUnavailable` when disabled, unconfirmed, exhausted or unavailable.

- [ ] Assert `len(authorized) == 1` for two concurrent reservations at one remaining slot. Assert `history == []` after reopen, edit or delete, and one unchanged vector after closing. Test a stale index response, mixed customers and tenants, and that a disabled gate makes zero provider calls.
- [ ] Run `python -m pytest -q tests/test_demo.py tests/test_postgres.py` in `ai-service` against disposable Postgres. Expect missing module failures.
- [ ] Lazy-load Chroma only in its original path. Gate every demo embedding and generation at the provider boundary. Require explicit approved model, quota, spend-limit confirmation and internal token. Use a pooled TLS connection and 6-second provider timeout, 9-second demo AI request timeout, shared 22-second AI budget per ticket mutation and zero automatic retries. Preserve existing AWS behavior. Bound reindexing by tenant and a required maximum. Include tokenizer data in the demo package.
- [ ] Run `python -m pytest -q` with both dependency sets, then the demo suite in isolation without Chroma. Run the backend tests with slow and failed AI. Require successful manual ticket edits when AI fails.

### Task 6. CI and release rehearsal

**Files:** Add `.github/workflows/demo.yml`, `scripts/check-handlers.mjs`, `scripts/build-demo.mjs`, `scripts/demo.smoke.spec.ts`, `scripts/release.mjs`, `scripts/release.test.mjs`, root package manifests and `docs/demo-deployment.md`. Update `README.md` and ignore local release output.

**Interfaces:** `build-demo.mjs` prepares allowlisted web and Python project directories for Vercel. `release({sha, ...dependencies})` orchestrates deployment through injected operations, allowing a no-cloud CLI simulation. Record IDs and status, never secrets.

- [ ] Exercise a disposable Supabase instance and a local API with synthetic accounts. Assert that direct navigation to the ticket page redirects unauthenticated users, authorized users can create and resolve a case, and a supervisor sees its audit. Test each release failure using `assert.deepEqual(restored, expectedProjects)` and verify stale revisions, PRs and failed checks cause zero deployments.
- [ ] Run `node --test scripts/release.test.mjs` and the local browser suite. Confirm missing release and packaging commands fail first.
- [ ] Implement Node 22 and Python 3.12 Linux CI on PRs and pushes to main. Use clean locked installs, the suites above, local Supabase migrations, SAM validation, all declared handler exports and headless browser checks. Never expose release secrets to PR jobs.
- [ ] Serialize gated main releases. Compare the current main SHA, verify previous deployment IDs, build both projects, check schema drift and apply only approved compatible migrations. Stage production builds without aliasing. Smoke-test and promote AI then web, including protected route denial and a restricted read. On failure restore only affected projects, or disable access on first failure. Document first-run setup, verification, quota controls, environment separation and recovery.
- [ ] Run `node --test scripts/release.test.mjs`, `node scripts/check-handlers.mjs`, `npm run test:demo` and workflow lint. Check `git diff --check` and inspect untracked files. Record any Docker, hosted setup or rollback checks that need a configured environment. Never infer a real deployment from a mocked release.
