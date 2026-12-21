import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import Header from './Header';
import { useAuthStore } from '../../store/authStore';
import { useTicketStore } from '../../store/ticketStore';
import * as calls from '../../services/callService';
import * as logs from '../../services/logService';
import { WorkspaceContext } from '../../workspace';

export default function DashboardLayout() {
  const user = useAuthStore((state) => state.user);
  if (!user) return null;
  return (
    <div className="flex h-screen bg-gray-50 overflow-hidden">
      <Sidebar />
      <div className="flex min-w-0 flex-col flex-1 overflow-hidden">
        <Header />
        <main className="flex-1 overflow-auto">
          <WorkspaceContext.Provider value={{ trial: false, user, tickets: useTicketStore, calls, logs }}>
            <Outlet />
          </WorkspaceContext.Provider>
        </main>
      </div>
    </div>
  );
}
