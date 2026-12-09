# The words of the file

L stands for a locator. Every step may have `src`, `note` and `within` (milliseconds, 1000 to 120000, for a step
slower than usual; on a check below 10000 leave it out and say in the `note` how long the code gives).

## Locators (always an object)

Exactly one of `css`, `xpath`, `testId`, `role`, `label`, `placeholder`, `text`, `alt`, `title`. Then, when the code
has them:

- `"attr"`: a `testId`'s attribute when not `data-testid`: `{ "testId": "save", "attr": "data-test" }`
- `"name"`: the name that goes with a `role`. `"exact": true`: the whole name or text, capitals included.
- `"hasText"`: only those that contain this text. `"has"`: a locator of something it must hold.
- `"in"`: another locator this one is looked for inside. `"frame"`: a locator of the iframe it is in.
- `"hasNot"`, `"hasNotText"`: without it. `"or"`: another locator, either of the two. With `role`: `"checked"`, `"pressed"`,
  `"expanded"`, `"selected"`, `"disabled"` (true, false) and `"level"` of a heading. CSS looks into open shadow roots.
- `"visible": true`: only those on the screen. `"nth"`: 0 is the first of those that are left, -1 the last, or
  `"${index}"`. One by its place and then a text in it is `{ "text": "x", "in": { "css": "li", "nth": 2 } }`.
- A text may be a pattern: `{ "role": "link", "name": { "pattern": "^Order \\d+", "ignoreCase": true } }`

`css` is plain CSS (no `:has-text`, `:visible`, `>>`, `:contains`, `:eq`). A parent, a
sibling or the next one is an `xpath` of `..` or `./following-sibling::*[1]` with `in`. Never drop a part of a locator.

## Steps

| step | |
|---|---|
| `{ "open": "{{BASE_URL}}/cart" }` `{ "reload": true }` `{ "back": true }` `{ "forward": true }` | a whole address, also when it is open already |
| `{ "click": L }` `{ "doubleClick": L }` `{ "rightClick": L }` `{ "hover": L }` | `"force": true`, `"at"`: `topLeft`, `top` … `bottomRight` or `{ "x": 80, "y": 75 }`, `"holding": ["Control"]` (`ControlOrMeta`: Command on a Mac), `"all": true` (a `click` only) for each it finds. `force` is a real click at its place: a layer over it gets it. A script's `click()`: `"script": true`, on `click` only |
| `{ "type": "text", "into": L }` | the field holds this text afterwards; `""` empties it. A box around one field is fine. `"keys"`: true when the code presses key by key, false when it sets the value; left out: as the framework does. `"force": true`. `"existing": "typedOver"`: typed over what it holds, never empty. Keys of a date (`05-06-2026`) or time (`9:30 PM`) follow the computer's region: add a `note` |
| `{ "setValue": "25", "on": L }` | what a script sets, with input and change: a slider, a date, a hidden field |
| `{ "choose": "Medium", "from": L }` `{ "tick": L }` `{ "untick": L }` | an option, by its words or its value (a list: `["a", "b"]`); a checkbox or radio as it should be afterwards (`"force"`, `"all"`) |
| `{ "press": "Enter", "on": L }` `{ "focus": L }` `{ "blur": L }` `{ "submit": L }` `{ "scrollTo": L }` | one key, or `Control+a` (`on` is optional); `submit`: the form, or the form it is in; `scrollTo`: until it is in view |
| `{ "upload": ["a.pdf"], "into": L }` | a stand-in file of that name, or the real one: `{ "name": "a.csv", "text": "id;name" }` (`"base64"`). `into`: the file field, its label or a box around the one file field, also when the code answers a file dialog (the button that opens it is refused). `"dropped": true`: dropped onto `into` |
| `{ "drag": L, "to": L }` `{ "drag": L, "by": { "x": 30, "y": 0 } }` `{ "scroll": "bottom" }` | with `to`: `"at"` (where it lets go), `"moves"` (2 to 100). `"top"`, or a place: `{ "x": 0, "y": 400 }`; `"in": L` scrolls an element. A distance: `{ "scroll": { "by": 400 } }`, the page that far down (negative: up) |
| `{ "waitForAddress": "/orders/*" }` | the path the page arrives on; `*` is one part of it |
| `{ "dialog": "accept" }` | an alert, confirm or prompt, or `"dismiss"`: right AFTER the step that opens it. It fails when none opens (the code waits longer than 3 seconds: `within`). A second one answers the dialog the first answer opens. `"says"` (what it must contain), `"saysExactly"`, `"enter"` (what is typed), `"kind"` (`alert`, `confirm`, `prompt`: a check, another kind fails) |
| `{ "switchTab": 1 }` `{ "closeTab": 1 }` | tabs in the order they opened; the test starts in 0. `{ "newTab": "{{BASE_URL}}/x" }` (or `true`) opens one and goes there |
| `{ "setCookie": { "name": "theme", "value": "dark" } }` `{ "deleteCookies": true }` | `setCookie`: for the site that is open (`domain`, `path`, `secure`, `httpOnly`, `sameSite`, `expires`). `deleteCookies`: every cookie of the browser, whatever its site; or those of one name |
| `{ "setStorage": { "key": "k", "value": "v" } }` `{ "clearStorage": true }` | the local storage of the site that is open, with `"session": true` the session's; or the key of one. Before the first `open` (Cypress, Playwright): of the site it opens (check it after the `open`) |
| `{ "windowSize": { "width": 375, "height": 667 } }` `{ "location": { "latitude": 48.8, "longitude": 2.3 } }` `{ "clock": "2026-12-24T18:00:00Z" }` `{ "clockForward": 5000 }` `{ "goOffline": true }` `{ "goOnline": true }` | from here on; the page's clock stands still, and goes on by so many milliseconds. With `"dateOnly": true` beside `clock`, only its date stands still and its timers run (no `clockForward` then; one kind of clock in a test) |
| `{ "pause": 500, "note": "why" }` | only when the test cannot work without it |
| `{ "remember": "ORDER", "on": L }` | keeps what it shows, as `{{ORDER}}` (no `${index}` in the name: write such a loop out). `"read"`: `shown`, `held`, `value`, `attribute:href`, `style:color`, `property:naturalWidth`; a number: `{ "remember": "N", "count": L }`; `"part"`: a pattern whose first group is kept |
| `{ "call": { "method": "POST", "url": "{{BASE_URL}}/api/x" } }` | an API call, its body and rules: `frameworks/api.md` |
| `{ "answer": { "address": "**/api/orders", "status": 500, "body": "{}" } }` | from here on the page gets this answer (`method`, `contentType`, `headers`, `times`, `delayMs`). `{ "failRequests": { "address": … } }` makes them fail, `{ "stopAnswering": { "address": … } }` ends it |
| `{ "database": { "connection": "{{DATABASE_URL}}", "query": "select …" } }` | Postgres or MySQL, reading (`"write": true` otherwise). `"rows": { "is": 1 }`, `"cells": [{ "column": "status", "is": "paid" }]`, `"remember": [{ "name": "ID", "column": "id" }]` |

`"optional": true`: a step on an element is skipped when it is not there. `"retries"` (in `source`, or a test's
own): more tries of a failed test, 0 to 3, as the code or its build server says; keep `"all": "settings"` too.
A point of the window (`mouse.move(5, 5)`) is a `hover` on `{ "css": "html" }` with `"at"`, while the page is not scrolled.

## Checks

| check | |
|---|---|
| `{ "check": "shown", "on": L }` | also `notShown`, `enabled`, `disabled`, `ticked`, `notTicked`, `focused`, `notFocused`, `inView`, `notInView` (without scrolling). `"each": true` with `shown`: every element it finds is shown |
| `{ "check": "text", "on": L, "is": "Paid" }` | or `isNot`, `contains`, `notContains`, `matches` (a pattern, `"/saved/i"` for capitals aside; `^…$` for the whole text), `empty` (true, false), `equalsNumber` (`"{{COUNT}} + 1"`), `moreThan`, `atLeast`, `lessThan`, `atMost`. Spaces and line breaks count as one space and none at the ends, in `value` and a dialog's `saysExactly` too (a `note` where the code's text has them doubled or at an end); on `text` with `is`, `isNot`, `contains`, `notContains`, `"exactSpaces": true` counts each as it is, where the code compares letter for letter (`have.text`, `textContent` with `toBe`), not where it trims. `"read"`: `shown` (as a person sees it) or `held` (`textContent`); left out: as the framework does |
| `{ "check": "value", "on": L, "is": "maya" }` | what a field holds (of a drop-down: the option's value), compared like `text`; a password field is never read (only `empty`) |
| `{ "check": "attribute", "on": L, "name": "href", "is": "/cart" }` | or `isNot`, `contains`, `notContains`, `matches`, `present` (true, false). `{ "check": "class", "on": L, "name": "open" }` too (`"present": false`: not it) |
| `{ "check": "style", "on": L, "name": "color", "is": "rgb(0, 0, 0)" }` | or `isNot`; any style, as the browser computes it |
| `{ "check": "property", "on": L, "name": "naturalWidth", "moreThan": 0 }` | what a script reads of it (`validationMessage`, `dataset.id`), compared like `text`, or `present` |
| `{ "check": "size", "on": L, "name": "width", "is": 200 }` | or height, x, y; `moreThan`, `lessThan` … |
| `{ "check": "count", "on": L, "is": 6 }` | or `isNot`, `atLeast`, `atMost`, `moreThan`, `lessThan`, also of `"{{N}}"`: how many it finds, shown or not |
| `{ "check": "address", "is": "{{BASE_URL}}/cart" }` | the whole address; or `isNot`, `contains`, `notContains`, `matches`, `notMatches`, `empty`. `"part"`: `path`, `host`, `hostname`, `port`, `protocol`, `origin`, `search`, `hash` alone. `{ "check": "title", "is": "Cart" }` the same |
| `{ "check": "cookie", "name": "theme", "is": "dark" }` | or `present`, `contains` …; `storage` is the same (`"session": true`) |
| `{ "check": "anyOf", "checks": [{ "check": "shown", "on": L }, { "check": "address", "contains": "/results" }] }` | either … or …: 2 to 8 checks, one is so (`a || b`, `Promise.race`, `be.oneOf`) |
| `{ "check": "textOnPage", "text": "Thank you" }` `{ "check": "tabs", "is": 2 }` `{ "check": "noErrors" }` | anywhere on the page (also `textNotOnPage`); how many tabs are open; the page's scripts logged no error |
| `{ "check": "list", "items": L, "sorted": "ascending", "by": "number" }` | all items it finds, hidden ones too. `sorted` (ascending, descending) `by` `characters` (as code that only says `sort()`: capitals first), `text` (as a person orders words), `number`, `date`; `same` (all alike), `unique`, `exactly` (the texts in order), `every` / `some` / `none` (`{ "contains": "shirt" }`, compared like `text`), `count` (`{ "is": 6 }`). `"of"`: a CSS selector inside each item; `"read"`: `shown`, `held`, `attribute:src` |
| `{ "check": "request", "method": "POST", "address": "/api/orders", "status": 201 }` | the steps before made this request (`status`: a number, or a list it may be; `"tookLessThan"` ms; `"same": true`: the one of the check before). `"answer"` and `"sent"` (rules: `frameworks/api.md`), `"times"`, `"remember"`. Also `noRequest` |
| `"check": "remembered"`, `"value": "{{TOTAL}}"`, `"equalsNumber": "{{BEFORE}} - 1"` | values the run remembered, as numbers ("$57.00" is 57): or `moreThan`, `atLeast`, `lessThan`, `atMost`; the other side adds and takes away |
| `{ "check": "download", "name": { "is": "orders.csv" } }` | the step before downloaded a file. `"notEmpty": true`, `"contains": "Total"` |
| `{ "check": "accessible" }` | an axe scan. `"on"` (axe's include), `"standard"` (wcag2a, wcag2aa, wcag21aa, wcag22aa), `"failOn"` (critical, serious, all), `"ignore"`: CSS selectors axe excludes. Left out: wcag21aa, serious. `"bestPractice": true` where the code runs axe's best-practice rules too. Frames are scanned too (not from Cypress): `"frames": false` where the code's axe stays in the top page |
| `{ "check": "looksSame", "on": L }` | a picture of it (without `on`: of the page in the window; `{ "check": "looksSame", "whole": true }`: from top to bottom), compared with the first run's. `"ignore"`: CSS selectors. `"mayDiffer": { "share": 0.02 }`: the part the code lets differ. How far off one point may be is not carried over (a point counts as changed sooner here): a `note` where the code sets it |

`"guard": true` on a check: when it fails, the steps after it are not run.

An `address` of requests is compared whole, its query too: `/api/orders` is not `/api/orders?page=1`, `/api/orders*` is both.
`*` is anything but a slash, `**` anything; what begins with neither `/`, `http` nor `**` is a part of it.

## Groups

`{ "use": "pieceId", "with": { … } }` the steps of a piece. `{ "forEach": [ … ], "as": "p", "steps": [ … ] }` for each item.
`{ "repeat": 3, "steps": [ … ] }`. `{ "ifShown": L, "steps": [ … ] }`, `ifNotShown`, `{ "ifText": "Cookies", "steps": [ … ] }`:
only when the page shows it. `{ "whileShown": L, "max": 10, "steps": [ … ] }`: at most `max` rounds, 1 to 20 (left out: 10).
It stops there with a warning: a loop of the code that may go further gets a `note`.
`{ "ifValue": "{{MADE_STATUS}}", "is": 201, "steps": [ … ] }`: only when a value a step before remembered is so (or `isNot`,
`empty`, `equalsNumber`, `moreThan`, `atLeast`, `lessThan`, `atMost`); never a setting or a secret. A call keeps its status with
`"remember": [{ "name": "MADE_STATUS", "status": true }]`: then no status fails it.

A condition waits 3 seconds, then decides (with a locator, `within` makes it longer); on a text: `hasText` in its
locator; from Cypress it finds one element (the code's `eq` or `first`, or `"nth": 0`). If and else:
two groups, first the one whose steps cannot make the other so; when each could, list the `if` and `else`. A step the
code tries again is the step. For each element of the page: a `click`, `tick` or `untick` with `"all": true`, a `check list`, or a `repeat` of
the number the code's data gives (a `note` on its `ifShown`), after counts citing the loop (from Cypress also `"atLeast": 1`:
`cy.get` fails on none): `{ "check": "count", "on": { "css": ".book" }, "atMost": 5 }`
`{ "repeat": 5, "steps": [{ "ifShown": { "css": ".book", "nth": "${index}" }, "steps": [ … ] }] }`. A round with no
element waits 3 seconds; a number nobody knows: list the loop.

## Values a run makes up

Once a run, the same in every step: `{{UNIQUE_TEXT}}` (eight small letters and digits, a letter first;
`{{UNIQUE_EMAIL}}` holds them), `{{RANDOM_NUMBER}}` (six digits), `{{RANDOM_NUMBER_1_TO_28}}` (both ends included, so
one less where the code leaves its top out: `random.Next(1, 100)` is `1_TO_99`; no 0 in front, no minus),
`{{RANDOM_LETTERS_5}}` (small, without i, l, o; capitals, or digits that may begin with 0: the nearest of these, with a
`note`), `{{TIMESTAMP}}` (ten), `{{TODAY}}` (2026-11-27), `{{TOMORROW}}`, `{{YESTERDAY}}`, `{{IN_A_WEEK}}`,
`{{IN_A_MONTH}}` (30 days), `{{TODAY_MINUS_18_YEARS_AND_1_DAY}}` (PLUS, DAYS, WEEKS, calendar MONTHS), with `_MDY`,
`_DMY`: 11/27/2026, 27/11/2026. Fixed characters beside one make others: `"Title {{UNIQUE_TEXT}}"`; in a check, words
of the code as it writes them. Made-up names need not look real.

## What cannot be said (list it)

How long something took; two people in two browsers; a script of the code's own in the page, spies and stubs; a file
on disk; what the browser pretends to be (another phone, a slow network); apps on a phone; a locator by its place
(above, near); an answer that decides by what was asked; something done the moment a loop of the code reads a
value. When one line of a test is such a thing, list that line and convert the rest; when what comes after depends
on it, list the whole test.
