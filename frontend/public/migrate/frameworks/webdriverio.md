# WebdriverIO

- `$("=Cart")` is `{ "xpath": "//a[normalize-space(.)='Cart']" }`, `$("button*=Save")` `{ "css": "button", "hasText": "Save" }`,
  `$$("li")[2]` `nth` 2, `$("~menu")` `{ "css": "[aria-label='menu']" }`.
- `toHaveText` is `text is`, `toHaveTextContaining` `contains`, `toBeDisplayed` `shown`, `toExist` `count` with `atLeast` 1,
  `toHaveUrl` `address is`, `waitForDisplayed({ reverse: true })` `notShown`, `browser.mock` with a response `answer`.
