# Robot Framework

- A keyword is a piece; `Test Setup` the first steps, `Test Teardown` the last.
- `Element Should Contain` is `text contains`, `Element Text Should Be` `text is`, `Page Should Contain` `textOnPage`, `Location Should Be`
  `address is`, `Title Should Be` `title is`. `id:a` is `{ "css": "#a" }`, `link:Cart` `{ "xpath": "//a[normalize-space(.)='Cart']" }`.
- `Should Be Equal` with a value read before is the check of where it was read. `Wait Until Page Contains` is `textOnPage`.
