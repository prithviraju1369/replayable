import { Outlet, Link, useLocation, useMatch } from 'react-router';
import { FolderOpen, ListTree, Database, Table2, Crosshair, Wand2, Layers3, ArrowLeftRight, Settings as SettingsIcon, LogOut, Monitor, Menu, X, BookOpen, Activity, Sparkles, Search, Sun, Moon, SunMoon, Home as HomeIcon, PanelLeftClose, PanelLeftOpen, Plus, ChevronDown } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { NowhereToRunNotice } from '../NowhereToRunNotice';
import { useApp } from '../../context/AppContext';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { BrandLockup, BrandMark } from '../../ui/Brand';
import { Select, IconButton, cx } from '../../ui';
import { ProjectMark } from '../../ui/RunViz';
import { useTheme, nextTheme } from '../../lib/theme';
import { useDesktopStatus } from '../../lib/desktop';
import { SidebarRecorder } from './SidebarRecorder';
import { CommandMenu, openCommandMenu } from './CommandMenu';
import type { CommandItem } from './CommandMenu';

type NavItem = { to: string; label: string; icon: ReactNode; active: boolean };

// Other words a person may type into the search for a page.
const PAGE_WORDS: Record<string, string> = {
  '/': 'dashboard overview start',
  '/projects': 'tests websites apps',
  '/batches': 'run several tests together suite cycle regression',
  '/traceability': 'stories requirements coverage bugs jira',
  '/agent': 'ai assistant create a test describe',
  '/environments': 'staging live website address base url variables secrets sign-ins',
  '/datasets': 'data rows table csv data-driven',
  '/page-elements': 'page element elements selector selectors locator locators xpath css button field object repository page object shared',
  '/dynamic-placeholders': 'dynamic placeholder placeholders variable variables date today tomorrow random number letters email unique timestamp braces',
  '/export-import': 'backup move copy json file',
  '/workers': 'computer computers runner desktop app cloud schedules schedule',
  '/guide': 'help guide how to use what can i test checks steps parts desktop app command line integrations where set up configure',
  '/settings': 'members people api keys slack notifications sso',
};

// A laptop-height window (1366×768): the menu lists fewer projects, and from 920 px down it sits tighter (the max-height classes below), so that
// nothing in it is out of sight. Follows the window as it is resized.
const SHORT_WINDOW = '(max-height: 820px)';
function useShortWindow() {
  const [short, setShort] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(SHORT_WINDOW).matches);
  useEffect(() => {
    const m = window.matchMedia?.(SHORT_WINDOW);
    if (!m) return;
    const on = () => setShort(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return short;
}

// The icon-only rail is remembered per browser.
const RAIL_KEY = 'qa_sidebar_collapsed';
function readRail() { try { return localStorage.getItem(RAIL_KEY) === '1'; } catch { return false; } }
function saveRail(v: boolean) { try { localStorage.setItem(RAIL_KEY, v ? '1' : '0'); } catch { /* private window */ } }

const ITEM = 'group flex items-center gap-2.5 h-8 [@media(max-height:920px)]:h-7 rounded-md text-[13px] font-medium transition-colors [&>svg]:w-4 [&>svg]:h-4 [&>svg]:shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300';
function itemClass(active: boolean, rail: boolean) {
  return cx(ITEM, rail ? 'justify-center w-9 mx-auto px-0' : 'px-2.5',
    active ? 'bg-card text-ink shadow-sm ring-1 ring-line [&>svg]:text-brand-600' : 'text-muted hover:bg-raised hover:text-ink [&>svg]:text-subtle hover:[&>svg]:text-muted');
}

function NavGroup({ title, items, rail, action }: { title?: string; items: NavItem[]; rail: boolean; action?: ReactNode }) {
  return (
    <div className="space-y-0.5 [@media(max-height:920px)]:space-y-0">
      {title && !rail && <div className="flex items-center justify-between px-2.5 pb-1 [@media(max-height:920px)]:pb-0.5 text-[11px] font-medium text-subtle">{title}{action}</div>}
      {title && rail && <div className="mx-auto my-2 w-5 border-t border-line" aria-hidden />}
      {items.map(i => (
        <Link key={i.to} to={i.to} aria-current={i.active ? 'page' : undefined} title={rail ? i.label : undefined} aria-label={rail ? i.label : undefined} className={itemClass(i.active, rail)}>
          {i.icon}{!rail && <span className="truncate">{i.label}</span>}
        </Link>
      ))}
    </div>
  );
}

export function AppShell() {
  const location = useLocation();
  const { org, orgs, user, type, role, switchOrg, signOut, staff, viewOnly, canManage } = useAuth();
  const match = useMatch('/projects/:projectId/*');
  // A test, a run and a report belong to a project their address does not name: the page says which (Crumbs).
  const [pageProject, setPageProject] = useState<string | null>(null);
  useEffect(() => { const on = (e: Event) => setPageProject((e as CustomEvent).detail || null); window.addEventListener('qa:project', on); return () => window.removeEventListener('qa:project', on); }, []);
  const projectId = match?.params.projectId || pageProject || undefined;
  const { projects } = useApp();
  // Below the md breakpoint the sidebar is a drawer opened from the top bar; it closes on navigation.
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => { setNavOpen(false); }, [location.pathname]);
  // From md up the sidebar can shrink to an icon rail (⌘\ or Ctrl+\ toggles it).
  const [collapsed, setCollapsed] = useState(readRail);
  function toggleRail() { setCollapsed(c => { saveRail(!c); return !c; }); }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === '\\') { e.preventDefault(); toggleRail(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // The drawer on a phone always shows labels.
  const rail = collapsed && !navOpen;

  const [theme, chooseTheme] = useTheme();
  const desktopStatus = useDesktopStatus();
  const appVersion = desktopStatus?.version || null;
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : SunMoon;
  const themeLabel = theme === 'dark' ? 'Theme: dark' : theme === 'light' ? 'Theme: light' : 'Theme: follows the system';
  const path = location.pathname;

  // The menu scrolls when the window is short (a bar on top, many entries): while something is below the
  // fold, a line at its foot says so and takes you there (the third look of 2026-12-07: "Settings" was
  // hidden with no hint that the menu scrolls).
  const menuRef = useRef<HTMLElement>(null);
  const [moreBelow, setMoreBelow] = useState(false);
  useEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const see = () => setMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 12);
    see();
    el.addEventListener('scroll', see, { passive: true });
    window.addEventListener('resize', see);
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(see) : null;
    if (watch) { watch.observe(el); Array.from(el.children).forEach(c => watch.observe(c)); }
    return () => { el.removeEventListener('scroll', see); window.removeEventListener('resize', see); watch?.disconnect(); };
  });

  const top: NavItem[] = [
    { to: '/', label: 'Home', icon: <HomeIcon />, active: path === '/' },
    { to: '/projects', label: 'Projects', icon: <FolderOpen />, active: path === '/projects' },
    { to: '/batches', label: 'Batches', icon: <Layers3 />, active: path.startsWith('/batches') },
    { to: '/traceability', label: 'Traceability', icon: <ListTree />, active: path.startsWith('/traceability') },
    // Recording is the main way in; creating a test with AI stays reachable, lower down.
    ...(viewOnly ? [] : [{ to: '/agent', label: 'Ask Replayable', icon: <Sparkles />, active: path.startsWith('/agent') }]),
  ];
  // The projects themselves, newest first; the open one is always listed.
  const short = useShortWindow();
  const listed = [...projects].sort((a, b) => (new Date(b.updated_at).getTime() || 0) - (new Date(a.updated_at).getTime() || 0)).slice(0, short ? 2 : 5);
  const current = projects.find(p => p.id === projectId);
  if (current && !listed.includes(current)) listed.push(current);
  const data: NavItem[] = [
    { to: '/environments', label: 'Environments', icon: <Database />, active: path.startsWith('/environments') },
    { to: '/datasets', label: 'Datasets', icon: <Table2 />, active: path.startsWith('/datasets') },
    { to: '/dynamic-placeholders', label: 'Dynamic placeholders', icon: <Wand2 />, active: path.startsWith('/dynamic-placeholders') },
    { to: '/page-elements', label: 'Page elements', icon: <Crosshair />, active: path.startsWith('/page-elements') },
    { to: '/export-import', label: 'Export and import', icon: <ArrowLeftRight />, active: path.startsWith('/export-import') },
  ];
  const bottom: NavItem[] = [
    ...(staff ? [{ to: '/admin', label: 'Admin', icon: <Activity />, active: path.startsWith('/admin') }] : []),
    { to: '/workers', label: 'Where tests run', icon: <Monitor />, active: path.startsWith('/workers') },
    { to: '/guide', label: 'How to use Replayable', icon: <BookOpen />, active: path.startsWith('/guide') },
    { to: '/settings', label: 'Settings', icon: <SettingsIcon />, active: path.startsWith('/settings') },
  ];
  const commandPages: CommandItem[] = [
    ...top.map(i => ({ id: i.to, label: i.label, group: 'Go to', to: i.to, icon: i.icon, keywords: PAGE_WORDS[i.to] })),
    ...(projectId ? [
      { id: 'this-tests', label: `${current?.name || 'This project'}: Tests`, group: 'Go to', to: `/projects/${projectId}/tests`, icon: <FolderOpen />, keywords: 'sessions' },
      { id: 'this-runs', label: `${current?.name || 'This project'}: Runs`, group: 'Go to', to: `/projects/${projectId}/runs`, icon: <FolderOpen />, keywords: 'results history' },
    ] : []),
    ...[...data, ...bottom].map(i => ({ id: i.to, label: i.label, group: 'Go to', to: i.to, icon: i.icon, keywords: PAGE_WORDS[i.to] })),
  ];
  const who = user?.email || (type === 'apikey' ? 'API key' : 'API key sign-in');
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

  return (
    <div className="flex h-full bg-surface">
      <CommandMenu pages={commandPages} />
      {navOpen && <div className="fixed inset-0 z-30 qa-backdrop md:hidden" onClick={() => setNavOpen(false)} aria-hidden="true" />}
      <aside className={cx('fixed inset-y-0 left-0 z-40 w-64 md:static md:translate-x-0 bg-surface border-r border-line md:border-r-0 flex flex-col transform transition-[transform,width,visibility] duration-200',
        // Closed on a phone it is off the screen: hidden too, so Tab does not walk through it.
        navOpen ? 'translate-x-0' : '-translate-x-full max-md:invisible', collapsed ? 'md:w-[60px]' : 'md:w-60')} aria-label="Main navigation">
        <div className={cx('pt-4 pb-3 space-y-3 [@media(max-height:920px)]:pt-3 [@media(max-height:920px)]:pb-2 [@media(max-height:920px)]:space-y-2', rail ? 'px-2' : 'px-3')}>
          <div className={cx('flex items-center', rail ? 'justify-center' : 'justify-between px-1')}>
            <Link to="/" className="min-w-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300" aria-label="Home">{rail ? <BrandMark size={26} /> : <BrandLockup size={26} />}</Link>
            {!rail && <IconButton size="sm" label="Collapse sidebar (⌘\)" onClick={toggleRail} className="hidden md:inline-flex"><PanelLeftClose /></IconButton>}
            <button className="md:hidden p-1 rounded text-muted hover:bg-raised" onClick={() => setNavOpen(false)} aria-label="Close navigation"><X className="w-5 h-5" /></button>
          </div>
          {rail ? (
            <>
              <IconButton label="Expand sidebar (⌘\)" onClick={toggleRail} className="mx-auto hidden md:flex"><PanelLeftOpen /></IconButton>
              <div title={org?.name || ''} aria-label={`Workspace ${org?.name || ''}`} className="grid place-items-center w-9 h-9 mx-auto rounded-lg border border-line bg-card shadow-sm text-xs font-semibold text-ink uppercase">{(org?.name || '?').slice(0, 2)}</div>
              <IconButton label={`Search or jump to (${isMac ? '⌘K' : 'Ctrl K'})`} onClick={openCommandMenu} className="mx-auto flex"><Search /></IconButton>
            </>
          ) : (
            <>
              <div className="rounded-lg border border-line bg-card shadow-sm p-2 space-y-1.5 [@media(max-height:920px)]:py-1.5 [@media(max-height:920px)]:space-y-0.5">
                {orgs.length > 1 ? (
                  <Select value={org?.id || ''} onChange={e => switchOrg(e.target.value)} className="w-full text-xs" title="Switch workspace" aria-label="Workspace">
                    {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </Select>
                ) : (
                  <div className="px-1 text-[13px] font-medium text-ink truncate" title={org?.name || ''}>{org?.name}</div>
                )}
              </div>
              <button type="button" onClick={openCommandMenu} className="w-full flex items-center gap-2 h-8 px-2.5 rounded-md border border-line bg-card text-[13px] text-subtle hover:text-muted hover:border-line-strong shadow-sm transition-colors">
                <Search className="w-3.5 h-3.5" aria-hidden /> <span className="flex-1 text-left">Search or jump to…</span>
                <kbd className="text-[10px] font-medium border border-line rounded px-1">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
              </button>
            </>
          )}
        </div>
        {/* One scrolling menu: the groups, the recorder line and the lower entries move together, so a
            short window never leaves a group cut off behind something pinned. Only the person's own row stays put. */}
        <nav ref={menuRef} className={cx('flex-1 min-h-0 overflow-y-auto pb-2 space-y-5 [@media(max-height:920px)]:space-y-2', rail ? 'px-2' : 'px-3')} data-testid="main-menu">
          <NavGroup items={top} rail={rail} />
          {listed.length > 0 && !rail && (
            <div className="space-y-0.5 [@media(max-height:920px)]:space-y-0">
              <div className="flex items-center justify-between pl-2.5 pr-1 pb-1 [@media(max-height:920px)]:pb-0.5 text-[11px] font-medium text-subtle">
                <Link to="/projects" className="hover:text-muted">Your projects</Link>
                {!viewOnly && <Link to="/projects?new=1" className="grid place-items-center w-5 h-5 rounded text-subtle hover:text-ink hover:bg-raised" title="New project" aria-label="New project"><Plus className="w-3.5 h-3.5" /></Link>}
              </div>
              {listed.map(p => {
                const active = p.id === projectId;
                return (
                  <Link key={p.id} to={`/projects/${p.id}/tests`} aria-current={active ? 'page' : undefined} title={p.name} className={itemClass(active, false)}>
                    <ProjectMark name={p.name} size="sm" /><span className="truncate">{p.name}</span>
                  </Link>
                );
              })}
              {/* Not every project fits here: the last row says how many there are and opens them all. */}
              {projects.length > listed.length && (
                <Link to="/projects" className={cx(itemClass(false, false), 'text-muted')} data-testid="all-projects">
                  <span className="grid place-items-center w-5 h-5 shrink-0 text-subtle" aria-hidden><FolderOpen className="w-3.5 h-3.5" /></span><span className="truncate">All projects ({projects.length})</span>
                </Link>
              )}
            </div>
          )}
          {rail && current && (
            <div className="space-y-0.5">
              <div className="mx-auto my-2 w-5 border-t border-line" aria-hidden />
              <Link to={`/projects/${current.id}/tests`} aria-current="page" title={current.name} aria-label={current.name} className={itemClass(true, true)}><ProjectMark name={current.name} size="sm" /></Link>
            </div>
          )}
          {/* What tests need before they run: where (environments), with which values (datasets), and moving them between workspaces. */}
          <NavGroup title="Test setup" items={data} rail={rail} />
          <SidebarRecorder rail={rail} />
          <NavGroup items={bottom} rail={rail} />
          {moreBelow && (
            <button type="button" data-testid="menu-more-below" onClick={() => menuRef.current?.scrollTo({ top: menuRef.current.scrollHeight, behavior: 'smooth' })}
              title="The menu goes on below: scroll, or press here" aria-label="More of the menu is below: show it"
              className="sticky bottom-0 !mt-0 w-full flex items-center justify-center gap-1 h-6 rounded-t-md border-t border-line bg-surface text-[11px] font-medium text-muted hover:text-ink">
              <ChevronDown className="w-3 h-3" aria-hidden />{!rail && <span>More below</span>}
            </button>
          )}
        </nav>
        <div className={cx('pb-3 [@media(max-height:920px)]:pb-2 space-y-0.5 border-t border-line', rail ? 'px-2' : 'px-3')}>
          {rail ? (
            <div className="flex flex-col items-center gap-1 pt-2">
              <div className="grid place-items-center w-7 h-7 rounded-full bg-brand-100 text-brand-700 text-xs font-semibold uppercase" title={who} aria-hidden>{(user?.email || 'K').slice(0, 1)}</div>
              <IconButton size="sm" label={`${themeLabel}. Change theme`} onClick={() => chooseTheme(nextTheme(theme))}><ThemeIcon /></IconButton>
              <IconButton size="sm" label={user?.email ? `Sign out ${user.email}` : 'Sign out'} onClick={signOut}><LogOut /></IconButton>
            </div>
          ) : (
            <div className="flex items-center gap-2 pt-2 [@media(max-height:920px)]:pt-1.5">
              <div className="grid place-items-center w-7 h-7 shrink-0 rounded-full bg-brand-100 text-brand-700 text-xs font-semibold uppercase" aria-hidden>{(user?.email || 'K').slice(0, 1)}</div>
              <div className="min-w-0 flex-1 leading-tight">
                <div className="text-xs font-medium text-ink truncate" title={who}>{who}</div>
                {type === 'user' && <div className="text-[11px] text-subtle capitalize">{role}</div>}
              </div>
              <IconButton size="sm" label={`${themeLabel}. Change theme`} onClick={() => chooseTheme(nextTheme(theme))}><ThemeIcon /></IconButton>
              <IconButton size="sm" label={user?.email ? `Sign out ${user.email}` : 'Sign out'} onClick={signOut}><LogOut /></IconButton>
            </div>
          )}
          {/* Inside the desktop app: which version it is, on every page (the Windows app has no About menu). */}
          {appVersion && (rail
            ? <div className="pt-1.5 text-center text-[10px] text-subtle" title={`Replayable desktop app ${appVersion}`} data-testid="app-version">{appVersion}</div>
            : <Link to="/workers" className="block pt-2 px-1 text-[11px] text-subtle hover:text-muted" title="The Replayable desktop app on this computer. Open Where tests run" data-testid="app-version">
                Desktop app {appVersion}{desktopStatus?.update?.available ? ` · ${desktopStatus.update.available} is available` : desktopStatus?.update?.ready ? ` · ${desktopStatus.update.ready} installs on restart` : ''}
              </Link>)}
        </div>
      </aside>
      <div className="flex-1 min-w-0 flex flex-col md:py-2 md:pr-2">
        <div className="md:hidden flex items-center gap-3 px-4 py-3 bg-card border-b border-line">
          <button className="p-1 rounded text-muted hover:bg-raised" onClick={() => setNavOpen(true)} aria-label="Open navigation"><Menu className="w-5 h-5" /></button>
          <Link to="/" aria-label="Home"><BrandLockup size={22} /></Link>
          <span className="text-xs text-muted truncate flex-1">{org?.name}</span>
          <IconButton size="sm" label="Search or jump to" onClick={openCommandMenu}><Search /></IconButton>
        </div>
        <main className="flex-1 overflow-auto p-4 md:p-8 bg-card md:rounded-xl md:border md:border-line md:shadow-sm">
          {/* A viewer reads everything and changes nothing; said once, so a refused button is no surprise. */}
          {viewOnly && <div className="mb-4 rounded-md border border-line bg-raised px-3 py-2 text-sm text-muted no-print">You have view-only access to this workspace. To run, record or change anything, ask an owner or admin to make you an editor.</div>}
          <NowhereToRunNotice />
          <Outlet />
        </main>
      </div>
    </div>
  );
}
