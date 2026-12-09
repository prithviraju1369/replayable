// Traceability → the Zephyr test cases no test has yet (backend services/zephyrService.js toRecord):
// what is left to record. Only when results go to Zephyr; nothing is asked of Zephyr otherwise.
import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../lib/api';
import { Callout, Card, Pager, usePaging } from '../ui';

interface ToRecord { on: boolean; projects?: string[]; cases: { key: string; name: string }[]; more: boolean; checkedAt?: string }

export function ZephyrToRecord({ q }: { q: string }) {
  const [list, setList] = useState<ToRecord | null>(null);
  const [problem, setProblem] = useState<{ code: string; message: string } | null>(null);
  useEffect(() => {
    let live = true;
    apiFetch<{ zephyr: { on?: boolean } }>('/zephyr')
      .then(d => (d.zephyr?.on ? apiFetch<{ toRecord: ToRecord }>('/zephyr/to-record').then(r => { if (live) setList(r.toRecord); }) : undefined))
      .catch((e: any) => { if (live) setProblem({ code: e.code || '', message: e.message || '' }); });
    return () => { live = false; };
  }, []);
  const shown = useMemo(() => (list?.cases || []).filter(c => !q || c.key.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)), [list, q]);
  const paging = usePaging(shown, q);
  if (problem) {
    return problem.code === 'ZEPHYR_KEY'
      ? <Callout tone="warning" title="The Zephyr test cases with no test yet cannot be shown" className="mt-6"><p>{problem.message}</p></Callout>
      : problem.code === 'ZEPHYR_DOWN' ? <p className="mt-6 text-sm text-muted">Zephyr did not answer, so its test cases with no test yet are not shown. Open the page again in a minute.</p> : null;
  }
  if (!list?.on || !list.cases.length) return null;
  return (
    <section className="mt-6" aria-label="Zephyr test cases with no test yet" data-testid="zephyr-to-record">
      <h2 className="text-sm font-semibold text-ink mb-1">Zephyr test cases with no test yet ({list.cases.length}{list.more ? '+' : ''})</h2>
      <p className="text-xs text-muted mb-2">In {list.projects?.join(', ')}. Record each one, then put its key on the test's own page as its linked test case: it leaves this list, and its results go to Zephyr.</p>
      <Card className="overflow-hidden">
        {shown.length ? (
          <ul className="divide-y divide-line">{paging.rows.map(c => <li key={c.key} className="px-4 py-2.5 text-sm flex flex-wrap gap-x-3"><span className="font-mono text-xs text-ink">{c.key}</span><span className="text-ink min-w-0 break-words">{c.name || 'No name'}</span></li>)}</ul>
        ) : <p className="px-4 py-3 text-sm text-muted">None matches the search.</p>}
        <Pager paging={paging} noun="test cases" className="border-t border-line px-4 py-2" />
      </Card>
      {list.more && <p className="text-xs text-muted mt-1">There are more in Zephyr than are shown here.</p>}
    </section>
  );
}
