# Playwright

- `toHaveText("x")` is `text is`, `toContainText` `contains`, a regular expression `matches`, `toHaveText(["a", "b"])`
  `list exactly`, `toHaveCount` `count`, `toHaveURL` `address is`, `toBeVisible` `shown`, `toBeHidden` `notShown`,
  `toHaveScreenshot` `looksSame` (`fullPage` `whole`, `maxDiffPixelRatio` `share`; of the config: cite its line), `AxeBuilder`
  `accessible`. `expect.soft` is a check like any other.
- `page.route` with `fulfill` is `answer`, with `abort` `failRequests`. `waitForResponse` is a check `request`
  with the code's own address, `waitForURL` a check `address`.
- `toHaveCSS` `style`, `toHaveJSProperty` `property`, `toBeInViewport` `inView`, `setViewportSize` `windowSize`, `page.clock` `clock`
  (`clock.setFixedTime`: with `"dateOnly": true`), `context.addCookies` `setCookie`; `a.or(b)` is `"or"`,
  `filter({ hasNot })` `"hasNot"`. A click that opens a file dialog (`filechooser`) and its `setFiles` are one `upload`.
- `page.on("dialog")` is a `dialog` step after each step that opens one. `dispatchEvent("mouseenter")` is `hover`,
  `dispatchEvent("click")` a `click` with `"script": true`, each with a `note`;
  another event, or a hover sent to a covered or hidden element, is listed.
- A parent (`..`) is an `xpath` of `..` with `in`. `getByTestId` with another attribute: `"attr"`.
- A locator that finds several is refused by Playwright, and here too: keep `first()`, `nth`, `filter`.
- A fixture that signs in is a piece. `storageState` is the steps that sign in, citing its line: the same when the code signs in
  itself (a setup, a fixture: no `note`), with a `note` when the repository only holds a saved file.
- `addInitScript` that stores a token is `setStorage` before the first `open`, with a `note` when the test signs out
  and opens a page again (the code would be signed in again).
- `dragTo` with `targetPosition` is `"at"`, with `steps` `"moves"`. `pressSequentially` after `Control+a` is that `press`,
  then `type` with `"keys": true` and `"existing": "typedOver"`. `retries` of the config is `source.retries`;
  `describe.configure({ retries })` and a test's own `{ retries }` go on its tests. `test.fail('…')`, `test.fail()` in a test or
  its `describe`: `"expectedToFail"` with the reason; `test.fail(condition, …)`: list it.
- `request.get`, `request.post` are a `call` (`frameworks/api.md`).
- `grantPermissions` and `permissions` are listed once (`"all": "settings"`): say in `why` that an owner or admin
  allows it for the environment, under “The site may use”.
