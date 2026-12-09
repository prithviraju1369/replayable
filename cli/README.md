# Replayable command-line runner

`qa-runner` runs your recorded Replayable tests on a computer of yours: a server, a build
pipeline, or any machine without the desktop app. It is the same engine the desktop app and
Replayable's own cloud use, so a test behaves the same wherever it runs.

Three things it does:

| Command | What it is for |
| --- | --- |
| `qa-runner worker` | Stay connected and run the tests your organization sends to this computer |
| `qa-runner run <test id>` | Run one test here and exit with its verdict (build pipelines) |
| `qa-runner run-batch` | Start a batch by tag or story, wait for it, exit with its verdict |

It talks to `http://localhost:5001/api` (your own server) unless you say otherwise: pass `--api-url http://localhost:5001` or set `QA_API_URL`. The runner adds `/api` itself.

## Install

The command-line runner is part of this repository (`cli/`). Install the repository once with
`npm install` at its root, then run `npx qa-runner …` from there.

It needs Node.js 20 or later.

```bash
npx playwright install chromium         # the browser tests run in (once per machine)
npx qa-runner --help
```

On a fresh Linux machine use `npx playwright install --with-deps chromium`, which also
installs the system libraries the browser needs.

## Keys

Create keys in the dashboard under **Settings → API keys**. A key is shown once.

| Kind | Use it for | Notes |
| --- | --- | --- |
| `worker` | `worker`, `run` | May only register a runner, run tests and report results |
| `ci` | `run`, `run-batch` | For pipelines; needs a plan that includes CI |

Pass a key with the option shown below or, better in a pipeline, through an environment
variable so it never appears in a command line or a log.

## `worker`: run what your organization sends here

```bash
qa-runner worker --worker-key qa_worker_…
```

The computer appears under **Where tests run** in the dashboard and takes your
organization's test runs until you stop it (Ctrl+C). Nobody picks it by hand: Replayable
sends a run to a computer that is online and free before it uses the cloud. One test
runs at a time.

| Option | Meaning |
| --- | --- |
| `--worker-key <key>` | Required (or `QA_WORKER_KEY`) |
| `--name <name>` | The name shown in the dashboard. Default: the computer's name |
| `--evidence device\|cloud` | Where screenshots are kept. Default `device`. See below |
| `--serve-port <port>` | Local port for device screenshots. Default `4711` |
| `--headed` | Show the browser window while tests run |
| `--install-browsers` | Download Firefox or WebKit the first time a test needs one (or `QA_INSTALL_BROWSERS=1`). See "Firefox and WebKit" |
| `--proxy <url>` | Send the browser's traffic through a proxy |
| `--kind local\|ci` | How the runner is labelled in the dashboard. Default `local` |
| `--api-url <url>` | Another Replayable server |

## `browsers`: Firefox and WebKit

Tests run in Chromium unless a run asks for Firefox or WebKit. Those two are not
installed until you ask:

```bash
qa-runner browsers                           # what is installed on this computer
qa-runner browsers install firefox webkit    # download one or both (chromium works too)
```

Each is about 100 MB to download and about 300 MB on disk. They are Playwright's own
builds, the same ones Replayable's cloud runs, on Mac, Windows and Linux. WebKit is the
engine Safari is built on; it is not Safari itself. On a fresh Linux machine WebKit and
Firefox also need system libraries: `npx playwright install-deps firefox webkit` (asks
for administrator rights).

A running `worker` notices a newly installed browser within a few seconds and tells
Replayable, which then sends runs in that browser to this computer. A test sent to a
runner that does not have the browser ends at once with, for example, `Firefox is not
installed on this computer. Install it with "qa-runner browsers install firefox", or run
it in the cloud.` Start the worker with `--install-browsers` to have it download a
missing browser when a test needs it instead: that test waits for the download, then runs.

Network checks are made in Chromium only (in Firefox and WebKit they are reported as not
checked), and phone and tablet sizes need Chromium.

## `run`: one test, one verdict

```bash
qa-runner run 3f1c2a9e-… --worker-key qa_worker_… --env Staging
```

The test id is in the address of the test's page in the dashboard
(`/sessions/<test id>`). The command starts a run of that test, runs it on this computer,
prints one line per step and a summary, and prints the link to the report.

| Option | Meaning |
| --- | --- |
| `--worker-key <key>` | Required: a `worker` or `ci` key (or `QA_WORKER_KEY`, `QA_CI_KEY`) |
| `--env <name>` | Use the variables of this environment |
| `--evidence cloud\|device` | Where screenshots are kept. Default `cloud`. See below |
| `--headed` | Show the browser window |
| `--api-url <url>` | Another Replayable server |

The tests of an exported file run without the server at all, which is useful for trying one
out. The file is the one **Export** writes, or one test's steps downloaded as JSON:

```bash
qa-runner run --file export.json                             # every test of the file
qa-runner run --file export.json --test "Checkout" --headed --output ./out   # one of them; writes out/results.json and screenshots
qa-runner run --file export.json --set PASSWORD=…            # the value of {{PASSWORD}}; secrets are never in the file
```

A run of a file is judged as the same run is on the platform. A step with a **known fault**
lets the run pass while it fails, and fails the run on the day it passes. The test's
**Fail a step when the page…** boxes (More settings on its page) are in the file Export
writes, and are watched here too. One test's steps downloaded as JSON hold the steps only,
so those boxes are not in it. A failed run is not tried again here, whatever the test says.

## `run-batch`: many tests at once

```bash
qa-runner run-batch --tag smoke --env Staging --api-key qa_ci_…
```

Starts a batch of every finished test with the tag (or `--story <story>`), waits, and
prints each run's result. The tests run where your organization's runs normally go: a
connected computer, or Replayable's cloud on plans that include it. This command does
not run them itself, so the machine it runs on needs no browser.

| Option | Meaning |
| --- | --- |
| `--api-key <key>` | Required: a `ci` key (or `QA_CI_KEY`) |
| `--tag <tag>` / `--story <story>` | Which tests. One of the two is required, not both |
| `--env <name>` | Required: the environment whose variables the tests use |
| `--project-ids <a,b>` | Only tests of these projects |
| `--junit <file>` | Write the results there as JUnit XML, which Zephyr, Xray, TestRail and most CI servers read. If that cannot be done the command fails |
| `--timeout <minutes>` | Give up after this long. Default 60 (or `QA_BATCH_TIMEOUT_MINUTES`) |
| `--api-url <url>` | Another Replayable server |

## Screenshots: `--evidence`

- `device`: screenshots stay on the computer that ran the test, in
  `~/.replayable/screenshots`. A `worker` serves them to the dashboard from
  `http://localhost:4711`, so reports show them in a browser on that same computer while
  the runner is on. Nothing is uploaded. This is the only choice on the Free plan.
- `cloud`: each screenshot is uploaded and stays with the report for everyone. Part of Pro.
  If an upload is refused, the run carries on and that screenshot stays on the computer.

`run` defaults to `cloud` because a pipeline's computer is usually gone by the time
someone opens the report. On the Free plan pass `--evidence device`: the steps, errors
and network log are still in the report, the screenshots are not.

Step results and the run's network log always go to the server, whatever the choice.

## Watching and routing the browser

- `--headed` opens a real browser window so you can watch. Without it the browser runs
  out of sight. A pipeline has no screen: leave it off there.
- `--proxy http://user:password@host:8080` (an option of `worker`) sends the browser's
  traffic through a proxy, for example to reach a site from another country. For `run`,
  set `QA_PROXY_URL` instead. Only the tested site's traffic uses it; the runner's own
  calls to Replayable do not. A `PROXY_URL` variable on the test's environment wins over both.

## Environment variables

| Variable | Same as | Used by |
| --- | --- | --- |
| `QA_API_URL` | `--api-url` | all commands |
| `QA_WORKER_KEY` | `--worker-key` | `worker`, `run` |
| `QA_CI_KEY` | `--api-key`; also accepted by `worker` and `run` | all commands |
| `QA_EVIDENCE` | `--evidence` | `worker`, `run` |
| `QA_EVIDENCE_PORT` | `--serve-port` | `worker` |
| `QA_PROXY_URL` | `--proxy` | `worker`, `run` |
| `QA_BATCH_TIMEOUT_MINUTES` | `--timeout` | `run-batch` |
| `QA_SCREENSHOTS_DIR` | where device screenshots are written | `worker`, `run` |
| `PLAYWRIGHT_BROWSERS_PATH` | where Playwright keeps its browsers | `worker`, `run` |

An option on the command line wins over its variable.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Done. `run`: every step passed, or the only steps that failed have a known fault. `run-batch`: the batch finished and no run failed. Also `--help` and `--version` |
| `1` | The tests or the platform said no (details below) |
| `2` | The command line was wrong: unknown command, a required option or key missing, `--tag` together with `--story`. Nothing was run |

What exits with `1`:

- `run`: a step failed; every step with a known fault passed (the fault looks fixed:
  remove the known fault on the test's page); no step reported a result; fewer steps
  reported than the test has; the named environment does not exist; the run was not picked up within a minute;
  the runner lost its hold on the run (the computer slept or went offline); the server
  refused the key or could not be reached.
- `run-batch`: a run failed; no test matched, or every matching test was skipped, so
  nothing ran; the batch did not finish within `--timeout`; the batch could not be started.
- `worker`: it could not start (for example the screenshot port is taken).

A step that only **warned** (a check marked "warn only", a file upload replayed with a
placeholder file) does not fail the build: it is listed in the summary and the exit code
stays `0`. A green build therefore means every step ran and none failed, apart from steps
with a known fault, which the summary names.

`worker` does not exit by itself. While the server is unreachable it keeps retrying.

## GitHub Actions

Run one test on every push, on GitHub's own machine:

```yaml
name: Replayable
on: [push]

jobs:
  checkout-test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      # Check out the Replayable repository and run `npm install` at its root (see "Install").
      - run: npx playwright install --with-deps chromium
      - run: npx qa-runner run "$TEST_ID" --env Staging
        env:
          TEST_ID: ${{ vars.REPLAYABLE_TEST_ID }}
          QA_WORKER_KEY: ${{ secrets.REPLAYABLE_KEY }}
```

Store the key as a repository secret (`REPLAYABLE_KEY`) and the test id as a variable.
The step fails the job when the test fails; the log ends with the link to the report.
A fuller workflow, run by hand with a choice of test, tag or story, is in `examples/github-actions.yml`.

Run everything tagged `smoke` instead, where your organization's runs normally go:

```yaml
      # (the runner package installed as above)
      - run: npx qa-runner run-batch --tag smoke --env Staging --timeout 30
        env:
          QA_CI_KEY: ${{ secrets.REPLAYABLE_CI_KEY }}
```

GitHub's machines cannot reach a site on your private network. For such a site, keep a
`worker` running on a computer inside that network and use `run-batch` from the pipeline.

## Good to know

- A site behind bot protection (Akamai, Cloudflare and the like) may refuse an automated
  browser. The run says so plainly. The supported way through is a bypass header from the
  site's own team, set on the environment in the dashboard.
- A test that uses `{{NAME}}` values needs them defined: on the environment you pass
  with `--env`, or recorded with the test.
- `qa-runner <command> --help` prints the options of one command.
