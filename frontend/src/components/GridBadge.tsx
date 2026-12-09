import { Globe, ExternalLink, Info } from 'lucide-react';
import type { RunGrid } from '../types';

// One list of browser names for every screen: lib/browserNames.ts ("Chrome", "Firefox",
// "Safari"). WebKit is the engine Safari is built on, not Safari itself: it is never called
// "Safari" alone.
import { BROWSER_NAMES, gridLabel } from '../lib/browserNames';
export { gridLabel };
export const WEBKIT_LABEL = BROWSER_NAMES.webkit;

export function isBrowserStack(g: RunGrid | null | undefined): boolean {
  return !!g && g.provider === 'browserstack';
}

// https links only: never a javascript:, file: or custom-scheme link.
export function safeLink(candidate: string | null | undefined): string | null {
  return candidate && /^https:\/\//i.test(candidate) ? candidate : null;
}

// The browser of a cross-browser run, with a link to the BrowserStack session when there is
// one (video and logs live there; our run page stays the record) and any note about the run.
export function GridBadge({ grid, className = '', link = true }: { grid?: RunGrid | null; className?: string; link?: boolean }) {
  if (!grid) return null;
  const remote = isBrowserStack(grid);
  const href = remote ? safeLink(grid.publicUrl || grid.sessionUrl) : null;
  const title = remote ? 'Ran on BrowserStack with your account' : grid.provider === 'local' ? 'Ran in a built-in browser, without BrowserStack' : `Ran on ${grid.provider}`;
  return (
    <span className={`inline-flex flex-wrap items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-brand-50 text-brand-700 border border-brand-200 ${className}`} title={title}>
      <Globe className="w-3 h-3" /> {gridLabel(grid)}
      {link && href && (
        <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 ml-1 underline hover:text-brand-800" title="Open this session on BrowserStack (video and logs)" onClick={e => e.stopPropagation()}>
          BrowserStack <ExternalLink className="w-3 h-3" />
        </a>
      )}
      {link && grid.note && (
        <span className="inline-flex items-center gap-0.5 ml-1 font-normal text-muted" title={grid.note}><Info className="w-3 h-3" /> {grid.note}</span>
      )}
    </span>
  );
}
