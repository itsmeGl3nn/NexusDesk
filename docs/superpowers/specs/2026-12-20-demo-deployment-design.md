# NexusDesk personal demo and continuous delivery

Approved by Joyce · 20 December 2026

## Purpose and decisions

Joyce chose Option A for a personal, noncommercial demo with synthetic tickets and OpenAI API credits. Keep AWS and ChromaDB usable for future deployments. Include CI/CD. Target zero recurring infrastructure spend within free allowances. Deploy the demo automatically after checks pass on a push to `main`.

The demo should support login, ticket creation and updates, triage, sentiment, escalation on edits, resolution search, notes, simulated calls, assignment and audit history. Keep current role and tenant boundaries. Preserve existing AI endpoints for trusted callers. Leave future features, real customer data, live telephony, scheduled rescoring and migration of existing records out of this release.

## Approaches

| Option | Trade-off |
| --- | --- |
| A. Vercel Hobby and Supabase Free | Selected. Reuses TypeScript and Python. Requires HTTP, identity, storage and retrieval adapters. |
| B. Supabase Edge Functions | Consolidates services but requires porting Python logic or hosting it separately. |
| C. Render Free and Neon | Supports containers but idle startup delays conflict with short AI deadlines. Authentication requires separate integration. |

## Two independent deployments

Keep one checkout and shared business rules. Select adapters through separate build entry points and server configuration. Never select providers from request data. Missing credentials fail closed for the affected service. Never fall back to another environment or write to both databases.

| Component | Hosted demo | Existing path |
| --- | --- | --- |
| Web and API | Vite static build and Node.js Functions in one Vercel project | Existing Vite proxy, API Gateway and Lambda |
| Identity and data | Supabase Auth and Postgres | Cognito and DynamoDB |
| AI | Second Vercel project running FastAPI with pgvector | Existing FastAPI container with ChromaDB |
| Delivery | GitHub Actions after passing checks | Existing manual SAM and Floci commands |

Retain the existing defaults for local development, SAM, Compose and Chroma. Keep AWS resources, deployment scripts, tests and documents usable. No AWS provisioning, data synchronization, automatic failover or extra branch. Future AWS use involves deploying that stack with its own credentials and data. Returning to it does not transfer demo accounts or tickets.

## Application boundaries

- Serve the React app with same-origin `/api/*` routes handled first. Route other browser deep links to the SPA. Preserve the existing response shapes and errors for business operations. Use one Node router for the demo. Keep Lambda exports intact. Move AWS initialization and DynamoDB-specific writes out of shared code, including audit, call and user operations.
- Seed synthetic users and tenants through a separate, repeatable operator command. Disable public signup in Supabase and all three tenant registration aliases for the demo. Preserve authenticated admin user management. Use a separate browser session adapter for Supabase. Current UI reads Cognito groups and ID tokens. Load demo roles from a verified profile, preserve remember-me and logout behavior, and isolate stored sessions by deployment. Verify token, session revocation, active membership and role on every protected request. Record revoked sessions until access tokens expire.
- Keep tables inaccessible to direct browser clients. Use server-only credentials, tenant-scoped queries, composite tenant keys and restricted database roles. Apply access policies to exposed schemas. Preserve atomic audit writes, conditional updates, pagination boundaries and assignment rules. Compensate for failures between Auth and profile creation. Do not store credentials in logs or Vite variables.
- Split Python dependency sets so the demo can load without Chroma and the existing path without pgvector. Package tokenizer data at build time. Verify the Vercel bundle fits before release. Use a pooled Postgres connection. Require TLS and a server-only bearer token for every AI operation. Only Python receives the OpenAI key. A public health response must reveal no secrets and incur no AI charge.
- Keep separate same-customer and other-customer searches, constrained to the authorized tenant. Use cosine similarity with `text-embedding-3-small`, model and document version tags, and a tenant/ticket key. Invalidate demo vectors transactionally on deletion, reopening or relevant edits. Only accept embeddings for the current resolution version. Restrict reads to current eligible resolutions. Rebuild missing vectors through an explicit, bounded operator job. Leave Chroma collections alone.
- Keep AI off until explicitly enabled for the demo. Validate a supported replacement for the deprecated default generation model before live use. Enforce a server-side daily call quota across instances and rate-limit sign-in and ticket operations. Reserve quota before provider calls. Configure an enforced project spending limit before enabling paid requests. Keep provider deadlines below API deadlines and total request time below the browser's 30 seconds. Commit ticket changes before AI calls. Return the saved ticket on AI failure and reject late updates to superseded versions.

### Retrieval and spending boundaries

Keep resolution search behind the existing trusted service API. No new search screen is in scope. Resolved and closed tickets with a current resolution remain eligible because closing a ticket preserves its accepted resolution. A status-only transition from resolved to closed should reuse the embedding. Reopened tickets must disappear from search until resolved again.

If the OpenAI project cannot enforce a spending limit, leave live calls disabled and retain manual ticket workflows. A daily request count alone cannot bound token spend. Apply the same gate to vector rebuilds and embeddings. CI uses synthetic results regardless of runtime settings.

## CI/CD

Use GitHub Actions on standard Linux runners. Joyce retains all commits and pushes. A read-only Git check confirmed that the remote is accessible and its default branch is `main`. No workflows exist in this checkout. Confirm Actions permissions and available minutes before activation. Keep paid usage disabled. Do not run costly cloud resources in tests.

1. On pull requests and pushes to `main`, run clean Node 22 installs from frontend and backend lockfiles. Run frontend tests and build, backend typecheck, tests and build, SAM validation and a handler export check. Run Python 3.12 tests with mocked OpenAI and local Chroma. Test the demo build without AWS configuration or Chroma installed.
2. Apply versioned migrations to disposable local Supabase with pgvector. Exercise both tenant and role boundaries, login/logout, ticket updates, audit consistency, vector lifecycle and AI failures. Smoke-test browser deep links and a synthetic ticket lifecycle. Never give pull requests deployment secrets, production data or live AI access. No automatic public previews.
3. Only a successful push build for the current `main` revision may deploy. Serialize releases, skip superseded revisions and disable duplicate Vercel Git deployments. Use separate scoped release secrets for Vercel and Supabase. Keep runtime keys in project environments. Never publish secret-bearing build output as artifacts.
4. Prebuild both Vercel projects for the same commit. Apply reviewed backward-compatible Supabase migrations first. Stop on drift or failure. Destructive changes require separate review and manual execution. Deploy FastAPI first and check health and unauthorized access. Then deploy the web/API project. Keep adjacent versions compatible during rollout.
5. Smoke-test the deployed login page, deep links, API health and access denial. Use a restricted synthetic account to check authenticated reads without spending credits. Record commit and deployment IDs. On failure stop promotion, restore affected projects to the previous verified pair and retain compatible schema additions. For a first release with no prior version, disable failed deployment access. Repair schema through a reviewed forward migration. No AWS deployment credentials in Actions.

## Acceptance and remaining choices

Release only when both paths pass their automated checks, the demo runs without AWS or Chroma, and a failed check prevents deployment. Verify a rollback rehearsal and the existing Floci/Chroma flow on Docker before claiming end-to-end parity. A live OpenAI pilot requires separate authorization and an agreed budget. Free services may pause or reach quota. Avoid paid upgrades and allow the demo to stop at limits.

The builder may choose libraries, adapter names, schema details, cache strategy and workflow file layout. Verify both Vercel projects during setup. No cloud changes are authorized by this document alone.

## References

- [Vercel external CI/CD](https://vercel.com/docs/git/external-pipelines) and [function limits](https://vercel.com/docs/functions/limitations)
- [Supabase environment management](https://supabase.com/docs/guides/deployment/managing-environments), [pgvector](https://supabase.com/docs/guides/database/extensions/pgvector) and [free allowances](https://supabase.com/pricing)
- [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) and [OpenAI model retirements](https://developers.openai.com/api/docs/deprecations)
