# Selenium (Java, Python, C#, Ruby, JavaScript)

- `By.id("a")` is `{ "css": "#a" }`, `By.name("a")` `{ "css": "[name='a']" }`, `By.className("a")` `{ "css": ".a" }`,
  `By.linkText("A")` `{ "xpath": "//a[normalize-space(.)='A']" }`, `By.partialLinkText("A")` `{ "xpath": "//a[contains(normalize-space(.),'A')]" }`.
- `findElement` finds the first, `findElements(…).get(2)` is `"nth": 2`. `getText` compared is a check `text`, `getAttribute("value")`
  `value`, `isDisplayed` `shown`, an empty `findElements` `count` 0. A helper that answers a default when the element is not
  there, compared with that default, is `notShown`.
- `switchTo().frame(…)` is `frame` on every locator until `defaultContent()`. `getPageSource().contains("x")` is `textOnPage` only
  when the page shows the text: one in the markup alone (hidden, a field's value, a link's address) is listed.
- A wait (`WebDriverWait`, `ExpectedConditions`, `EC`) for an element that a later step uses is left out. `url_contains`, `urlToBe`,
  `titleIs`, `textToBePresent`, `invisibilityOf` are checks; `alert_is_present` is the `dialog` step. A wait fails when it does not come
  true: an `if` on one always runs, and its `else` never does (list that range, convert the test). `isDisplayed()`
  fails when the element is not in the page: an `if` on it is `{ "check": "count", "on": L, "atLeast": 1 }`, then
  `ifShown`, both with that line in `src`.
- `Actions`: `keyDown(CONTROL).click` is `holding`, `dragAndDropBy` `drag` with `by`, `moveToElement` `hover`. `getDomProperty` is `property`,
  `getCssValue` `style`, `getRect` `size`, `scrollIntoView` `scrollTo`, `manage().addCookie` `setCookie`, `newWindow` `newTab`.
- `Select(…)`, or a click on a `<select>` and one on its `<option>`, is one `choose` (cite both lines).
- A soft assertion is a check like any other. Java's `matches()` means the whole text: `^…$`. `send_keys` after
  `Control+a` is that `press`, then `type` with `"existing": "typedOver"`.
- **JUnit, TestNG, NUnit:** `@BeforeMethod`/`@BeforeEach` are the first steps, `@After…` the last. `@DataProvider`, `@ValueSource`,
  `@CsvSource`, `[TestCase]` are `rows`. A page factory's `@FindBy` is the locator of the steps that use the field.
- **pytest, unittest:** a fixture is a piece; after its `yield`: the last steps. Each `assert` is a check, each
  part of `assert a and b` too. `parametrize` is `rows`. `--reruns N` is `source.retries`, `flaky(reruns=N)` a test's
  own `retries`. A function that a later one of the same name replaces never runs: list it. An `else` that can never run: list its range (`line`, `to`).
  `xfail`, `expectedFailure`: `"expectedToFail"` with its reason, `"mayPass": true` unless strict (`xfail_strict` too); under a condition: list it.
