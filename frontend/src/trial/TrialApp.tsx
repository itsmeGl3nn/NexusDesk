import { useEffect, useState } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { ArrowLeft, Database, Trash2 } from 'lucide-react';
import AuditPage from '../pages/AuditPage';
import CallsPage from '../pages/CallsPage';
import TicketsPage from '../pages/TicketsPage';
import { WorkspaceContext } from '../workspace';
import { openWorkspace } from './createTrial';
import Showcase from './Showcase';

type Workspace = Awaited<ReturnType<typeof openWorkspace>>;
const sections = [
  { to: '/tickets', label: 'Tickets' },
  { to: '/calls', label: 'Calls' },
  { to: '/audit', label: 'Audit logs' },
  { to: '/showcase', label: 'AI demo' },
];

export default function TrialApp() {
  const [workspace, setWorkspace] = useState<Workspace>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let active = true;
    function reload() {
      setWorkspace(undefined);
      setError('');
      setRevision(value => value + 1);
    }
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) reload();
    }
    window.addEventListener('pageshow', onPageShow);
    openWorkspace().then(value => {
      if (active) setWorkspace(value);
    }).catch(err => { if (active) setError(err.message); });
    return () => {
      active = false;
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [revision]);

  if (!workspace) return (
    <main className="mx-auto max-w-md space-y-4 p-8 text-gray-900">
      <a href="/" className="text-sm text-blue-700 hover:underline">Exit to home</a>
      <h1 className="text-xl font-bold">NexusDesk workspace</h1>
      {error ? <>
        <p role="alert">{error}</p>
        <button className="rounded-lg bg-blue-700 px-4 py-2 text-white" onClick={() => {
          setError('');
          setRevision(value => value + 1);
        }}>Retry</button>
      </> : <p role="status">Opening your workspace…</p>}
    </main>
  );

  async function clearWorkspace() {
    if (!workspace || deleting || !window.confirm('Permanently delete this workspace and all its tickets, notes, calls and audit history? This cannot be undone.')) return;
    setDeleting(true);
    setError('');
    try {
      await workspace.clear();
      workspace.tickets.getState().reset();
      window.location.replace('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the workspace.');
      setDeleting(false);
    }
  }

  return (
    <WorkspaceContext.Provider value={workspace}>
      <div className="flex min-h-dvh flex-col bg-gray-50 text-gray-900 xl:h-dvh">
        <header className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-b border-gray-200 bg-white px-4 py-3 sm:px-6">
          <a href="/" className="flex items-center gap-1.5 py-2 text-sm font-semibold text-blue-700 hover:underline">
            <ArrowLeft size={16} /> Exit to home
          </a>
          <nav aria-label="Workspace" className="order-last flex w-full gap-1 sm:w-auto lg:order-none">
            {sections.map(({ to, label }) => (
              <NavLink key={to} to={to} className={({ isActive }) =>
                `flex-1 whitespace-nowrap rounded-lg px-1.5 py-2 text-center text-sm font-semibold sm:px-3 ${isActive ? 'bg-blue-50 text-blue-800' : 'text-gray-600 hover:bg-gray-100'}`
              }>{label}</NavLink>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-800">
              <Database aria-hidden="true" size={14} /> Supabase connected
            </span>
            <span className="text-xs text-gray-600">{workspace.user.draftsEnabled ? 'AI drafts on request' : 'AI drafts off'}</span>
            <button disabled={deleting} onClick={clearWorkspace} className="flex items-center gap-1.5 py-2 text-xs font-medium text-gray-600 hover:text-red-700 hover:underline">
              <Trash2 aria-hidden="true" size={14} /> Delete workspace
            </button>
          </div>
        </header>
        {error && <p className="bg-red-50 px-6 py-2 text-sm text-red-800" role="alert">{error}</p>}
        <main key={revision} className="min-w-0 flex-1 xl:overflow-auto">
          <Routes>
            <Route path="/tickets" element={<TicketsPage />} />
            <Route path="/calls" element={<CallsPage />} />
            <Route path="/audit" element={<AuditPage />} />
            <Route path="/showcase" element={<Showcase enabled={workspace.user.draftsEnabled} />} />
            <Route path="*" element={<Navigate to="/tickets" replace />} />
          </Routes>
        </main>
      </div>
    </WorkspaceContext.Provider>
  );
}
