import { toast } from 'sonner';
import { cx } from '../ui';

// Said once, the first time it is switched on: the switch is remembered, which nothing told (review 2026-12-07, N11:
// "Technical details still sticks on silently").
const TOLD = 'qa_technical_details_told';
export const STAYS_ON = 'Technical details stay on for every test and run you open in this browser, until you switch them off here.';
function tellOnce() {
  try { if (localStorage.getItem(TOLD) === '1') return; localStorage.setItem(TOLD, '1'); } catch { return; }
  toast.info(STAYS_ON, { duration: 8000 });
}

// The "Technical details" switch of the test page and the run page (lib/technicalDetails.ts).
export function TechnicalSwitch({ on, onChange, title, className }: { on: boolean; onChange: (on: boolean) => void; title?: string; className?: string }) {
  return (
    <label className={cx('inline-flex items-center gap-1.5 text-xs text-muted cursor-pointer select-none whitespace-nowrap', className)}
      title={`${title || 'For technical people: how each step finds things on the page and what exactly is sent'}. It stays on for later pages until you switch it off.`}>
      <input type="checkbox" checked={on} onChange={e => { onChange(e.target.checked); if (e.target.checked) tellOnce(); }} data-testid="technical-details" /> Technical details
    </label>
  );
}
