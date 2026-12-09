// "Force a server's answer" (`force-response`) on the test page: which requests of the
// page are answered in the server's place from this step on, and with what. The value is
// JSON (runner forcedResponses.js).
import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button, IconButton, Input, Select } from '../ui';
import { RequestPicker } from './RequestPicker';
import { SaveStep } from './SaveStep';

interface ForcedSpec { urlPattern?: string; method?: string; answer?: 'respond' | 'fail' | 'off'; status?: number | string; contentType?: string; body?: string; headers?: Record<string, string>; delayMs?: number; times?: number | null }
const METHODS = ['', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const COMMON = [{ status: 200, label: '200 OK' }, { status: 201, label: '201 Created' }, { status: 204, label: '204 No content' }, { status: 400, label: '400 Bad request' }, { status: 401, label: '401 Not signed in' }, { status: 403, label: '403 Forbidden' },
  { status: 404, label: '404 Not found' }, { status: 409, label: '409 Conflict' }, { status: 422, label: '422 Not valid' }, { status: 429, label: '429 Too many requests' }, { status: 500, label: '500 Server error' }, { status: 502, label: '502 Bad gateway' }, { status: 503, label: '503 Unavailable' }, { status: 504, label: '504 Timeout' }];

export function ForceResponseEditor({ value, onSave, lastRunId = null }: { value: string | null; onSave: (value: string) => void; /** the test's last run: its requests are offered to pick from */ lastRunId?: string | null }) {
  const parsed: ForcedSpec = (() => { try { return JSON.parse(value || '{}') || {}; } catch { return {}; } })();
  const [urlPattern, setUrlPattern] = useState(parsed.urlPattern || '');
  const [method, setMethod] = useState(String(parsed.method || '').toUpperCase());
  const [answer, setAnswer] = useState<'respond' | 'fail' | 'off'>(parsed.answer === 'fail' || parsed.answer === 'off' ? parsed.answer : 'respond');
  const [status, setStatus] = useState(String(parsed.status ?? 200));
  const [body, setBody] = useState(typeof parsed.body === 'string' ? parsed.body : parsed.body == null ? '' : JSON.stringify(parsed.body, null, 2));
  const [headers, setHeaders] = useState<[string, string][]>(Object.entries(parsed.headers || {}).map(([k, v]) => [k, String(v)]));
  const [delay, setDelay] = useState(parsed.delayMs ? String(parsed.delayMs / 1000) : '');
  const [times, setTimes] = useState(parsed.times ? String(parsed.times) : '');
  const [dirty, setDirty] = useState(false);
  const touch = () => setDirty(true);

  const code = Number(status);
  const problems = [
    !urlPattern.trim() ? 'Say which requests: a path such as /api/orders*, or a full address.' : null,
    answer === 'respond' && !(Number.isInteger(code) && code >= 200 && code <= 599) ? 'The status is a number from 200 to 599.' : null,
    delay.trim() && !(Number(delay.replace(',', '.')) >= 0) ? 'The wait is a number of seconds.' : null,
    times.trim() && !(Number.isInteger(Number(times)) && Number(times) > 0) ? 'How many requests is a whole number, or empty for every one.' : null,
  ].filter(Boolean) as string[];
  const save = () => {
    const h: Record<string, string> = {};
    for (const [k, v] of headers) if (k.trim()) h[k.trim()] = v;
    const secs = Number(delay.replace(',', '.'));
    const spec: ForcedSpec = { urlPattern: urlPattern.trim(), method, answer };
    if (answer === 'respond') Object.assign(spec, { status: code, body, headers: h });
    if (answer !== 'off') { if (secs > 0) spec.delayMs = Math.round(secs * 1000); if (times.trim()) spec.times = Number(times); }
    onSave(JSON.stringify(spec));
    setDirty(false);
  };
  const label = 'block text-xs font-medium text-muted mb-1';

  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-3" data-testid="force-response-editor">
      <p className="text-muted">From this step on, a request the page makes to this address is not sent to the server: the page gets the answer below instead. For what a real server cannot be made to do on demand, such as an error, an empty list or a slow answer. It lasts until a later step turns it off, or the run ends.</p>
      <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-2">
        <div>
          <label className={label}>Kind of call <span className="font-normal text-subtle">(method)</span></label>
          <Select value={method} onChange={e => { setMethod(e.target.value); touch(); }} aria-label="Kind of call (method)" className="w-full text-xs">{METHODS.map(m => <option key={m} value={m}>{m || 'Any'}</option>)}</Select>
        </div>
        <div>
          <label className={label}>Requests to</label>
          <Input value={urlPattern} onChange={e => { setUrlPattern(e.target.value); touch(); }} placeholder="/api/orders*" aria-label="Which requests" className="w-full text-xs font-mono" />
        </div>
      </div>
      <RequestPicker runId={lastRunId} onPick={r => { setMethod(r.method); setUrlPattern(r.pattern); touch(); }} />
      <p className="-mt-1 text-subtle">A path matches wherever it appears in the address; <span className="font-mono">*</span> stands for anything. An address that starts with https:// must match in full.</p>
      <div>
        <label className={label}>What happens to them</label>
        <Select value={answer} onChange={e => { setAnswer(e.target.value as 'respond' | 'fail' | 'off'); touch(); }} aria-label="What happens to the requests" className="!w-auto text-xs">
          <option value="respond">They get this answer</option>
          <option value="fail">They fail, as when the network is gone</option>
          <option value="off">They go to the server again (ends an earlier step like this one)</option>
        </Select>
      </div>

      {answer === 'respond' && (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label className={label}>The answer's number <span className="font-normal text-subtle">(status code: 200 means it worked)</span></label>
              <Input value={status} onChange={e => { setStatus(e.target.value); touch(); }} aria-label="Status" className="!w-20 text-xs" />
            </div>
            <Select value="" onChange={e => { if (e.target.value) { setStatus(e.target.value); touch(); } }} aria-label="A common status" className="!w-auto text-xs">
              <option value="">A common one…</option>
              {COMMON.map(c => <option key={c.status} value={c.status}>{c.label}</option>)}
            </Select>
          </div>
          <div>
            <label className={label} htmlFor="forced-body">Body</label>
            <textarea id="forced-body" value={body} onChange={e => { setBody(e.target.value); touch(); }} rows={Math.min(12, Math.max(3, body.split('\n').length))} placeholder={'{ "orders": [] }'} spellCheck={false}
              className="w-full px-2.5 py-2 border border-line-strong rounded-md bg-card text-ink text-xs font-mono outline-none focus:ring-2 focus:ring-brand-300" />
            <p className="mt-1 text-subtle">Sent as JSON when it reads as JSON, as text otherwise, unless a header below says what it is. A variable of the run can be used: <span className="font-mono">{'{{ORDER_ID}}'}</span>.</p>
          </div>
          <div>
            <div className="flex items-center justify-between"><span className={label}>Headers of the answer</span><button type="button" className="text-brand-700 hover:underline inline-flex items-center gap-1" onClick={() => { setHeaders(h => [...h, ['', '']]); touch(); }}><Plus className="w-3 h-3" aria-hidden /> Add a header</button></div>
            {headers.length === 0 && <p className="text-subtle">None. When the page asks another site, the answer allows that page to read it, as the real server would.</p>}
            <ul className="space-y-1.5">
              {headers.map(([k, v], i) => (
                <li key={i} className="flex items-center gap-1.5">
                  <Input value={k} onChange={e => { setHeaders(h => h.map((x, n) => (n === i ? [e.target.value, x[1]] : x))); touch(); }} placeholder="Retry-After" aria-label="Header name" className="!w-44 text-xs font-mono" />
                  <Input value={v} onChange={e => { setHeaders(h => h.map((x, n) => (n === i ? [x[0], e.target.value] : x))); touch(); }} placeholder="30" aria-label="Header value" className="flex-1 min-w-0 text-xs font-mono" />
                  <IconButton size="sm" tone="danger" label="Remove this header" onClick={() => { setHeaders(h => h.filter((_, n) => n !== i)); touch(); }}><X /></IconButton>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
      {answer !== 'off' && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-muted">
          <label className="inline-flex items-center gap-1.5">After a wait of <Input value={delay} onChange={e => { setDelay(e.target.value); touch(); }} placeholder="0" aria-label="Seconds to wait before answering" className="!w-16 text-xs" /> seconds</label>
          <label className="inline-flex items-center gap-1.5">For the first <Input value={times} onChange={e => { setTimes(e.target.value); touch(); }} placeholder="every" aria-label="How many requests" className="!w-16 text-xs" /> requests</label>
        </div>
      )}
      {dirty && problems.length > 0 && <ul className="text-danger-fg space-y-0.5">{problems.map(p => <li key={p}>{p}</li>)}</ul>}
      <div className="flex items-center gap-2">
        <SaveStep dirty={dirty} onSave={save} disabled={problems.length > 0} />
        <span className="text-subtle">A run in your own browser does not do this step: there the page gets the server's real answers.</span>
      </div>
    </div>
  );
}
