import { useEffect, useState } from 'react';
import { BrandMark, BRAND_NAME } from '../ui/Brand';
import { Button, Callout, usePageTitle } from '../ui';
import { storeSession } from '../lib/auth';
import { completeSso, safePath, ssoErrorText } from '../lib/sso';

// /sso/complete#code=… | #error=CODE | #test=ok | #test=failed&error=CODE
// Where the identity provider's answer lands, by way of the backend. A sign-in exchanges
// its one-time code for the session and goes on to the page the person wanted; a test
// (Settings → Single sign-on → Test sign-in) only says how it went.
type View = { kind: 'working' } | { kind: 'error'; code: string | null } | { kind: 'test'; ok: boolean; code: string | null };

// The exchange works once; React's development double render must not spend it twice.
let exchange: Promise<{ returnTo: string } | { code: string | null }> | null = null;
// The answer is read from the address once (and removed from it), for the same reason.
let answer: { code: string | null; error: string | null; test: string | null } | null = null;

export function SsoComplete() {
  usePageTitle('Single sign-on');
  const [view, setView] = useState<View>({ kind: 'working' });

  useEffect(() => {
    if (!answer) {
      const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      answer = { code: params.get('code'), error: params.get('error'), test: params.get('test') };
      // The code leaves the address bar and the history at once.
      if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
    }
    const { code, error, test } = answer;
    if (test) { setView({ kind: 'test', ok: test === 'ok', code: error }); return; }
    if (!code) { setView({ kind: 'error', code: error || 'SSO_STATE_INVALID' }); return; }
    if (!exchange) {
      exchange = completeSso(code)
        .then(session => { storeSession(session); return { returnTo: safePath(session.returnTo) }; })
        .catch((e: any) => ({ code: e?.code || null }));
    }
    let alive = true;
    exchange.then(result => {
      if ('returnTo' in result) window.location.replace(result.returnTo);
      else if (alive) setView({ kind: 'error', code: result.code });
    });
    return () => { alive = false; };
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center qa-auth-bg px-4 py-10">
      <div className="bg-card border border-line rounded-xl shadow-lg p-7 w-full max-w-sm space-y-4">
        <div>
          <BrandMark size={36} className="mb-3" />
          <h1 className="text-xl font-semibold text-ink">{BRAND_NAME}</h1>
          <p className="text-sm text-muted mt-1">{view.kind === 'test' ? 'Single sign-on test' : 'Single sign-on'}</p>
        </div>
        {view.kind === 'working' && <p className="text-sm text-muted" role="status">Signing you in…</p>}
        {view.kind === 'error' && (
          <>
            <Callout tone="danger" title="You are not signed in">{ssoErrorText(view.code)}</Callout>
            <Button className="w-full" onClick={() => window.location.assign('/')}>Back to sign in</Button>
          </>
        )}
        {view.kind === 'test' && view.ok && (
          <>
            <Callout tone="success" title="The test sign-in worked">Your identity provider signed in an address in a verified domain, and its answer was verified. Nobody was signed in and nothing was created. You can close this tab and go back to Settings.</Callout>
            <Button variant="secondary" className="w-full" onClick={() => window.close()}>Close this tab</Button>
          </>
        )}
        {view.kind === 'test' && !view.ok && (
          <>
            <Callout tone="danger" title="The test sign-in did not work">{ssoErrorText(view.code)}{view.code ? <span className="block mt-1 font-mono text-[11px]">{view.code.replace(/[^A-Z_]/g, '')}</span> : null}</Callout>
            <Button variant="secondary" className="w-full" onClick={() => window.close()}>Close this tab</Button>
          </>
        )}
      </div>
    </div>
  );
}
