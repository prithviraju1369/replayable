import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { fetchMe, switchOrg as apiSwitchOrg, storeSession, signOut } from '../lib/auth';
import { getAuthToken } from '../lib/api';
import { AccessGate } from '../pages/AccessGate';
import type { AuthUser, Org, OrgSummary } from '../types';

interface AuthContextType {
  ready: boolean;
  authed: boolean;
  type: string | null;          // user | apikey | legacy
  user: AuthUser | null;
  org: Org | null;
  role: string | null;
  orgs: OrgSummary[];
  refresh: () => Promise<void>;
  switchOrg: (orgId: string) => Promise<void>;
  signOut: () => void;
  canManage: boolean;
  viewOnly: boolean;
  staff: boolean;               // one of the people who run the service: sees the Admin page
  waiting: false | 'restarting' | 'busy';
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [type, setType] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [org, setOrg] = useState<Org | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [orgs, setOrgs] = useState<OrgSummary[]>([]);
  const [staff, setStaff] = useState(false);
  // Invite only: set until an administrator has let this person in (or when access was taken away).
  const [access, setAccess] = useState<{ state: 'pending' | 'declined'; note: string | null; heard: { from: string; detail: string | null } | null } | null>(null);
  const [waiting, setWaiting] = useState<false | 'restarting' | 'busy'>(false);     // the server is not answering; we keep asking

  async function refresh() {
    if (!getAuthToken()) { setAuthed(false); setReady(true); return; }
    // The service restarts for a few seconds during an update. A sign-in check that fails
    // because the server did not answer (no reply, or a 5xx from the proxy) says nothing
    // about who is signed in: wait and ask again instead of showing the sign-in page.
    for (let attempt = 0; ; attempt++) {
      try {
        const me = await fetchMe();
        setType(me.type); setUser(me.user); setOrg(me.org); setRole(me.role); setOrgs(me.orgs || []); setStaff(me.staff === true);
        setAccess(me.access ? { state: me.access, note: me.accessNote ?? null, heard: me.accessHeard ?? null } : null);
        setAuthed(true); setWaiting(false); setReady(true);
        return;
      } catch (err: any) {
        const refused = typeof err?.status === 'number' && err.status >= 400 && err.status < 500 && err.status !== 429;
        if (refused || attempt >= 40) { setAuthed(false); setWaiting(false); setReady(true); return; }      // about two minutes
        setWaiting(err?.status === 429 ? 'busy' : 'restarting');
        await new Promise(r => setTimeout(r, err?.status === 429 ? 10000 : 3000));
      }
    }
  }

  async function switchOrg(orgId: string) {
    const session = await apiSwitchOrg(orgId);
    storeSession(session);
    window.location.href = '/';
  }

  useEffect(() => { refresh(); }, []);
  // The server refused something because access was taken away while the page was open.
  useEffect(() => { const look = () => { refresh(); }; window.addEventListener('qa:access', look); return () => window.removeEventListener('qa:access', look); }, []);

  const canManage = type === 'legacy' || role === 'owner' || role === 'admin';
  // A viewer reads everything and changes nothing (backend middleware/viewOnly.js).
  const viewOnly = type === 'user' && role === 'viewer';

  return (
    <AuthContext.Provider value={{ ready, authed, type, user, org, role, orgs, refresh, switchOrg, signOut, canManage, viewOnly, staff, waiting }}>
      {ready && authed && access ? <AccessGate email={user?.email} access={access.state} note={access.note} heard={access.heard} onCheck={refresh} /> : children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
