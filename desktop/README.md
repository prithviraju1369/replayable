# Replayable desktop app

Electron app that runs the platform's own runner engine on the user's machine
in the background and shows the web dashboard as its only UI. The window
loads the dashboard origin signed in as the same user; the pages learn they are inside the
app through `window.qaDesktop` (`src/dashboardPreload.cjs`) and show the machine's state
where it belongs: the "Where tests run" page (route `/workers`) gets a "This computer" card (ready / running a test / paused,
schedules, start at sign-in, show the browser, advanced: screenshots, proxy, log) and the sign-in page's single sign-on button hands off
to the system browser. There is no native sidebar; the one native page is
`renderer/offline.html`, shown when the dashboard cannot be loaded (retry; the
server's address is `QA_API_URL`, see below). The worker is the CLI worker from `cli/` run as a child process.

## Opening pages from the Chrome extension

While the app runs it listens on `http://127.0.0.1:4712` (`openPort` in settings.json;
`src/openServer.js`): `GET /health` says it is running, `POST /open?path=/sessions/<id>`
shows the window and navigates it (POST because Chrome attaches the extension's Origin
header to POST only). The extension's service worker probes `/health` before
opening any dashboard page ("View steps", the automatic open after Stop, "Open in
dashboard", run results) and uses the app when it answers, a browser tab otherwise.
`/open` accepts dashboard paths only and only from a `chrome-extension://` origin; a web
page's request carries its own origin and is refused.

## Develop

```bash
npm install                       # from the repo root (workspaces)
npm run start -w @replayable/desktop
```

First start downloads Chromium into the app's data directory (`userData/browsers`)
so the installer stays small and the browser always matches the bundled Playwright.
Every worker start checks that directory for the revision the engine's playwright-core
expects (`src/browserInstall.js`) and downloads again when it is missing, for example
after an update that bumps Playwright.

Firefox and WebKit (since 1.1.7) are never downloaded at start. They arrive in the same
folder when the person presses Install under "Browsers on this computer" (Where tests
run page; progress and Cancel there), or when a run sent to this computer needs one: the
worker is started with `--install-browsers`, downloads it while it holds the run, and the
page shows "Downloading for a test run". `src/engineInstalls.js` holds the rules; what is
installed is asked of the bundled runner (`replayable-runner browsers --json`, the same Playwright
that launches), and the download is `replayable-runner browsers install <engine>` (`runCli` in
`src/browsers.js`). Bridge: `status().browsers`, `installBrowser(engine)`,
`cancelBrowserInstall(engine)`. An app update that bumps Playwright makes them "Not
installed" again; nothing removes the old folders.

## Build installers (unsigned, local)

The app talks to `http://localhost:5001` (API, requests go to `/api/...`) and shows the
dashboard from `http://localhost:3000`, the defaults of a local install. To use another
server set `QA_API_URL` (for example `QA_API_URL=http://myhost:5001 npm start`); the
dashboard address is derived from it (`serverFor` and `deriveDashboardUrl` in `src/account.js`).

```bash
npm run dist:mac -w @replayable/desktop     # .dmg + .zip in desktop/release (build on a Mac)
desktop/scripts/build-standalone.sh --mac --arm64 --x64   # both Mac architectures
npm run dist:win -w @replayable/desktop     # NSIS installer (run on Windows, or on a Mac/Linux with wine)
npm run dist:linux -w @replayable/desktop   # AppImage (run on Linux)
```

These call `scripts/build-standalone.sh`: electron-builder cannot package npm-workspace
symlinks, so the script packs `cli/` and `runner/` into tarballs, installs them as real
dependencies in a temporary copy, builds there and copies the installers back to
`desktop/release`. Set `NPM_CACHE_DIR` if your default npm cache has permission problems.

The builds are **not signed or notarized** (`mac.identity` is `null`) and nothing is
uploaded anywhere. The app does not update itself: to upgrade, build or download the new
version and install it over the old one (settings are kept).

App icon: `build/icon.png` (1024 px); electron-builder derives the `.icns` and `.ico` from
it. The tray and window icons the app loads at runtime live in `src/assets` so they are
inside the packaged `src/**`.

### Opening an unsigned app

- **Mac:** right-click (or Control-click) the app, choose **Open**, then **Open** again in
  the dialog. Or try to open it once, then go to **System Settings, Privacy & Security**,
  scroll to the message about the app and choose **Open Anyway**. If macOS says the app is
  damaged (a downloaded, unsigned app), run `xattr -dr com.apple.quarantine /Applications/Replayable.app`.
- **Windows:** when SmartScreen shows "Windows protected your PC", choose **More info**,
  then **Run anyway**.
- **Linux:** `chmod +x Replayable-*.AppImage`, then run it.

`scripts/smoke-windows.mjs` checks a built app on a Windows machine. No Windows machine at hand:
the workflow **Desktop app for Windows** (`.github/workflows/desktop-windows.yml`, started by hand
in the Actions tab) builds the installer, starts it once and keeps it as a download of its run.

## How it talks to the platform

- Sign-in: the dashboard's own sign-in page inside the window (email + password, API key),
  or the browser hand-off: `POST /api/auth/handoff/start` → the system browser
  opens the dashboard's `/connect` page → the app polls `POST /api/auth/handoff/:code/claim`
  and pushes the session into the page (`desktop:session`). Whatever the page does to its
  `qa_auth_token` slot (sign-in, org switch, sign-out) the preload reports back
  (`desktop:tokenChanged`) so the worker follows the same identity.
- Worker key (never called that in the UI: "this computer is allowed to run tests"): minted automatically on first sign-in by an owner/admin
  (`POST /api/orgs/current/api-keys`, kind `worker`); members see why there is none.
  Keys are stored per organization (`settings.workerKeys`).
- Worker loop: the CLI's `replayable-runner worker` — registers as kind `desktop`, leases jobs,
  reports results. With evidence `device` (the default),
  screenshots stay under `~/.replayable/screenshots` and are served to the dashboard over
  `http://localhost:4711`.
- Schedules: kept in `settings.schedules`, edited from the Where tests run page: every N minutes
  (`everyMinutes`) or every day at a time on this computer's clock (`atTime: "09:30"`,
  `src/nextRun.js`; a daily run missed while the app was closed runs once when it is next
  open), each firing `POST /api/sessions/:id/run { execution: 'local' }`. `status().schedules`
  carry a computed `nextRunAt`. Schedules only fire while the app runs, so: the app can start
  at sign-in (`src/loginItem.js`, `app.setLoginItemSettings`; installed app on Mac and Windows
  only; such a start opens no window), and quitting with schedules defined asks first
  (`quitWarning` in `src/scheduleGuard.js`; not on an update install or a system shutdown). A firing is skipped (and recorded
  on the schedule as `lastOutcome: { state: queued|skipped|failed, reason, message, runId,
  at }`, with `lastRunId`) while the worker is paused, while the schedule's previous run is
  still queued or running, or when the sign-in has expired (`src/scheduleGuard.js`).
- Session lifetime: user tokens last 7 days and the backend has no refresh endpoint, so
  inside the last 2 days the app trades the token for a fresh one through
  `POST /api/auth/switch-org` with the organization already active and hands it to the
  page (`desktop:tokenRenewed`, no reload). `status().session` is `{ state:
  none|ok|expiring|expired, expiresAt, needsSignIn, message }`; an expired session is
  notified once and stops schedules until the user signs in again.
- AI agent: `window.qaDesktop.agent` (`start`, `command`, `state`, `shot`, `clear`, `onEvent`)
  runs `replayable-runner agent` as a child (`src/agentProcess.js`), a visible browser on this machine;
  the dashboard's "Create with AI" page drives it. The agent's own code is in `runner/src/agent`.
- Showing the browser: `settings.showBrowser` (off by default) starts the worker with
  `--headed`; changing it restarts the worker. `status().worker.job` is `{ runId, title }`
  while a test runs (read from the worker's log lines, `jobFromLog`; the title is known only
  for runs this app started), and the tray says "Running …".
- Notices: the first time the window is closed, one notification says the app keeps running
  in the tray / menu bar (`settings.closeNoticeShown`); an AI agent run that pauses or
  reaches review sends a notification and brings the window forward (`attentionFor` in
  `src/agentProcess.js`).
- Bridge (`window.qaDesktop`): `status()/onStatus`, `signInWithBrowser/cancelSignIn`,
  `startWorker/stopWorker`, `updateSettings({ evidence, proxyUrl, autoStartWorker, showBrowser })`,
  `setSchedules`, `runNow`, `getStartAtLogin/setStartAtLogin`, `openExternal`, `retry`. IPC is accepted only from
  the window's own webContents. Links that open new windows go to the system browser.

Settings (token, worker keys, schedules) live in `userData/settings.json` with mode 0600.
An installed app and a development run never share that folder (`src/profile.js`): the
installed app uses `Replayable`, `npm start` uses `@replayable/desktop` when it exists
(profiles from before the rename) and `Replayable Dev` otherwise.
Set `QA_DESKTOP_USER_DATA=/some/dir` to run with a separate profile.
