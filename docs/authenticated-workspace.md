# Authenticated workspace reference

This guide covers the AWS application and its local Floci environment. Start with the [Floci setup guide](../FLOCI.md) to install prerequisites, deploy the backend, launch the frontend and create a local administrator. The [public guest workspace](public-deployment.md) has a separate API and database.

## Frontend and authentication

| Browser route | Purpose |
|---|---|
| `/login` | Email/password login with remember-me support |
| `/dashboard` | Ticket dashboard within the shared header/sidebar layout |
| `/contact` | Authenticated contact form that creates a ticket |
| `/tickets` | Ticket table, filters, selection, and editable detail panel |
| `/calls` | Saved simulated calls and end-call controls |
| `/audit` | Tenant audit logs for admins and supervisors |

The contact form sends `POST /ticket` through the API service with the signed-in
user's access token. The backend assigns the tenant from the authenticated
identity. The public beta stores tickets separately in Supabase. The ticket detail panel uses
`PUT /ticket/{id}` to save descriptions and valid status transitions.
Resolving a ticket requires a resolution.

Axios uses `VITE_API_URL`, normally `/api` for local development. Vite reads
`BACKEND_API_URL` for the proxy target. `start-ui.ps1` resolves this from the
stack. `.env.example` documents frontend variables. Restart Vite after changing
environment variables. Browser-visible `VITE_*` values must not contain secrets.

Login stores Cognito tokens in session storage, or local storage when
**Remember me** is selected. The app restores valid sessions, removes malformed
or expired records, and checks expiry on focus and with an expiry timer. Logout
calls `POST /auth/logout` to revoke Cognito sessions, then clears the session
and ticket cache and returns to the login page. If the API is unavailable,
logout shows an error so revocation can be retried. Responses
from an earlier session cannot repopulate its ticket data or cancel a newer
login. JWT decoding restores UI state. The backend verifies signatures and
permissions on protected requests.

## Architecture

```mermaid
flowchart LR
    Browser[React 19 + TypeScript + Vite]
    Proxy[Vite /api proxy]
    Gateway[API Gateway REST API]
    Lambda[TypeScript Lambda handlers]
    Cognito[Cognito user pool]
    Data[(DynamoDB tenant records)]
    AI[Optional Python AI service]
    OpenAI[OpenAI API]
    Chroma[(ChromaDB)]

    Browser --> Proxy --> Gateway --> Lambda
    Lambda --> Cognito
    Lambda --> Data
    Lambda -. ticket analysis and indexing .-> AI
    AI --> OpenAI
    AI --> Chroma
```

Floci hosts local API Gateway, Lambda, Cognito, DynamoDB, CloudFormation, and
S3 resources. AWS SAM describes the deployment in
[`infrastructure/template.yaml`](../infrastructure/template.yaml). The root Compose
file defines Floci, the Python AI service, and ChromaDB. The backend deploy
script starts only Floci. Start AI separately with
`docker compose up -d --build ai-service chroma`. AI is disabled until configured.

| Layer | Current implementation |
|---|---|
| Frontend | React 19, TypeScript, Vite, React Router, Axios, Zustand |
| UI | Tailwind CSS, Lucide icons, MUI |
| API | TypeScript, AWS Lambda, API Gateway, esbuild, AWS SAM |
| Authentication | Cognito email/password login and JWT verification |
| Data | DynamoDB Users, Tickets, Tenants, Calls, and Logs tables |
| Attachments | S3 bucket provisioned by SAM |
| Local AWS services | Floci at `http://localhost:4566` |
| AI service | Python/FastAPI, OpenAI generation/embeddings, ChromaDB retrieval |

Tenant-owned records use a `TENANT#<tenantId>` partition key and entity sort
keys such as `USER#<userId>` and `TICKET#<ticketId>`. Tickets carry customer
name/email, subject, description, status, timestamps, and an optional resolution.
Users carry email, first/last name, role, and status. Cognito manages passwords.
The Calls table stores simulated call lifecycles. Logs stores ticket notes and
immutable audit records. Ticket, call, note, tenant, and user writes include
their audit records in the same DynamoDB transaction.

## REST API

Paths below are relative to the deployed API endpoint. With Vite running, prefix
them with `http://localhost:5173/api`. Authentication uses
`Authorization: Bearer <accessToken>`.

| Method | Path | Access / behavior |
|---|---|---|
| GET | `/ping` | Public health check |
| POST | `/tenants/register` | Public tenant and initial administrator registration |
| POST | `/auth/login` | Public email/password login. Returns Cognito tokens |
| POST | `/auth/signup` | Alias for creating a new tenant and its administrator |
| POST | `/auth/register` | Alias for creating a new tenant and its administrator |
| POST | `/auth/logout` | Authenticated Cognito global sign-out |
| POST | `/auth/confirm` | Public signup confirmation |
| POST | `/auth/refresh` | Public refresh-token exchange |
| GET | `/me` | Authenticated caller's profile |
| POST | `/users` | Admin creates a user |
| GET | `/users` | Supervisor/admin lists tenant users |
| GET | `/users/{userId}` | Supervisor/admin tenant user lookup |
| PATCH | `/users/{userId}` | Admin updates a tenant user |
| POST | `/tickets` | Authenticated ticket creation |
| GET | `/tickets` | Authenticated tenant ticket list |
| GET | `/tickets/{ticketId}` | Authenticated ticket detail |
| PATCH | `/tickets/{ticketId}` | Authenticated ticket update |
| POST | `/ticket` | Alias for ticket creation |
| GET | `/ticket/{id}` | Alias for ticket detail |
| PUT | `/ticket/{id}` | Alias for ticket update |
| DELETE | `/ticket/{id}` | Supervisor/admin ticket deletion |
| POST | `/call` | Start and persist a simulated call for a ticket |
| GET | `/calls` | Tenant call list with pagination and optional ticket filter |
| PUT | `/call/{id}` | End own call. Supervisors/admins can end tenant calls |
| POST / GET | `/notes` | Create/list ticket notes with pagination |
| PUT / DELETE | `/notes/{id}` | Owner or supervisor/admin edits/deletes a note |
| GET | `/logs` | Supervisor/admin tenant audit list with pagination |
| POST | `/logs` | Supervisor/admin manually records a labeled audit event |

Create-ticket bodies contain `customerName`, `customerEmail`, `subject`, and
`description`. Status updates follow the backend's allowed transitions. A
`resolved` update requires a `resolution`. Ticket lists accept `status`,
`assignedTo`, `limit` (1–100), and `nextToken`, and return `{ items, nextToken }`.
Filtered DynamoDB pages may be empty while still returning a continuation token.
Agents can assign tickets to themselves. Supervisors and admins can assign active
tenant users. Public signup cannot choose an existing tenant or privileged role.
Admins provision existing-tenant users with `POST /users` (including password).
WebSockets and public contact submission remain future work.

## Optional AI service

The Python service under `ai-service/` provides typed triage, sentiment, chat,
response suggestions, and retrieval endpoints. It uses OpenAI for generation
and embeddings. With AI configured, the backend saves triage and sentiment
results after ticket creation. The service starts with AI disabled
and blank credential placeholders. See the [AI setup and live-testing guide](../ai-service/README.md).

The customer-context endpoint returns two collections.

- `customer_history` contains resolved tickets for the same customer and tenant,
  excluding the current ticket.
- `similar_resolutions` contains relevant resolved tickets for other customers within
  the same tenant.

Customer identity uses normalized email within a tenant. Cross-tenant records
must remain isolated. When a ticket is resolved, the backend can send its
subject, description, resolution, tenant, customer email, and timestamp to
`POST /ai/resolved-tickets` for indexing. Indexing failures are logged without
rolling back the saved ticket update.

Later delivery work includes automatic assignment, suggested
responses in the UI, call integration with Amazon Connect,
real-time notifications, analytics, public intake, and production deployment.

## Project layout

```text
frontend/                 React app, pages, shared layout, API service, stores
backend/src/core/auth/    Cognito, JWT verification, roles, tenant resolution
backend/src/module/       Auth, tenant, user, ticket, call, log, and ping modules
infrastructure/           SAM template
docker/                   Local resource setup and verification scripts
ai-service/               Optional FastAPI agents and RAG services
deploy.ps1                Backend build and local/cloud deployment
start-ui.ps1              Stack-aware Vite startup
FLOCI.md                  Detailed local setup guide
```

## Checks and troubleshooting

From the repository root, check the frontend.

```powershell
npm --prefix frontend test
npm --prefix frontend run lint
npm --prefix frontend run build
```

Check the backend from the same directory.

```powershell
npm --prefix backend test
npm --prefix backend run typecheck
npm --prefix backend run build
```

The frontend authentication checks cover stored-session recovery, remember-me
storage, logout, token changes, late responses, and API error handling. These
checks complement the deployed API and browser verification described in
[FLOCI.md](../FLOCI.md).

If the UI shows `Missing Authentication Token`, check the route, HTTP method,
and deployed API target. Restart the UI after a backend deployment so its proxy
uses the current API endpoint. Test
[http://localhost:5173/api/ping](http://localhost:5173/api/ping), and inspect
`docker compose logs floci` if the API is unavailable. Typing a POST API URL
into the browser address bar sends GET and will not sign you in.

| Service | Local address |
|---|---|
| Frontend | `http://localhost:5173` |
| Floci | `http://localhost:4566` |
| AI service (optional) | `http://localhost:8000` |
| ChromaDB | `http://localhost:8001` |

Stop the frontend with **Ctrl+C**, then run `docker compose down` from the
workspace root. Named Docker volumes preserve local data. Adding `-v` deletes
those volumes and resets the local services.
