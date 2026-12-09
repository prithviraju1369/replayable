# Agent benchmark

A small local site and six tasks that measure whether the "Create a test with AI" agent can
finish forms with counters, calendars, suggestion lists and panels that stay open. Nothing in
it imitates one real site, and nothing in the agent may be written for it: each difficulty
exists in several markups (`site.mjs` lists them) so a fix cannot fit one page only.

| Task | Page | What is hard |
|---|---|---|
| `hotel-a` | `/hotel-a` | suggestion list, two-month calendar needing a month change, a panel that stays open with counters whose buttons have hidden labels, age counters named after the current value ("Add 1"), a checkbox the panel covers until "Done" |
| `hotel-b` | `/hotel-b` | the same task: `role=group` steppers rebuilt on every press, a table calendar with bare day numbers, `role=listbox` suggestions, "Apply" / "Close" |
| `hotel-native` | `/hotel-native` | the same task with `<select>`, `<input type=date>`, `<input type=number>` |
| `hotel-aria` | `/hotel-aria` | `role=combobox`, a `role=grid` calendar, `role=spinbutton` (buttons, and arrow keys only), a modal dialog |
| `shop` | `/shop` | a price slider, a stepper in steps of ten, a custom dropdown, quantity, a coupon in a collapsed section |
| `settings` | `/settings` | switches, a time made of two steppers, `<input type=time>`, a multi-select with chips |

A task passes when its end page (`/results`, `/shop/done`, `/settings/saved`) was opened with
exactly the expected values (`tasks.mjs` `verdict`).

```bash
node scripts/validate/agent-bench/site.mjs                 # the site alone, on :4180 (PORT=…)
node scripts/validate/agent-bench/run.mjs                  # every task, scripted stand-in for the model
node scripts/validate/agent-bench/run.mjs --replay         # … and replay each run's recorded steps with the replay engine
OPENAI_API_KEY=… node scripts/validate/agent-bench/run.mjs --model real --runs 3 --json new.json
OPENAI_API_KEY=… node scripts/validate/agent-bench/run.mjs --model real --runs 3 --root /path/to/checkout-of-main --json old.json
```

`BENCH_CHROME=1` puts every page inside the chrome of a big commercial site (a header with menus,
promotions, a footer of about 150 links), so the page the agent reads is as long as a real one:
use it to measure what a turn costs. `BENCH_DEBUG=1` prints an answer the product refuses.

`--model real` asks the model through the checkout's own backend code, in the same process (no
server, no database), so `--root` compares two versions of the agent AND its prompts. A pause
counts as a failure there: nobody is at the keyboard. Run it under `caffeinate -i`.

The deterministic tests that use this site are in `runner/src/agent/observe.test.js` (each
widget in each markup, each skill) and `runner/src/agent/guide.test.js` (the loop).
