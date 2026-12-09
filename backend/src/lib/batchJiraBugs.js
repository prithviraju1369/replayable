// Why no more Jira bugs are made for a batch whose starter asked for them, or for a scheduled test
// (services/jiraAutoBugService.js), in words the batch page and the schedule show.
export const STOPPED = {
  JIRA_ENDED: 'The Jira connection of the person who asked for them has ended. They connect again in Settings; the rest can be made from each run with Report a bug.',
  JIRA_NOT_CONNECTED: 'The person who asked for them is not connected to Jira any more.',
  NOT_A_MEMBER: 'The person who asked for them can no longer make changes in this workspace.',
  JIRA_NO_SITE: 'Jira is no longer connected to this workspace.',
  JIRA_OTHER_SITE: 'The Jira account of the person who asked for them is on another Jira site than this workspace.',
  JIRA_DENIED: 'Jira did not let the person who asked for them do this.',
  JIRA_ASK_ADMIN: 'Jira did not let the person who asked for them do this.',
  NO_ACCESS: 'The person who asked for them no longer has access to Replayable.',
  SIGNED_OUT: 'The person who asked for them signed out everywhere since.',
  SSO: 'This workspace requires single sign-on, which the person who asked for them does not use.',
  JIRA_FIELDS: 'Jira needs fields for this kind of issue that Replayable cannot fill. Choose another kind next time.',
  JIRA_TYPE: 'Jira does not let them create this kind of issue in that space any more.',
  JIRA_FORBIDDEN: 'Jira does not let them create issues in that space.',
};
export const stoppedWords = (code) => (code ? { code, words: STOPPED[code] || 'No more bugs are made here.' } : null);
