# NexusDesk public frontend

The [public site](https://nexusdesk-ebon.vercel.app/) opens the synthetic ticket queue. **Try workspace** takes a visitor straight to [the guest workspace](https://nexusdesk-ebon.vercel.app/try/tickets). Ticket edits, notes, simulated calls and audit history live in the current tab. **Reset** restores the samples.

## Build and verify locally

Run these PowerShell commands from the repository root with Node 22 and Chrome installed.

```powershell
npm ci --prefix frontend
npm --prefix frontend test
npm --prefix frontend run build
$project = node frontend/scripts/build-public.mjs
node frontend/scripts/verify-public.mjs $project
```

The normal Vite build includes the public page, the trial and the authenticated workspace. The [public build](../frontend/scripts/build-public.mjs) sets `VITE_PUBLIC_TRIAL_ONLY=true` and produces a fresh Vercel output under ignored `tmp/`. It rejects authenticated client modules and packages only compiled browser assets and routing configuration. It requires no server credentials.

The [browser check](../frontend/scripts/verify-public.mjs) tests both public entry points, ticket creation and editing, notes, call simulation, the audit trail and reset at desktop and phone widths. It rejects unexpected traffic. To check the hosted version, use `node frontend/scripts/verify-public.mjs https://nexusdesk-ebon.vercel.app`.

## Enable GitHub Actions

Joyce controls commits and pushes. The [frontend workflow](../.github/workflows/frontend.yml) can run once it is on GitHub along with the frontend source, scripts and lockfile. Keep the private service configuration and Vercel CLI state out of Git. The workflow does not need an OpenAI key, Supabase credentials or AWS access.

1. In the GitHub repository, enable Actions and confirm the available minutes. Create a deployment environment named `nexusdesk-public` restricted to `main`.
2. In that environment, store a Vercel deployment token in the secret `VERCEL_TOKEN`. Limit the token to the intended Vercel team. Never put a token in the workflow file, a Vite variable or a chat.
3. Set the repository Actions variables `VERCEL_ORG_ID` to the Vercel team ID and `VERCEL_PUBLIC_URL` to `https://nexusdesk-ebon.vercel.app`. Set `VERCEL_PUBLIC_PROJECT_ID` last, using the project ID from the [nexusdesk project settings](https://vercel.com/glenns-projects-bf06577d/nexusdesk/settings). Leaving that variable unset runs verification only.
4. Keep Vercel Git auto-deployments disconnected. Pull requests run checks without release secrets. On a push to `main`, the workflow rechecks the branch head before staging and promotion and publishes the same files that passed local browser tests.

The public project must already have a working production deployment. If a release fails after taking the domain, the workflow attempts to restore the previous deployment and verifies its ID. Inspect the Actions summary and Vercel deployment history if the automatic restore fails. To pause publishing, remove `VERCEL_PUBLIC_PROJECT_ID`. The current deployment stays online.

## OpenAI configuration

The public trial always uses sample results. The private AI service reads `OPENAI_API_KEY` from its own ignored `ai-service/.env` or its server environment. The [example](../ai-service/.env.example) has an empty key. Leave `AI_ENABLED=false` while setting up access, spending controls and service authentication. This Vercel project serves static files and has no place for an OpenAI key.
