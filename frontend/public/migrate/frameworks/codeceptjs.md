# CodeceptJS

`source.framework` is `codeceptjs`, whatever helper drives the browser. `Scenario` is a test, `Feature` the file,
`Before` the first steps, `After` the last, `Data(…).Scenario` a test with `rows`.

- Plain words find what a person would: `I.click("Save")` is
  `{ "role": "button", "name": "Save", "or": { "role": "link", "name": "Save" } }`; `I.fillField("Email", "x")`,
  `I.selectOption` and `I.checkOption` with words find `{ "label": "Email", "or": { "css": "[name='Email']" } }`. CSS or
  XPath (`#a`, `.a`, `//a`, `{ css: "a" }`) stays as it is. `I.click("Save", ".form")` has `"in": { "css": ".form" }`,
  and so has each step inside `within(".form", …)`; `within({ frame: "#f" }, …)` is `"frame"`.
- `I.amOnPage("/x")` is `open` of `{{BASE_URL}}/x`. `I.fillField` is `type`; `I.appendField` adds: the `type` text is all
  the field holds afterwards. `I.pressKey` is `press`, `I.attachFile` `upload`, `I.moveCursorTo` `hover`,
  `I.dragAndDrop` `drag` `to`, `I.switchToNextTab()` `switchTab`, `I.acceptPopup()` `dialog` `accept`, `I.cancelPopup()`
  `dismiss`, `I.seeInPopup("x")` `says` on it, `I.grabTextFrom` `remember`.
- `I.see("x")` is `textOnPage` (shown text, capitals count), `I.see("x", L)` `text contains` on L, `I.dontSee`
  `textNotOnPage`, `I.seeElement` `shown`, `I.dontSeeElement` `notShown`, `I.seeInField` `value is`, `I.seeInCurrentUrl`
  `address contains`, `I.seeCurrentUrlEquals("/x")` `address is` `{{BASE_URL}}/x`, `I.seeInTitle` `title contains`,
  `I.seeNumberOfElements` `count is`, `I.seeCheckboxIsChecked` `ticked`.
- `I.waitForElement` and `I.waitForVisible` before a step that uses the element are left out; `I.waitForText("x")` is
  `textOnPage`. A step inside `retryTo`, or after `I.retry()`, is the step; `retries` of a `Feature`
  or `Scenario` (`{ retries: 2 }`, `.retry(2)`) go on each of its tests. `session(…)` is a second person: list it.
  `}).fails()` is `"expectedToFail"` with the reason; `.throws(…)`: list it.
- `I.sendGetRequest` and `I.sendPostRequest` are a `call` (`frameworks/api.md`).
