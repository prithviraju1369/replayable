# Nightwatch

`source.framework` is `nightwatch`; read `selenium.md` too. Each function of `module.exports`, or each `it`, is a test;
what `before` does once for several tests becomes the first steps of each.

- `browser.url(x)` is `open`. A selector is CSS, or XPath after `useXpath()` until `useCss()`;
  `{ selector: "li", index: 2 }` is `"nth": 2`.
- `setValue` empties the field and types: `type`. `sendKeys` adds: the `type` text is all the field holds afterwards.
  `moveToElement` is `hover`, `rightClick` `rightClick`.
- `assert.visible` and `expect.element(L).to.be.visible` are `shown`, `assert.not.visible` `notShown`,
  `assert.elementPresent` `count` `atLeast` 1, `assert.not.elementPresent` `count` 0, `assert.textEquals` `text is`,
  `assert.textContains` and `assert.containsText` `text contains`, `assert.valueEquals` `value is`,
  `assert.attributeEquals` `attribute is`, `assert.urlEquals` `address is`, `assert.urlContains` `address contains`,
  `assert.titleEquals` `title is`.
- `waitForElementVisible` before a step that uses the element is left out; `waitForElementNotPresent` is `count` 0.
- `frame(0)` is `"frame": { "css": "iframe", "nth": 0 }` on every locator until `frame(null)` or `frameParent()`.
- `acceptAlert` is `dialog` `accept`, `dismissAlert` `dismiss`; `getAlertText` compared is `says` or `saysExactly` on it.
