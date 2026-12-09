# Protractor

`source.framework` is `protractor`; read `selenium.md` too. Jasmine's `it` is a test, `beforeEach` the first steps,
`afterEach` the last.

- `$("a")` and `element(by.css("a"))` are `{ "css": "a" }`, `$$("li").get(2)` and `element.all(…).get(2)` `"nth": 2`,
  `.first()` 0, `.last()` -1, `element(a).element(b)` `in`.
- `by.model("x")` is `{ "css": "[ng-model='x'], [data-ng-model='x']" }`, `by.repeater("p in list")`
  `{ "css": "[ng-repeat*='p in list'], [data-ng-repeat*='p in list']" }` (`.row(2)`: `"nth": 2`), `by.buttonText("Save")`
  `{ "xpath": "//button[normalize-space(.)='Save'] | //input[@value='Save']" }`, `by.cssContainingText("li", "x")`
  `{ "css": "li", "hasText": "x" }`. `by.binding` has no locator here: list its lines.
- `expect(L.getText()).toEqual("x")` is `text is`, `toContain` `contains`, `toMatch` `matches`; `isDisplayed()` with
  `toBe(true)` `shown`, `isPresent()` with `toBe(true)` `count` `atLeast` 1, with `false` `count` 0;
  `browser.getCurrentUrl()` is `address`, `browser.getTitle()` `title`.
- `browser.actions()`: `mouseMove(L)` is `hover`, `doubleClick()` `doubleClick`, `click(protractor.Button.RIGHT)`
  `rightClick`, `dragAndDrop(a, b)` `drag` `to`. `browser.sleep` is left out.
