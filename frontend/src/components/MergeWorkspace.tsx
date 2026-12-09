import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router';
import {
  GitMerge, X, Search, ChevronDown, ChevronRight,
  AlertTriangle, Info, CheckCircle, GripVertical,
} from 'lucide-react';
import { fetchProjects, fetchSessions, validateMerge, mergeSessions, fetchSession } from '../lib/api';
import { StepBadge } from './StepBadge';
import type { Session, MergeValidationResult, Action } from '../types';
import { Select } from '../ui';
import { stepSummary } from '../lib/stepLabels';

interface Props {
  initialSessions?: Session[];
  onClose: () => void;
}

function stepDesc(a: Action): string {
  if (a.action_type === 'visual-check') return a.visual_check_data?.label || a.visual_check_data?.figmaNodeId || 'Figma node';
  if (a.action_type === 'spacing-check') {
    const vcd = a.visual_check_data;
    return vcd ? (vcd.label || `${vcd.element1Selector} → ${vcd.element2Selector}`) : 'spacing';
  }
  if (a.action_type === 'assert-network-request') {
    try { return JSON.parse(a.value || '{}').urlPattern || a.value || '—'; } catch { return a.value || '—'; }
  }
  return stepSummary(a);
}

export function MergeWorkspace({ initialSessions = [], onClose }: Props) {
  const navigate = useNavigate();
  const [projects, setProjects] = useState<any[]>([]);
  const [projectSessions, setProjectSessions] = useState<Record<string, Session[]>>({});
  const [loadingProject, setLoadingProject] = useState<string | null>(null);
  const [expandedProjects, setExpandedProjects] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');

  const [queue, setQueue] = useState<Session[]>(initialSessions);
  const [targetProjectId, setTargetProjectId] = useState('');
  const [title, setTitle] = useState('');
  const [validation, setValidation] = useState<MergeValidationResult | null>(null);
  const [validating, setValidating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [showInfos, setShowInfos] = useState(false);

  // Step expansion state
  const [expandedSessions, setExpandedSessions] = useState<Set<string>>(new Set());
  const [sessionActionsCache, setSessionActionsCache] = useState<Record<string, Action[]>>({});
  const [loadingSessionId, setLoadingSessionId] = useState<string | null>(null);

  const dragIndexRef = useRef<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const queueIds = new Set(queue.map(s => s.id));
  const totalSteps = queue.reduce((sum, s) => sum + (s.action_count ?? 0), 0);

  useEffect(() => {
    fetchProjects().then(d => {
      setProjects(d.projects);
      if (d.projects.length > 0) {
        setTargetProjectId(initialSessions[0]?.project_id ?? d.projects[0].id);
      }
    }).catch(console.error);
  }, []);

  useEffect(() => {
    if (initialSessions.length > 0) {
      const ids = new Set(initialSessions.map(s => s.project_id));
      setExpandedProjects(ids);
      initialSessions.forEach(s => {
        setProjectSessions(prev => {
          if (prev[s.project_id]) return prev;
          fetchSessions(s.project_id)
            .then(d => setProjectSessions(p => ({ ...p, [s.project_id]: d.sessions })))
            .catch(console.error);
          return prev;
        });
      });
    }
  }, []);

  async function toggleProject(projectId: string) {
    setExpandedProjects(prev => {
      const next = new Set(prev);
      next.has(projectId) ? next.delete(projectId) : next.add(projectId);
      return next;
    });
    if (!projectSessions[projectId]) {
      setLoadingProject(projectId);
      try {
        const data = await fetchSessions(projectId);
        setProjectSessions(prev => ({ ...prev, [projectId]: data.sessions }));
      } finally {
        setLoadingProject(null);
      }
    }
  }

  function addToQueue(session: Session) {
    setQueue(prev => prev.some(s => s.id === session.id) ? prev : [...prev, session]);
  }

  function removeFromQueue(id: string) {
    setQueue(prev => prev.filter(s => s.id !== id));
    setExpandedSessions(prev => { const s = new Set(prev); s.delete(id); return s; });
  }

  async function toggleSessionExpand(sessionId: string) {
    if (expandedSessions.has(sessionId)) {
      setExpandedSessions(prev => { const s = new Set(prev); s.delete(sessionId); return s; });
      return;
    }
    setExpandedSessions(prev => new Set(prev).add(sessionId));
    if (!sessionActionsCache[sessionId]) {
      setLoadingSessionId(sessionId);
      try {
        const data = await fetchSession(sessionId);
        setSessionActionsCache(prev => ({ ...prev, [sessionId]: data.actions }));
      } catch { /* ignore */ }
      finally { setLoadingSessionId(null); }
    }
  }

  const runValidation = useCallback((ids: string[], projId: string) => {
    if (!projId || ids.length < 2) { setValidation(null); return; }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setValidating(true);
      try {
        const result = await validateMerge(ids, projId);
        setValidation(result);
      } catch { setValidation(null); }
      finally { setValidating(false); }
    }, 400);
  }, []);

  useEffect(() => {
    runValidation(queue.map(s => s.id), targetProjectId);
  }, [queue, targetProjectId, runValidation]);

  function handleDragStart(e: React.DragEvent, idx: number) {
    dragIndexRef.current = idx;
    e.dataTransfer.effectAllowed = 'move';
  }
  function handleDragOver(e: React.DragEvent, idx: number) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverIndex !== idx) setDragOverIndex(idx);
  }
  function handleDragEnd() { dragIndexRef.current = null; setDragOverIndex(null); }
  function handleDrop(e: React.DragEvent, idx: number) {
    e.preventDefault();
    const from = dragIndexRef.current;
    dragIndexRef.current = null;
    setDragOverIndex(null);
    if (from === null || from === idx) return;
    setQueue(prev => {
      const next = [...prev];
      const [removed] = next.splice(from, 1);
      next.splice(idx, 0, removed);
      return next;
    });
  }

  async function handleMerge() {
    if (!title.trim() || !targetProjectId || !validation?.canMerge) return;
    setSaving(true);
    setSaveError('');
    try {
      const { session } = await mergeSessions(queue.map(s => s.id), targetProjectId, title.trim());
      onClose();
      navigate(`/tests/${session.id}`);
    } catch (err: any) {
      setSaveError(err.message || 'Merge failed');
      setSaving(false);
    }
  }

  const q = search.toLowerCase();
  const filteredProjects = search.trim()
    ? projects.filter(p => {
        if (p.name.toLowerCase().includes(q)) return true;
        return (projectSessions[p.id] ?? []).some((s: Session) => s.title.toLowerCase().includes(q));
      })
    : projects;

  const canMerge = validation?.canMerge && title.trim() && targetProjectId && !saving;

  return (
    <div className="fixed inset-0 qa-backdrop z-50 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-3.5 bg-card border-b shadow-sm shrink-0">
        <div className="flex items-center gap-3">
          <GitMerge className="w-5 h-5 text-brand-600" />
          <h2 className="text-base font-semibold text-ink">Merge tests</h2>
          {queue.length >= 2 && (
            <span className="text-xs bg-brand-100 text-brand-700 px-2.5 py-0.5 rounded-full font-medium">
              {queue.length} sessions · {totalSteps} steps
            </span>
          )}
        </div>
        <button onClick={onClose} className="p-1.5 text-subtle hover:text-muted rounded">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Left panel — session browser */}
        <div className="w-72 border-r bg-raised flex flex-col shrink-0">
          <div className="px-3 py-3 border-b bg-card shrink-0">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-subtle" />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search tests…"
                className="w-full pl-8 pr-3 py-1.5 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300 bg-card"
              />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {filteredProjects.length === 0 && (
              <p className="text-xs text-subtle px-4 py-6 text-center">No projects found</p>
            )}
            {filteredProjects.map(project => {
              const isExpanded = expandedProjects.has(project.id);
              const allSess = projectSessions[project.id] ?? [];
              const sessions = allSess.filter((s: Session) =>
                s.status === 'completed' &&
                (!search.trim() || s.title.toLowerCase().includes(q))
              );
              return (
                <div key={project.id} className="border-b border-line">
                  <button
                    onClick={() => toggleProject(project.id)}
                    className="w-full flex items-center gap-2 px-3 py-2.5 text-left hover:bg-raised transition-colors"
                  >
                    {isExpanded
                      ? <ChevronDown className="w-3.5 h-3.5 text-subtle shrink-0" />
                      : <ChevronRight className="w-3.5 h-3.5 text-subtle shrink-0" />}
                    <span className="text-sm font-medium text-ink truncate flex-1">{project.name}</span>
                    {loadingProject === project.id && <span className="text-xs text-subtle shrink-0">…</span>}
                  </button>
                  {isExpanded && (
                    <div>
                      {sessions.length === 0 && loadingProject !== project.id && (
                        <p className="text-xs text-subtle px-8 py-2">No tests ready</p>
                      )}
                      {sessions.map((s: Session) => {
                        const inQueue = queueIds.has(s.id);
                        return (
                          <button
                            key={s.id}
                            disabled={inQueue}
                            onClick={() => addToQueue(s)}
                            className={`w-full text-left px-8 py-2 border-b border-line transition-colors ${
                              inQueue
                                ? 'opacity-40 cursor-default'
                                : 'hover:bg-brand-50'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs text-ink truncate">{s.title}</span>
                              {inQueue
                                ? <span className="text-xs text-brand-400 shrink-0">✓</span>
                                : <span className="text-xs text-subtle shrink-0">+ add</span>}
                            </div>
                            <span className="text-xs text-subtle">{s.action_count} steps</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right panel — queue + config */}
        <div className="flex-1 flex flex-col overflow-hidden bg-card">
          <div className="flex-1 overflow-y-auto px-6 py-5">
            {queue.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-16">
                <GitMerge className="w-12 h-12 text-subtle mb-4" />
                <p className="text-muted text-sm font-medium">No tests in the queue</p>
                <p className="text-subtle text-xs mt-1 max-w-xs">
                  Click tests in the left panel to add them. You need at least 2 to merge.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-subtle mb-4">Drag to reorder — tests run top to bottom. Click ▶ to preview steps.</p>
                {queue.map((s, idx) => {
                  const proj = projects.find(p => p.id === s.project_id);
                  const isExpanded = expandedSessions.has(s.id);
                  const cachedActions = sessionActionsCache[s.id];
                  const isLoading = loadingSessionId === s.id;
                  return (
                    <div key={s.id} className={`rounded-lg border transition-colors ${dragOverIndex === idx ? 'bg-brand-50 border-brand-300' : 'bg-raised border-line'}`}>
                      <div
                        draggable
                        onDragStart={e => handleDragStart(e, idx)}
                        onDragOver={e => handleDragOver(e, idx)}
                        onDrop={e => handleDrop(e, idx)}
                        onDragEnd={handleDragEnd}
                        className="flex items-center gap-3 px-3 py-3 cursor-grab active:cursor-grabbing"
                      >
                        <GripVertical className="w-4 h-4 text-subtle shrink-0" />
                        <span className="text-sm font-semibold text-brand-400 w-6 shrink-0">{idx + 1}</span>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-ink truncate">{s.title}</p>
                          <p className="text-xs text-subtle">
                            {s.action_count} steps
                            {proj && <span className="ml-1.5 text-subtle">· {proj.name}</span>}
                          </p>
                        </div>
                        <button
                          onClick={() => toggleSessionExpand(s.id)}
                          className="text-subtle hover:text-brand-500 p-1 shrink-0"
                          title={isExpanded ? 'Collapse steps' : 'Preview steps'}
                        >
                          {isExpanded
                            ? <ChevronDown className="w-4 h-4" />
                            : <ChevronRight className="w-4 h-4" />}
                        </button>
                        <button
                          onClick={() => removeFromQueue(s.id)}
                          className="text-subtle hover:text-danger-fg text-sm shrink-0 px-1"
                          title="Remove"
                        >✕</button>
                      </div>
                      {isExpanded && (
                        <div className="border-t border-line px-3 pb-2">
                          {isLoading ? (
                            <p className="text-xs text-subtle py-3 text-center">Loading steps…</p>
                          ) : cachedActions ? (
                            <div className="max-h-48 overflow-y-auto mt-2 space-y-0.5">
                              {cachedActions.map(a => (
                                <div key={a.id} className="flex items-center gap-2 py-1 px-1">
                                  <span className="text-xs text-subtle w-6 text-right shrink-0">{a.sequence}</span>
                                  <StepBadge actionType={a.action_type} width="w-20" />
                                  <span className="text-xs text-muted truncate font-mono">{stepDesc(a)}</span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-subtle py-2">Failed to load steps.</p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Config + validation + action bar */}
          <div className="border-t px-6 py-4 space-y-4 bg-raised shrink-0">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  New session title <span className="text-danger-fg">*</span>
                </label>
                <input
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  placeholder="e.g. Full Checkout Flow"
                  className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300 bg-card"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1">Save to project</label>
                <Select
                  value={targetProjectId}
                  onChange={e => setTargetProjectId(e.target.value)} className="w-full text-sm">
                  {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </div>
            </div>

            {queue.length >= 2 && (
              <div className="space-y-1.5">
                {validating && <p className="text-xs text-subtle">Checking compatibility…</p>}
                {!validating && validation && (
                  <>
                    <div className={`flex items-center gap-2 text-sm font-medium ${validation.canMerge ? 'text-success-fg' : 'text-danger-fg'}`}>
                      {validation.canMerge
                        ? <><CheckCircle className="w-4 h-4" /> Compatible — ready to merge</>
                        : <><AlertTriangle className="w-4 h-4" /> Cannot merge</>}
                    </div>
                    {validation.blockers.map((b: any, i: number) => (
                      <div key={i} className="flex gap-2 bg-danger-bg border border-danger-border rounded px-3 py-1.5 text-xs text-danger-fg">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /><span>{b.reason}</span>
                      </div>
                    ))}
                    {validation.warnings.map((w: any, i: number) => (
                      <div key={i} className="flex gap-2 bg-warning-bg border border-warning-border rounded px-3 py-1.5 text-xs text-warning-fg">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /><span>{w.message}</span>
                      </div>
                    ))}
                    {validation.infos.length > 0 && (
                      <>
                        <button
                          onClick={() => setShowInfos(v => !v)}
                          className="text-xs text-subtle hover:text-muted flex items-center gap-1"
                        >
                          <Info className="w-3.5 h-3.5" />
                          {showInfos ? 'Hide' : 'Show'} {validation.infos.length} info item{validation.infos.length !== 1 ? 's' : ''}
                        </button>
                        {showInfos && validation.infos.map((info: any, i: number) => (
                          <div key={i} className="flex gap-2 bg-brand-50 border border-brand-200 rounded px-3 py-1.5 text-xs text-brand-700">
                            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" /><span>{info.message}</span>
                          </div>
                        ))}
                      </>
                    )}
                  </>
                )}
              </div>
            )}

            {saveError && (
              <div className="bg-danger-bg border border-danger-border text-danger-fg text-sm rounded px-4 py-2">{saveError}</div>
            )}

            <div className="flex gap-3">
              <button
                onClick={handleMerge}
                disabled={!canMerge}
                className="flex-1 px-4 py-2.5 bg-brand-600 text-white rounded-lg text-sm font-semibold hover:bg-brand-hover disabled:opacity-40 transition-opacity"
              >
                {saving ? 'Merging…' : `Merge ${queue.length} test${queue.length !== 1 ? 's' : ''}`}
              </button>
              <button
                onClick={onClose}
                className="px-4 py-2.5 border rounded-lg text-sm text-muted hover:bg-raised"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
