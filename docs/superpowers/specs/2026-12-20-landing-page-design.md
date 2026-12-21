# NexusDesk public landing page

20 December 2026 · Companion to the [demo deployment design](2026-12-20-demo-deployment-design.md)

Joyce wants visitors to explore NexusDesk's support features and AI capabilities before signing in. Keep the landing page public at `/` in both builds. Keep the workspace behind the existing login. The page must work without backend credentials, a live database or OpenAI credits.

## Approaches

The light ticket queue makes comparison easy. The dark walkthrough shows why one ticket received a score. Joyce chose the queue with the walkthrough's explanations, with a light theme throughout.

## Experience

On 21 December Joyce requested immediate testing without login. The public buttons now open a guest workspace under `/try` using synthetic records in the current browser tab. Visitors can create and edit tickets, add notes, simulate calls, see the audit log, reset the demo and return home. Keep the live workspace and direct `/login` route separate and protected as before. The guest workspace has no connection to the operational database or AI service.

Use the NexusDesk wordmark, white and pale blue surfaces, dark navy text and blue actions. Lead with “Which ticket comes first?” The first action switches tickets in the sample queue. Use the selected insight to highlight the relevant phrase in the customer message. The workflow below shows a support handoff as a short sample history. Signed-in visitors can open their dashboard. Keep the existing login URL and protected routes.

Let visitors switch between a team lockout, duplicate charge and report export. Show the customer message, a similar resolution and corresponding analysis together. Explain priority, category, sentiment and frustration. Label escalation risk as a rules-based estimate. Clearly identify all examples as synthetic. Never display a real ticket or invoke AI on this page.

Explain assignments, deadlines, semantic retrieval, notes, simulated calls and audit history. Avoid invented metrics, testimonials, sign-up forms or promises about features still in development. Use keyboard-accessible controls, visible focus, meaningful headings, responsive layout and reduced-motion support. On small screens stack the ticket and analysis beneath the selector. The builder chooses component boundaries and exact spacing.
