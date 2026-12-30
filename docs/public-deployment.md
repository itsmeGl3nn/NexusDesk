# NexusDesk public beta

The [homepage](https://nexusdesk-ebon.vercel.app/) and [guest workspace](https://nexusdesk-ebon.vercel.app/try/tickets) use a dedicated Vercel build. An allowlisted same-origin API rewrite connects to the Supabase Edge Function. The guest workspace starts empty. Use fictional information only. AI is off. No AWS or OpenAI keys belong in this release.

The Supabase beta supersedes the tab-only trial in the December 21 landing plan. The secure HttpOnly cookie grants access across tabs in the same browser profile. The database enforces a fixed 24-hour window from creation, including for old cookies. Reloading cannot extend it. A legacy expired cookie may require **Retry** once. **Delete workspace** removes the data while access is valid. Clearing cookies or reaching the deadline only ends access. Expired data remains stored pending a separately approved retention policy.

The [guest migration](../supabase/migrations/20261229234402_guest_guardrails.sql) excludes guest tickets from resolution indexing and blocks the AI role from reading existing guest resolutions or vectors. It does not delete historical records.

## Local verification

From the checkout root with Node 22, Docker Desktop, Chrome and Git Bash installed, run the following in PowerShell. The database commands use the local stack. The guest tests require loopback port 55422.

```powershell
npm ci --prefix backend
npm ci --prefix frontend
npm --prefix backend run typecheck
npm --prefix backend test
npm --prefix backend run build:edge
npm --prefix frontend test
npm --prefix frontend run build
node --test scripts/release.test.mjs
npx --yes supabase@3.7.0 start
npx --yes supabase@3.7.0 db push
npx --yes supabase@3.7.0 test db
$env:NEXUS_TEST_DATABASE_URL = (npx --yes supabase@3.7.0 status --output json | ConvertFrom-Json).DB_URL
npm --prefix backend run test:guest
$project = node frontend/scripts/build-public.mjs
node frontend/scripts/verify-public.mjs $project
```

The ordinary Vite build includes the authenticated app. Only the [public build](../frontend/scripts/build-public.mjs) produces the guest-only Vercel output under ignored `tmp/`. The local browser test uses the shared Node handler and exercises ticket creation, editing, notes, simulated calls, audit and deletion. Hosted checks use disposable empty workspaces and write no tickets.

## Release setup

Joyce owns commits and pushes. The [workflow](../.github/workflows/frontend.yml) checks pull requests without deployment secrets. A push to `main` runs verification only until the project ID variable is set. Keep the Vercel project root at the repository root. [vercel.json](../vercel.json) [disables automatic Git deployments](https://vercel.com/docs/project-configuration/git-configuration) so only Actions promotes the prebuilt site.

1. Create a GitHub Actions environment named `nexusdesk-public` restricted to `main`. Scope `VERCEL_TOKEN` to the deployment team and `SUPABASE_ACCESS_TOKEN` to a release identity authorized to apply migrations and deploy functions to this beta. If Vercel protects staged production URLs, supply `VERCEL_AUTOMATION_BYPASS_SECRET` for the staged check only. Keep credentials out of Vite, Git and artifacts.
2. Set repository variables `VERCEL_ORG_ID` and `VERCEL_PUBLIC_URL` (exactly `https://nexusdesk-ebon.vercel.app`). Set `VERCEL_PUBLIC_PROJECT_ID` last from [project settings](https://vercel.com/glenns-projects-bf06577d/nexusdesk/settings). Remove this variable to suspend publishing.
3. Check the [Supabase project](https://supabase.com/dashboard/project/gtnxotjiycufmqywlyrw) is active and a previous Vercel production deployment exists. Review database changes for compatibility with both old and new code. The [release check](../scripts/verify-release.mjs) allows just the recorded migration history and the reviewed final upgrade. Add future migration versions only after review. The check compares version IDs, not arbitrary manual SQL edits.

The [release script](../scripts/release-guest.sh) stages the verified build without assigning the domain, checks migration history before and after applying migrations, then deploys the Edge bundle built from the same commit. The staged check compares the homepage, deep links and assets to the tested bytes. It also checks database availability, the guest policy, matching Edge revision, AI disabled and anonymous ticket denial. A stale main revision, changed domain owner or failed check stops promotion.

After promotion Chrome checks the public URL at desktop and phone widths. On failure the workflow attempts to restore the previous frontend only if the failed candidate owns the domain. Compatible schema and Edge changes remain in place. Repair a backend fault with a reviewed forward release. Inspect the Actions summary and deployment history when recovery fails.

## Scheduled health check

The [health workflow](../.github/workflows/health.yml) sends one read-only request to [the public API](https://nexusdesk-ebon.vercel.app/api/ping) at 00:17, 06:17, 12:17 and 18:17 UTC. It runs only in the public NexusDesk repository. It uses no secrets, checkout, deployment, guest session or model calls. A timeout, redirect, unexpected response or enabled guest AI fails the run.

After the workflow reaches `main`, open [Actions](https://github.com/itsmeGl3nn/NexusDesk/actions/workflows/health.yml) to see results or select **Run workflow** for a manual check. Four scheduled checks per day add at most 124 requests in a 31-day month. [GitHub can delay runs and disables public schedules after 60 days without repository activity](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule). If that happens, select **Enable workflow** in Actions. Monitoring does not guarantee that Supabase will keep a free project active.

## Recovery record

On December 29, 2026, a direct Git deployment of `c6d0f2c` skipped the public build. Vercel returned 404 for both the homepage and API. Supabase was independently inactive. Resuming Supabase and restoring [the previous prebuilt deployment](https://vercel.com/glenns-projects-bf06577d/nexusdesk/9tPBRPtd7PGoWAkuAKu9NENfeuYf) restored service. Both were cloud operations and created no Git commit. Its ten files matched a fresh public build from the checkout at recovery time.

For a repeat outage, check the production alias and deployment source first. A successful root build can still serve 404. If the pages load but the API fails, check Supabase project health and the Edge Function. Wait for `ACTIVE_HEALTHY` after resuming. [Free projects can pause after low activity](https://supabase.com/docs/guides/platform/free-project-pausing).

Verify `/` and `/try/tickets` return the app, `/api/ping` returns 200 with AI disabled and `/api/tickets` with the `x-nexusdesk: workspace` header and no cookie returns 401. After releasing these guards, run `node frontend/scripts/verify-public.mjs https://nexusdesk-ebon.vercel.app` to check the 24-hour cookie and browser flows.
