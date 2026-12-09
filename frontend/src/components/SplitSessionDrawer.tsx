import { useState } from 'react';
import { StepBadge } from './StepBadge';
import { stepSummary } from '../lib/stepLabels';
import { useNavigate } from 'react-router';
import { Scissors, X } from 'lucide-react';
import { splitSession } from '../lib/api';
import type { Action } from '../types';

interface Props {
  sessionId: string;
  projectId: string;
  sessionTitle: string;
  actions: Action[];
  onClose: () => void;
}

export function SplitSessionDrawer({ sessionId, projectId, sessionTitle, actions, onClose }: Props) {
  const navigate = useNavigate();
  const [cutPoints, setCutPoints] = useState<Set<number>>(new Set());
  const [childTitles, setChildTitles] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const sortedCuts = [...cutPoints].sort((a, b) => a - b);
  const boundaries = [0, ...sortedCuts, actions.length];
  const segments = boundaries.slice(0, -1).map((start, i) => ({
    index: i,
    from: actions[start]?.sequence ?? start + 1,
    to: actions[boundaries[i + 1] - 1]?.sequence ?? boundaries[i + 1],
    count: boundaries[i + 1] - start,
  }));
  const total = segments.length;

  function toggleCut(afterIndex: number) {
    setCutPoints(prev => {
      const next = new Set(prev);
      next.has(afterIndex) ? next.delete(afterIndex) : next.add(afterIndex);
      return next;
    });
  }

  async function handleConfirm() {
    if (cutPoints.size === 0) return;
    setSaving(true);
    setError('');
    try {
      const pts = [...cutPoints].sort((a, b) => a - b);
      const titles = segments.map((_, i) => childTitles[i] ?? '');
      await splitSession(sessionId, pts, titles);
      onClose();
      navigate(`/projects/${projectId}/tests`);
    } catch (err: any) {
      setError(err.message || 'Split failed');
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 qa-backdrop z-50 flex justify-end" onClick={onClose}>
      <div className="bg-card w-full max-w-xl h-full overflow-y-auto shadow-2xl flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-4 border-b bg-raised flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Scissors className="w-5 h-5 text-brand-600" />
            <h3 className="text-lg font-semibold text-ink">Split into two tests</h3>
          </div>
          <button onClick={onClose} className="p-1 text-subtle hover:text-ink"><X className="w-5 h-5" /></button>
        </div>

        <div className="px-6 py-4 border-b">
          <p className="text-sm text-muted">Click between steps to add cut points. Each cut creates a new test.</p>
          <p className="text-xs text-subtle mt-1">Source: <span className="font-medium text-ink">{sessionTitle}</span></p>
        </div>

        {error && (
          <div className="mx-6 mt-4 bg-danger-bg border border-danger-border text-danger-fg text-sm rounded-lg px-4 py-2">{error}</div>
        )}

        <div className="flex-1 px-6 py-4 space-y-0.5 overflow-y-auto">
          {actions.map((action, idx) => (
            <div key={action.id}>
              <div className="flex items-center gap-3 py-2 px-3 rounded-md hover:bg-raised group">
                <span className="text-xs text-subtle w-7 text-right">{action.sequence}</span>
                <StepBadge actionType={action.action_type} />
                <span className="text-xs text-muted truncate flex-1 font-mono">{stepSummary(action)}</span>
              </div>
              {idx < actions.length - 1 && (
                <div
                  className={`flex items-center gap-2 mx-3 cursor-pointer group transition-all ${cutPoints.has(idx + 1) ? 'py-1' : 'py-0.5'}`}
                  onClick={() => toggleCut(idx + 1)}
                >
                  <div className={`flex-1 border-t-2 transition-colors ${cutPoints.has(idx + 1) ? 'border-brand-500' : 'border-transparent group-hover:border-brand-200'}`} />
                  <span className={`text-xs px-2 py-0.5 rounded transition-all ${cutPoints.has(idx + 1) ? 'bg-brand-100 text-brand-600 font-medium' : 'text-subtle group-hover:text-brand-400'}`}>
                    {cutPoints.has(idx + 1) ? '✂ cut' : '+ cut'}
                  </span>
                  <div className={`flex-1 border-t-2 transition-colors ${cutPoints.has(idx + 1) ? 'border-brand-500' : 'border-transparent group-hover:border-brand-200'}`} />
                </div>
              )}
            </div>
          ))}
        </div>

        {cutPoints.size > 0 && (
          <div className="px-6 py-4 border-t bg-brand-50">
            <h4 className="text-sm font-semibold text-brand-800 mb-3">Preview — {total} children</h4>
            <div className="space-y-2">
              {segments.map((seg, i) => (
                <div key={i} className="flex items-center gap-3 bg-card rounded-lg border border-brand-200 px-3 py-2">
                  <span className="text-xs text-brand-400 w-5">{i + 1}</span>
                  <span className="text-xs text-muted w-28 shrink-0">steps {seg.from}–{seg.to} ({seg.count})</span>
                  <input
                    value={childTitles[i] ?? ''}
                    onChange={e => setChildTitles(prev => ({ ...prev, [i]: e.target.value }))}
                    placeholder={`${sessionTitle} [${i + 1}/${total}]`}
                    className="flex-1 text-xs px-2 py-1 border border-line rounded outline-none focus:ring-1 focus:ring-brand-300"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="px-6 py-4 border-t flex gap-3">
          <button
            onClick={handleConfirm}
            disabled={cutPoints.size === 0 || saving}
            className="flex-1 px-4 py-2.5 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-hover disabled:opacity-50"
          >
            {saving ? 'Splitting...' : `Split into ${total} test${total !== 1 ? 's' : ''}`}
          </button>
          <button onClick={onClose} className="px-4 py-2.5 border border-line-strong rounded-lg text-sm text-muted hover:bg-raised">Cancel</button>
        </div>
      </div>
    </div>
  );
}
