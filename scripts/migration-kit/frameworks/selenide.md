# Selenide

`source.framework` is `selenide`; read `selenium.md` too. `open("/x")` is `open` of `{{BASE_URL}}/x`.

- `$("#a")` is `{ "css": "#a" }`, `$x("//a")` an `xpath`, `$$(".row").get(2)` `"nth": 2`, `.first()` 0, `.last()` -1,
  `$(a).$(b)` `{ "css": b, "in": { "css": a } }`. `byText("Save")` is `{ "xpath": "//*[text()[normalize-space(.)='Save']]" }`,
  `withText("Save")` `{ "xpath": "//*[text()[contains(normalize-space(.),'Save')]]" }`, `byTagAndText("button", "Save")`
  `{ "xpath": "//button[normalize-space(.)='Save']" }`.
- `shouldBe(visible)` is `shown`, `shouldBe(hidden)` and `shouldNotBe(visible)` `notShown`, `should(exist)` `count`
  `atLeast` 1, `shouldNot(exist)` `count` 0, `shouldHave(size(3))` `count` `is` 3. `text("Saved")` is a part, capitals
  aside: `"matches": "/Saved/i"`; `exactText("Saved")` the whole, capitals aside: `"matches": "/^Saved$/i"`;
  `textCaseSensitive` is `contains`, `exactTextCaseSensitive` `is`. `exactValue` is `value is`, `attribute("href", "x")`
  `attribute is`, `cssClass` `class`, `checked` `ticked`.
- `setValue("x")` is `type`; `append` adds: the `type` text is all the field holds afterwards. `pressEnter()` is `press`,
  `selectOption("x")` and `selectOptionByValue` `choose`, `uploadFromClasspath("a.pdf")` `upload`, `contextClick`
  `rightClick`, `dragAndDrop(to(b))` `drag` `to`.
- `confirm()` is `dialog` `accept`, `confirm("x")` with `"saysExactly": "x"`, `dismiss()` `dismiss`.
- `url()`, `urlContaining()` and `title()` of `webdriver().shouldHave` are checks `address is`, `address contains`,
  `title is`. `Configuration` is listed once (`"all": "settings"`).
