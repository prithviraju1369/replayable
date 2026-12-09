// A step that one of an organization's own computers could not do because its Replayable
// app is OLDER than the step. The app keeps running in the menu bar for weeks and installs
// an update only when it is quit, so a computer can lag behind what the recorder records
// (seen: app 1.1.28, a selection of values that needs 1.1.30,
// and the run failed with the engine's own "assert-list does not say which items to look
// at"). The engine that failed cannot be changed any more; the server, which is current,
// says what happened and what to do.
//
// Only for a run on a computer of the organization (never the cloud, which is released
// with the server), and only where the sentence and the step together say "this engine
// does not know this".

const parse = (value) => { try { return JSON.parse(value) || {}; } catch { return {}; } };

/** Does this failure of this step read as "the engine is older than the step"? */
export function isOutdatedEngineFailure(message, step) {
  const m = String(message || '').split('\n')[0].trim();
  const type = step && (step.action_type || step.actionType);
  // A kind of step the engine has no handler for.
  if (/^Unknown action type: /.test(m)) return true;
  if (type === 'assert-list') {
    const spec = parse(step.value);
    // Values clicked one by one (`each`): an engine before them asks for `items`.
    if (/does not say which items to look at/.test(m) && Array.isArray(spec.each) && spec.each.length > 0) return true;
    // A kind of rule the engine does not know.
    if (/has a rule this version cannot check/.test(m)) return true;
  }
  return false;
}

/** The sentence a person reads in place of the engine's own. */
export function outdatedEngineMessage(message, { computer = null } = {}) {
  const where = computer ? `on “${computer}”` : 'on that computer';
  const said = String(message || '').split('\n')[0].trim();
  return `The Replayable app ${where} is older than this step needs, so it could not do it. Update the app there (the Replayable icon, then “Restart to update”; or quit Replayable and open it again), then run the test again.${said ? ` (The app said: ${said})` : ''}`;
}
