# Replayable command-line runner

`replayable-runner` runs your recorded Replayable tests on a computer of yours: a server, a build
pipeline, or any machine without the desktop app. It is the same engine the desktop app and
the server's own runner use, so a test behaves the same wherever it runs.

Three things it does:

| Command | What it is for |
| --- | --- |
| `replayable-runner worker` | Stay connected and run the tests your organization sends to this computer |
| `replayable-runner run <test id>` | Run one test here and exit with its verdict (build pipelines) |
| `replayable-runner run-batch` | Start a batch by tag or story, wait for it, exit with its verdict |

It talks to the Replayable server on the same computer (`http://localhost:5001`) unless you say
otherwise. On any other machine name the server with `--api-url https://replayable.your-company.example`,
or set `QA_API_URL` once: the address people open the dashboard at works, and the runner adds `/api`
itself. The commands below leave it out where `QA_API_URL` is set.

## Install

It is not on npm. Build it once from this repository, into one file:

```bash
npm install                # at the root of the repository
npm run build:runner       # writes dist/npm/replayable-runner-1.0.0.tgz
```

Copy that file to the computer that will run the tests (or keep it in the repository of your
pipeline) and install it there, from the file:

```bash
npm install -g ./replayable-runner-1.0.0.tgz
npx playwright@1.62.1 install chromium         # the browser tests run in (once per machine)
replayable-runner --help
```

Never install it by its name alone: npm would look for a package somebody else may have put there.
It needs Node.js 20 or later. On a fresh Linux machine (most build machines) use
`npx playwright@1.62.1 install --with-deps chromium`, which also installs the system libraries the
browser needs.

To try it without installing anything, from a checkout: `node cli/src/index.js --help`.

## Keys

Create keys in the dashboard under **Settings → API keys**. A key is shown once.

| Kind | Use it for | Notes |
| --- | --- | --- |
| `worker` | `worker`, `run` | May only register a runner, run tests and report results |
| `ci` | `run`, `run-batch` | For pipelines |

Pass a key with the option shown below or, better in a pipeline, through an environment
variable so it never appears in a command line or a log.

## `worker`: run what your organization sends here

```bash
replayable-runner worker --worker-key qa_worker_…
```

The computer appears under **Where tests run** in the dashboard and takes your
organization's test runs until you stop it (Ctrl+C). Nobody picks it by hand: Replayable
sends a run to a computer that is online and free before it uses the server's own runner. One test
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
replayable-runner browsers                           # what is installed on this computer
replayable-runner browsers install firefox webkit    # download one or both (chromium works too)
```

Each is about 100 MB to download and about 300 MB on disk. They are Playwright's own
builds, the same ones the server's own runner has, on Mac, Windows and Linux. WebKit is the
engine Safari is built on; it is not Safari itself. On a fresh Linux machine WebKit and
Firefox also need system libraries: `npx playwright install-deps firefox webkit` (asks
for administrator rights).

A running `worker` notices a newly installed browser within a few seconds and tells
Replayable, which then sends runs in that browser to this computer. A test sent to a
runner that does not have the browser ends at once with, for example, `Firefox is not
installed on this computer. Install it with "replayable-runner browsers install firefox", or run
it in the cloud.` Start the worker with `--install-browsers` to have it download a
missing browser when a test needs it instead: that test waits for the download, then runs.

Network checks are made in Chromium only (in Firefox and WebKit they are reported as not
checked), and phone and tablet sizes need Chromium.

## `run`: one test, one verdict

```bash
replayable-runner run 3f1c2a9e-… --worker-key qa_worker_… --env Staging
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
replayable-runner run --file export.json                             # every test of the file
replayable-runner run --file export.json --test "Checkout" --headed --output ./out   # one of them; writes out/results.json and screenshots
replayable-runner run --file export.json --set PASSWORD=…            # the value of {{PASSWORD}}; secrets are never in the file
```

A run of a file is judged as the same run is on the platform. A step with a **known fault**
lets the run pass while it fails, and fails the run on the day it passes. The test's
**Fail a step when the page…** boxes (More settings on its page) are in the file Export
writes, and are watched here too. One test's steps downloaded as JSON hold the steps only,
so those boxes are not in it. A failed run is not tried again here, whatever the test says.

## `run-batch`: many tests at once

```bash
replayable-runner run-batch --tag smoke --env Staging --api-key qa_ci_…
```

Starts a batch of every finished test with the tag (or `--story <story>`), waits, and
prints each run's result. Without `--here` the tests run where your organization's runs
normally go: a connected computer, or the server's own runner, and the
machine it runs on needs no browser. With `--here` they run on this machine only (see
"Build pipelines" below).

| Option | Meaning |
| --- | --- |
| `--api-key <key>` | Required: a `ci` key (or `QA_CI_KEY`) |
| `--tag <tag>` / `--story <story>` | Which tests. One of the two is required, not both |
| `--env <name>` | Required: the environment whose variables the tests use |
| `--project-ids <a,b>` | Only tests of these projects |
| `--here` | Run the tests on this machine only: never another computer or the cloud. `--parallel` says how many at once |
| `--parallel <n>` | With `--here`: tests at once on this machine, 1 to 8 (default 2, or `QA_PARALLEL`), like Playwright's `--workers`. A batch plan's group takes one and runs its tests in order in one browser |
| `--evidence cloud\|device` | With `--here`: screenshots online (default) or on this machine |
| `--junit <file>` | Write the results there as JUnit XML, which Zephyr, Xray, TestRail and most CI servers read. If that cannot be done the command fails |
| `--timeout <minutes>` | Give up after this long. Default 60 (or `QA_BATCH_TIMEOUT_MINUTES`) |
| `--api-url <url>` | Another Replayable server |

## Screenshots: `--evidence`

- `device`: screenshots stay on the computer that ran the test, in
  `~/.replayable/screenshots`. A `worker` serves them to the dashboard from
  `http://localhost:4711`, so reports show them in a browser on that same computer while
  the runner is on. Nothing is uploaded.
- `cloud`: each screenshot is uploaded and stays with the report for everyone.
  If an upload is refused, the run carries on and that screenshot stays on the computer.

`run` defaults to `cloud` because a pipeline's computer is usually gone by the time
someone opens the report. With `--evidence device` the steps, errors and network log are
still in the report, the screenshots are not.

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
| `2` | The command line was wrong: an unknown command or option, a required option or key missing, an option without its value (for example `--env "$ENV"` with `ENV` not set), `--tag` together with `--story`. Nothing was run |
| `130` | `run` was stopped (Ctrl+C, or the pipeline was cancelled). Its run ends as failed, with that as the reason |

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

## Build pipelines: run the tests on the pipeline's own machine

`run-batch --here` runs every test of a tag (or story, or batch plan) on the machine the pipeline
step runs on, two at a time (`--parallel <n>`, like Playwright's `--workers`), and on no other
computer and never on the server's own runner. A batch plan's group takes one of those places and runs
its tests there in order, in one browser; groups and the tests outside groups run side by side. It
waits, writes the JUnit file and exits with the verdict, so the step fails when a test fails.
It needs a `ci` key (Settings → API keys), kept in the pipeline's secrets as `QA_CI_KEY`.

```bash
export QA_API_URL=https://replayable.your-company.example
npm install -g ./replayable-runner-1.0.0.tgz       # the file, kept in your repository
npx playwright@1.62.1 install --with-deps chromium
replayable-runner run-batch --here --tag smoke --env Staging --junit results.xml
```

While it runs, the machine is listed under **Where tests run** as "<machine> pipeline …", and it
leaves that list when the batch has ended. If the pipeline is stopped half way, the test in
progress is handed back and the tests that did not run are skipped with that reason. The runs'
screenshots are kept online (`--evidence device` keeps them on the machine, which usually
disappears with the pipeline). Without `--here`, the same command starts the batch and waits
while the tests run where your workspace's runs normally go.

A machine in a data centre may be refused by a site's bot protection (see "Good to know");
a site on your private network is reached when the pipeline's machine is inside it.

### GitHub Actions

```yaml
name: Replayable
on: [push]
jobs:
  e2e:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4            # your repository, with the runner's file in it
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm install -g ./replayable-runner-1.0.0.tgz
      - run: npx playwright@1.62.1 install --with-deps chromium
      - run: replayable-runner run-batch --here --tag smoke --env Staging --junit results.xml
        env:
          QA_API_URL: https://replayable.your-company.example
          QA_CI_KEY: ${{ secrets.REPLAYABLE_CI_KEY }}
```

### Jenkins (declarative pipeline)

```groovy
pipeline {
  agent { docker { image 'mcr.microsoft.com/playwright:v1.62.1-noble' } }
  environment {
    QA_API_URL = 'https://replayable.your-company.example'
    QA_CI_KEY = credentials('replayable-ci-key')
  }
  stages {
    stage('E2E') {
      steps {
        sh 'npm install -g ./replayable-runner-1.0.0.tgz'
        sh 'replayable-runner run-batch --here --tag smoke --env Staging --junit results.xml'
      }
    }
  }
  post { always { junit 'results.xml' } }
}
```

The Playwright image already has the browser and its libraries; on an agent without it, add
`npx playwright@1.62.1 install --with-deps chromium` first.
A fuller workflow, run by hand with a choice of test, tag or story, is in `examples/github-actions.yml`.

### Harness

```yaml
- step:
    type: Run
    name: e2e
    identifier: e2e
    spec:
      shell: Bash
      image: mcr.microsoft.com/playwright:v1.62.1-noble
      envVariables:
        QA_API_URL: https://replayable.your-company.example
        QA_CI_KEY: <+secrets.getValue("replayable")>
      command: |-
        npm install -g ./replayable-runner-1.0.0.tgz
        replayable-runner run-batch --here --tag smoke --env Staging --junit results.xml
      reports:
        type: JUnit
        spec:
          paths:
            - results.xml
```

A batch plan's page has a whole pipeline to paste instead: **Copy pipeline for Harness**.

### GitLab CI

```yaml
e2e:
  image: mcr.microsoft.com/playwright:v1.62.1-noble
  variables:
    QA_API_URL: https://replayable.your-company.example
  script:
    - npm install -g ./replayable-runner-1.0.0.tgz
    - replayable-runner run-batch --here --tag smoke --env Staging --junit results.xml
  artifacts:
    when: always
    reports:
      junit: results.xml
```

`QA_CI_KEY` is a masked CI/CD variable of the project.

### A batch plan, its data and its environments

A batch plan (dashboard, **Batches**) holds which tests run, in which groups, and with which data.
Start it by its name; it runs in its own environment, or in the one you give:

```bash
replayable-runner run-batch --here --plan "Hotel search" --junit results.xml
replayable-runner run-batch --here --plan "Hotel search" --env UAT03 --junit results.xml
```

When the plan has a tab for that environment, the tab's tests, order and data run. An environment
without a tab uses the first tab's, on its own website address.

The data is chosen in the dashboard, not on the command line. A group or test with a dataset runs
once for each of its rows, and every result names its row, here and in the JUnit file:

```
  Search a city [Cities · London] (Hotel site): completed
  Search a city [Cities · Paris] (Hotel site): failed — …
```

A test of a group can also have a row of its own, and can stand in the group twice with different rows.
Its results then read `Search a city [Cities: London]` and `Search a city [Cities: Paris]`.

More than 200 rows for one test or group are refused before anything starts.
A chosen row that was deleted since stops the plan before it starts, with the name of the test.

### One test

`replayable-runner run <test id> --env Staging` runs one test on the machine (the test id is in the
address of its page, `/sessions/<test id>`), with `QA_CI_KEY` or a `worker` key. A test with a
dataset runs once for each row, one after another; the command fails when any of them fails.

## Good to know

- A site behind bot protection (Akamai, Cloudflare and the like) may refuse an automated
  browser. The run says so plainly. The supported way through is a bypass header from the
  site's own team, set on the environment in the dashboard.
- A test that uses `{{NAME}}` values needs them defined: on the environment you pass
  with `--env`, in the dataset the test runs with, or recorded with the test.
- `replayable-runner <command> --help` prints the options of one command.
