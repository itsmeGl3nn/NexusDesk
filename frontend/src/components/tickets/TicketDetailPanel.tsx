import { useState } from 'react';
import { useWorkspace, useWorkspaceTickets } from '../../workspace';
import StatusBadge from './StatusBadge';
import TicketNotes from './TicketNotes';
import type { Ticket, TicketStatus, UpdateTicketInput } from '../../types/ticket';

const statusLabels: Record<TicketStatus, string> = {
  open: 'Open', in_progress: 'In progress', resolved: 'Resolved', closed: 'Closed', reopened: 'Reopened',
};
const transitions: Record<TicketStatus, TicketStatus[]> = {
  open: ['in_progress'], in_progress: ['resolved', 'reopened'], resolved: ['closed', 'reopened'], reopened: ['in_progress'], closed: [],
};

export default function TicketDetailPanel() {
  const { tickets, selectedTicketId } = useWorkspaceTickets();

  const ticket = tickets.find((t) => t.ticketId === selectedTicketId);

  if (!ticket) {
    return (
      <div className="flex items-center justify-center h-full text-gray-400 text-sm">
        Select a ticket to view details
      </div>
    );
  }

  return <div key={ticket.ticketId}><TicketEditor ticket={ticket} /><TicketNotes ticketId={ticket.ticketId} /></div>;
}

function TicketEditor({ ticket }: { ticket: Ticket }) {
  const { updateTicket } = useWorkspaceTickets();
  const { trial, user: { role, id } } = useWorkspace();
  const canEditDeadline = role === 'supervisor' || role === 'admin';
  const [deadlineEdit, setDeadlineEdit] = useState<string>();
  const [editedDescription, setDescription] = useState<string>();
  const [editedStatus, setStatus] = useState<TicketStatus>();
  const [editedResolution, setResolution] = useState<string>();
  const [editedAssignment, setAssignment] = useState<boolean>();
  const mine = editedAssignment ?? ticket.assignedTo === id;
  const description = editedDescription ?? ticket.description;
  const status = editedStatus ?? ticket.status;
  const resolution = editedResolution ?? ticket.resolution ?? '';
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const input: UpdateTicketInput = {};
    if (description.trim() !== ticket.description) input.description = description.trim();
    if (!description.trim()) { setError('Description is required.'); return; }
    if (canEditDeadline && deadlineEdit !== undefined && deadlineEdit !== localDeadline(ticket.slaDueAt)) {
      input.slaDueAt = deadlineEdit ? new Date(deadlineEdit).toISOString() : null;
    }
    if (status !== ticket.status) input.status = status;
    if (trial && mine !== (ticket.assignedTo === id)) input.assignedTo = mine ? id : null;
    if (status === 'resolved') {
      if (!resolution.trim()) { setError('Add a resolution before resolving this ticket.'); return; }
      if (input.status === 'resolved' || resolution.trim() !== ticket.resolution) input.resolution = resolution.trim();
    }
    if (Object.keys(input).length === 0) return;
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      await updateTicket(ticket.ticketId, input);
      setDescription(undefined);
      setStatus(undefined);
      setResolution(undefined);
      setDeadlineEdit(undefined);
      setAssignment(undefined);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ticket could not be saved. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const createdDate = new Date(ticket.createdAt).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

  const timeAgo = getTimeAgo(ticket.createdAt);
  const hasChanges = description.trim() !== ticket.description || status !== ticket.status
    || (trial && mine !== (ticket.assignedTo === id))
    || (status === 'resolved' && resolution.trim() !== (ticket.resolution ?? ''))
    || (canEditDeadline && deadlineEdit !== undefined && deadlineEdit !== localDeadline(ticket.slaDueAt));

  return (
    <form onSubmit={handleSubmit} className="flex flex-col h-full p-5 overflow-auto">
      {/* Header */}
      <div className="mb-5">
        <p className="text-xs text-gray-500 break-all mb-1">{ticket.ticketId}</p>
        <h2 className="text-lg font-bold text-gray-900 break-words">{ticket.subject}</h2>
        <p className="text-sm font-medium text-gray-700">{ticket.customerName}</p>
        <p className="text-xs text-gray-600 break-all">{ticket.customerEmail}</p>
        <p className="text-xs text-gray-500">Created {timeAgo}</p>
      </div>

      {/* Status */}
      <div className="flex items-center justify-between mb-4">
        <span className="text-sm font-medium text-gray-600">Status</span>
        <StatusBadge status={ticket.status} />
      </div>

      {ticket.escalationRisk !== undefined && !(trial && hasChanges) && (
        <section aria-label="Escalation assessment" className="mb-4 rounded-lg border border-gray-200 p-3 text-sm">
          <div className="flex justify-between gap-2 font-semibold">
            <span>{ticket.escalationRisk > 80 ? 'High escalation risk' : 'Escalation risk'}</span>
            <span>{ticket.escalationRisk}/100</span>
          </div>
          <p className="mt-1 text-gray-700">{ticket.escalationReason}</p>
          <p className="mt-1 text-xs text-gray-500">
            Assessed {new Date(ticket.updatedAt).toLocaleString()}
          </p>
        </section>
      )}

      {trial && <label className="mb-4 flex items-center gap-2 text-sm text-gray-700">
        <input type="checkbox" checked={mine} disabled={saving}
          onChange={event => { setAssignment(event.target.checked); setSaved(false); }} />
        Assign to me
      </label>}
      {canEditDeadline ? (
        <div className="mb-4">
          <label htmlFor="ticket-sla" className="mb-1 block text-sm font-medium text-gray-600">SLA deadline</label>
          <input id="ticket-sla" type="datetime-local" disabled={saving}
            value={deadlineEdit ?? localDeadline(ticket.slaDueAt)}
            onChange={(event) => { setDeadlineEdit(event.target.value); setSaved(false); }}
            className="w-full rounded-lg border border-gray-200 p-2 text-sm" />
        </div>
      ) : ticket.slaDueAt && (
        <p className="mb-4 text-sm text-gray-600">SLA deadline {new Date(ticket.slaDueAt).toLocaleString()}</p>
      )}

      {/* Created date */}
      <div className="mb-5">
        <span className="text-xs text-gray-500">Created: </span>
        <span className="text-xs text-gray-700">{createdDate}</span>
      </div>

      {error && <div role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {saved && <p role="status" className="mb-4 text-sm text-green-700">Ticket saved.</p>}

      {/* Description */}
      <div className="flex-1 mb-4">
        <label htmlFor="ticket-description" className="block text-sm font-semibold text-gray-800 mb-2">Description</label>
        <textarea
          id="ticket-description"
          required
          disabled={saving}
          value={description}
          onChange={(e) => { setDescription(e.target.value); setSaved(false); }}
          className="w-full h-24 p-3 text-sm border border-gray-200 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
      </div>

      <div className="mb-4">
        <label htmlFor="ticket-status" className="block text-sm font-semibold text-gray-800 mb-2">Update status</label>
        <select id="ticket-status" disabled={saving} value={status} onChange={(e) => { setStatus(e.target.value as TicketStatus); setSaved(false); }} className="w-full rounded-lg border border-gray-200 p-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500">
          {[ticket.status, ...transitions[ticket.status]].map((value) => <option key={value} value={value}>{statusLabels[value]}</option>)}
        </select>
      </div>
      {status === 'resolved' && <div className="mb-4">
        <label htmlFor="ticket-resolution" className="block text-sm font-semibold text-gray-800 mb-2">Resolution</label>
        <textarea id="ticket-resolution" required disabled={saving} value={resolution} onChange={(e) => { setResolution(e.target.value); setSaved(false); }} className="w-full h-24 p-3 text-sm border border-gray-200 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-blue-500" />
      </div>}
      {status !== 'resolved' && ticket.resolution && <p className="mb-4 text-sm text-gray-600 whitespace-pre-wrap"><strong>Resolution:</strong> {ticket.resolution}</p>}

      {/* Actions */}
      <div className="flex gap-3">
        <button type="submit" disabled={saving || !hasChanges} className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50">
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}

function localDeadline(timestamp?: string): string {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  const localTime = date.getTime() - date.getTimezoneOffset() * 60_000;
  return new Date(localTime).toISOString().slice(0, 16);
}

function getTimeAgo(dateStr: string): string {
  const now = new Date();
  const date = new Date(dateStr);
  const diffMs = now.getTime() - date.getTime();
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffHours / 24);

  if (diffDays > 0) return `${diffDays} day${diffDays > 1 ? 's' : ''} ago`;
  if (diffHours > 0) return `${diffHours} hour${diffHours > 1 ? 's' : ''} ago`;
  return 'just now';
}
