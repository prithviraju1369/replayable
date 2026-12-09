# Tests that call an API

- A test that only sends requests is converted: each request is a `call` with a whole address
  (`{{BASE_URL}}/api/users`); no page has to be open. List what cannot be said, not the whole test.
- Beside `call`, not in it: `"status"` (a number, or a list: `[400, 401]`), `"tookLessThan"`
  (milliseconds), `"answer"` (rules: `[{ "at": "$.id", "present": true }]`) and `"remember"` (`[{ "name": "ID", "at": "$.id" }]`,
  or `"header": "location"`) for later steps. `cy.request` fails on 400 and above unless it names a `status`
  (`failOnStatusCode: false`: `"status": "any"`); other code's call with no rule warns.
- Requests of one session have `"signedIn": true` in each `call`: they use and keep the browser's cookies (a check
  `cookie` sees them).
- `"body": { … }` is sent as JSON (Playwright's `data`, in Python too), a text as it stands, with the `headers` given.
  Form fields (Cypress `form: true`, Playwright `form`, `FormUrlEncodedContent`, `formParam`, `requests`' `data=`) are
  the object `body` under `"Content-Type": "application/x-www-form-urlencoded"`; a form with a file is listed. Python's
  `requests` sends `True`, `False` and `1.0` as those words and leaves a `None` out: write the texts `"True"`, `"1.0"`.
- A rule is about the body with `at`, read as JSON: `$.user.email`, `$.items[0].id`, `$.items.length` (how many),
  `$.items[*].name` (only `contains`: one of them is; `count`: how many have one; `"present": false`: none; list
  what the code asks of each); or a header (`"header"`); or with neither the whole answer as text (of a `call`
  the first 1 MB), an HTML page too: `{ "contains": "Your cart is empty" }`, in a `call` also `notContains`.
- A rule says `is`, `isNot`, `contains`, `matches`, `oneOf` (`"500, 501"`), `moreThan`, `lessThan`, `atLeast`, `atMost`
  (with `at`), `present` (there and not null; `false`: missing or null), `has` (`{ "at": "$.profile", "has": "bio" }`:
  there, null too), `type` (string, number, boolean, object, array, null) or `count` (how many items; of a text:
  characters). `is` compares the value as written ("1" passes for 1): add a `type` rule where the code compares strictly.
- A token or key that is wrong on purpose is one the run makes up, with a `note`:
  `"headers": { "Authorization": "Bearer {{UNIQUE_TEXT}}" }`, `"status": 401`. The right token under a wrong scheme is
  `"Token {{API_TOKEN}}"`, the token a secret setting.
