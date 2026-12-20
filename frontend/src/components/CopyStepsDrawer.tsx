import { Picker } from '../ui/Picker';
import { useState, useEffect } from 'react';
import { stepSummary } from '../lib/stepLabels';
import { useNavigate } from 'react-router';
import { Copy, X } from 'lucide-react';
import { copySteps, extractSharedSteps, fetchProjects, fetchSessions, fetchSession } from '../lib/api';
import { StepBadge, VALIDATION_TYPES } from './StepBadge';
import type { Action, Session } from '../types';
import { toast } from 'sonner';
import { Select } from '../ui';

interface Props {
  sessionId: string;
  sessionTitle: string;
  actions: Action[]; // every step of the test, design and spacing checks too (they are copied like any step)
  onClose: () => void;
  /** the test itself changed (its steps moved into a shared test): reload it */
  onChanged?: () => void;
}

function stepDesc(action: Action): string {
  if (action.action_type === 'assert-network-request' || action.action_type === 'assert-network-not-called') {
    try {
      return JSON.parse(action.value || '{}').urlPattern || action.value || '—';
    } catch {
      return action.value || '—';
    }
  }
  return stepSummary(action);
}

export function CopyStepsDrawer({ sessionId, sessionTitle, actions, onClose, onChanged }: Props) {
  // Escape closes the panel; one inside an open list (ui/Picker) closes only that list.
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  const navigate = useNavigate();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // 'shared': the steps MOVE into a new test of this project and this test runs them from it.
  const [mode, setMode] = useState<'new' | 'existing' | 'shared'>('new');
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [newProjectId, setNewProjectId] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [existingProjectId, setExistingProjectId] = useState('');
  const [existingProjectSessions, setExistingProjectSessions] = useState<Session[]>([]);
  const [existingSessionId, setExistingSessionId] = useState('');
  const [existingTargetActions, setExistingTargetActions] = useState<Action[]>([]);
  const [insertAfterSequence, setInsertAfterSequence] = useState<number | null>(null);
  const [loadingExisting, setLoadingExisting] = useState(false);

  useEffect(() => {
    fetchProjects().then(d => {
      setProjects(d.projects);
      if (d.projects.length > 0) setNewProjectId(d.projects[0].id);
    }).catch(console.error);
  }, []);

  async function handleExistingProjectChange(projectId: string) {
    setExistingProjectId(projectId);
    setExistingSessionId('');
    setExistingTargetActions([]);
    setInsertAfterSequence(null);
    if (!projectId) { setExistingProjectSessions([]); return; }
    setLoadingExisting(true);
    try {
      const data = await fetchSessions(projectId);
      setExistingProjectSessions(data.sessions.filter((s: Session) => s.status === 'completed'));
    } catch { setExistingProjectSessions([]); }
    finally { setLoadingExisting(false); }
  }

  async function handleExistingSessionChange(sessionId: string) {
    setExistingSessionId(sessionId);
    setInsertAfterSequence(null);
    if (!sessionId) { setExistingTargetActions([]); return; }
    setLoadingExisting(true);
    try {
      const data = await fetchSession(sessionId);
      const NON_FUNCTIONAL = new Set(['visual-check', 'spacing-check']);
      setExistingTargetActions(data.actions.filter((a: Action) => !NON_FUNCTIONAL.has(a.action_type)));
    } catch { setExistingTargetActions([]); }
    finally { setLoadingExisting(false); }
  }

  function toggle(id: string) {
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  const selectedIds = actions.filter(a => selected.has(a.id)).map(a => a.id);

  async function handleConfirm() {
    if (selectedIds.length === 0) return;
    if (mode === 'new' && (!newProjectId || !newTitle.trim())) return;
    if (mode === 'shared' && !newTitle.trim()) return;
    setSaving(true);
    setError('');
    try {
      if (mode === 'shared') {
        const made = await extractSharedSteps(sessionId, selectedIds, newTitle.trim());
        toast.success(`“${made.shared.title}” is a test of its own now, and this test runs its steps`);
        onClose();
        onChanged?.();
        return;
      }
      const target = mode === 'new'
        ? { mode: 'new' as const, projectId: newProjectId, title: newTitle.trim() }
        : { mode: 'existing' as const, sessionId: existingSessionId, insertAfterSequence };
      const result = await copySteps(sessionId, selectedIds, target);
      if (result.warnings.length > 0) {
        toast.warning('Copied with warnings', { description: result.warnings.map(w => w.message).join(' ') });
      }
      onClose();
      navigate(`/tests/${result.session.id}`);
    } catch (err: any) {
      setError(err.message || 'Copy failed');
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 qa-backdrop z-50 flex justify-end" onClick={onClose}>
      <div className="bg-card w-full max-w-xl h-full overflow-y-auto shadow-2xl flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-4 border-b bg-raised flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Copy className="w-5 h-5 text-brand-600" />
            <h3 className="text-lg font-semibold text-ink">Copy steps</h3>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-subtle hover:text-ink"><X className="w-5 h-5" aria-hidden /></button>
        </div>

        <div className="px-6 py-4 border-b">
          <p className="text-sm text-muted">Select steps to copy from this test.</p>
          <p className="text-xs text-subtle mt-1">Source: <span className="font-medium text-ink">{sessionTitle}</span></p>
        </div>

        {error && (
          <div className="mx-6 mt-4 bg-danger-bg border border-danger-border text-danger-fg text-sm rounded-lg px-4 py-2">{error}</div>
        )}

        <div className="flex-1 px-6 py-4 space-y-0.5 overflow-y-auto">
          {actions.map(action => {
            const isValidation = VALIDATION_TYPES.has(action.action_type);
            return (
              <label
                key={action.id}
                className={`flex items-center gap-3 py-2 px-3 rounded-md hover:bg-raised cursor-pointer ${isValidation ? 'border-l-2 border-l-indigo-200 bg-brand-50/20' : ''}`}
              >
                <input type="checkbox" checked={selected.has(action.id)} onChange={() => toggle(action.id)} className="rounded border-line-strong text-brand-600 focus:ring-brand-300" />
                <span className="text-xs text-subtle w-7 text-right shrink-0">{action.sequence}</span>
                <StepBadge actionType={action.action_type} />
                <span className="text-xs text-muted truncate flex-1">{stepDesc(action)}</span>
              </label>
            );
          })}
        </div>

        <div className="px-6 py-4 border-t space-y-3">
          {actions.some(a => selected.has(a.id) && a.action_type === 'visual-check') && <p className="text-xs text-muted" data-testid="copy-design-note">A design check is read with the Figma token of the project it is in: copied into another project, that project needs a Figma token.</p>}
          <div className="flex gap-2">
            <button
              onClick={() => setMode('new')}
              className={`flex-1 px-3 py-2 rounded-md text-sm font-medium border ${mode === 'new' ? 'bg-brand-50 border-brand-300 text-brand-700' : 'border-line text-muted'}`}
            >
              New test
            </button>
            <button
              onClick={() => setMode('existing')}
              className={`flex-1 px-3 py-2 rounded-md text-sm font-medium border ${mode === 'existing' ? 'bg-brand-50 border-brand-300 text-brand-700' : 'border-line text-muted'}`}
            >
              Existing test
            </button>
            <button
              onClick={() => setMode('shared')}
              className={`flex-1 px-3 py-2 rounded-md text-sm font-medium border ${mode === 'shared' ? 'bg-brand-50 border-brand-300 text-brand-700' : 'border-line text-muted'}`}
            >
              A shared test
            </button>
          </div>

          {mode === 'shared' && (
            <div className="space-y-2" data-testid="shared-target">
              <input
                value={newTitle}
                onChange={e => setNewTitle(e.target.value)}
                placeholder="e.g. Sign in"
                aria-label="The shared test's name"
                className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300"
              />
              <p className="text-xs text-muted">The steps move into a new test with this name, and this test runs them from there, exactly as before. Other tests can then use them too ("Run another test's steps"), and a change is made in one place. The steps must be next to each other.</p>
            </div>
          )}

          {mode === 'new' && (
            <div className="space-y-2">
              <Picker value={newProjectId} onChange={setNewProjectId} label="Project of the new test" items={projects.map(p => ({ value: p.id, label: p.name }))} searchPlaceholder="Find a project" recentKey="project" />
              <input
                value={newTitle}
                onChange={e => setNewTitle(e.target.value)}
                placeholder="e.g. Shared Login Flow"
                className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300"
              />
            </div>
          )}

          {mode === 'existing' && (
            <div className="space-y-2">
              <Picker value={existingProjectId} onChange={handleExistingProjectChange} label="Project of the test" placeholder="Select project…" items={projects.map(p => ({ value: p.id, label: p.name }))} searchPlaceholder="Find a project" recentKey="project" />

              {loadingExisting && <p className="text-xs text-subtle">Loading…</p>}

              {!loadingExisting && existingProjectId && (
                <Picker value={existingSessionId} onChange={handleExistingSessionChange} label="Test to copy the steps into" placeholder="Select test…" searchPlaceholder="Find a test"
                  items={existingProjectSessions.filter(s => s.id !== sessionId).map(s => ({ value: s.id, label: s.title || 'Untitled test' })).sort((a, b) => a.label.localeCompare(b.label))} />
              )}

              {!loadingExisting && existingSessionId && (
                <div className="border rounded-md p-2 max-h-40 overflow-y-auto space-y-1">
                  <label className="flex items-center gap-2 text-xs text-muted">
                    <input type="radio" name="insertAfter" checked={insertAfterSequence === null} onChange={() => setInsertAfterSequence(null)} />
                    At the start
                  </label>
                  {existingTargetActions.map(a => (
                    <label key={a.id} className="flex items-center gap-2 text-xs text-muted">
                      <input type="radio" name="insertAfter" checked={insertAfterSequence === a.sequence} onChange={() => setInsertAfterSequence(a.sequence)} />
                      After step {a.sequence}: {stepDesc(a)}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t flex gap-3">
          <button
            onClick={handleConfirm}
            disabled={
              selectedIds.length === 0 || saving ||
              (mode === 'new' && !newTitle.trim()) ||
              (mode === 'shared' && !newTitle.trim()) ||
              (mode === 'existing' && !existingSessionId)
            }
            className="flex-1 px-4 py-2.5 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-hover disabled:opacity-50"
          >
            {mode === 'shared'
              ? (saving ? 'Moving…' : `Make a shared test of ${selectedIds.length} step${selectedIds.length !== 1 ? 's' : ''}`)
              : (saving ? 'Copying...' : `Copy ${selectedIds.length} Step${selectedIds.length !== 1 ? 's' : ''}`)}
          </button>
          <button onClick={onClose} className="px-4 py-2.5 border border-line-strong rounded-lg text-sm text-muted hover:bg-raised">Cancel</button>
        </div>
      </div>
    </div>
  );
}
