import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import { fetchProjects } from '../lib/api';
import type { Project } from '../types';

interface AppContextType {
  projects: Project[];
  isLoading: boolean;
  refreshProjects: () => Promise<void>;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export function AppProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  async function refreshProjects() {
    setIsLoading(true);
    try {
      const data = await fetchProjects();
      setProjects(data.projects);
    } catch (err) {
      console.error('Failed to fetch projects:', err);
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => { refreshProjects(); }, []);

  return (
    <AppContext.Provider value={{ projects, isLoading, refreshProjects }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
