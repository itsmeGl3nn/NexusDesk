# How NexusDesk helps a support team prioritize cases

> I built a multi-tenant contact center that classifies support requests, tracks changes in customer frustration and explains when a case needs attention. Agents keep control of the response and can keep working during an AI outage.

## Open with the team lockout

Two messages arrive together. One customer needs a report export. Another says, “All 12 agents are offline and customers are waiting.” Which case would you pick up first, and what would you tell a supervisor?

Create two fictional tickets named **Team locked out** and **Report export** in the [guest workspace](https://nexusdesk-ebon.vercel.app/try/tickets). Guest tickets never trigger AI. Use this example to explain how the private service scores risk.

The lockout illustrates how a case can reach **81 out of 100**.

| Evidence | Points |
|---|---:|
| Frustration of 90 out of 100, weighted at 40% | 36 |
| Urgent priority | 15 |
| Ticket reopened | 15 |
| Response deadline within four hours | 15 |
| **Total** | **81** |

This example assumes no trend adjustment and no previous case with a matching subject. The [scoring rules](../ai-service/app/agents/escalation_agent.py) also account for rising or falling frustration, overdue deadlines and repeat issues. The score helps staff prioritize work. It does not estimate a probability. Active ticket edits trigger reassessment when the AI service is available.

## Try the AI demo

Open **AI demo** and try the payment case. E4021 and E40210 describe different failures. A whole-code match moves the correct fix ahead of similar wording. Select **Show suggested reply**, then follow a source link to check the advice. Switch to the phone case to explore account recovery. The bicycle parking question has no approved sources, so the demo declines to draft an answer.

The sample library contains 16 fixes. Search retrieves up to ten candidates per list. A first-place result contributes 1/61 to its fused score, and a second-place result contributes 1/62. After exact-code ranking, the demo limits evidence to approved fixes in the first three results. The labels are curated for these examples. They do not demonstrate performance on arbitrary customer messages.

**Generated now** means a fresh response. **Saved AI draft** means another request already generated the answer that UTC day. **Prewritten example** uses hand-selected sources and makes no claim about live rankings. Nothing gets sent to a customer.

## What to show next

| Capability | What to demonstrate | Evidence |
|---|---|---|
| Automatic triage | The backend requests priority and category alongside sentiment and a frustration score. Each result includes a reason and can succeed independently. | [Ticket AI integration](../backend/src/module/ticket/ticket.ai.ts) |
| Human oversight | A supervisor can set a response deadline. The agent can see the latest escalation score, reasons and assessment time when available. Staff decide what to do and record the resolution. | [Ticket panel](../frontend/src/components/tickets/TicketDetailPanel.tsx) |
| Safe concurrent work | A ticket is saved before analysis. If an agent edits it while the model is responding, the older analysis cannot replace the newer edit. | [Ticket tests](../backend/scripts/ticket.test.mjs) |
| Team accountability | Follow a ticket through an internal note, a simulated call and a status change. A supervisor can inspect the time, actor and action in the team's audit log. | [Audit page](../frontend/src/pages/AuditPage.tsx) and [workflow tests](../backend/scripts/phase6.test.mjs) |
| Tenant and role boundaries | Show how an agent's permissions differ from a supervisor's. An agent can work tickets but cannot administer users or read the audit log. | [Role permissions](../backend/src/core/auth/roles.ts) and [authorization tests](../backend/scripts/auth.test.mjs) |

## For an engineering interview

**What happens when the model is wrong or slow?** The [Python service](../ai-service/app/services/openai_service.py) asks for structured output. The TypeScript backend validates the fields again, accepts partial results and records successful analysis separately from the human edit. A timeout can leave analysis unavailable while preserving the ticket. Validation catches malformed output. Accuracy still needs evaluation with representative cases.

**What can you demonstrate without credits?** Use fictional guest tickets or the authenticated ticket workflow with AI disabled. Use the [escalation tests](../ai-service/tests/test_escalation.py) for controlled comparisons of rising frustration, approaching deadlines and repeat issues. The signed-in panel shows escalation assessments when available.

**Where is the boundary of the product?** Calls are simulated. Reply drafting and general chat are internal service endpoints. The system does not automatically send replies, route calls or continuously rescore tickets between edits.
