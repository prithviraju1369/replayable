// An open dashboard keeps running the code it loaded, so after a release a tab (or the
// desktop app's window) can miss what was just shipped. Every few minutes, and when the window comes
// back into view, the page compares its own script with the one the server now serves, and
// offers a reload once when they differ.
import { toast } from 'sonner';

const scriptOf = (html: string) => (html.match(/\/assets\/index-[A-Za-z0-9_-]+\.js/) || [])[0] || null;

export function watchForNewVersion(everyMs = 5 * 60 * 1000) {
  const mine = Array.from(document.scripts).map(s => s.getAttribute('src') || '').find(src => /\/assets\/index-/.test(src)) || null;
  if (!mine) return;      // a development server: nothing to compare
  let told = false;
  const check = async () => {
    if (told || document.visibilityState !== 'visible') return;
    try {
      const html = await (await fetch('/', { cache: 'no-store' })).text();
      const now = scriptOf(html);
      if (now && !mine.endsWith(now)) {
        told = true;
        toast('A new version of Replayable is available', { description: 'Reload to get the latest changes.', duration: Infinity, action: { label: 'Reload', onClick: () => window.location.reload() } });
      }
    } catch { /* offline or restarting: try again later */ }
  };
  window.setInterval(check, everyMs);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
}
