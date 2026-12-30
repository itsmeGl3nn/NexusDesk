import { useState, useEffect, useRef } from 'react';
import { Plus, X } from 'lucide-react';
import { useWorkspace, useWorkspaceTickets } from '../../workspace';
import StatusBadge from './StatusBadge';
import TicketFields from './TicketFields';
import { readTicket } from './readTicket';
import type { CreateTicketInput } from '../../types/ticket';

type FilterTab = 'all' | 'open' | 'in_progress';

export default function TicketTable() {
  const { tickets, selectedTicketId, selectTicket, filters, fetchTickets, loadMore, nextToken, createTicket, isLoading, error } = useWorkspaceTickets();
  const { user: { id: userId }, trial } = useWorkspace();
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [mineOnly, setMineOnly] = useState(false);

  const status = activeTab === 'all' ? undefined : activeTab;
  useEffect(() => {
    void fetchTickets({ ...(status ? { status } : {}), ...(mineOnly && userId ? { assignedTo: userId } : {}) });
  }, [fetchTickets, status, mineOnly, userId]);

  const filteredTickets = tickets.filter((t) => {
    if (activeTab === 'open') return t.status === 'open';
    if (activeTab === 'in_progress') return t.status === 'in_progress';
    return true;
  });

  const counts = {
    all: tickets.length,
    open: tickets.filter((t) => t.status === 'open').length,
    in_progress: tickets.filter((t) => t.status === 'in_progress').length,
  };

  const tabs: { key: FilterTab; label: string; count: number }[] = [
    { key: 'all', label: 'All Tickets', count: counts.all },
    { key: 'open', label: 'Open', count: counts.open },
    { key: 'in_progress', label: 'In Progress', count: counts.in_progress },
  ];

  return (
    <div className="flex flex-col h-full">
      {/* Page title */}
      <div className="px-6 pt-6 pb-4">
        <h1 className="text-2xl font-bold text-gray-900">Tickets</h1>
        {trial && <p className="mt-1 text-sm text-gray-600">Access lasts 24 hours from workspace creation and is shared across tabs in this browser. Delete the workspace before leaving a shared device.</p>}
      </div>

      <label className="mx-6 mb-3 flex items-center gap-2 text-sm text-gray-600">
        <input type="checkbox" checked={mineOnly} onChange={(event) => setMineOnly(event.target.checked)} />
        Assigned to me
        <span className="ml-auto text-xs">{tickets.length} loaded{nextToken ? ' · more available' : ''}</span>
      </label>

      {/* Tabs and actions */}
      <div className="px-4 sm:px-6 pb-4 flex flex-wrap gap-3 items-center justify-between">
        <div className="flex flex-wrap items-center gap-1 bg-gray-100 rounded-lg p-1">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              onClick={() => {
                setActiveTab(tab.key);
                if (trial && tab.key !== 'all' && !tickets.some(t => t.ticketId === selectedTicketId && t.status === tab.key)) {
                  selectTicket(null);
                }
              }}
              aria-pressed={activeTab === tab.key}
              className={`flex items-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors ${
                activeTab === tab.key
                  ? 'bg-white text-gray-900 shadow-sm'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              {tab.label}
              <span className={`text-xs px-1.5 py-0.5 rounded ${
                activeTab === tab.key ? 'bg-gray-200 text-gray-700' : 'bg-gray-200/60 text-gray-500'
              }`}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        <button
          onClick={() => setShowCreateForm(true)}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors"
        >
          <Plus className="w-4 h-4" />
          Create Ticket
        </button>
      </div>

      {error && <div role="alert" className="mx-6 mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
        {error} <button className="underline" disabled={isLoading} onClick={() => fetchTickets(filters)}>Retry</button>
      </div>}
      {/* Table */}
      <div className="px-4 sm:px-6 flex-1 overflow-auto">
        <table className="w-full max-sm:block">
          <thead className="max-sm:sr-only">
            <tr className="border-b border-gray-200">
              <th className="text-left py-3 px-3 text-xs font-medium text-gray-500 uppercase tracking-wider">
                ID
              </th>
              <th className="text-left py-3 px-3 text-xs font-medium text-gray-500 uppercase tracking-wider">
                Customer
              </th>
              <th className="text-left py-3 px-3 text-xs font-medium text-gray-500 uppercase tracking-wider">
                Issue
              </th>
              <th className="text-left py-3 px-3 text-xs font-medium text-gray-500 uppercase tracking-wider">
                Status
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 max-sm:block">
            {isLoading && tickets.length === 0 ? (
              <tr><td colSpan={4} className="py-8 text-center text-sm text-gray-400">Loading tickets…</td></tr>
            ) : filteredTickets.length === 0 ? (
              <tr><td colSpan={4} className="py-8 text-center text-sm text-gray-400">{error ? "Tickets could not be loaded" : trial && activeTab === "all" && !mineOnly ? "No tickets yet. Create a ticket to get started." : "No tickets found"}</td></tr>
            ) : (
              filteredTickets.map((ticket) => (
                <tr
                  key={ticket.ticketId}
                  onClick={() => selectTicket(ticket.ticketId)}
                  className={`cursor-pointer transition-colors max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:items-center max-sm:gap-1 max-sm:p-3 ${
                    selectedTicketId === ticket.ticketId
                      ? 'bg-blue-50'
                      : 'hover:bg-gray-50'
                  }`}
                >
                  <td className="sm:py-3.5 sm:px-3 text-sm font-medium text-gray-900"><button aria-label={`View ticket ${ticket.ticketId}`} title={ticket.ticketId} className="text-left underline decoration-transparent hover:decoration-current focus-visible:outline-2 focus-visible:outline-blue-500">{trial ? ticket.ticketId.slice(0, 8).toUpperCase() : ticket.ticketId}</button></td>
                  <td className="sm:py-3.5 sm:px-3 text-sm text-gray-700 max-sm:col-span-2 wrap-anywhere">{ticket.customerName}</td>
                  <td className="sm:py-3.5 sm:px-3 text-sm text-gray-600 sm:max-w-[200px] sm:truncate max-sm:col-span-2 wrap-anywhere">{ticket.subject}</td>
                  <td className="sm:py-3.5 sm:px-3 max-sm:col-start-2 max-sm:row-start-1">
                    <StatusBadge status={ticket.status} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {nextToken && <div className="p-4 text-center"><button disabled={isLoading} onClick={() => void loadMore()} className="rounded-lg border border-gray-300 px-4 py-2 text-sm disabled:opacity-50">{isLoading ? 'Loading…' : 'Load more tickets'}</button></div>}

      {/* Create Ticket Modal */}
      {showCreateForm && (
        <CreateTicketModal
          onClose={() => setShowCreateForm(false)}
          onSubmit={async (input) => {
            const ticket = await createTicket(input);
            if (trial) {
              setActiveTab('all');
              setMineOnly(false);
              selectTicket(ticket.ticketId);
            }
            setShowCreateForm(false);
          }}
        />
      )}
    </div>
  );
}

function CreateTicketModal({ onClose, onSubmit }: { onClose: () => void; onSubmit: (input: CreateTicketInput) => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { trial } = useWorkspace();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      await onSubmit(readTicket(e.currentTarget));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create ticket');
      setSubmitting(false);
    }
  };

  return (
      <dialog ref={dialog} aria-labelledby="create-ticket-title" onCancel={event => submitting ? event.preventDefault() : onClose()}
        className="m-auto rounded-xl bg-white shadow-xl w-[calc(100%-2rem)] max-w-lg max-h-[90dvh] overflow-auto backdrop:bg-black/40">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <h2 id="create-ticket-title" className="text-lg font-semibold text-gray-900">Create Ticket</h2>
          <button aria-label="Close create ticket form" disabled={submitting} onClick={onClose} className="p-1 text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {trial && <p className="text-sm text-gray-600">Use fictional details only. Supabase saves tickets. Clearing cookies ends access but leaves the data stored.</p>}
          {error && <div role="alert" className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">{error}</div>}
          <TicketFields disabled={submitting} guest={trial} />
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" disabled={submitting} onClick={onClose} className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors">Cancel</button>
            <button type="submit" disabled={submitting} className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors disabled:opacity-50">{submitting ? 'Creating…' : 'Create'}</button>
          </div>
        </form>
      </dialog>
  );
}
