# TestCafe

`source.framework` is `testcafe`. A `fixture` is the file and each `test` a test; `fixture.page` or `test.page` is the
first `open`, `beforeEach` the first steps, `afterEach` the last.

- `Selector("button").withText("Save")` is `{ "css": "button", "hasText": "Save" }` (capitals count), `.nth(2)`
  `"nth": 2`, `.find("a")` `in`, `.parent()` an `xpath` of `..` with `in`. An action takes the first it finds: no `nth`.
- `t.expect(L.exists).ok()` is `count` `atLeast` 1, `.notOk()` `count` 0; `L.visible` is `shown`, `L.count` `count`,
  `L.innerText` with `eql` `text is` and with `contains` `text contains` (`L.textContent`: `"read": "held"`), `L.value`
  `value`, `L.checked` `ticked`, `L.getAttribute("x")` `attribute`.
- `t.typeText(L, "x")` is `type`, with `paste: true` `"keys": false`. Without `replace: true` it adds to what the field
  holds: the `type` text is all it holds afterwards; with it, `"existing": "typedOver"`. `t.pressKey("enter")` is `press`.
- `if (await L.exists)` is `ifShown`. TestCafe waits up to 3 seconds after an action for the calls it started. Before a
  condition, or a check that something is not there, right after such an action:
  `{ "pause": 3000, "note": "TestCafe waits for the calls the click started" }`.
- `t.setNativeDialogHandler(() => true)` is a `dialog` step `accept` after each step that opens one. `RequestMock` is
  `answer`; `RequestLogger` with a check of what it caught is a check `request`. A `ClientFunction` that reads the
  address is a check `address`; another is listed.
- `t.useRole(role)` is the steps the role signs in with (no `note`).
