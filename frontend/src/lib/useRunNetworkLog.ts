import { useEffect, useState } from 'react';
import { fetchRunNetworkLog } from './api';
import type { NetworkLog } from './networkLog';

export type NetworkLogSource = { log: NetworkLog | null; state: 'loading' | 'ready' | 'error' };

// The run's network log, loaded once for the page (the step pane and the Network tab
// share it) and asked again when the run ends: the log is saved just before the final status.
export function useRunNetworkLog(runId: string, finished: boolean, enabled = true): NetworkLogSource {
  const [src, setSrc] = useState<NetworkLogSource>({ log: null, state: 'loading' });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setSrc(s => ({ ...s, state: s.log ? s.state : 'loading' }));
    fetchRunNetworkLog(runId)
      .then(d => { if (live) setSrc({ log: (d.log as NetworkLog | null) ?? null, state: 'ready' }); })
      .catch(() => { if (live) setSrc(s => ({ ...s, state: 'error' })); });
    return () => { live = false; };
  }, [runId, finished, enabled]);
  return src;
}
