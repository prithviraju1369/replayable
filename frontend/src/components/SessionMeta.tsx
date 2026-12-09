import { cleanTag } from '../lib/tags';
import { useState, useRef, useEffect, KeyboardEvent } from 'react';
import { Tag, X } from 'lucide-react';
import { patchSession } from '../lib/api';

const PRESET_TAGS = [
  { label: 'smoke',       color: 'bg-success-bg text-success-fg border-success-border' },
  { label: 'sanity',      color: 'bg-brand-100 text-brand-700 border-brand-200' },
  { label: 'regression',  color: 'bg-orange-100 text-warning-fg border-warning-border' },
  { label: 'e2e',         color: 'bg-brand-100 text-brand-700 border-brand-200' },
  { label: 'critical',    color: 'bg-danger-bg text-danger-fg border-danger-border' },
  { label: 'happy-path',  color: 'bg-brand-100 text-brand-700 border-brand-200' },
  { label: 'edge-case',   color: 'bg-warning-bg text-warning-fg border-warning-border' },
];

function tagColor(tag: string) {
  const preset = PRESET_TAGS.find(p => p.label === tag);
  return preset?.color ?? 'bg-raised text-ink border-line';
}

interface Props {
  sessionId: string;
  initialTags: string[];
  readOnly?: boolean;
}

export function SessionMeta({ sessionId, initialTags, readOnly = false }: Props) {
  const [tags, setTags] = useState<string[]>(initialTags ?? []);
  const [customTag, setCustomTag] = useState('');
  const [showTagInput, setShowTagInput] = useState(false);
  const [showPresets, setShowPresets] = useState(false);
  const [saving, setSaving] = useState(false);
  const tagInputRef = useRef<HTMLInputElement>(null);
  const presetsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showPresets) return;
    function handleOutside(e: MouseEvent) {
      if (presetsRef.current && !presetsRef.current.contains(e.target as Node)) {
        setShowPresets(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showPresets]);

  async function save(nextTags: string[]) {
    setSaving(true);
    try {
      await patchSession(sessionId, { tags: nextTags });
    } catch (e) { console.error(e); }
    finally { setSaving(false); }
  }

  async function toggleTag(tag: string) {
    if (readOnly) return;
    const next = tags.includes(tag) ? tags.filter(t => t !== tag) : [...tags, tag];
    setTags(next);
    await save(next);
  }

  async function addCustomTag() {
    const t = cleanTag(customTag);
    if (!t || tags.includes(t)) { setCustomTag(''); setShowTagInput(false); return; }
    const next = [...tags, t];
    setTags(next);
    setCustomTag('');
    setShowTagInput(false);
    await save(next);
  }

  async function removeTag(tag: string) {
    if (readOnly) return;
    const next = tags.filter(t => t !== tag);
    setTags(next);
    await save(next);
  }

  function handleTagKey(e: KeyboardEvent) {
    if (e.key === 'Enter') addCustomTag();
    if (e.key === 'Escape') { setCustomTag(''); setShowTagInput(false); }
  }

  const unusedPresets = PRESET_TAGS.filter(p => !tags.includes(p.label));

  return (
    <div className="space-y-3">
      {/* Tags row */}
      <div className="flex items-start gap-2 flex-wrap">
        <div className="flex items-center gap-1 text-xs text-subtle shrink-0 mt-0.5">
          <Tag className="w-3.5 h-3.5" /> Tags
          {saving && <span className="text-subtle ml-1">saving…</span>}
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {tags.map(tag => (
            <span key={tag} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border ${tagColor(tag)}`}>
              {tag}
              {!readOnly && (
                <button onClick={() => removeTag(tag)} className="hover:opacity-70 ml-0.5">
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
            </span>
          ))}

          {!readOnly && unusedPresets.length > 0 && (
            <div className="relative" ref={presetsRef}>
              <button
                onClick={() => { setShowPresets(v => !v); setShowTagInput(false); }}
                className="text-xs text-subtle hover:text-muted border border-dashed border-line rounded-full px-2 py-0.5 hover:border-line-strong transition-colors"
              >
                + Add a usual tag
              </button>
              {showPresets && (
                <div className="absolute left-0 top-full mt-1 bg-card border rounded-lg shadow-lg z-20 p-2 flex flex-wrap gap-1 w-56">
                  {unusedPresets.map(p => (
                    <button
                      key={p.label}
                      onClick={() => { toggleTag(p.label); setShowPresets(false); }}
                      className={`px-2 py-0.5 rounded-full text-xs font-medium border ${p.color} hover:opacity-80`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {!readOnly && (
            showTagInput ? (
              <input
                ref={tagInputRef}
                autoFocus
                value={customTag}
                onChange={e => setCustomTag(e.target.value)}
                onKeyDown={handleTagKey}
                onBlur={addCustomTag}
                placeholder="your tag…" aria-label="Your own tag"
                className="text-xs border rounded-full px-2 py-0.5 outline-none focus:ring-1 focus:ring-brand-300 w-28"
              />
            ) : (
              <button
                onClick={() => { setShowTagInput(true); setTimeout(() => tagInputRef.current?.focus(), 50); }}
                className="text-xs text-subtle hover:text-muted border border-dashed border-line rounded-full px-2 py-0.5 hover:border-line-strong transition-colors"
              >
                + Add your own tag
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );
}
