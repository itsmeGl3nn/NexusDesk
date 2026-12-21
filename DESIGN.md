# NexusDesk public experience

The [landing page](frontend/src/pages/LandingPage.tsx) asks a visitor to choose between a team lockout, a duplicate charge and a report export. Each selection replaces the ticket and highlights the evidence for its priority. A second selection connects a sentiment or escalation explanation to a phrase in the message.

## Visual language

| Element | Treatment |
|---|---|
| Headings and wordmark | Bricolage Grotesque, with a hand-drawn blue underline on the last word of the main question |
| Body and controls | Hanken Grotesk, served locally with the heading font |
| Background and type | Off-white `#fafcfe`, navy `#132548` and muted blue-gray `#465b77` |
| Interaction | Blue `#154fdc` for actions, pale blue `#dbe8ff` for the selected ticket and yellow `#ffe399` for evidence |
| Ticket | White paper on `#dce9ff`, with a perforated divider between the message and analysis |

The public build uses inline SVG, Lucide icons, CSS and Fontsource variable fonts. It ships no screenshots or raster artwork. The [stylesheet](frontend/src/pages/landing.css) scopes the showcase styles to the landing page.

## Interaction and access

- **Try another ticket** cycles through the examples. Choosing a different ticket resets the highlighted insight to priority. Buttons expose selection with `aria-pressed` and support Enter and Space.
- **Similar resolution** expands or collapses the previous fix. **Team workflow** links to a short handoff history for the lockout case.
- **Try workspace** opens the guest ticket queue without a login screen. The sample-data label, reset action and exit link stay in the workspace header. The trial shares ticket, call and audit screens with the authenticated app and uses separate browser data.
- The desktop queue, message and explanation stack on narrow screens. Preserve the full message, visible focus, text labels for priority and reduced-motion behavior. Check 320, 390, 850 and 1440 pixels after layout changes.

Keep the [examples](frontend/src/components/landing/samples.ts) synthetic. Distinguish prewritten assessments from model output and label escalation as a rules-based estimate.
