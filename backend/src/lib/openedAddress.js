// The address a step opens: a "Go to", or the new tab of a "browser" step, or the page it opens the browser
// again with. One reading, so
// that every rule about what a test visits (its site, its network, a file of the computer)
// is the same for both. null when the step opens none.
export function openedAddress(a) {
  const type = a?.action_type ?? a?.actionType;
  if (type === 'navigate') return a.url ?? null;
  if (type !== 'browser') return null;
  let spec = a.value;
  if (typeof spec === 'string') { try { spec = JSON.parse(spec); } catch { return null; } }
  // Read as the engine reads it: whatever stands there is an address, or it is refused.
  return (spec?.do === 'newTab' || spec?.do === 'reopen') && spec.url != null && String(spec.url) !== '' ? String(spec.url) : null;
}
