import { useEffect, useState } from 'react';
import { stopBatchConfirm } from '../lib/runWords';

/** What the question before Stop says of the runs, kept true while it is open: tests go on finishing behind it. */
export function StopBatchCount({ done, of, what = 'batch', read }: { done: number; of: number; what?: 'batch' | 'runs'; read: () => Promise<{ done: number; of: number }> }) {
  const [now, setNow] = useState({ done, of });
  useEffect(() => {
    let shown = true;
    const look = () => { read().then(n => { if (shown) setNow(n); }).catch(() => {}); };
    look();
    const timer = setInterval(look, 2000);
    return () => { shown = false; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <span aria-live="polite" data-testid="stop-count">{stopBatchConfirm(now.done, now.of, what).message}</span>;
}

/** How many of a batch's or comparison's runs are over. */
export const overOf = (runs: { status: string }[]) => ({ done: runs.filter(r => r.status !== 'queued' && r.status !== 'running').length, of: runs.length });
