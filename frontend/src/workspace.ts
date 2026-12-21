import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import type { createTicketStore } from './store/createTicketStore';
import type { User } from './types/user';

interface Workspace {
  trial: boolean;
  user: Pick<User, 'id' | 'name' | 'role'>;
  tickets: ReturnType<typeof createTicketStore>;
  calls: typeof import('./services/callService');
  logs: typeof import('./services/logService');
}

export const WorkspaceContext = createContext<Workspace | null>(null);

export function useWorkspace() {
  const workspace = useContext(WorkspaceContext);
  if (!workspace) throw new Error('Workspace provider is required.');
  return workspace;
}

export function useWorkspaceTickets() {
  return useStore(useWorkspace().tickets);
}
