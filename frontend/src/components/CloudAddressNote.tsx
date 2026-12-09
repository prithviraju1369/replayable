// The address cloud runs leave from, and a message to send a site's security team so they
// allow it. The honest way past bot protection: the site chooses to let the tests in (an
// allowlisted address, or the bypass header of Environments). Nothing here disguises the
// browser. Shows nothing when the server has no address configured.
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { fetchAuthConfig } from '../lib/auth';

let cached: Promise<string[]> | null = null;
const addresses = () => (cached ||= fetchAuthConfig().then(c => c.cloudEgress || []).catch(() => []));

export function securityTeamMessage(list: string[]) {
  return [
    'Hello,',
    '',
    `We test our website with Replayable. Please allow its automated test traffic. It comes from ${list.length > 1 ? 'these IP addresses' : 'this IP address'}: ${list.join(', ')}.`,
    'The browser is Chromium driven by Playwright. It identifies itself as automated (HeadlessChrome) and does not try to hide that.',
    'If you prefer, give us a bypass request header (a name and a value) instead, and our tests will send it with every request to your site.',
    '',
    'Thank you.',
  ].join('\n');
}

// `own`: the address a run on the customer's own computer left from (given by the run); without
// it, the cloud's addresses.
export function CloudAddressNote({ compact = false, own = null }: { compact?: boolean; own?: string | null }) {
  const [cloud, setCloud] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (own) return; let on = true; addresses().then(a => { if (on) setCloud(a); }); return () => { on = false; }; }, [own]);
  const list = own ? [own] : cloud;
  if (!list.length) return null;
  const copy = (text: string, what: string) => navigator.clipboard.writeText(text).then(() => toast.success(`${what} copied`), () => toast.error('Could not copy'));
  return (
    <div className={compact ? 'text-sm' : 'mt-3 rounded-md border border-line bg-raised px-3 py-2 text-sm'}>
      <span>{own ? 'This run left from your computer’s address' : 'Cloud runs leave from'} <span className="font-mono">{list.join(', ')}</span>{own ? ' (it can change when your internet connection does)' : ''}. </span>
      <button type="button" className="underline" onClick={() => copy(list.join(', '), 'Address')}>Copy</button>
      <span> · </span>
      <button type="button" className="underline" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? 'Hide' : 'A message for the site’s security team'}</button>
      {open && (
        <div className="mt-2">
          <pre className="whitespace-pre-wrap rounded border border-line bg-card p-2 text-xs text-ink">{securityTeamMessage(list)}</pre>
          <button type="button" className="mt-1 underline" onClick={() => copy(securityTeamMessage(list), 'Message')}>Copy the message</button>
        </div>
      )}
    </div>
  );
}
