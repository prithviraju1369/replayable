// Reads where a run would go (GET /api/run-route; the sentences are in runRoute.ts).
import { useEffect, useState } from 'react';
import { apiFetch } from './api';
import { awaitsThisComputer, routeQuery, type RunRoute, type RouteQuery } from './runRoute';
import { thisComputer, thisComputerGettingReady } from './desktop';

// Inside the desktop app the question says which computer it is asked on: among the
// person's own computers that one goes first, and while it is getting ready a run waits for it.
const asked = (q: RouteQuery): RouteQuery => (q.from === undefined && thisComputer() ? { ...q, from: thisComputer(), ...(thisComputerGettingReady() ? { fromState: 'starting' as const } : {}) } : q);
export const fetchRunRoute = (q: RouteQuery = {}) => apiFetch<{ route: RunRoute }>(`/run-route${routeQuery(asked(q))}`).then(r => r.route);

// The answer for `q`, read again when the question changes, every `pollMs` while the page
// is in front (a computer comes online, another finishes its test; 0 = never) and when the
// person comes back to the page (they may just have opened the desktop app).
// `failed`: it could not be read and nothing earlier is known; the server then decides
// when the run starts, as it always did.
export function useRunRoute(q: RouteQuery = {}, { pollMs = 5000, enabled = true }: { pollMs?: number; enabled?: boolean } = {}): { route: RunRoute | null; failed: boolean } {
  const [state, setState] = useState<{ route: RunRoute | null; failed: boolean; key: string }>({ route: null, failed: false, key: '' });
  const key = routeQuery(asked(q));
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const read = () => fetchRunRoute(q)
      .then(route => { if (alive) setState({ route, failed: false, key }); })
      .catch(() => { if (alive) setState(s => (s.route && s.key === key ? s : { route: null, failed: true, key })); });
    read();
    const onBack = () => { if (document.visibilityState !== 'hidden') read(); };
    const timer = pollMs > 0 ? setInterval(onBack, pollMs) : null;
    window.addEventListener('focus', onBack);
    document.addEventListener('visibilitychange', onBack);
    return () => { alive = false; if (timer) clearInterval(timer); window.removeEventListener('focus', onBack); document.removeEventListener('visibilitychange', onBack); };
  }, [key, pollMs, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  // An answer to an earlier question (another environment, other browsers) is not this one's.
  return state.key === key ? { route: state.route, failed: state.failed } : { route: null, failed: false };
}

// Inside the desktop app, in the moment after it opens: its test engine runs but has not
// reached the platform yet, which therefore still answers "no computer is online" and would
// send the run to the cloud. For that moment the run form waits for this computer (it reads
// the answer again every second or two meanwhile). A moment only: an engine that cannot
// connect at all must not hold back a run the cloud can take, so after CONNECT_WAIT_MS the
// plain answer stands again.
export const CONNECT_WAIT_MS = 15000;
export function useComputerConnecting(engineState: string | null | undefined, route: RunRoute | null): boolean {
  const pending = awaitsThisComputer(route, engineState);
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!pending) { setOver(false); return; }
    const timer = setTimeout(() => setOver(true), CONNECT_WAIT_MS);
    return () => clearTimeout(timer);
  }, [pending]);
  return pending && !over;
}
