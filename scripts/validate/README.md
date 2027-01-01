# End-to-end validation harness

Drives the real stack: the built extension in Chromium (record and "Run in this browser"),
the backend, the hosted runner, the CLI worker and the desktop app. Not part of `npm test`;
run it before a release or after touching the recorder, the replay engines or the queue.

Needs: `npm run db:up`, `npm run dev` (backend :5001, runner, dashboard :3000),
and `npm run build` in `../replayable-recorder`.

```bash
cd scripts/validate
node fixture.mjs &            # fixture shop on :8940 with switchable defects (/__bug?set=…)
node setup.mjs                # fresh org, project and keys → state.json (git-ignore it)
node record-shop.mjs          # record the full interaction flow with the extension
node replay.mjs shop cli,hosted,browser            # same verdict expected on all three
node replay.mjs shop cli,browser nolink            # defects: nolink disabled text nodialog slow
node record-checks.mjs        # network, spacing and URL checks added through the toolbar
node typed-fill.mjs           # typed text is recorded as typed and replayed key by key (own page on :8946); hosted,cli,browser
node record-values.mjs        # value checks: text, number, date, colour, a remembered value typed and added up, page title and address (own page on :8948); hosted,cli,browser
node record-lists.mjs         # list and table checks: a sorted column, one row, no duplicates, a filtered table, lists over pages drawn in place and loaded (own page on :8950); hosted,cli,browser
node record-health.mjs        # page health: script errors (one accepted as known), a missing image, a 404 link, load time (own page on :8952); hosted,cli,browser
node stop.mjs [hosted,cli]    # Stop: how long the page of a stopped test lives on, and that nothing of a stopped batch opens a page afterwards (own page on :8986)
node retry.mjs [hosted,cli]   # a failed test tried again when the test asks: a button missing on the first visit (own page on :8954)
node location.mjs [hosted,cli] # an environment's location and clipboard allowance reach the browser; offline for some steps (own page on :8956)
node record-downloads.mjs     # a downloaded file: a server's answer, a file the page builds, a download link; its name, size and text (own page on :8958); hosted,cli,browser
node api-steps.mjs            # API steps: make an order, remember its id, open its page, sign in through the API, remove it (own page on :8960); hosted,cli,browser
node shared-steps.mjs         # a test that runs another test's steps, with that test's recorded secret; the shared test changed and followed (own page on :8962); hosted,cli,browser
node forced.mjs [hosted,cli]  # forced server answers: an error, an empty list, a failed request, and off again (own page on :8964)
node database.mjs [hosted,cli] # database steps against the local Postgres: emptied, checked, written by the page, checked by a remembered id (own page on :8966)
node blocks.mjs               # loops and conditions: "only if" a banner is shown, "repeat while" Load more is there, "repeat" 3 times (own page on :8968); hosted,cli,browser
node looks.mjs [hosted,cli,browser,page] # "Looks the same as last time": recorded through the menu (a part with its clock left out, and the whole page), first run keeps the pictures, a missing badge fails, accepted in the dashboard (own page on :8953)
node mailbox.mjs [hosted,cli,browser,page] # "Wait for an email": a sign-up page that really sends mail, the code and the link read from the mailbox (own page on :8971; needs the greenmail container named at the top of the script)
node values.mjs [hosted,cli,browser] # "Values…": several clicks in the recorder (all like them, only these, compare with another value), validations added on the test page against the recorded values (own page on :8974)
node point-not-type.mjs        # the dashboard's "point instead of type" pieces clicked through: environment location, tick boxes and mailbox form, a block's condition from the test's elements, a forced answer from the last run's requests, the email's code by example (own page on :8975)
node marked-text.mjs [hosted,cli,browser] # "Text is on the page" with a marked changing part: recorded in the extension, replayed everywhere (own page on :8976)
node other-layout.mjs [hosted,browser] # class names made anew by a next build, and a page that answers with another layout: a check never takes a look-alike (own page on :8984)
node record-changes.mjs [hosted,browser] # recorded by clicks, then run after the page's next release (new made-up names, one box more, cards in another order, other prices): the same card and row are pressed; an Enter that presses a hidden button (own page on :8985)
node kinds.mjs # data or template: a step recorded on one answer, run on others; about half of the cases must fail (58 cases, needs nothing running, under a minute)
node record-chat.mjs [hosted,browser] [asks,checks] # a chat with other content for each question, two composers and cards: recorded once, run with other questions; the page says what was really pressed (own page on :8986; QA_CHAT_PORT to run both ways at once)
node recorder-extras.mjs [hosted] # the picture shown when "Looks the same" is added, and "Leave one out…" of a selection of values (own page on :8977)
node check-card.mjs [hosted,browser] # the recorder's one way to check: the two entries of "+ Add check", the card beside what was clicked, several values, Alt+click, the whole page (own page on :8979)
node keep-open.mjs both|key    # what is open on the page (a menu, a popover, a tooltip) stays open until the check on it is added, for eight ways a page closes things (own page on :8991)
node class-attribute.mjs      # a class name or an attribute checked on a test's step: from the step's menu, in Add step, in "Also check"; names that could never be found are refused; run where all holds and where nothing does (own page on :8983)
node element-name.mjs         # a step pointed at another thing: where to change it is asked, the changed step says the new name, Undo brings the old one back (own page on :8984)
node reopen-browser.mjs       # "Close the browser and open it again" added on the test's page: signed in still with Remember me, signed out without (own page on :8985)
node page-value.mjs           # "Check analytics data (dataLayer) or another JavaScript value" added on the test's page: digitalData, an entry that comes into dataLayer, a wrong value and a wrong name (own page on :8986)
node there.mjs                # a text or an element is on the page (shown or hidden), or not at all: a check changed on the test's page and Add step, then a page that only hides it (own page on :8992)
node browser-data.mjs         # a run in this browser with the environment and row of data chosen, in the run window and the recorder's popup; a step turned off asks for no data. Needs QA_EXTENSION_DIST: a build with QA_BACKEND_URL=http://localhost:5001 (own pages on :8994 and :8995)
node tags.mjs                # a tag in the page's code: scripts, meta, link, iframe, language, added and changed in the dashboard; true and false pages; hosted and in this browser. QA_EXTENSION_DIST as above (own page on :8973)
node record-echo.mjs         # a page and a chat frame that log an error for every message they hear, in a new tab: recording, going back and forth and a run in this browser stay quick, nothing is lost. QA_EXTENSION_DIST as above (own page on :8971)
node record-order.mjs        # a check of a request stands after the click or key that sent it, also when the page is quicker than the recorder. QA_EXTENSION_DIST as above (own page on :8974)
node record-late.mjs         # two messages to one address, the checked one 17 s after the click: the check waits long enough, and the other message is no warning; OLD_RECORDER=1 with a build before 1.0.48. QA_EXTENSION_DIST as above (own page on :8975)
node html-note.mjs           # "Something on the page" names the HTML element: beside the pointer, on the card, for each part; it is what the click takes. QA_EXTENSION_DIST as above (own page on :8977)
node stale-ended.mjs          # Record pressed while the page is still loading, right after a stop: the new recording goes on, one toolbar, nothing of the old recording is said (own page on :8981)
node stop-run-timing.mjs [steps] # "Run in this browser", Stop pressed early in a long test: how long the bar stays (own page on :8982)
node stop-timing.mjs <url>    # how long the recording toolbar stays after its Stop on any page
node figma-standin.mjs &      # :4410, in place of Figma; start the server and the engine with FIGMA_API_URL=http://127.0.0.1:4410
node design-checks.mjs [hosted,browser] # a design link pasted in the recorder, its designs compared, in both ways of running; needs the stand-in and the practice shop on :4400
node fixture-frames.mjs &     # :8942 + :8943: same-origin frame, cross-origin frame, a link opening a tab
node record-frames.mjs        # records through both frames and the new tab; QA_FIXTURE_URL=http://localhost:8942
node replay.mjs frames hosted,browser [noframe|nopopup]   # with QA_FIXTURE_URL as above
node real.mjs todomvc|saucedemo|internet|wikipedia # public sites, record + replay
node tenancy.mjs              # auth, org isolation, key scopes, hand-off, ingestion
node platform.mjs             # variables, secrets, history, datasets, batches, devices
node fencing.mjs              # a worker sleeps mid-run, another takes over
node desktop.mjs              # desktop app on an isolated profile (downloads Chromium)
node dashboard.mjs .          # sign in through the UI and visit every page
node botcheck.mjs bot-out     # one page load on bot-protected public sites: loaded, or block recognised?
node security.mjs              # the attacks from the security review; each must fail
# load.mjs needs a backend and database of its own (it writes thousands of rows and needs
# API_RATE_LIMIT raised): create database replayable_load, migrate, start the backend on
# :5092 with RUNNER_KEY set, then: RUNNER_KEY=… node load.mjs
```

Known and expected: in "Run in this browser" a menu opened only by CSS `:hover` does not
open (steps 19 of the shop flow, the hovers page of `internet`). A browser run shares the
profile it runs in, so replay in a fresh profile (the scripts do).

## Account email (confirmation, password reset, invitations)

```bash
# second backend that REQUIRES confirmation, and a dashboard in front of it
(cd backend && BACKEND_PORT=5093 EMAIL_VERIFICATION=required ALLOWED_ORIGINS=http://localhost:3093 \
  RETENTION_SWEEPER=off node --env-file=../.env src/index.js) &
(cd frontend && VITE_PROXY_TARGET=http://localhost:5093 npx vite --port 3093 --strictPort) &
node scripts/validate/email.mjs          # API: 5 cases / 43 checks
node scripts/validate/email-ui.mjs       # pages in a browser: 3 cases / 16 checks
```

Both read the messages from `email_outbox` (log transport, so no provider key may be set
in `.env` while they run) and delete their `mail+…@example.com` accounts afterwards. Stop
the two extra servers by port (`lsof -tiTCP:5093 | xargs kill`), never by pattern.

## Hosted runners on their own servers (`scale.mjs`, `scale-agent.mjs`)

Both need a backend and database of their own (they refuse the shared dev database):
create `qa_scale`, migrate, start the backend on :5106, a
high `API_RATE_LIMIT`, its own `SCREENSHOTS_DIR` and, for the agent script,
`AGENT_OPENAI_BASE_URL=http://localhost:8947/v1 OPENAI_API_KEY=stand-in`. With that env file:

```bash
caffeinate -i node --env-file=<env> scripts/validate/scale.mjs        # 36 checks
caffeinate -i node --env-file=<env> scripts/validate/scale-agent.mjs  # 10 checks, scripted stand-in model
```

`scale.mjs` starts the fixture shop on :8946 and three runner PROCESSES with
`RUNNER_EVIDENCE=upload`, a folder of their own and a clean environment, runs 18 recorded
tests in real browsers, stops one runner mid-run with no time to finish (its runs are
handed back and done again) and one with time (it finishes them), checks pictures through
the API, the limit per workspace, the scaling signal over time, then races 8 processes x 4 slots for
120 jobs (`scale-racer.mjs`). `fixture.mjs` takes `FIXTURE_PORT`.
