# Puppeteer

`source.framework` is `puppeteer`.

- `page.goto` is `open`. `page.$(a)` is the locator alone, `page.$$(a)[2]` has `"nth": 2`. `::-p-text(Save)` is
  `{ "text": "Save" }`, `::-p-xpath(//a)` and `$x` an `xpath`, `aria/Save[role="button"]`
  `{ "role": "button", "name": "Save", "exact": true }`.
- `page.type` presses keys and adds to what the field holds: the `type` text is all it holds afterwards. After
  `Control+a` (that `press`) it types over it: `"existing": "typedOver"`.
- `waitForSelector(a)` waits for the element to be in the page, shown or not: what such a wait says of the page is
  `{ "check": "count", "on": { "css": "a" }, "atLeast": 1 }`; with `visible: true` it is `shown`, with `hidden: true`
  `notShown`.
- A text read with `textContent` and compared is a check `text` with `"read": "held"`, with `innerText` `"read": "shown"`:
  `toBe` is `is`, `toContain` `contains`, `toMatch` `matches`.
- `page.waitForResponse` is a check `request`. `setRequestInterception` with `respond` is `answer`, with `abort`
  `failRequests`.
- `page.on("dialog")` is a `dialog` step after each step that opens one. `page.setViewport` is `windowSize`,
  `page.setCookie` `setCookie`, a `page.evaluate` that only puts a value in the storage `setStorage`; another script of
  the code's own is listed.
