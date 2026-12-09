# Cypress

- `cy.get(a).find(b)` is `{ "css": b, "in": { "css": a } }`, `.contains("x")` `{ "text": "x" }` inside it or
  `hasText`, `.eq(1)` `nth` 1, `.first()` 0, `.last()` -1, `.within()` `in`. `.eq(1).contains("x")`: first the place, then the text.
- Each `.should()` and `.and()` is a check: `be.visible` `shown`, `exist` `count` with `atLeast` 1,
  `not.exist` `count` 0 (of several, one that is visible, checked, disabled is enough for Cypress: `count` `atLeast` 1 with `visible`, `:checked`, `:disabled`), `have.length` `count`, `have.text` `text is`, `contain` and `include.text` `text contains`,
  `have.value` `value is`. In `.each()`, `be.visible` is `shown` with `"each": true`. `contain` on several
  elements is a `check list` with `some` (`not.contain`: `none`).
- What is only looked for (`cy.contains("x")`, `cy.get(a).contains("x")`, nothing after it) is `count` `atLeast` 1.
  `cy.location("pathname")` is `address` with `"part": "path"`.
- `cy.wait("@x")` is a check `request`: it sees all asked since the test began; with `cy.intercept` before the
  first `cy.visit`, `"nth": "next"` takes the next, as Cypress (one answer checked twice: `"same": true`). `cy.intercept` only to watch or
  name a request is nothing; with an answer, `answer`. The address stays as written (`**` and the host only where the code has them).
- `cy.request`, and a `cy.task` that calls an API, is a `call` (with `signedIn`); another `cy.task` is listed
  unless the application has an address for it. `cy.session` is the steps that sign in, citing its line (no `note`). `localStorage.setItem` before `cy.visit` is `setStorage`.
- `{enter}` inside a typed text is a `press` after it; `.type("{enter}")` alone is `press` with `on`. `.clear()` before typing is
  nothing, alone `type` `""`. `.check()` ticks each it finds. `.invoke("val", 25).trigger("change")` is `setValue`, `have.prop` `property`,
  `have.css` `style`, `cy.viewport` `windowSize`, `cy.tick` `clockForward`, `be.oneOf` `anyOf`. A custom command is a piece.
  `cy.clock(t, ["Date"])` is `clock` with `"dateOnly": true`.
- `attachFile` takes the first: `"nth": 0`. `selectFile(…, { action: "drag-drop" })` is `upload` into it with `"dropped": true`.
- Like Cypress, alerts and confirms get a yes. A `cy.visit` answered 400 or more fails
  (`failOnStatusCode: false`: `"status": "any"`), as does an uncaught page error (`uncaught:exception` answered `false`:
  `{ "pageErrors": "ignore" }` in each test it covers). What is transparent is hidden here too. What its scrolling box cuts off is
  hidden for Cypress but shown here: a `not.be.visible` that means it is listed. `retries` (its `runMode`) is `source.retries`.
