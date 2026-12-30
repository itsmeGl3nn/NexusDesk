# NexusDesk

**AI-assisted ticket triage and case management for customer support teams.**

[Open the guest workspace](https://nexusdesk-ebon.vercel.app/try/tickets) · [Visit the homepage](https://nexusdesk-ebon.vercel.app/) · [Explore a worked example](docs/contact-center-capabilities.md)

NexusDesk helps support teams decide which ticket needs attention first. Agents can assign a case, record a conversation, track a deadline and explain how they resolved the problem. The authenticated workspace can also suggest a priority, assess frustration and find similar cases.

## Try a support case

The public beta opens an empty workspace without a login. Try this fictional case to see what the next agent would find during a handoff.

1. Create a ticket for **Sam Rivera** at `sam@example.test`. Use **Team locked out** as the subject and enter “All 12 agents are locked out and customers are waiting.”
2. Assign the ticket to yourself, change the status to **In progress** and save.
3. Add a note about what you checked. Start and end a simulated call.
4. Open **Audit logs** to review the sequence of changes. Return to the ticket and record a resolution.

> **Use fictional details only.** Supabase stores guest tickets and activity. Tabs in the same browser profile share access through a cookie. Choose **Delete workspace** before leaving a shared device. Clearing cookies removes access without deleting stored data.

## What each workspace offers

Choose **AI demo** at `/try/showcase` to compare two fictional support cases with a question the sample library cannot answer. Select **Show suggested reply** to see a draft and its sources. The demo works without a key using clearly labeled prewritten examples. [Live activation and limits](docs/public-deployment.md#optional-live-showcase) apply only to fixed samples. Guest tickets never enter the search index or model prompt.

| Capability | Public beta | Authenticated workspace |
| --- | --- | --- |
| Ticket workflow | Create, edit, self-assign and resolve cases | Assign within a team and filter by owner or status |
| Calls and history | Simulated calls, notes and a guest audit trail | Simulated calls and notes with role-based audit access |
| AI assistance | Sample cases only, with optional live drafts | Optional priority, category and sentiment analysis |
| Escalation and search | [Worked example](docs/contact-center-capabilities.md) | Rules-based risk estimates on active edits and tenant-scoped resolution search |
| Access | Browser cookie for one guest workspace | Cognito sign-in with agent, supervisor and administrator roles |

## How AI fits into a ticket

The authenticated backend saves the ticket first. When AI is enabled, it requests triage and sentiment in parallel. If either request fails, the agent can still work on the saved ticket. A later edit takes precedence over a delayed assessment.

On active ticket edits, escalation rules combine priority, frustration, deadline proximity, reopening and previous cases. The score is an estimate. Live model accuracy and escalation calibration still need evaluation. Reply drafting is available through an internal endpoint. Calls are simulated.

## Architecture

Both workspaces use React, TypeScript and Vite. They have separate application entry points, APIs and data stores.

- **Public beta.** Vercel serves the pages and forwards API requests to a Supabase Edge Function. The function runs TypeScript with Deno and stores records in PostgreSQL.
- **Sample retrieval.** PostgreSQL full-text search and pgvector rank fictional fixes. Reciprocal rank fusion combines the lists and a whole-token check prioritizes matching error codes. Precomputed query vectors keep public traffic free of embedding calls.
- **Authenticated workspace.** AWS Lambda runs the backend with Node.js 22. Floci simulates the AWS services during local development.
- **Optional AI service.** A separate Python container handles OpenAI requests for the authenticated workspace. The pilot limit is 10 requests per minute and 100 per day across generation and embeddings.

```mermaid
flowchart LR
    Guest[Guest browser] --> Web[Vercel public build]
    Web --> Edge[Supabase Edge Function] --> PG[(PostgreSQL)]
    Staff[Staff browser] --> Gateway[AWS API Gateway] --> Lambda[TypeScript Lambda]
    Lambda --> Cognito[Amazon Cognito]
    Lambda --> Dynamo[(DynamoDB)]
    Lambda -. optional .-> AI[Python FastAPI service]
    AI --> OpenAI[OpenAI API]
    Edge -. fixed samples only .-> OpenAI
    AI --> Chroma[(ChromaDB)]
```

## Run and review

| Goal | Guide |
| --- | --- |
| Run the guest beta locally or review release checks | [Public deployment](docs/public-deployment.md) |
| Start the authenticated app on Windows | [Floci setup](FLOCI.md) |
| Explore routes, data models and REST endpoints | [Authenticated workspace reference](docs/authenticated-workspace.md) |
| Configure the private AI service and request limits | [AI service](ai-service/README.md) |
| Check the sign-in and ticket workflows | [Manual testing](MANUAL_TESTING.md) |

## License

[MIT](LICENSE)
