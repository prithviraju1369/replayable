// "Run another test's steps" (`run-test`) on the test page: which test's steps run in this
// step's place. The value is JSON { sessionId, title } (backend lib/includedTests.js: the
// server puts the steps in when a run is made, so every way of running does the same).
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button, Select } from '../ui';
import { fetchSessions } from '../lib/api';
import { SaveStep } from './SaveStep';

interface TestRow { id: string; title: string; action_count?: number; helper?: boolean }

const stepsOf = (t: TestRow) => typeof t.action_count === 'number' ? ` (${t.action_count} ${t.action_count === 1 ? 'step' : 'steps'})` : '';
// The tests to choose from: helpers first, in a group of their own and named as helpers, then the other tests.
export function TestOptions({ tests }: { tests: TestRow[] | null }) {
  const helpers = (tests || []).filter(t => t.helper);
  const others = (tests || []).filter(t => !t.helper);
  if (!helpers.length) return <>{others.map(t => <option key={t.id} value={t.id}>{t.title}{stepsOf(t)}</option>)}</>;
  return (
    <>
      <optgroup label="Helpers">{helpers.map(t => <option key={t.id} value={t.id}>{t.title} · helper{stepsOf(t)}</option>)}</optgroup>
      {others.length > 0 && <optgroup label="Other tests">{others.map(t => <option key={t.id} value={t.id}>{t.title}{stepsOf(t)}</option>)}</optgroup>}
    </>
  );
}

// The tests of the project that can be used here: every one but this test itself.
export function useProjectTests(projectId: string | null | undefined, ownId: string | null | undefined) {
  const [tests, setTests] = useState<TestRow[] | null>(null);
  useEffect(() => {
    let alive = true;
    if (!projectId) { setTests([]); return; }
    fetchSessions(projectId)
      .then(d => { if (alive) setTests((d.sessions || []).filter((s: any) => s.id !== ownId).map((s: any) => ({ id: s.id, title: s.title || 'Untitled test', action_count: s.action_count, helper: !!s.is_helper })).sort((a: TestRow, b: TestRow) => a.title.localeCompare(b.title))); })
      .catch(() => { if (alive) setTests([]); });
    return () => { alive = false; };
  }, [projectId, ownId]);
  return tests;
}

export function RunTestEditor({ value, projectId, ownId, onSave }: { value: string | null; projectId: string | null | undefined; ownId: string | null | undefined; onSave: (value: string) => void }) {
  const parsed: { sessionId?: string; title?: string } = (() => { try { return JSON.parse(value || '{}') || {}; } catch { return {}; } })();
  const tests = useProjectTests(projectId, ownId);
  const [chosen, setChosen] = useState(parsed.sessionId || '');
  const current = tests?.find(t => t.id === parsed.sessionId) || null;
  const picked = tests?.find(t => t.id === chosen) || null;
  const gone = !!parsed.sessionId && tests !== null && !current;
  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-2" data-testid="run-test-editor">
      <p className="text-muted">
        The steps of the chosen test run here, in this step's place, every time this test runs. Change that test and this one follows.
        {' '}A value it remembers, or a variable it uses, is this run's like any other.
      </p>
      {gone && <p className="text-danger-fg">“{parsed.title || 'The test this step names'}” is not among this project's tests any more, so this test cannot run. Choose another, or remove the step.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Select value={chosen} onChange={e => setChosen(e.target.value)} aria-label="The test whose steps run here" className="!w-auto max-w-full text-xs" disabled={tests === null}>
          <option value="">{tests === null ? 'Reading the tests…' : 'Choose a test…'}</option>
          <TestOptions tests={tests} />
        </Select>
        <SaveStep dirty={!!picked && chosen !== (parsed.sessionId || '')} onSave={() => picked && onSave(JSON.stringify({ sessionId: picked.id, title: picked.title }))} />
        {current && <Link to={`/tests/${current.id}`} className="text-brand-700 hover:underline">Open “{current.title}”</Link>}
      </div>
      <p className="text-subtle">A test used this way may itself use another, three levels in all, and never itself. On a run, each of its steps says which test it is from.</p>
    </div>
  );
}
