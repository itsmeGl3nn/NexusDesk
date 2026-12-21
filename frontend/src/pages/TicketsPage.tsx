import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import TicketTable from '../components/tickets/TicketTable';
import TicketDetailPanel from '../components/tickets/TicketDetailPanel';
import CallCenterWidget from '../components/call/CallCenterWidget';
import { useWorkspace, useWorkspaceTickets } from '../workspace';

export default function TicketsPage() {
  const { trial } = useWorkspace();
  const { selectedTicketId, selectTicket, tickets } = useWorkspaceTickets();
  const [query, setQuery] = useSearchParams();
  useEffect(() => {
    const created = query.get('ticket');
    if (trial && created && tickets.some(ticket => ticket.ticketId === created)) {
      selectTicket(created);
      setQuery({}, { replace: true });
    }
  }, [query, setQuery, selectTicket, tickets, trial]);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!trial || !selectedTicketId || !panel.current) return;
    panel.current.scrollTop = 0;
    panel.current.focus({ preventScroll: true });
    if (window.matchMedia('(max-width: 1279px)').matches) panel.current.scrollIntoView();
  }, [trial, selectedTicketId]);

  return (
    <div className="flex min-h-full flex-col xl:h-full xl:flex-row">
      {/* Main ticket table */}
      <div className="min-w-0 min-h-[24rem] flex-1 border-b border-gray-200 xl:border-b-0 xl:border-r xl:overflow-hidden">
        <TicketTable />
      </div>

      {/* Right panel */}
      <div ref={panel} tabIndex={-1} aria-label="Ticket details" role="region"
        className="w-full shrink-0 flex flex-col xl:w-96 xl:overflow-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500">
        {/* Ticket detail */}
        <div className="shrink-0 border-b border-gray-200">
          <TicketDetailPanel />
        </div>

        {/* Call widget */}
        <div className="p-4">
          <CallCenterWidget />
        </div>
      </div>
    </div>
  );
}
