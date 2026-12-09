import { useState, useEffect } from 'react';
import { Link } from 'react-router';
import { GitBranch, ChevronDown, ChevronRight, Scissors, GitMerge, Copy } from 'lucide-react';
import { fetchSessionLineage } from '../lib/api';
import type { LineageEntry } from '../types';

interface Props {
  sessionId: string;
  /** Classes for the outer card; it has a top margin unless this replaces it. */
  className?: string;
}

function OperationIcon({ op }: { op: 'split' | 'merge' | 'copy' }) {
  if (op === 'split') return <Scissors className="w-3.5 h-3.5 text-brand-500" />;
  if (op === 'copy') return <Copy className="w-3.5 h-3.5 text-brand-500" />;
  return <GitMerge className="w-3.5 h-3.5 text-brand-500" />;
}

function operationBadgeClass(op: 'split' | 'merge' | 'copy'): string {
  if (op === 'split') return 'bg-brand-50 text-brand-600';
  if (op === 'copy') return 'bg-brand-50 text-brand-600';
  return 'bg-brand-50 text-brand-600';
}

function LineageRow({ entry }: { entry: LineageEntry }) {
  return (
    <div className="flex items-center gap-3 py-2 px-3 rounded-md hover:bg-raised">
      <OperationIcon op={entry.operation} />
      <Link to={`/tests/${entry.sessionId}`} className="text-sm text-brand-600 hover:text-brand-800 font-medium truncate flex-1">
        {entry.title}
      </Link>
      <span className="text-xs text-subtle shrink-0">
        {entry.actionCount ?? (entry.seqTo - entry.seqFrom + 1)} step{(entry.actionCount ?? (entry.seqTo - entry.seqFrom + 1)) !== 1 ? 's' : ''}
      </span>
      <span className={`text-xs px-2 py-0.5 rounded-full shrink-0 ${operationBadgeClass(entry.operation)}`}>
        {entry.operation}
      </span>
    </div>
  );
}

export function LineagePanel({ sessionId, className = 'mt-6' }: Props) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [ancestors, setAncestors] = useState<LineageEntry[]>([]);
  const [descendants, setDescendants] = useState<LineageEntry[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!open || loaded) return;
    setLoading(true);
    fetchSessionLineage(sessionId)
      .then(data => {
        setAncestors(data.ancestors ?? []);
        setDescendants(data.descendants ?? []);
        setLoaded(true);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [open, sessionId, loaded]);

  const hasLineage = ancestors.length > 0 || descendants.length > 0;

  return (
    <div className={`bg-card rounded-lg border ${className}`}>
      <button
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between px-4 py-3 rounded-lg hover:bg-raised transition-colors"
      >
        <div className="flex items-center gap-2">
          <GitBranch className="w-4 h-4 text-muted" />
          <span className="text-sm font-semibold text-ink">Where this test came from</span>
        </div>
        {open ? <ChevronDown className="w-4 h-4 text-subtle" /> : <ChevronRight className="w-4 h-4 text-subtle" />}
      </button>

      {open && (
        <div className="border-t px-4 py-3">
          {loading && <p className="text-xs text-subtle py-2">Loading lineage...</p>}

          {!loading && loaded && !hasLineage && (
            <p className="text-sm text-subtle py-2">This test was not made from another test.</p>
          )}

          {!loading && loaded && ancestors.length > 0 && (
            <div className="mb-4">
              <p className="text-xs font-semibold text-muted uppercase tracking-wide mb-1">Origin</p>
              {ancestors.map((entry, i) => <LineageRow key={i} entry={entry} />)}
            </div>
          )}

          {!loading && loaded && descendants.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-muted uppercase tracking-wide mb-1">Tests made from this one</p>
              {descendants.map((entry, i) => <LineageRow key={i} entry={entry} />)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
