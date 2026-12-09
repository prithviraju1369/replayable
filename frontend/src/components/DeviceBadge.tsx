import { Monitor, Smartphone, Tablet } from 'lucide-react';
import { cx } from '../ui';
import { runScreen, type ScreenRun, type ScreenDevice } from '../lib/screenWords';

// Human label for a device profile id when the catalogue is not loaded: "iphone-15" → "iPhone 15".
export function deviceLabel(id?: string | null, devices?: { id: string; label: string }[]) {
  if (!id || id === 'desktop') return 'Desktop';
  const known = devices?.find(d => d.id === id);
  if (known) return known.label;
  return id.split('-').map(w => ({ iphone: 'iPhone', ipad: 'iPad', se: 'SE' } as Record<string, string>)[w.toLowerCase()] || w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

// `run`: the run it is about, when the caller has it: a run at the size its test was recorded at says
// "1280 × 900 (as recorded)", any other the device with its numbers, "Desktop (1920 × 1080)" (lib/screenWords.ts).
export function DeviceBadge({ id, devices, className, run }: { id?: string | null; devices?: { id: string; label: string; kind?: string; viewport?: ScreenDevice['viewport'] }[]; className?: string; run?: ScreenRun | null }) {
  const kind = devices?.find(d => d.id === id)?.kind || (id?.startsWith('ipad') ? 'tablet' : id && id !== 'desktop' && id !== 'laptop' ? 'phone' : 'desktop');
  const Icon = kind === 'phone' ? Smartphone : kind === 'tablet' ? Tablet : Monitor;
  return (
    <span className={cx('inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-raised text-muted border border-line', className)} title="The screen size and device the test's browser imitated. It does not say where the test ran.">
      {/* "Desktop" alone read as "ran in the desktop app", and meant two sizes (review 2026-12-07, N6): the numbers are said. */}
      <Icon className="w-3 h-3" /> {runScreen(run ?? { device_profile: id }, devices as ScreenDevice[] | undefined) ?? deviceLabel(id, devices)}
    </span>
  );
}
