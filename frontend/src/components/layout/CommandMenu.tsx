// ⌘K / Ctrl+K: jump to any page, project, test or tag, to a part of the guide or of Settings, or run a
// common action, from the keyboard. A word a tester knows from other tools ("assertion", "test suite",
// "defect") finds what it is called here and opens where it is done (lib/searchWords.ts).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Search, FolderOpen, CornerDownLeft, SunMoon, Plus, Sparkles, History, PanelLeft, Chrome, BookOpen, Languages, Settings as SettingsIcon, Tag } from 'lucide-react';
import { fetchProjects, fetchSessions, fetchTags } from '../../lib/api';
import { searchEntries, matches, tagEntry, goToRows } from '../../lib/searchWords';
import { FEATURE_GUIDE, FIRST_TESTS, QA_WORDS } from '../../lib/featureGuide';
import { nextTheme, readTheme, setTheme } from '../../lib/theme';
import { useDialog, cx } from '../../ui';

export type CommandItem = { id: string; label: string; group: string; icon?: ReactNode; to?: string; run?: () => void; keywords?: string };

export const OPEN_COMMAND_MENU = 'qa:command-menu';
export function openCommandMenu() { window.dispatchEvent(new Event(OPEN_COMMAND_MENU)); }

export function CommandMenu({ pages }: { pages: CommandItem[] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(o => !o); }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_COMMAND_MENU, onOpen);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener(OPEN_COMMAND_MENU, onOpen); };
  }, []);
  if (!open) return null;
  return <MenuBox pages={pages} onClose={() => setOpen(false)} />;
}

function MenuBox({ pages, onClose }: { pages: CommandItem[]; onClose: () => void }) {
  const navigate = useNavigate();
  const ref = useDialog<HTMLDivElement>(onClose);
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [projects, setProjects] = useState<CommandItem[]>([]);
  const [tags, setTags] = useState<CommandItem[]>([]);

  useEffect(() => {
    input.current?.focus();
    let alive = true;
    fetchProjects().then(r => {
      if (!alive) return;
      setProjects((r.projects || []).flatMap((p: any) => [
        { id: `p-${p.id}`, label: p.name, group: 'Projects', to: `/projects/${p.id}/tests`, icon: <FolderOpen />, keywords: `tests ${p.description || ''}` },
        { id: `pr-${p.id}`, label: `Runs: ${p.name}`, group: 'Projects', to: `/projects/${p.id}/runs`, icon: <History />, keywords: 'runs results history' },
      ]));
      // The tests of the newest projects, by name.
      const newest = [...(r.projects || [])].sort((a: any, b: any) => (Date.parse(b.updated_at) || 0) - (Date.parse(a.updated_at) || 0)).slice(0, 8);
      return Promise.all(newest.map((p: any) => fetchSessions(p.id).then(d => (d.sessions || []).map((t: any) => ({ id: `t-${t.id}`, label: t.title || 'Test', group: `Tests in ${p.name}`, to: `/tests/${t.id}`, icon: <FolderOpen />, keywords: 'test' }))).catch(() => [])))
        .then(lists => { if (alive) setProjects(old => [...old, ...lists.flat()]); });
    }).catch(() => { /* the menu still works for pages */ });
    fetchTags().then(r => { if (alive) setTags((r.tags || []).map(t => ({ ...tagEntry(t), icon: <Tag /> }))); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const actions: CommandItem[] = [
    { id: 'new-project', label: 'New project', group: 'Actions', icon: <Plus />, to: '/projects?new=1', keywords: 'create add' },
    { id: 'recorder', label: 'Record a test: add or connect the recorder', group: 'Actions', icon: <Chrome />, run: () => { window.location.href = '/welcome'; }, keywords: 'extension install add to chrome record this site connect recorder' },
    { id: 'ai-test', label: 'Create a test with the AI assistant', group: 'Actions', icon: <Sparkles />, to: '/agent', keywords: 'agent generate new test ai' },
    { id: 'theme', label: 'Switch theme (system, light, dark)', group: 'Actions', icon: <SunMoon />, run: () => setTheme(nextTheme(readTheme())), keywords: 'dark light mode appearance' },
    { id: 'rail', label: 'Collapse or expand the sidebar', group: 'Actions', icon: <PanelLeft />, run: () => window.dispatchEvent(new KeyboardEvent('keydown', { key: '\\', metaKey: true, ctrlKey: true })), keywords: 'sidebar rail navigation' },
  ];
  // The fixed entries of the search: a tester's words, the guide's parts, the sections of Settings.
  const words = useMemo<CommandItem[]>(() => searchEntries({ FEATURE_GUIDE, FIRST_TESTS, QA_WORDS }).map(e => ({ ...e, icon: e.group === 'Guide' ? <BookOpen /> : e.group === 'Settings' ? <SettingsIcon /> : <Languages /> })), []);
  const items = useMemo(() => {
    const needle = q.trim();
    // Nothing typed: the places to go, as before. The words, guide parts, settings and tags show once something is typed.
    if (!needle) return [...pages, ...projects, ...actions];
    const pagesFound = pages.filter(i => matches(i, needle)), wordsFound = words.filter(i => matches(i, needle));
    // A word a tester knows, or a section of Settings: a "Go to" row names the place it opens, as the pages have.
    const places: CommandItem[] = goToRows(wordsFound.map(w => ({ id: w.id, label: w.label, group: w.group, to: w.to || '' })), { FEATURE_GUIDE, FIRST_TESTS, QA_WORDS }, pagesFound.map(i => i.to || ''))
      .map(e => ({ ...e, icon: e.to.startsWith('/settings') ? <SettingsIcon /> : e.to.startsWith('/guide') ? <BookOpen /> : <CornerDownLeft /> }));
    return [...pagesFound, ...places, ...wordsFound, ...[...tags, ...projects, ...actions].filter(i => matches(i, needle))];
  }, [q, pages, projects, tags, words]);
  useEffect(() => { setActive(0); }, [q]);

  function choose(i: CommandItem | undefined) {
    if (!i) return;
    onClose();
    if (i.run) i.run();
    else if (i.to) navigate(i.to);
  }

  let lastGroup = '';
  return (
    <div className="fixed inset-0 z-[60] qa-backdrop flex items-start justify-center p-4 pt-[12vh]" onClick={onClose}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Search and jump" tabIndex={-1}
        className="w-full max-w-xl bg-card border border-line rounded-xl shadow-lg overflow-hidden qa-fade-up" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-2.5 px-4 border-b border-line">
          <Search className="w-4 h-4 text-subtle shrink-0" aria-hidden />
          <input ref={input} value={q} onChange={e => setQ(e.target.value)} placeholder="Search pages, tests, tags, settings, or a word like “assertion”…" aria-label="Search pages, projects, tests, tags and settings"
            className="flex-1 h-12 bg-transparent text-[15px] text-ink placeholder:text-subtle outline-none focus-visible:!shadow-none"
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(items.length - 1, a + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
              else if (e.key === 'Enter') { e.preventDefault(); choose(items[active]); }
            }} />
          <kbd className="text-[10px] font-medium text-subtle border border-line rounded px-1.5 py-0.5">Esc</kbd>
        </div>
        <div className="max-h-[50vh] overflow-y-auto p-2" role="listbox" aria-label="Results">
          {items.length === 0 && <div className="px-3 py-8 text-center text-sm text-muted">Nothing matches “{q}”. Try another word, or open <a href="/guide#words" className="text-brand-600 hover:underline">Words a tester may know</a>.</div>}
          {items.map((i, n) => {
            const header = i.group !== lastGroup ? (lastGroup = i.group) : null;
            return (
              <div key={i.id}>
                {header && <div className="px-3 pt-2.5 pb-1 text-[11px] font-medium text-subtle">{header}</div>}
                <button type="button" role="option" aria-selected={n === active} onMouseMove={() => setActive(n)} onClick={() => choose(i)}
                  className={cx('w-full flex items-center gap-3 px-3 h-9 rounded-md text-sm text-left [&>svg]:w-4 [&>svg]:h-4 [&>svg]:shrink-0', n === active ? 'bg-raised text-ink' : 'text-muted')}>
                  {i.icon}
                  <span className="flex-1 truncate">{i.label}</span>
                  {n === active && <CornerDownLeft className="!w-3.5 !h-3.5 text-subtle" aria-hidden />}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
