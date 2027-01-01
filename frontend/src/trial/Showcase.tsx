import { useEffect, useRef, useState } from 'react';
import { Check, RefreshCw, Sparkles, TicketPlus } from 'lucide-react';
import type { Ticket } from '../types/ticket';
import { useWorkspaceTickets } from '../workspace';
import { showcase, type Analysis, type ShowcaseResult } from './createTrial';

const action = 'inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60';

function Insights({ data }: { data: Analysis }) {
  const { match } = data;
  const rows = [
    ['Priority and category', data.priority + ' · ' + data.category, data.triageReason],
    ['Sentiment', data.sentiment + ' · ' + data.frustration + '/100 frustration', data.sentimentReason],
    ['Escalation risk', data.risk, data.riskReason],
  ];
  return <section className="mb-6 border-b border-gray-200 pb-5">
    <h3 className="font-semibold text-blue-800">AI assistance</h3>
    <dl className="divide-y divide-gray-100 text-sm leading-6">
      {rows.map(([label, value, reason]) => <div key={label} className="py-3">
        <dt className="font-medium text-gray-600">{label}</dt>
        <dd className="font-semibold first-letter:uppercase">{value}</dd>
        <dd className="text-gray-700">{reason}</dd>
      </div>)}
      <div className="pt-3">
        <dt className="font-medium text-gray-600">Past resolutions</dt>
        <dd className="font-semibold">{match ? match.subject : 'No relevant match'}</dd>
        {match && <dd className="my-2 border-l-2 border-blue-300 bg-blue-50 px-3 py-2">
          <p className="text-xs font-medium text-blue-800">Saved fix · Ticket {match.ticketId.slice(0, 8)}</p>
          <p className="whitespace-pre-wrap">{match.resolution}</p>
        </dd>}
        <dd className="text-gray-700">{data.matchReason}</dd>
      </div>
    </dl>
  </section>;
}

function TicketDraft({ ticket, enabled }: { ticket: Ticket; enabled: boolean }) {
  const [result, setResult] = useState<ShowcaseResult>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState<'analysis' | 'reply' | null>(null);
  const inFlight = useRef(false);
  const resolution = (ticket.status === 'resolved' || ticket.status === 'closed') && ticket.resolution;

  async function draft(analyze: boolean) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(analyze ? 'analysis' : 'reply');
    setError('');
    try {
      const response = await showcase(ticket, analyze);
      if (response.ticketId !== ticket.ticketId || response.updatedAt !== ticket.updatedAt || !response.reply) {
        throw new Error('This draft does not match the ticket. Refresh and try again.');
      }
      if (analyze && !response.analysis) throw new Error('Analysis unavailable. Refresh and try again.');
      setResult(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Draft unavailable. Try again later.');
    } finally {
      inFlight.current = false;
      setPending(null);
    }
  }

  return <article className="min-w-0 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm [overflow-wrap:anywhere] sm:p-8">
    <p className="text-xs font-bold uppercase tracking-wider text-gray-500">{ticket.status.replace('_', ' ')}</p>
    <h2 className="mt-2 text-xl font-semibold tracking-tight">{ticket.subject}</h2>
    <p className="mt-3 whitespace-pre-wrap leading-7 text-gray-700">{ticket.description}</p>
    {resolution && <>
      <h3 className="mt-4 font-semibold">Resolution</h3>
      <p className="mt-1 whitespace-pre-wrap leading-7 text-gray-700">{resolution}</p>
    </>}
    <div className="mt-6 border-t border-gray-200 pt-5" aria-live="polite" aria-busy={!!pending}>
      {!enabled ? <p className="text-sm text-gray-600">AI drafting is off. You can still review this ticket and update it in Tickets.</p> : result ? <>
        {result.analysis && <Insights data={result.analysis} />}
        <h3 className="flex items-center gap-2 font-semibold text-blue-800"><Sparkles size={17} aria-hidden="true" />Suggested reply</h3>
        <p className="mt-3 whitespace-pre-wrap leading-7">{result.reply}</p>
        <p className="mt-4 text-sm text-gray-600">Review before use. Switching tickets or leaving clears these results.</p>
        <button type="button" className="mt-3 py-2 text-sm font-semibold text-blue-700" onClick={() => setResult(undefined)}>Clear results</button>
      </> : <>
        <h3 className="font-semibold text-blue-800">AI assistance</h3>
        <p className="mt-2 text-sm leading-6">Check priority, category, sentiment and escalation risk. Look for a related fix and draft a reply.</p>
        <p className="my-4 text-sm leading-6 text-gray-600">Both options send the ticket text and status above to OpenAI. Analysis also shares the service deadline status and up to three related subjects and fixes for this customer in this workspace. Use fictional details only.</p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <button type="button" onClick={() => draft(true)} disabled={!!pending} className={action}>
            <Sparkles size={16} aria-hidden="true" />{pending === 'analysis' ? 'Analyzing…' : 'Analyze and draft reply'}
          </button>
          <button type="button" onClick={() => draft(false)} disabled={!!pending} className="py-3 text-sm font-semibold text-blue-700 disabled:opacity-60">
            {pending === 'reply' ? 'Drafting…' : 'Draft reply only'}
          </button>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      </>}
    </div>
  </article>;
}

export default function Showcase({ enabled }: { enabled: boolean }) {
  const { tickets, selectedTicketId, fetchTickets, loadMore, nextToken, isLoading, error, createTicket } = useWorkspaceTickets();
  const [selected, select] = useState(selectedTicketId);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const ticket = tickets.find(item => item.ticketId === selected) ?? tickets[0];

  useEffect(() => { void fetchTickets(); }, [fetchTickets]);

  async function createPracticeTicket() {
    setCreating(true);
    setCreateError('');
    try {
      const saved = await createTicket({
        customerName: 'Practice account', customerEmail: 'reports@example.test',
        subject: 'Missing rows in a monthly export',
        description: 'Our dashboard shows 146 orders for November, but the CSV export contains only 121. I selected the same dates twice. Could a filter or time zone explain the difference?',
      });
      select(saved.ticketId);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Could not save the ticket.');
    } finally {
      setCreating(false);
    }
  }

  return <div className="mx-auto max-w-5xl px-4 py-7 text-gray-900 sm:px-6 sm:py-12">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-3xl font-semibold tracking-tight">AI assistance</h1>
      <button type="button" disabled={isLoading || creating} onClick={() => void fetchTickets()}
        className="flex items-center gap-2 py-2 text-sm font-semibold text-blue-700">
        <RefreshCw size={15} aria-hidden="true" />Refresh tickets
      </button>
    </div>
    <p className="mt-2 text-sm leading-6 text-gray-600">Choose a saved ticket in this workspace. Nothing is sent to a customer.</p>
    {error && <p role="alert" className="mt-5 text-sm text-red-700">{error}</p>}
    {isLoading && <p role="status" className="mt-5 text-sm">Loading tickets…</p>}
    {!ticket && !isLoading && !error && <section className="mt-7 rounded-2xl border border-gray-200 bg-white p-6 sm:p-8">
      <h2 className="text-xl font-semibold">No tickets yet</h2>
      <p className="my-4 max-w-xl leading-7 text-gray-700">Create a practice ticket about missing rows in a CSV export, or <a className="text-blue-700 underline" href="/try/tickets">write your own ticket</a>. Supabase saves it in this workspace.</p>
      <button type="button" disabled={creating} onClick={createPracticeTicket} className={action}>
        <TicketPlus size={17} aria-hidden="true" />{creating ? 'Saving…' : 'Create practice ticket'}
      </button>
      {createError && <p role="alert" className="mt-3 text-sm text-red-700">{createError}</p>}
    </section>}
    {ticket && !error && <div className="mt-7 grid items-start gap-5 md:grid-cols-[19rem_1fr]">
      <div role="group" aria-label="Workspace tickets" className="max-h-60 min-w-0 space-y-2 overflow-auto md:max-h-[60vh]">
        {tickets.map(item => <button type="button" key={item.ticketId} aria-pressed={ticket.ticketId === item.ticketId}
          onClick={() => select(item.ticketId)} className="flex w-full items-start gap-3 rounded-xl border border-gray-200 bg-white p-4 text-left hover:border-blue-400 aria-pressed:border-blue-600 aria-pressed:bg-blue-50">
          <span className="min-w-0 flex-1 text-sm font-semibold [overflow-wrap:anywhere]">
            <span className="mb-1 block text-xs font-medium capitalize text-gray-600">{item.status.replace('_', ' ')}</span>
            {item.subject}
            <span className="mt-1 block truncate text-xs font-normal text-gray-600">{item.description}</span>
          </span>
          {ticket.ticketId === item.ticketId && <Check size={16} aria-hidden="true" className="shrink-0 text-blue-700" />}
        </button>)}
        {nextToken && <button type="button" disabled={isLoading} onClick={loadMore} className="p-3 text-sm font-semibold text-blue-700">Load more tickets</button>}
      </div>
      <TicketDraft key={ticket.ticketId + ticket.updatedAt} ticket={ticket} enabled={enabled} />
    </div>}
  </div>;
}
