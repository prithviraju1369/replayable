// Native dialogs (alert / confirm / prompt) at replay.
//
// A recorded `dialog` step describes a dialog the PREVIOUS step opened and how the user
// answered it. A dialog blocks the page, so the answer has to be in place before the step
// that opens it runs: when the executor starts any non-dialog step it arms the answers of
// the `dialog` steps that immediately follow it (dialogLookahead). When a dialog opens it
// gets the next armed answer; a dialog nobody armed is accepted if it is an alert and
// dismissed otherwise (Playwright alone would dismiss everything, and with no handler a
// confirm-guarded flow silently takes the "cancel" branch). The `dialog` step itself then
// only checks that the dialog was seen. The extension does the same from its service
// worker (replay/BrowserRunner.js + replay/dialogs.js).
export const DIALOG_WAIT_MS = 3000;
const DIALOG_TYPES = new Set(['alert', 'confirm', 'prompt', 'any']);

export function parseDialogSpec(action) {
  let spec;
  try { spec = JSON.parse(action?.value || '{}') || {}; } catch { throw new Error('The settings of this dialog step cannot be read (its value is not valid JSON)'); }
  if (!DIALOG_TYPES.has(spec.type)) throw new Error('This dialog step does not say which kind of dialog it answers');
  return { type: spec.type, accepted: spec.accepted !== false, promptText: typeof spec.promptText === 'string' ? spec.promptText : null, message: typeof spec.message === 'string' ? spec.message : '', ...(typeof spec.says === 'string' ? { says: spec.says, ...(spec.saysAll === true ? { saysAll: true } : {}) } : {}) };
}

// The answers of the dialog steps right after step `index`, in order. A dialog step with
// an unreadable spec ends the list (it fails with its own message when it is executed).
export function dialogLookahead(actions, index) {
  const out = [];
  for (let i = index + 1; i < actions.length; i++) {
    const a = actions[i];
    const type = a.action_type ?? a.actionType;
    // The start of an "only if": the question comes before the condition is looked at, so the answer
    // inside the block is ready too (until 2026-12-28 it was turned down, and its step always failed).
    if (type === 'condition') continue;
    if (type !== 'dialog') break;
    try { out.push(parseDialogSpec(a)); } catch { break; }
  }
  return out;
}

// What an un-armed dialog gets. `beforeunload` is accepted so a navigation the step asked
// for is not cancelled. `accept`: the test came from a framework that accepts what the test
// says nothing about (Cypress), so a confirm is accepted too; a prompt is not, since nobody
// said what to type.
export function defaultDialogAccepted(type, accept = false) { return type === 'alert' || type === 'beforeunload' || (accept && type === 'confirm'); }
/** Do the steps of a run say that what they say nothing about is accepted? */
export function acceptsDialogs(actions) { return (actions || []).some(a => a?.code?.dialogs === 'accept'); }

const article = (type) => (/^[aeiou]/i.test(type) ? 'an' : 'a');
export function noDialogMessage(type) { return `Expected ${type === 'any' ? 'a' : `${article(type)} ${type}`} dialog after the previous step, but none appeared`; }
// A dialog whose words are part of the test (`says`, from a test brought from code; what a
// recording saw is `message`, and only told).
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
export function saysEnough(spec, message) { return spec.says == null || (spec.saysAll === true ? oneLine(message) === oneLine(spec.says) : oneLine(message).includes(oneLine(spec.says))); }
export function wrongWordsMessage(spec, message) { return `The dialog should say “${oneLine(spec.says).slice(0, 200)}”, but it says “${oneLine(message).slice(0, 200)}”`; }
export function wrongDialogMessage(type, seenType) { return `Expected ${article(type)} ${type} dialog after the previous step, but ${article(seenType)} ${seenType} dialog appeared`; }

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export function createDialogManager({ accept = false } = {}) {
  let armed = [];
  let seen = [];
  // While the test fails a step on a dialog no step answers ("asks a question that no step answers",
  // pageWentWrong.js): those that came since the last look. They still get today's answer.
  let failing = false;
  let stray = [];
  const attached = new WeakSet();

  async function onDialog(dialog) {
    const type = dialog.type();
    // beforeunload is never recorded as a step, so it neither uses an answer nor counts as seen.
    const answer = type === 'beforeunload' ? null : armed.shift() || null;
    const accepted = answer ? answer.accepted !== false : defaultDialogAccepted(type, accept);
    const promptText = type === 'prompt' && accepted ? (answer?.promptText ?? '') : null;
    if (type !== 'beforeunload') seen.push({ type, message: dialog.message(), accepted, armed: !!answer, promptText });
    if (!answer && type !== 'beforeunload' && failing) stray.push({ type, message: dialog.message(), accepted });
    try {
      if (accepted) await dialog.accept(type === 'prompt' ? promptText : undefined);
      else await dialog.dismiss();
    } catch { /* the page closed or navigated with the dialog open */ }
  }

  function attach(page) {
    if (!page || attached.has(page)) return;
    attached.add(page);
    page.on('dialog', onDialog);
  }

  return {
    attach,
    // Every page of the context, including popups and tabs opened later.
    attachContext(context) {
      for (const p of context.pages()) attach(p);
      context.on('page', attach);
    },
    // Called at the start of every non-dialog step. Dialogs seen during an earlier step
    // that no `dialog` step claimed are dropped: each dialog step is about the step before it.
    // `fail`: the test fails a step on a dialog no step answers, so those are kept for the look
    // after the step; one that came after the step before had looked is this step's.
    arm(answers, { fail = false } = {}) { armed = [...(answers || [])]; seen = []; failing = fail === true; if (!failing) stray = []; },
    seen: () => seen.map(s => ({ ...s })),
    // The first dialog no step answered since the last look, once: { type, message, accepted } or null.
    takeStray() { const first = stray[0] || null; stray = []; return first ? { ...first } : null; },
    // Executes a `dialog` step: the next dialog seen since the previous step must be of
    // the recorded type. A dialog opened from a timer or after a response may arrive a
    // moment after the triggering step returned, hence the short wait.
    async expect(spec, { timeoutMs = DIALOG_WAIT_MS, pollMs = 50 } = {}) {
      const deadline = Date.now() + timeoutMs;
      while (seen.length === 0 && Date.now() < deadline) await sleep(pollMs);
      const got = seen.shift();
      if (!got) throw new Error(noDialogMessage(spec.type));
      const details = { kind: 'dialog', type: got.type, message: got.message, accepted: got.accepted, ...(got.promptText != null ? { promptText: got.promptText } : {}), ...(spec.message && spec.message !== got.message ? { recordedMessage: spec.message } : {}) };
      if (spec.type !== 'any' && got.type !== spec.type) throw Object.assign(new Error(wrongDialogMessage(spec.type, got.type)), { details });
      if (!saysEnough(spec, got.message)) throw Object.assign(new Error(wrongWordsMessage(spec, got.message)), { details });
      return details;
    },
  };
}
