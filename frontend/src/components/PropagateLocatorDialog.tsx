import { useState } from 'react';
import { GitBranch, X } from 'lucide-react';
import { propagateLocator } from '../lib/api';
import type { PropagationCandidate } from '../lib/api';

interface Props {
  actionId: string;
  newValue: string;
  candidates: PropagationCandidate[];
  onClose: () => void;
}

export function PropagateLocatorDialog({ actionId, newValue, candidates, onClose }: Props) {
  const eligible = candidates.filter(c => !c.diverged);
  const diverged = candidates.filter(c => c.diverged);
  const [checked, setChecked] = useState<Set<string>>(new Set(eligible.map(c => c.actionId)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function toggle(id: string) {
    setChecked(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function handleApply() {
    setSaving(true);
    setError('');
    try {
      await propagateLocator(actionId, newValue, [...checked]);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to apply');
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 qa-backdrop z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card rounded-xl shadow-2xl w-full max-w-lg" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-4 border-b bg-raised rounded-t-xl flex items-center justify-between">
          <div className="flex items-center gap-2">
            <GitBranch className="w-5 h-5 text-brand-600" />
            <h3 className="text-lg font-semibold text-ink">Use this fix in other tests too?</h3>
          </div>
          <button onClick={onClose} className="p-1 text-subtle hover:text-ink"><X className="w-5 h-5" /></button>
        </div>

        <div className="px-6 py-4 border-b">
          <p className="text-sm text-muted">
            New value: <span className="font-mono text-xs bg-raised px-1.5 py-0.5 rounded">{newValue}</span>
          </p>
          <p className="text-xs text-subtle mt-1">These tests have the same step.</p>
        </div>

        {error && (
          <div className="mx-6 mt-4 bg-danger-bg border border-danger-border text-danger-fg text-sm rounded-lg px-4 py-2">{error}</div>
        )}

        <div className="px-6 py-4 space-y-2 max-h-64 overflow-y-auto">
          {eligible.map(c => (
            <label key={c.actionId} className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={checked.has(c.actionId)} onChange={() => toggle(c.actionId)} className="mt-0.5" />
              <span>
                <span className="font-medium text-ink">{c.sessionTitle}</span>
                <span className="text-subtle"> · {c.projectName}</span>
                <span className="block text-xs text-subtle font-mono">{c.currentValue || '—'}</span>
              </span>
            </label>
          ))}
          {diverged.map(c => (
            <div key={c.actionId} className="flex items-start gap-2 text-sm opacity-50">
              <input type="checkbox" disabled className="mt-0.5" />
              <span>
                <span className="font-medium text-ink">{c.sessionTitle}</span>
                <span className="text-subtle"> · {c.projectName}</span>
                <span className="block text-xs text-warning-fg">Already edited independently — not touched</span>
              </span>
            </div>
          ))}
        </div>

        <div className="px-6 py-4 border-t flex gap-3">
          <button
            onClick={handleApply}
            disabled={checked.size === 0 || saving}
            className="flex-1 px-4 py-2.5 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-hover disabled:opacity-50"
          >
            {saving ? 'Applying...' : `Apply to ${checked.size} test${checked.size !== 1 ? 's' : ''}`}
          </button>
          <button onClick={onClose} className="px-4 py-2.5 border border-line-strong rounded-lg text-sm text-muted hover:bg-raised">Skip</button>
        </div>
      </div>
    </div>
  );
}
