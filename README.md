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
  on a runner process next to the server, or with the command-line runner in CI (JUnit output).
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
- Chrome, Edge or Brave, and Node.js 22 to build the recorder
- About 5 GB of free disk space: the runner image carries the browsers

### 2. Get the code and create `.env`

```bash
git clone https://github.com/prithviraju1369/replayable.git
git clone https://github.com/prithviraju1369/replayable-recorder.git   # the recorder, beside it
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
| http://localhost:4400/demo | A practice shop to record your first tests against |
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

To open the admin page (`/admin`), the address named in `STAFF_EMAILS` has to be confirmed: open
its confirmation link from that log once.

### 6. Record and run a first test

1. Build and load the recorder (see "The recorder" below), click its icon and sign in: a page of
   http://localhost:3000 opens, where you confirm.
2. Open http://localhost:4400/demo, click the recorder's icon, press **Record this site**, use the
   shop, add a check or two and press **Stop**.
3. On the test's page in the dashboard, choose **Run test**.

The shop is on your own computer (`localhost`), so your own computer runs this test: in a tab of
this browser through the recorder, or in the background once the desktop app is open. A test of a
site the server can reach by its address is taken by the server's own runner (the `runner`
container) when no desktop app is online.

### Stopping and resetting

```bash
docker compose down          # stop; data is kept
docker compose down -v       # stop and delete the database and stored results
```

### Saving your data (backup)

Three things make up your installation: the database, the pictures of the runs, and `.env`. Without
the `SECRET_ENCRYPTION_KEY` in that `.env`, saved passwords and keys cannot be read again. In the
`replayable` folder, while it is running:

```bash
mkdir -p backup
docker compose exec -T postgres pg_dump -U qa -Fc replayable > backup/database.dump
docker compose cp backend:/app/screenshots backup/
cp .env backup/env
```

Keep the `backup` folder somewhere else, and private: it holds your keys. To put it back, on this
computer or a new one (this replaces what is in the database there):

```bash
cp backup/env .env
docker compose up -d postgres && sleep 10
docker compose stop backend runner
docker compose exec -T postgres dropdb -U qa --if-exists replayable
docker compose exec -T postgres createdb -U qa replayable
docker compose exec -T postgres pg_restore -U qa -d replayable < backup/database.dump
docker compose up -d --build
docker compose cp backup/screenshots/. backend:/app/screenshots
```

### Moving to a newer version

Make a backup first. Then, in the `replayable` folder:

```bash
git pull
docker compose up -d --build
```

The server brings the database up to date by itself when it starts; your tests and results stay.
Compare `.env.example` with your `.env` for new settings: all but the three keys may stay unset. An
older version does not read a newer database, so the way back is the backup.

The other parts are updated by hand: in `replayable-recorder` run `git pull`, `npm install` and
`npm run build`, then press Reload on its card in `chrome://extensions`; build the desktop app again
(`desktop/README.md`) and install it over the one you have, which keeps its sign-in and schedules;
build the command-line runner again (see below).

### For other people than yourself

On a server others reach by a name, set in `.env`: `DASHBOARD_URL` and `ALLOWED_ORIGINS` (the
address people open), `ACCESS_MODE`, `TRUST_PROXY=1` (the dashboard's own web server stands in
front of the API) and `NODE_ENV=production`, which refuses to start on an unsafe configuration and
says what is missing. Put HTTPS in front of port 3000 and keep 5001, 4400 and 5433 closed to the
outside. Build the recorder for that address (`REPLAY_API_URL=https://…`, see its README).

### If something goes wrong

- `required variable ... is missing a value`: one of the three keys in step 3 is empty.
- A port is taken: something else uses 3000, 4400, 5001 or 5433. Stop it, or change the port on the left
  of the `ports:` lines in `docker-compose.yml`.
- “The server's own runner is not running”: start it with `docker compose up -d runner`, and look at
  `docker compose logs runner` if it stops again.
- `docker compose logs backend` and `docker compose logs runner` show what the server and the runner did.

## Development

Requirements: Node.js 22 (the tests use features of its test runner), Docker (for Postgres).

```bash
npm run setup              # installs packages and the runner's browsers
cp .env.example .env       # fill in the three keys, as in Getting started
npm run db:up              # Postgres on localhost:5433
npm run migrate -w @replayable/backend
npm run dev                # server :5001, runner :4000, dashboard :3000, practice shop :4400
```

Tests:

```bash
npm test -w @replayable/backend           # unit tests, as the four below
npm test -w @replayable/runner
npm test -w @replayable/frontend
npm test -w @replayable/cli
npm test -w @replayable/desktop
npm run test:e2e -w @replayable/backend   # against the real database, see below
npm run design:check                      # colours come from the design tokens
```

The `test:e2e` tests need the database and a server that is running (`npm run dev -w
@replayable/backend`), started with `QA_DASHBOARD_KEY` and `QA_CI_KEY` set in `.env` and
`AUTH_RATE_LIMIT=5000` (the tests sign up many accounts) and `RUNNERS_ON_DEMAND=true` (they start runs
without a runner). `.github/workflows/ci.yml` shows the whole set-up.

After a change to the API's description run `npm run docs:build`: `/docs` is made from it, and a
test fails when the two differ.

### The recorder

```bash
cd ../replayable-recorder
npm install
npm run build              # for a server on this computer; another one: REPLAY_API_URL=https://… npm run build
```

Then in Chrome: `chrome://extensions` → Developer mode → Load unpacked → the `dist` folder.

### The desktop app

See `desktop/README.md`. Installers are built locally and are **not signed**; the app does
not update itself.

### The command-line runner

It runs tests in a build pipeline or on a computer without the desktop app. It is not on npm: build
it once into one file, and install it from that file where you need it.

```bash
npm run build:runner       # writes dist/npm/replayable-runner-1.0.0.tgz
npm install -g ./dist/npm/replayable-runner-1.0.0.tgz
replayable-runner run <test id> --api-url http://localhost:5001 --worker-key qa_worker_…
```

The command exits non-zero when the test fails. `cli/README.md` has the keys, the options and
examples for GitHub Actions, Jenkins, GitLab and Harness.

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
| `SUPPORT_EMAIL` | Where requests to you are emailed, such as an account to be deleted. They are listed on the admin page either way. |
| `JIRA_CLIENT_ID`, `JIRA_CLIENT_SECRET` | Your own Atlassian OAuth app, to connect Jira: the steps are in [docs/integrations.md](docs/integrations.md). |

## Licence

GNU Affero General Public License v3.0 only (`AGPL-3.0-only`); see `LICENSE`. If you run a
modified version for others over a network, you must offer them its source.
