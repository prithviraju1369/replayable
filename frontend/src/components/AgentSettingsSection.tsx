import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { DateTime } from '../ui/format';

const input = 'border border-line-strong rounded px-3 py-1.5 text-sm';
const btn = 'px-3 py-1.5 rounded text-sm font-medium';

// Settings → AI, for owners and admins (members do not see it; the pages that need a key
// tell a member to ask one of them). ONE statement of the rule up top: every AI feature
// runs on the workspace's own Claude, OpenAI or Gemini key, this is where it goes, and this is
// what is sent. With both saved, Claude is used.
type KeyInfo = { last4: string | null; savedAt: string | null; checked: boolean | null };
// What a model costs next to the others, said beside its name where it helps to choose.
const MODEL_NOTE: Record<string, string> = { 'claude-opus-5-5': ' (about twice the cost of Sonnet)', 'gpt-6.2-astra': ' (about three times the cost of Sol, slower)' };
type Model = { id: string; provider: string; label?: string };

const MAKER: Record<string, string> = { Claude: 'Anthropic', OpenAI: 'OpenAI', Gemini: 'Google' };
// One saved key: that it is there, its last four characters, when, and whether the
// provider accepted it. The key itself is never shown again after saving.
function SavedKey({ who, prefix, info }: { who: string; prefix: string; info: KeyInfo }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-success-border bg-success-bg px-3 py-2 text-sm text-success-fg" role="status">
      <span className="font-medium">Your workspace's {who} key is saved</span>
      <span className="font-mono text-xs">{prefix}…{info.last4 || '····'}</span>
      {info.savedAt && <span className="text-xs">saved <DateTime value={info.savedAt} /></span>}
      {info.checked === true && <span className="text-xs">· {MAKER[who] || who} accepted it</span>}
      {info.checked === false && <span className="text-xs">· not checked yet ({MAKER[who] || who} could not be reached)</span>}
    </div>
  );
}
export function AgentSettingsSection() {
  const { canManage, org } = useAuth();
  const [byok, setByok] = useState(false);
  const [openaiSaved, setOpenaiSaved] = useState(false);
  const [keyInfo, setKeyInfo] = useState<KeyInfo>({ last4: null, savedAt: null, checked: null });
  const [claude, setClaude] = useState<{ saved: boolean; info: KeyInfo; model: string; models: string[] }>({ saved: false, info: { last4: null, savedAt: null, checked: null }, model: 'claude-opus-5-5', models: ['claude-opus-5-5', 'claude-sonnet-5-5'] });
  const [claudeKey, setClaudeKey] = useState('');
  const [google, setGoogle] = useState<{ saved: boolean; info: KeyInfo }>({ saved: false, info: { last4: null, savedAt: null, checked: null } });
  const [googleKey, setGoogleKey] = useState('');
  // The models the saved keys allow, and the workspace's default (each person can still pick
  // another on the Create with AI form).
  const [models, setModels] = useState<Model[]>([]);
  const [defaultModel, setDefaultModel] = useState('');
  const [saving, setSaving] = useState(false);
  const [stepCap, setStepCap] = useState<number | ''>('');
  const [runCap, setRunCap] = useState<number | ''>('');
  const [tokenCap, setTokenCap] = useState<number | ''>('');
  const [key, setKey] = useState('');
  const [aiAnalysis, setAiAnalysis] = useState<'off' | 'failures' | 'all'>('off');

  async function load() {
    try {
      const r = await apiFetch<{ google?: { saved: boolean; keyLast4: string | null; keySavedAt: string | null; keyChecked: boolean | null }; models?: Model[]; defaultModel?: string | null; byok: boolean; openaiSaved?: boolean; keyLast4?: string | null; keySavedAt?: string | null; keyChecked?: boolean | null; claude?: { saved: boolean; keyLast4: string | null; keySavedAt: string | null; keyChecked: boolean | null; model: string; models: string[] }; stepCap: number | null; monthlyRunCap: number | null; monthlyTokenCap: number | null; aiAnalysis?: 'off' | 'failures' | 'all' }>('/orgs/current/settings/agent');
      setAiAnalysis(r.aiAnalysis ?? 'off');
      setModels(r.models || []); setDefaultModel(r.defaultModel || '');
      if (r.google) setGoogle({ saved: r.google.saved, info: { last4: r.google.keyLast4, savedAt: r.google.keySavedAt, checked: r.google.keyChecked } });
      setByok(r.byok); setOpenaiSaved(r.openaiSaved ?? r.byok);
      if (r.claude) setClaude({ saved: r.claude.saved, info: { last4: r.claude.keyLast4, savedAt: r.claude.keySavedAt, checked: r.claude.keyChecked }, model: r.claude.model, models: r.claude.models }); setKeyInfo({ last4: r.keyLast4 ?? null, savedAt: r.keySavedAt ?? null, checked: r.keyChecked ?? null }); setStepCap(r.stepCap ?? ''); setRunCap(r.monthlyRunCap ?? ''); setTokenCap(r.monthlyTokenCap ?? '');
    }
    catch (e: any) { toast.error(e.message); }
  }
  useEffect(() => { if (!canManage) return; load(); }, [org?.id, canManage]);

  async function save(patch: Record<string, unknown>) {
    setSaving(true);
    try {
      await apiFetch('/orgs/current/settings/agent', { method: 'PATCH', body: JSON.stringify(patch) });
      toast.success('googleApiKey' in patch ? (patch.googleApiKey ? 'Gemini key saved' : 'Gemini key removed') : 'anthropicApiKey' in patch ? (patch.anthropicApiKey ? 'Claude key saved' : 'Claude key removed') : 'openaiApiKey' in patch ? (patch.openaiApiKey ? 'OpenAI key saved' : 'OpenAI key removed') : 'defaultModel' in patch ? 'Default model saved' : 'aiAnalysis' in patch ? 'AI summary setting saved' : 'AI settings saved');
      setKey(''); setClaudeKey(''); setGoogleKey(''); await load();
    }
    catch (e: any) { toast.error(e.message); }
    finally { setSaving(false); }
  }

  if (!canManage) return null;
  return (
    <section className="space-y-2" id="ai">
      <h2 className="font-medium text-ink">AI assistant</h2>
      <p className="text-sm text-muted">The AI assistant can create a test from a sentence, explain why a run failed, and answer questions about a run.</p>
      <p className="text-xs text-muted">
        It works with your own Claude (Anthropic), OpenAI or Gemini (Google) account: paste the key it gives you below. You pay Anthropic, OpenAI or Google directly for what it uses; no key is supplied for you. The default model below decides which key is used.
      </p>
      <details className="text-xs text-muted">
        <summary className="cursor-pointer text-brand-700 hover:underline">What is sent to the AI</summary>
        <p className="mt-1">For creating a test: a screenshot of the page, a list of what is on it, and your instruction. For a summary or a question: the results of the run's steps, the error messages, and parts of what the page sent and received, with passwords and keys already removed. Never a screenshot.</p>
      </details>
      <h3 className="text-sm font-medium text-ink pt-1">Claude key</h3>
      {claude.saved ? <SavedKey who="Claude" prefix="sk-ant-" info={claude.info} /> : null}
      <div className="flex flex-wrap gap-2 items-center">
        <input className={`${input} flex-1 min-w-[14rem]`} type="password" autoComplete="off" aria-label="Claude API key" placeholder={claude.saved ? 'Paste a new key to replace the saved one' : 'Paste your Claude key (starts with sk-ant-)'} value={claudeKey} onChange={e => setClaudeKey(e.target.value)} />
        <button className={`${btn} bg-brand-600 text-white hover:bg-brand-hover disabled:opacity-50`} disabled={!claudeKey.trim() || saving} onClick={() => save({ anthropicApiKey: claudeKey.trim() })}>{saving ? 'Checking…' : claude.saved ? 'Replace key' : 'Save key'}</button>
        {claude.saved && <button className={`${btn} border border-line-strong text-ink`} disabled={saving} onClick={() => save({ anthropicApiKey: null })}>Remove key</button>}
      </div>
      <h3 className="text-sm font-medium text-ink pt-1">OpenAI key</h3>
      {openaiSaved ? <SavedKey who="OpenAI" prefix="sk-" info={keyInfo} /> : null}
      <div className="flex flex-wrap gap-2 items-center">
        <input className={`${input} flex-1 min-w-[14rem]`} type="password" autoComplete="off" aria-label="OpenAI API key" placeholder={openaiSaved ? 'Paste a new key to replace the saved one' : 'Paste your OpenAI key (starts with sk-)'} value={key} onChange={e => setKey(e.target.value)} />
        <button className={`${btn} bg-brand-600 text-white hover:bg-brand-hover disabled:opacity-50`} disabled={!key.trim() || saving} onClick={() => save({ openaiApiKey: key.trim() })}>{saving ? 'Checking…' : openaiSaved ? 'Replace key' : 'Save key'}</button>
        {openaiSaved && <button className={`${btn} border border-line-strong text-ink`} disabled={saving} onClick={() => save({ openaiApiKey: null })}>Remove key</button>}
      </div>
      <h3 className="text-sm font-medium text-ink pt-1">Gemini key (Google)</h3>
      {google.saved ? <SavedKey who="Gemini" prefix="" info={google.info} /> : null}
      <div className="flex flex-wrap gap-2 items-center">
        <input className={`${input} flex-1 min-w-[14rem]`} type="password" autoComplete="off" aria-label="Gemini API key" placeholder={google.saved ? 'Paste a new key to replace the saved one' : 'Paste your Gemini key from Google AI Studio'} value={googleKey} onChange={e => setGoogleKey(e.target.value)} />
        <button className={`${btn} bg-brand-600 text-white hover:bg-brand-hover disabled:opacity-50`} disabled={!googleKey.trim() || saving} onClick={() => save({ googleApiKey: googleKey.trim() })}>{saving ? 'Checking…' : google.saved ? 'Replace key' : 'Save key'}</button>
        {google.saved && <button className={`${btn} border border-line-strong text-ink`} disabled={saving} onClick={() => save({ googleApiKey: null })}>Remove key</button>}
      </div>
      {models.length > 0 && (
        <div className="space-y-1 pt-1">
          <div className="flex flex-wrap gap-2 items-center">
            <label className="text-sm font-medium text-ink" htmlFor="ai-default-model">Default model</label>
            <select id="ai-default-model" data-testid="ai-default-model" className={`${input} w-auto`} value={defaultModel} disabled={saving} onChange={e => { const v = e.target.value; setDefaultModel(v); save({ defaultModel: v }); }}>
              {models.map(m => <option key={m.id} value={m.id}>{(m.label || m.id) + (MODEL_NOTE[m.id] || '')}</option>)}
            </select>
          </div>
          <p className="text-xs text-subtle">Used for every new test the AI assistant creates, unless the person starting it picks another model on the form.</p>
        </div>
      )}
      {!byok && <div className="rounded-md border border-line bg-raised px-3 py-2 text-sm text-muted" role="status">No AI key is saved for this workspace, so the AI features are not available to its members yet.</div>}
      <div className="flex gap-2 items-center">
        <label className="text-sm text-muted" htmlFor="ai-step-cap">Most steps the AI assistant may take to create one test</label>
        <input id="ai-step-cap" className={`${input} w-24`} type="number" min={1} max={100} value={stepCap} onChange={e => setStepCap(e.target.value === '' ? '' : Number(e.target.value))} placeholder="usual" />
        <button className={`${btn} border border-line-strong text-ink`} onClick={() => save({ stepCap: stepCap === '' ? null : stepCap })}>Save</button>
      </div>
      <div className="flex flex-wrap gap-2 items-center">
        <span className="text-sm text-muted">Limits for a month, so your AI bill has a ceiling (empty means no limit)</span>
        <input className={`${input} w-36`} type="number" min={0} value={runCap} onChange={e => setRunCap(e.target.value === '' ? '' : Number(e.target.value))} placeholder="tests created" aria-label="Most tests created with AI in a month" title="Tests created with AI allowed this month (empty means no limit)" />
        <input className={`${input} w-64`} type="number" min={0} step={1000} value={tokenCap} onChange={e => setTokenCap(e.target.value === '' ? '' : Number(e.target.value))} placeholder="tokens (text read and written)" aria-label="Most tokens in a month: how much the AI may read and write" title="Tokens allowed this month, for every AI feature. A token is about three quarters of a word. Empty means no limit." />
        <button className={`${btn} border border-line-strong text-ink`} onClick={() => save({ monthlyRunCap: runCap === '' ? null : runCap, monthlyTokenCap: tokenCap === '' ? null : tokenCap })}>Save limits</button>
      </div>
      <div className="pt-3 mt-1 border-t border-line space-y-1.5">
        <h3 className="text-sm font-medium text-ink flex flex-wrap items-center gap-2">
          Automatic summaries of runs
        </h3>
        <p className="text-xs text-muted">Anyone in the workspace can press "Summarize with AI" on a finished run. A summary can also be written by itself when a run ends (why it failed and what to do, or what a passing run covered), and the run page has a chat about the run.</p>
        <div className="flex flex-wrap gap-2 items-center">
          <label className="text-sm text-muted" htmlFor="ai-analysis-default">Summarize by default</label>
          <select id="ai-analysis-default" className={`${input} w-auto`} value={aiAnalysis} disabled={saving} onChange={e => { const v = e.target.value as 'off' | 'failures' | 'all'; setAiAnalysis(v); save({ aiAnalysis: v }); }}>
            <option value="off">Nothing (only the tests and batches you switch on)</option>
            <option value="failures">Failed runs</option>
            <option value="all">Every run</option>
          </select>
        </div>
        {!byok && <p className="text-xs text-warning-fg">No AI key is saved for this workspace, so no summary is written yet.</p>}
        <p className="text-xs text-subtle">Each test can override this on its page, and "off" on a test always wins, also over a batch started with summaries. A passing run reuses the note written for that version of the test, and a run failing the same way as an earlier one (same environment, screen and place it ran) reuses its analysis unless someone marked it wrong, so most runs ask the AI nothing new. What the AI reads and writes counts against the monthly limit above.</p>
      </div>
      <p className="text-xs text-subtle">When a limit is reached, the AI assistant stops until the next month starts or an owner or admin raises the limit.</p>
    </section>
  );
}
