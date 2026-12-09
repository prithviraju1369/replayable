# Robot Framework: the Browser library

`source.framework` is `robot browser library` (for SeleniumLibrary it is `robot`: `robot.md`). A keyword is a piece,
`Test Setup` the first steps, `Test Teardown` the last.

- A selector is CSS, or XPath when it starts with `//`; `css=a`, `xpath=//a`, `id=a` (`{ "css": "#a" }`), `text=Save`
  (`{ "text": { "pattern": "Save", "ignoreCase": true } }`). `a >> b` is `{ "css": "b", "in": { "css": "a" } }`,
  `iframe >>> b` `{ "css": "b", "frame": { "css": "iframe" } }`.
- The assertion is in the getter: `Get Text  L  ==  x` is `text is`, with `*=` `contains`, with `matches` `matches`;
  `Get Element States  L  contains  visible` is `shown`, `Get Element Count  L  ==  3` `count is` 3, `Get Url  ==  x`
  `address is`, `Get Title  ==  x` `title is`, `Get Attribute  L  href  ==  x` `attribute is`,
  `Get Checkbox State  L  ==  checked` `ticked`.
- `Fill Text` is `type` with `"keys": false`, `Type Text` `type` with `"keys": true`. `Click With Options  L  button=right`
  is `rightClick`, `Hover` `hover`, `Select Options By  L  label  x` `choose`, `Check Checkbox` `tick`,
  `Upload File By Selector` `upload`, `Keyboard Key  press  Enter` `press`.
- `Handle Future Dialogs  action=accept` before a step is a `dialog` step `accept` right after it. The first `New Page`,
  and `Go To`, are `open`. `Http` is a `call` with `"signedIn": true`.
- `Wait For Elements State` before a step that uses the element is left out.
