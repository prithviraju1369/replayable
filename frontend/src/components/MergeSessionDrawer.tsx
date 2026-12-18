import { Picker } from '../ui/Picker';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router';
import { GitMerge, X, AlertTriangle, Info, CheckCircle, GripVertical } from 'lucide-react';
import { validateMerge, mergeSessions, fetchProjects, fetchSessions } from '../lib/api';
import type { Session, MergeValidationResult } from '../types';
import { Input } from '../ui';
import { matches } from '../lib/pick';

interface Props {
  sessions: Session[];
  onClose: () => void;
}

export function MergeSessionDrawer({ sessions, onClose }: Props) {
  const navigate = useNavigate();
  const [orderedIds, setOrderedIds] = useState<string[]>(sessions.map(s => s.id));
  const [targetProjectId, setTargetProjectId] = useState('');
  const [title, setTitle] = useState('');
  const [projects, setProjects] = useState<any[]>([]);
  const [validation, setValidation] = useState<MergeValidationResult | null>(null);
  const [validating, setValidating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [showInfos, setShowInfos] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragIndexRef = useRef<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [extraSessions, setExtraSessions] = useState<Session[]>([]);
  const [showAddPanel, setShowAddPanel] = useState(true);
  const [addProjectId, setAddProjectId] = useState('');
  const [findAdd, setFindAdd] = useState('');
  const [addProjectSessions, setAddProjectSessions] = useState<Session[]>([]);
  const [loadingAddSessions, setLoadingAddSessions] = useState(false);

  const allSessions = [...sessions, ...extraSessions];
  const sessionMap = Object.fromEntries(allSessions.map(s => [s.id, s]));

  useEffect(() => {
    fetchProjects().then(d => {
      setProjects(d.projects);
      if (d.projects.length > 0) setTargetProjectId(sessions[0]?.project_id ?? d.projects[0].id);
    }).catch(console.error);
  }, []);

  const runValidation = useCallback((ids: string[], projId: string) => {
    if (!projId || ids.length < 2) { setValidation(null); return; }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setValidating(true);
      try {
        const result = await validateMerge(ids, projId);
        setValidation(result);
      } catch {
        setValidation(null);
      } finally {
        setValidating(false);
      }
    }, 400);
  }, []);

  useEffect(() => {
    runValidation(orderedIds, targetProjectId);
  }, [orderedIds, targetProjectId, runValidation]);

  function handleDragStart(idx: number) {
    dragIndexRef.current = idx;
  }

  function handleDragOver(e: React.DragEvent, idx: number) {
    e.preventDefault();
    setDragOverIndex(idx);
  }

  function handleDrop(idx: number) {
    const from = dragIndexRef.current;
    if (from === null || from === idx) { setDragOverIndex(null); dragIndexRef.current = null; return; }
    setOrderedIds(prev => {
      const next = [...prev];
      const [removed] = next.splice(from, 1);
      next.splice(idx, 0, removed);
      return next;
    });
    dragIndexRef.current = null;
    setDragOverIndex(null);
  }

  function handleDragEnd() {
    dragIndexRef.current = null;
    setDragOverIndex(null);
  }

  function moveUp(idx: number) {
    if (idx === 0) return;
    setOrderedIds(prev => {
      const next = [...prev];
      [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
      return next;
    });
  }

  async function handleAddProjectChange(projectId: string) {
    setAddProjectId(projectId);
    if (!projectId) { setAddProjectSessions([]); return; }
    setLoadingAddSessions(true);
    try {
      const data = await fetchSessions(projectId);
      const alreadyIn = new Set(orderedIds);
      setAddProjectSessions(data.sessions.filter((s: Session) => s.status === 'completed' && !alreadyIn.has(s.id)));
    } catch { setAddProjectSessions([]); }
    finally { setLoadingAddSessions(false); }
  }

  function handleAddSession(s: Session) {
    setExtraSessions(prev => prev.some(e => e.id === s.id) ? prev : [...prev, s]);
    setOrderedIds(prev => prev.includes(s.id) ? prev : [...prev, s.id]);
    setAddProjectSessions(prev => prev.filter(p => p.id !== s.id));
  }

  function handleRemoveSession(id: string) {
    setOrderedIds(prev => prev.filter(oid => oid !== id));
    setExtraSessions(prev => prev.filter(e => e.id !== id));
  }

  function moveDown(idx: number) {
    if (idx === orderedIds.length - 1) return;
    setOrderedIds(prev => {
      const next = [...prev];
      [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
      return next;
    });
  }

  async function handleConfirm() {
    if (!title.trim() || !targetProjectId || !validation?.canMerge) return;
    setSaving(true);
    setSaveError('');
    try {
      const { session } = await mergeSessions(orderedIds, targetProjectId, title.trim());
      onClose();
      navigate(`/tests/${session.id}`);
    } catch (err: any) {
      setSaveError(err.message || 'Merge failed');
      setSaving(false);
    }
  }

  const canConfirm = validation?.canMerge && title.trim().length > 0 && targetProjectId;

  return (
    <div className="fixed inset-0 qa-backdrop z-50 flex justify-end" onClick={onClose}>
      <div className="bg-card w-full max-w-xl h-full overflow-y-auto shadow-2xl flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-4 border-b bg-raised flex items-center justify-between">
          <div className="flex items-center gap-2">
            <GitMerge className="w-5 h-5 text-brand-600" />
            <h3 className="text-lg font-semibold text-ink">Merge tests</h3>
          </div>
          <button onClick={onClose} className="p-1 text-subtle hover:text-ink"><X className="w-5 h-5" /></button>
        </div>

        <div className="px-6 py-4 border-b">
          <p className="text-sm text-muted">Tests will be merged in order. Drag to reorder.</p>
        </div>

        <div className="px-6 py-4 border-b space-y-2">
          {orderedIds.map((id, idx) => {
            const s = sessionMap[id];
            const proj = s ? projects.find(p => p.id === s.project_id) : null;
            const isDragOver = dragOverIndex === idx;
            return (
              <div
                key={id}
                draggable
                onDragStart={() => handleDragStart(idx)}
                onDragOver={e => handleDragOver(e, idx)}
                onDrop={() => handleDrop(idx)}
                onDragEnd={handleDragEnd}
                className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 transition-colors cursor-grab active:cursor-grabbing ${isDragOver ? 'bg-brand-50 border-brand-300' : 'bg-raised'}`}
              >
                <GripVertical className="w-4 h-4 text-subtle shrink-0" />
                <span className="text-xs text-brand-500 font-medium w-5">{idx + 1}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-ink truncate">{s?.title ?? id}</p>
                  <p className="text-xs text-subtle">
                    {s?.action_count ?? 0} steps
                    {proj && <span className="ml-1 text-subtle">· {proj.name}</span>}
                  </p>
                </div>
                {orderedIds.length > 2 && (
                  <button onClick={() => handleRemoveSession(id)} className="text-subtle hover:text-danger-fg text-xs" title="Remove">✕</button>
                )}
              </div>
            );
          })}
          <p className="text-xs text-subtle text-right mt-2">
            Total: {allSessions.reduce((sum, s) => sum + (s.action_count ?? 0), 0)} steps
          </p>
          <div className="mt-3 pt-3 border-t border-dashed border-line">
            <button
              onClick={() => setShowAddPanel(v => !v)}
              className="text-xs text-brand-500 hover:text-brand-700 flex items-center gap-1"
            >
              {showAddPanel ? '▲' : '▼'} Add tests from another project
            </button>

            {showAddPanel && (
              <div className="mt-2 space-y-2">
                <Picker value={addProjectId} onChange={handleAddProjectChange} label="Project to add a test from" placeholder="Select project…" items={projects.map(p => ({ value: p.id, label: p.name }))} searchPlaceholder="Find a project" recentKey="project" />

                {loadingAddSessions && <p className="text-xs text-subtle">Loading tests…</p>}

                {!loadingAddSessions && addProjectSessions.length > 8 && (
                  <Input type="search" value={findAdd} onChange={e => setFindAdd(e.target.value)} placeholder="Find a test" aria-label="Find a test to add" className="text-xs" />
                )}
                {!loadingAddSessions && addProjectSessions.length > 0 && (
                  <div className="space-y-1 max-h-40 overflow-y-auto">
                    {addProjectSessions.filter(s => matches({ value: s.id, label: s.title || '' }, findAdd)).map(s => (
                      <button
                        key={s.id}
                        onClick={() => handleAddSession(s)}
                        className="w-full text-left flex items-center justify-between px-3 py-1.5 rounded border border-line hover:border-brand-300 hover:bg-brand-50 text-xs"
                      >
                        <span className="truncate text-ink">{s.title}</span>
                        <span className="text-subtle shrink-0 ml-2">{s.action_count} steps</span>
                      </button>
                    ))}
                  </div>
                )}

                {!loadingAddSessions && addProjectId && addProjectSessions.length === 0 && (
                  <p className="text-xs text-subtle">No tests ready in this project.</p>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-4 border-b space-y-3">
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Target project</label>
            <Picker value={targetProjectId} onChange={setTargetProjectId} label="Target project" items={projects.map(p => ({ value: p.id, label: p.name }))} searchPlaceholder="Find a project" recentKey="project" />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Name of the new test <span className="text-danger-fg">*</span></label>
            <input
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="e.g. Full Checkout Flow"
              className="w-full px-3 py-2 border rounded-md text-sm outline-none focus:ring-2 focus:ring-brand-300"
            />
          </div>
        </div>

        <div className="px-6 py-4 border-b flex-1">
          {validating && <p className="text-xs text-subtle">Checking compatibility...</p>}

          {!validating && validation && (
            <div className="space-y-3">
              <div className={`flex items-center gap-2 text-sm font-medium ${validation.canMerge ? 'text-success-fg' : 'text-danger-fg'}`}>
                {validation.canMerge
                  ? <><CheckCircle className="w-4 h-4" /> Compatible — ready to merge</>
                  : <><AlertTriangle className="w-4 h-4" /> Cannot merge</>
                }
              </div>

              {validation.blockers.length > 0 && (
                <div className="space-y-1">
                  {validation.blockers.map((b, i) => (
                    <div key={i} className="flex gap-2 bg-danger-bg border border-danger-border rounded-lg px-3 py-2 text-sm text-danger-fg">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{b.reason}</span>
                    </div>
                  ))}
                </div>
              )}

              {validation.warnings.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-warning-fg">Warnings ({validation.warnings.length})</p>
                  {validation.warnings.map((w, i) => (
                    <div key={i} className="flex gap-2 bg-warning-bg border border-warning-border rounded-lg px-3 py-2 text-xs text-warning-fg">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{w.message}</span>
                    </div>
                  ))}
                </div>
              )}

              {validation.infos.length > 0 && (
                <div>
                  <button onClick={() => setShowInfos(v => !v)} className="text-xs text-subtle hover:text-muted flex items-center gap-1">
                    <Info className="w-3.5 h-3.5" /> {showInfos ? 'Hide' : 'Show'} {validation.infos.length} info item{validation.infos.length !== 1 ? 's' : ''}
                  </button>
                  {showInfos && (
                    <div className="mt-2 space-y-1">
                      {validation.infos.map((info, i) => (
                        <div key={i} className="flex gap-2 bg-brand-50 border border-brand-200 rounded-lg px-3 py-2 text-xs text-brand-700">
                          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{info.message}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {saveError && (
          <div className="mx-6 mt-2 bg-danger-bg border border-danger-border text-danger-fg text-sm rounded-lg px-4 py-2">{saveError}</div>
        )}

        <div className="px-6 py-4 border-t flex gap-3">
          <button
            onClick={handleConfirm}
            disabled={!canConfirm || saving}
            className="flex-1 px-4 py-2.5 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-hover disabled:opacity-50"
          >
            {saving ? 'Merging...' : 'Confirm Merge'}
          </button>
          <button onClick={onClose} className="px-4 py-2.5 border border-line-strong rounded-lg text-sm text-muted hover:bg-raised">Cancel</button>
        </div>
      </div>
    </div>
  );
}
