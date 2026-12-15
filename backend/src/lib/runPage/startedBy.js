// COPY of frontend/src/lib/startedBy.js. Do not edit: change the original and run
// `node scripts/sync-run-page-words.mjs`.
// Who or what started a run, in words that answer "who / how" (the usability review of 2026-12-06,
// C9 and B20): the run's header and report say "Started by: Ana Rao, from the dashboard" or
// "Schedule" / "CI" / "Batch"; the filter of the runs list offers the same kinds. `runs.triggered_by`
// holds the kind; the person's name comes with the run when a person asked for it. Pure; imports nothing.

const person = (from) => ({ filter: `A person, from ${from}`, header: (name) => `${name || 'A person'}, from ${from}` });
const KINDS = {
  dashboard: person('the dashboard'),
  manual: person('the dashboard'),
  extension: person('the recorder'),
  desktop: person('the desktop app'),
  cli: person('the command line'),
  dataset: { filter: 'A person, once per data row', header: (name) => `${name || 'A person'}, once per data row` },
  schedule: { filter: 'A schedule', header: () => 'Schedule' },
  ci: { filter: 'CI (a pipeline)', header: () => 'CI' },
  batch: { filter: 'A batch', header: (name) => (name ? `Batch (started by ${name})` : 'Batch') },
  api: { filter: 'The API', header: () => 'API' },
  mcp: { filter: 'An AI assistant', header: (name) => (name ? `AI assistant (for ${name})` : 'AI assistant') },
  agent: { filter: 'Ask Replayable', header: (name) => (name ? `Ask Replayable (for ${name})` : 'Ask Replayable') },
};
const kindOf = (trigger) => KINDS[trigger] || (trigger.startsWith('claude') ? KINDS.mcp : { filter: trigger.charAt(0).toUpperCase() + trigger.slice(1).replace(/[_-]/g, ' '), header: () => trigger.charAt(0).toUpperCase() + trigger.slice(1).replace(/[_-]/g, ' ') });

/** The run's header and report: "Ana Rao, from the dashboard", "Schedule", "CI", "Batch"; null when the run does not say. */
export function startedByWords(trigger, name) {
  if (!trigger) return name ? String(name) : null;
  return kindOf(trigger).header(name ? String(name) : null);
}

/** An option of the "Started by" filter: "A person, from the dashboard", "A schedule", "CI (a pipeline)". */
export function startedByFilter(trigger) {
  return trigger ? kindOf(trigger).filter : 'Not known';
}
