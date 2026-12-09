# Replayable

Record a test by using your web app in Chrome, then replay it: on your own computer, on a
teammate's computer, on the server's own runners, or from CI. Replayable keeps the tests, the
runs, the screenshots and the network log of every run in one dashboard.

This repository holds the server, the dashboard, the test runner, the command-line runner
and the desktop app. The Chrome recorder lives in its own repository, `replayable-recorder`.

## What it does

- **Record in the browser.** The recorder captures clicks, typing, navigation and the checks
  you point at ("this text is shown", "this request answered 200"), in plain words.
- **Replay anywhere.** The same test runs in Chromium, Firefox or WebKit: on the desktop app,
  on a runner process next to the server, or with `qa-runner` in CI (JUnit output).
- **See what happened.** Each run keeps step-by-step screenshots, the network log and the
  console, and says in plain words which step failed and why.
- **Work as a team.** Workspaces, roles (owner, admin, member, viewer), invitations, single
  sign-on (OpenID Connect), an audit log and API keys with scopes.
- **Connect your tools.** Jira (bugs from failed runs, links on issues), Zephyr, Slack and
  webhook notifications, BrowserStack (with your own account), Figma checks, an HTTP API and
  an MCP server for AI assistants.
- **Write tests with AI** (optional). Describe a test and an agent records it, using the AI
  key you configure.
- **Bring tests from code.** A migration kit converts Playwright, Cypress, Selenium and other
  suites into recorded tests.

Every feature is on for every workspace. There are no plans, no payments and no usage
limits other than the ones you set (see Configuration).

## Getting started

### 1. What you need

- Docker Desktop (or Docker Engine with Compose v2)
- Git and `openssl` (both already on macOS and most Linux systems)
- About 5 GB of free disk space: the runner image carries the browsers

### 2. Get the code and create `.env`

```bash
git clone <this repository> replayable
cd replayable
cp .env.example .env
```

### 3. Fill in the required keys

Three keys must be set before the server starts. Each is a random 64-character value:

| Key | What it is for |
| --- | --- |
| `SECRET_ENCRYPTION_KEY` | Encrypts stored secrets (test passwords, integration keys). Never change it once used: what it encrypted can no longer be read. |
| `AUTH_JWT_SECRET` | Signs sign-in sessions. Must differ from `SECRET_ENCRYPTION_KEY`. |
| `RUNNER_KEY` | Shared between the server and its runners. |

Generate all three into `.env` in one go (macOS and Linux):

```bash
for k in SECRET_ENCRYPTION_KEY AUTH_JWT_SECRET RUNNER_KEY; do
  sed -i.bak "s/^$k=.*/$k=$(openssl rand -hex 32)/" .env
done && rm .env.bak
```

Or run `openssl rand -hex 32` three times and paste each value after its `=`.
Do not start a value with `qa_`: that prefix is read as an API key. `.env` is ignored by git;
never commit it.

Optional but useful now:

- `STAFF_EMAILS=you@example.com`: the email you will sign up with, to open the admin page (`/admin`).
- `ACCESS_MODE=invite`: new accounts wait for your approval. The default (`open`) lets anybody sign up.

### 4. Start it

```bash
docker compose up -d --build
```

The first build takes several minutes. When it is done:

| Address | What is there |
| --- | --- |
| http://localhost:3000 | The dashboard |
| http://localhost:3000/demo | A practice shop to record your first tests against |
| http://localhost:3000/docs | The API, the MCP server, how to install the recorder and the desktop app |
| http://localhost:5001/health | The server's health check |

### 5. Create your account

Open http://localhost:3000, choose **Create account** and enter an email and a password. The first
account makes its own workspace. Without an email service set up (see Configuration),
confirmation, invitation and password-reset messages are not sent: their links are written to
the server's log:

```bash
docker compose logs backend | grep "\[email:log\]"
```

### 6. Record and run a first test

1. Build and load the recorder (see "The recorder" below) and sign it in to http://localhost:3000.
2. Open http://localhost:3000/demo, record a few steps and save the test.
3. On the test's page in the dashboard, choose **Run test**. The runner container replays it.

### Stopping and resetting

```bash
docker compose down          # stop; data is kept
docker compose down -v       # stop and delete the database and stored results
```

### If something goes wrong

- `required variable ... is missing a value`: one of the three keys in step 3 is empty.
- A port is taken: something else uses 3000, 5001 or 5433. Stop it, or change the port on the left
  of the `ports:` lines in `docker-compose.yml`.
- `docker compose logs backend` and `docker compose logs runner` show what the server and the runner did.

## Development

Requirements: Node.js 20 or later, Docker (for Postgres).

```bash
npm run setup              # installs packages and the runner's browsers
cp .env.example .env       # fill in the three keys, as in Getting started
npm run db:up              # Postgres on localhost:5433
npm run migrate -w @replayable/backend
npm run dev                # server :5001, runner :4000, dashboard :3000
```

Tests:

```bash
npm test -w @replayable/backend       # unit tests
npm run test:e2e -w @replayable/backend   # integration tests; need the database
npm test -w @replayable/runner
npm test -w @replayable/frontend
npm test -w @replayable/cli
npm test -w @replayable/desktop
```

### The recorder

```bash
cd ../replayable-recorder
npm install
npm run build              # REPLAY_API_URL / REPLAY_DASHBOARD_URL default to localhost
```

Then in Chrome: `chrome://extensions` → Developer mode → Load unpacked → the `dist` folder.

### The desktop app

See `desktop/README.md`. Installers are built locally and are **not signed**; the app does
not update itself.

### The command-line runner

See `cli/README.md`. `qa-runner run <test id> --api-url http://localhost:5001` runs one test
and exits non-zero when it fails.

## Configuration

All settings are in `.env.example`, each with a comment. The ones you are most likely to
change:

| Setting | What it does |
| --- | --- |
| `ACCESS_MODE` | `open`: anybody may sign up. `invite`: new accounts wait for approval on the admin page. |
| `STAFF_EMAILS` | Who may open the admin page (`/admin`). |
| `CLOUD_RUNS_AT_ONCE` | Runs the server's own runners take at once per workspace. Empty: no limit. |
| `KEEP_RESULTS_DAYS`, `KEEP_NETWORK_LOGS_DAYS`, `KEEP_SCREENSHOTS_DAYS` | How long run results are kept. |
| `RESEND_API_KEY` or `POSTMARK_SERVER_TOKEN` | Sends invitation and password-reset email. Without one, messages are only logged. |
| `OPENAI_API_KEY` | Default AI key for "Create a test with AI". Each workspace may set its own in Settings. |
| `JIRA_CLIENT_ID`, `JIRA_CLIENT_SECRET` | Your own Atlassian OAuth app, to connect Jira. |

## Licence

GNU Affero General Public License v3.0 only (`AGPL-3.0-only`); see `LICENSE`. If you run a
modified version for others over a network, you must offer them its source.
