// Stall and loop control. Pure.
//   the same action on the same element with no change  → level 1: say so, name alternatives
//   a second time                                        → level 2: that action is refused in this state
//   a third time (a refused action chosen again counts)  → level 3: hand over to the person
// and A-B-A-B flipping between two states (the +/− thrash): 'flip' on the fourth step,
// 'flip-pause' on the sixth.

const short = (v, n = 50) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// What makes two actions "the same": kind, target and value.
export function actionSignature(action, elem = null, extra = null) {
  const target = elem ? `${elem.tag}|${short(elem.text, 40)}|${short(extra?.group, 40)}` : '';
  return [action.type, target, short(action.value, 60), short(action.end_value, 20), action.position ?? '', short(action.label, 40)].join('~');
}

// The state of the page as far as "did anything change" goes.
export function stateKey(view) {
  if (!view) return '';
  const parts = [String(view.url || '').split('#')[0], view.layer ? `L:${view.layer.label}` : ''];
  for (const w of view.widgets || []) parts.push(`${w.kind}:${w.label}:${w.value ?? ''}:${(w.selected || []).join(',')}:${(w.months || []).join(',')}:${w.total ?? ''}:${(w.options || []).filter(o => o.selected).map(o => o.text).join(',')}`);
  (view.elements || []).forEach((e, i) => { const x = (view.extras || [])[i] || {}; if (e.kind !== 'content') parts.push(`${e.tag}|${e.text}|${e.checked ?? ''}|${x.value ?? ''}|${x.state ?? ''}`); });
  return parts.join('\n');
}

export function createStall() {
  const refused = new Map();      // state → Set(signature)
  let last = null, repeats = 0;   // the action that last had no effect, and how often in a row
  const trail = [];               // [{ sig, after }] of actions that DID change something
  return {
    isRefused(sig, state) { return !!refused.get(state)?.has(sig); },
    // A refused action was chosen again.
    choseRefused(sig) { repeats = last === sig ? repeats + 1 : 3; last = sig; return { level: 3 }; },
    // After an action: `before` / `after` are state keys. → { level: 0..3, flip: null | 'flip' | 'flip-pause' }
    record(sig, before, after) {
      if (before === after) {
        repeats = last === sig ? repeats + 1 : 1; last = sig;
        if (repeats >= 2) { if (!refused.has(before)) refused.set(before, new Set()); refused.get(before).add(sig); }
        return { level: Math.min(3, repeats), flip: null };
      }
      last = null; repeats = 0;
      trail.push({ sig, after }); if (trail.length > 8) trail.shift();
      const n = trail.length;
      const alternating = (k) => n >= k && Array.from({ length: k - 2 }, (_, i) => trail[n - 1 - i]).every((t, i) => t.after === trail[n - 3 - i].after && t.sig === trail[n - 3 - i].sig) && trail[n - 1].sig !== trail[n - 2].sig;
      return { level: 0, flip: alternating(6) ? 'flip-pause' : alternating(4) ? 'flip' : null };
    },
    reset() { last = null; repeats = 0; trail.length = 0; },
  };
}

// Other things to try that the code can SEE, for an action on element `index` that did nothing.
export function alternatives(view, index = null) {
  const out = [];
  const els = view?.elements || [], ex = view?.extras || [];
  const layer = view?.layer;
  const list = index != null ? (view?.widgets || []).find(w => w.kind === 'list' && (w.covers || []).includes(index)) : null;
  if (list) out.push(`the element is under the open list of options${list.label ? ` "${short(list.label)}"` : ''}: choose one of its options with choose-option (a suggestion usually has to be chosen for the box to take it), or press Escape to close the list`);
  else if (layer && index != null && (layer.covers || []).includes(index)) {
    const d = (layer.dismiss || []).find(x => x.kind !== 'cancel');
    out.push(`the element is covered by the open ${layer.kind}${layer.label ? ` (${short(layer.label)})` : ''}: close it first with dismiss-layer${d ? ` (its control is [${d.i}] "${short(d.text, 30)}")` : ' (Escape)'}`);
  } else if (layer) {
    out.push(`a ${layer.kind} is open${layer.label ? ` (${short(layer.label)})` : ''}: act inside it, or close it with dismiss-layer`);
  }
  if (index != null && els[index]) {
    const me = els[index];
    const twins = els.map((e, i) => i).filter(i => i !== index && els[i].kind !== 'content' && els[i].text && els[i].text === me.text && (ex[i]?.group || '') !== (ex[index]?.group || ''));
    if (twins.length) out.push(`other elements with the same name: ${twins.slice(0, 4).map(i => `[${i}]${ex[i]?.group ? ` in "${short(ex[i].group, 30)}"` : ''}`).join(', ')}`);
    const w = ex[index]?.widget ? (view.widgets || []).find(v => v.id === ex[index].widget) : null;
    if (w?.kind === 'counter') out.push(`this is part of the counter "${short(w.label)}" (reads ${w.value === '' ? 'nothing' : w.value}): use set-counter with the value you want`);
    if (/disabled/.test(ex[index]?.state || '')) out.push('the element is disabled: something else must be filled in or chosen first');
  }
  if (view?.scroll?.more) out.push('there is more page below: scroll');
  return out;
}
