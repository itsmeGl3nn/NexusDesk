# NexusDesk public beta

The [homepage](https://nexusdesk-ebon.vercel.app/) and [guest workspace](https://nexusdesk-ebon.vercel.app/try/tickets) use a dedicated Vercel build. An allowlisted same-origin API rewrite connects to the Supabase Edge Function. The guest workspace starts empty. Use fictional information only. Guest ticket AI stays off. The separate sample showcase defaults to prewritten examples. Keep secrets out of Vercel frontend assets, Git and CI.

The Supabase beta supersedes the tab-only trial in the December 21 landing plan. The secure HttpOnly cookie grants access across tabs in the same browser profile. The database enforces a fixed 24-hour window from creation, including for old cookies. Reloading cannot extend it. A legacy expired cookie may require **Retry** once. **Delete workspace** removes the data while access is valid. Clearing cookies or reaching the deadline only ends access. Expired data remains stored pending a separately approved retention policy.

The [guest migration](../supabase/migrations/20261229234402_guest_guardrails.sql) excludes guest tickets from resolution indexing and blocks the AI role from reading existing guest resolutions or vectors. It does not delete historical records.

## Local verification

From the checkout root with Node 22, Docker Desktop, Chrome and Git Bash installed, run the following in PowerShell. The database commands use the local stack. The guest tests require loopback port 55422.

```powershell
npm ci --prefix backend
npm ci --prefix frontend
npm --prefix backend run typecheck
npm --prefix backend test
node --test backend/scripts/showcase-data.test.mjs backend/scripts/showcase-provider.test.mjs
npm --prefix backend run build:edge
npm --prefix frontend test
npm --prefix frontend run build
node --test scripts/release.test.mjs
npx --yes supabase@3.7.0 start
npx --yes supabase@3.7.0 db push --local
npx --yes supabase@3.7.0 test db
$env:NEXUS_TEST_DATABASE_URL = (npx --yes supabase@3.7.0 status --output json | ConvertFrom-Json).DB_URL
npm --prefix backend run test:guest
node backend/scripts/showcase-data.mjs seed --mock
node backend/scripts/showcase-data.mjs evaluate --mock
node backend/scripts/showcase.test.mjs
$project = node frontend/scripts/build-public.mjs
node frontend/scripts/verify-public.mjs $project
```

The ordinary Vite build includes the authenticated app. Only the [public build](../frontend/scripts/build-public.mjs) produces the guest-only Vercel output under ignored `tmp/`. The local browser test uses the shared Node handler and exercises ticket creation, editing, notes, simulated calls, audit and deletion. Hosted checks use disposable empty workspaces and write no tickets.

## Optional live showcase

Release with live mode disabled first. The fallback and all automated checks work without an API key. Use a disposable local Supabase database for mock tests. The quota test refuses existing showcase usage and clears its own reservations. Keep mock data off the hosted database.

1. Create a dedicated [OpenAI API key](https://platform.openai.com/api-keys) and confirm billing, model access and an **enforced USD 1 monthly limit** on the dedicated project or key. A budget alert alone is insufficient. [Enforcement may lag](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform). If the ceiling is unavailable, keep seeding and generation off. The confirmation flags are operator attestations. NexusDesk cannot read your account's limit.
2. After migration, give an operator-only database login permission to set role `nexus_showcase_seed`. Use a verified TLS Postgres URL without query parameters in the operator's private `SHOWCASE_SEED_DATABASE_URL`. Use the same Supabase database as the Edge Function. Never use this login in the browser. Set `SHOWCASE_OPENAI_KEY`, `SHOWCASE_SPEND_LIMIT_CONFIRMED=true` and `SHOWCASE_SEED_ENABLED=true` only in that operator process. Do not paste secrets into command history.
3. Run `node backend/scripts/showcase-data.mjs seed --live` once. It embeds 16 synthetic fixes and 12 queries with `text-embedding-3-small` in four batches. The script skips unchanged datasets. It writes only after all batches succeed. Run `node backend/scripts/showcase-data.mjs evaluate --live` to compare keyword, dense, fused and final results from stored vectors without model calls. Remove the operator secrets and disable seeding after use.
4. Review the ten answerable queries using Recall@3 and MRR@3 before filtering for approved sources. Inspect both unanswerable cases separately. Confirm payment and sign-in each have an approved source in the top three. Report regressions and sample size. Mock vectors only test the plumbing.
5. In [Supabase Edge Function secrets](https://supabase.com/docs/guides/functions/secrets), set the dedicated `SHOWCASE_OPENAI_KEY` and `SHOWCASE_SPEND_LIMIT_CONFIRMED=true`. Set `SHOWCASE_ENABLED=true` last. The server uses `gpt-6-luna` with structured output, a 500-token output limit and an eight-second timeout. No browser model selection or text input is accepted.
6. Try a single case in two sessions. Expect **Generated now** then **Saved AI draft**. Confirm the second request and the unrelated case consume no new provider calls. A failed first attempt leaves that case on prewritten answers for the day. If the attempt crossed midnight, retry verification with a fresh UTC window.

The app reserves at most four paid attempts per UTC minute and ten per UTC day across indexing and generation. The two answerable cases each allow one generation attempt per UTC day across all users. Failed calls count and never retry automatically. Inspect the two `showcase:minute` and `showcase:day` rows in `nexus.rate_buckets` with operator access. Keep their values intact. The health field `aiEnabled: false` refers to guest tickets. It is independent of the sample switch.

**Rollback** — Set `SHOWCASE_ENABLED=false`, disable operator seeding and remove the dedicated key from Edge secrets. Revoke the key in OpenAI if necessary. Confirm the payment case shows **Prewritten example**. Manual guest work remains available.

## Release setup

Joyce owns commits and pushes. The [workflow](../.github/workflows/frontend.yml) checks pull requests without deployment secrets. A push to `main` runs verification only until the project ID variable is set. Keep the Vercel project root at the repository root. [vercel.json](../vercel.json) [disables automatic Git deployments](https://vercel.com/docs/project-configuration/git-configuration) so only Actions promotes the prebuilt site.

1. Create a GitHub Actions environment named `nexusdesk-public` restricted to `main`. Store a [project-scoped Vercel token](https://vercel.com/docs/accounts/access-tokens) for `nexusdesk` as the environment secret `VERCEL_TOKEN`. Set `SUPABASE_ACCESS_TOKEN` to a release credential authorized to apply migrations and deploy functions to this beta. If Vercel protects staged production URLs, supply `VERCEL_AUTOMATION_BYPASS_SECRET` for the staged check only. Keep credentials out of variables, Vite, Git and artifacts.
2. Set repository variables `VERCEL_ORG_ID` and `VERCEL_PUBLIC_URL` (exactly `https://nexusdesk-ebon.vercel.app`). Set `VERCEL_PUBLIC_PROJECT_ID` last from [project settings](https://vercel.com/glenns-projects-bf06577d/nexusdesk/settings). Remove this variable to suspend publishing.
3. Check the [Supabase project](https://supabase.com/dashboard/project/gtnxotjiycufmqywlyrw) is active and a previous Vercel production deployment exists. The [release check](../scripts/verify-release.mjs) requires the core and guest workspace migrations. It allows the guest guardrails and showcase upgrades to be pending in order, or only the showcase upgrade. After migration, all four versions must match before Edge deploys. Review future versions separately. This check compares version IDs and cannot detect manual SQL edits.

The [release script](../scripts/release-guest.sh) stages the verified build without assigning the domain, checks migration history before and after applying migrations, then deploys the Edge bundle built from the same commit. The staged check compares the homepage, deep links and assets to the tested bytes. It also checks database availability, the guest policy, matching Edge revision, AI disabled and anonymous ticket denial. A stale main revision, changed domain owner or failed check stops promotion.

The CLI stages the build. The script uses Vercel's team-qualified project endpoints for [promotion](https://vercel.com/docs/rest-api/projects/point-production-traffic-to-a-given-deployment) and [rollback](https://vercel.com/docs/rest-api/projects/point-production-traffic-to-a-previous-production-deployment-by-id), then checks which deployment owns the public domain. CLI 68.3.0 requests `/v2/user` for both commands, which returns 404 with a project-scoped token.

After promotion Chrome checks the public URL at desktop and phone widths. On failure the workflow attempts to restore the previous frontend only if the failed candidate owns the domain. Compatible schema and Edge changes remain in place. Repair a backend fault with a reviewed forward release. Inspect the Actions summary and deployment history when recovery fails.

## Scheduled health check

The [health workflow](../.github/workflows/health.yml) sends one read-only request to [the public API](https://nexusdesk-ebon.vercel.app/api/ping) at 00:17, 06:17, 12:17 and 18:17 UTC. It runs only in the public NexusDesk repository. It uses no secrets, checkout, deployment, guest session or model calls. A timeout, redirect, unexpected response or enabled guest AI fails the run.

After the workflow reaches `main`, open [Actions](https://github.com/itsmeGl3nn/NexusDesk/actions/workflows/health.yml) to see results or select **Run workflow** for a manual check. Four scheduled checks per day add at most 124 requests in a 31-day month. [GitHub can delay runs and disables public schedules after 60 days without repository activity](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule). If that happens, select **Enable workflow** in Actions. Monitoring does not guarantee that Supabase will keep a free project active.

## Recovery record

On December 29, 2026, a direct Git deployment of `c6d0f2c` skipped the public build. Vercel returned 404 for both the homepage and API. Supabase was independently inactive. Resuming Supabase and restoring [the previous prebuilt deployment](https://vercel.com/glenns-projects-bf06577d/nexusdesk/9tPBRPtd7PGoWAkuAKu9NENfeuYf) restored service. Both were cloud operations and created no Git commit. Its ten files matched a fresh public build from the checkout at recovery time.

For a repeat outage, check the production alias and deployment source first. A successful root build can still serve 404. If the pages load but the API fails, check Supabase project health and the Edge Function. Wait for `ACTIVE_HEALTHY` after resuming. [Free projects can pause after low activity](https://supabase.com/docs/guides/platform/free-project-pausing).

Verify `/` and `/try/tickets` return the app, `/api/ping` returns 200 with AI disabled and `/api/tickets` with the `x-nexusdesk: workspace` header and no cookie returns 401. After releasing these guards, run `node frontend/scripts/verify-public.mjs https://nexusdesk-ebon.vercel.app` to check the 24-hour cookie and browser flows.
