import { useState } from 'react'
import { ArrowRight, ChevronDown, Sparkles, Ticket } from 'lucide-react'
import TicketFields from '../tickets/TicketFields'
import { readTicket } from '../tickets/readTicket'
import { openWorkspace } from '../../trial/createTrial'

const capabilities = [
  ['Priority and category', 'Triage can suggest how urgent a request is and whether it concerns billing, account access, a technical issue or a general question.'],
  ['Sentiment', 'The model can identify frustration in the customer’s message and explain which words informed its assessment.'],
  ['Escalation risk', 'The scoring rules consider frustration, priority, a missed or approaching deadline, reopened cases and repeat issues.'],
  ['Past resolutions', 'Retrieval can look for related fixes in your team’s resolved tickets. An agent reviews any suggested reply before sharing it.'],
]

export default function TicketIntake({ signedIn }: { signedIn: boolean }) {
  const [selected, setSelected] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    setError('')
    try {
      const input = readTicket(event.currentTarget)
      setSaving(true)
      const workspace = await openWorkspace()
      const ticket = await workspace.tickets.getState().createTicket(input)
      window.location.assign('/try/tickets?ticket=' + encodeURIComponent(ticket.ticketId))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this ticket.')
      setSaving(false)
    }
  }

  return <>
    <div className="wrap opening">
      <h1>What needs <br /><span>attention?
        <svg viewBox="0 0 195 14" preserveAspectRatio="none" aria-hidden="true">
          <path d="M2 11Q63 0 191 6" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
        </svg>
      </span></h1>
      <div>
        <p>Keep support requests, notes and resolutions together. Set a response deadline and follow each ticket through to a fix.</p>
        <a className="next" href="#intake">{signedIn ? 'Explore the workflow' : 'Start a ticket'} <ArrowRight aria-hidden="true" /></a>
      </div>
    </div>
    <section className="stage" id="intake" aria-label="Ticket workspace">
      <div className="wrap desk">
        <div className="paper">
          <h2 className="small"><Ticket aria-hidden="true" />{signedIn ? 'Your workspace' : 'New ticket'}</h2>
          {signedIn ? <p>Open your dashboard to create a ticket for your team.</p> : <form onSubmit={submit}>
            <TicketFields disabled={saving} guest />
            {error && <p role="alert">{error}</p>}
            <div className="save">
              <button type="submit" className="action" disabled={saving}>
                {saving ? 'Saving…' : 'Save and open ticket'} <ArrowRight aria-hidden="true" />
              </button>
              <p>Use fictional details only. Supabase saves tickets. This browser has access for 24 hours from the first visit to the workspace.</p>
            </div>
          </form>}
        </div>
        <div className="analysis" id="ai">
          <div className="evidence-title">
            <h2><Sparkles aria-hidden="true" size={20} /> AI assistance</h2>
            {!signedIn && <span>On request</span>}
          </div>
          <p className="detail">{signedIn ? 'Available when your team enables AI.' : <>
            Choose a saved ticket to share its text with OpenAI. <a href="/try/showcase" className="font-semibold underline underline-offset-4">Draft a reply</a>
          </>}</p>
          {capabilities.map(([label, copy], index) => (
            <div key={label} className="insight">
              <button type="button" aria-expanded={index === selected} aria-controls={'feature-' + index}
                onClick={() => setSelected(selected === index ? -1 : index)}>
                {label}<ChevronDown size={18} aria-hidden="true" />
              </button>
              <div id={'feature-' + index} hidden={selected !== index}>
                {index === selected && <p className="explanation">{copy}</p>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  </>
}
