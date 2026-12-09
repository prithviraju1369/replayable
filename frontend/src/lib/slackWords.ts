// What the server's short answers about Slack mean, as a person can act on them (Settings → Notifications).
// The server says "Slack returned 404"; a number is not something to act on, so the page says what Slack
// said in words (the second review of 2026-12-06, N10). Pure; imports nothing.

export const SLACK_PREFIX = 'https://hooks.slack.com/';

const PASTE_AGAIN = 'Check that the saved address is the whole one Slack gave you and that it still exists in Slack, then paste it again.';

/** What Slack's refusal means, by the number it answered with. Never the number itself. */
export function slackRefusal(code: number): string {
  if (code === 404) return `Slack says this address does not exist. ${PASTE_AGAIN}`;
  if (code === 403) return `Slack says this address may no longer be used. Make a new address in Slack for the channel and paste it here.`;
  if (code === 410) return 'Slack says the channel of this address is archived. Choose another channel in Slack and paste its address here.';
  if (code === 429) return 'Slack says too many messages were sent just now. Wait a minute, then send the test message again.';
  if (code >= 500) return 'Slack is not answering right now. The address may be fine: send the test message again in a few minutes.';
  return `Slack did not accept the message. ${PASTE_AGAIN}`;
}

/** The server's answer to saving an address or sending a test message, in plain words. */
export function slackAnswer(message: string | undefined): string {
  const m = message || '';
  const refused = /^Slack returned (\d+)/.exec(m);
  if (refused) return slackRefusal(Number(refused[1]));
  if (/No Slack webhook is saved/.test(m)) return 'No Slack address is saved yet. Paste one and press Save first.';
  if (/starts with https:\/\/hooks\.slack\.com/.test(m)) return `This does not look like a Slack address. It starts with ${SLACK_PREFIX}`;
  return m || 'That did not work';
}
