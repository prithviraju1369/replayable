import { useEffect, useState } from 'react';
import { RouterProvider } from 'react-router';
import { router } from './routes';
import { AppProvider } from './context/AppContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Login } from './pages/Login';
import { Invite } from './pages/Invite';
import { ForgotPassword, ResetPassword, VerifyEmail, VerifyGate, VerifyReminder } from './pages/AccountEmail';
import { fetchAuthConfig } from './lib/auth';
import { Connect } from './pages/Connect';
import { Welcome } from './pages/Welcome';
import { OAuthAuthorize } from './pages/OAuthAuthorize';
import { SsoComplete } from './pages/SsoComplete';
import { ConfirmProvider } from './ui/confirm';

function Gate() {
  const { ready, authed, refresh, type, user, waiting } = useAuth();
  const [verification, setVerification] = useState<'required' | 'optional' | 'off'>('off');
  useEffect(() => { fetchAuthConfig().then(c => setVerification(c.emailVerification || 'off')).catch(() => {}); }, []);
  if (!ready) {
    return (
      <div className="h-screen flex flex-col items-center justify-center gap-1 text-sm text-subtle px-6 text-center">
        {waiting === 'busy' ? <><span className="text-ink font-medium">Too many requests at once</span><span>Replayable asks again in a few seconds. The page continues by itself.</span></> : waiting ? <><span className="text-ink font-medium">Replayable is restarting</span><span>This usually takes a few seconds. The page continues by itself.</span></> : 'Loading…'}
      </div>
    );
  }
  if (!authed) return <Login onAuthed={refresh} />;
  const unverified = type === 'user' && !!user && user.email_verified === false;
  // Until the address is confirmed the account can do nothing else (the API refuses too).
  if (unverified && verification === 'required') return <VerifyGate email={user!.email} onVerified={refresh} />;
  return (
    <AppProvider>
      <ConfirmProvider>
        <div className="h-screen flex flex-col">
          {unverified && verification === 'optional' && <VerifyReminder email={user?.email} />}
          <div className="flex-1 min-h-0 overflow-auto"><RouterProvider router={router} /></div>
        </div>
      </ConfirmProvider>
    </AppProvider>
  );
}

export default function App() {
  // Invitation links must work before sign-in, so they bypass the gate.
  const inviteMatch = window.location.pathname.match(/^\/invite\/([^/]+)$/);
  if (inviteMatch) return <Invite token={decodeURIComponent(inviteMatch[1])} />;
  // Links from our own messages, opened signed out.
  if (window.location.pathname === '/forgot-password') return <ForgotPassword />;
  if (window.location.pathname === '/reset-password') return <ResetPassword />;
  if (window.location.pathname === '/verify-email') return <VerifyEmail />;
  // Native clients (desktop app, extension) sign in through this page; it shows the same
  // Login when signed out and the approve card when signed in.
  if (window.location.pathname === '/connect') return <AuthProvider><Connect /></AuthProvider>;
  // The guided start: the recorder opens it right after it is installed (public, signs up inline).
  if (window.location.pathname === '/welcome') return <AuthProvider><Welcome /></AuthProvider>;
  // An assistant app (Claude, ChatGPT, Cursor …) sends a person here to connect it (standard sign-in for MCP).
  if (window.location.pathname === '/oauth/authorize') return <AuthProvider><OAuthAuthorize /></AuthProvider>;
  // Where a single sign-on attempt comes back from the identity provider.
  if (window.location.pathname === '/sso/complete') return <SsoComplete />;
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  );
}
