// The sentence a run's page says when the run was handed to the cloud. It imports nothing,
// so it is tested as it is.
/** A run that a site's bot protection refused on a computer and the cloud then took
 *  (backend lib/blockedReroute.js): what happened, in one sentence, for the run's page. */
export interface Rerouted { from: string; reason: string; vendor: string; at: string }
export function reroutedSaying(r: Rerouted | null | undefined, { running = false, blockedAgain = false }: { running?: boolean; blockedAgain?: boolean } = {}): { title: string; detail: string } | null {
  if (!r || !r.from) return null;
  const by = r.vendor || 'the site\'s bot protection';
  const title = `Run again in the cloud: ${by} refused it on ${r.from}`;
  if (running) return { title, detail: 'A site can judge a visit by where it comes from, so Replayable is trying once more from its own computers. This uses cloud minutes.' };
  if (blockedAgain) return { title, detail: 'The cloud was refused too, so this is the answer for both places. What to do is on the step that was blocked.' };
  return { title, detail: 'A site can judge a visit by where it comes from, so Replayable tried once more from its own computers, and what you see here is that run. It used cloud minutes.' };
}
