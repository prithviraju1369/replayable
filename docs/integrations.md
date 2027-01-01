# Integrations

Everything here is set up inside your own server, with your own accounts. Nothing goes through a
service of ours, and no integration is needed to record and run tests.

| Tool | What it does | Where you set it up |
| --- | --- | --- |
| Jira | Pick stories and bugs by name, make a bug from a failed run, show on a story how its tests did | The server (below), then Settings → Jira |
| Zephyr | A finished batch becomes a test cycle with a result per test case | Settings → Zephyr: an access token |
| Xray, TestRail | Read the JUnit file of a run or batch; a test carries the key of its test case | No setting |
| Slack | A message when a run or batch finishes | Settings → Notifications: the webhook address Slack gives you |
| Figma | Compare a page with its design | The project's page: a Figma token |
| BrowserStack | Run on real devices and more browsers | Settings → BrowserStack: username and access key |
| Claude, ChatGPT, Cursor | Start tests and read results in a chat (MCP) | Settings → Connected apps |
| Claude, OpenAI or Gemini key | Create tests with AI, summaries of failed runs | Settings → Ask Replayable |
| Okta, Microsoft Entra ID, Google Workspace | Your company's sign-in (OpenID Connect) | Settings → Single sign-on |
| GitHub Actions, GitLab, Jenkins, Harness | A batch plan in your pipeline; the build fails when a test fails | Settings → API keys, then see "Pipelines" |

Claude on the web and ChatGPT call your server from the internet, so they need an https address that is
open to it. A pipeline's build machine has to reach the server too. Everything else works with a server
only you can open.

## Pipelines

1. Settings → API keys → **Pipeline key**. Keep it in the pipeline's secrets, as `QA_CI_KEY`.
2. Build the command-line runner once (`npm run build:runner`) and put its file,
   `dist/npm/replayable-runner-1.0.0.tgz`, in the repository your pipeline checks out. It is not on npm.
3. Say which server: `QA_API_URL`, an address your build machine can open.

Ready-made examples for GitHub Actions, Jenkins, Harness and GitLab are in
[cli/README.md](../cli/README.md). For Harness there is also a whole pipeline to paste: open a batch
plan and press **Copy pipeline for Harness**. It asks for the plan, the environment and the number of
browsers each time it is started.

## Jira

Jira signs people in through an app you register with Atlassian, once for the whole server. Until
that is done, Replayable shows nothing about Jira.

1. Open <https://developer.atlassian.com/console/myapps>, **Create**, **OAuth 2.0 integration**. Any name.
2. **Permissions** → Jira API → **Add**, **Configure**, the tab **Granular scopes**, **Edit scopes**: tick
   the 36 in the list below. None of them can delete or manage anything.
3. **Authorization** → OAuth 2.0 (3LO) → **Configure**. The callback URL is the address of your dashboard
   followed by `/jira/connected`, for example `http://localhost:3000/jira/connected`. It has to match
   `DASHBOARD_URL` exactly.
4. **Settings** shows a Client ID and a Secret. Put them in `.env` as `JIRA_CLIENT_ID` and
   `JIRA_CLIENT_SECRET`, and start the server again (`docker compose up -d`).
5. In the dashboard: Settings → Jira → **Connect Jira**. An owner or admin connects the workspace's site;
   then each person connects their own account, and Replayable reads and writes Jira as that person.

While the app's **Distribution** is "Not sharing", only the person who made it can connect. Switch
sharing on there for your teammates.

Permissions to read (30):

```
read:application-role:jira
read:attachment:jira
read:avatar:jira
read:comment.property:jira
read:comment:jira
read:field-configuration:jira
read:field.default-value:jira
read:field.option:jira
read:field:jira
read:group:jira
read:instance-configuration:jira
read:issue-details:jira
read:issue-link-type:jira
read:issue-meta:jira
read:issue-security-level:jira
read:issue-type-hierarchy:jira
read:issue-type:jira
read:issue.changelog:jira
read:issue.remote-link:jira
read:issue.vote:jira
read:issue:jira
read:permission:jira
read:project-category:jira
read:project-role:jira
read:project-version:jira
read:project.component:jira
read:project.property:jira
read:project:jira
read:status:jira
read:user:jira
```

Permissions to write (6):

```
write:attachment:jira
write:comment.property:jira
write:comment:jira
write:issue-link:jira
write:issue.remote-link:jira
write:issue:jira
```

## Zephyr

Settings → Zephyr: paste an access token of your Zephyr account, press **Connect Zephyr**, and choose
the Zephyr projects. Then give a test its key on its own page, under **Tags and links** → **Linked
test case**. Zephyr works without the Jira connection above.
