# Capybara

`source.framework` is `capybara`; read `selenium.md` too, and `cucumber.md` for features. RSpec's `it` or `scenario` is a
test, `before` the first steps, `after` the last. `visit "/x"` is `open` of `{{BASE_URL}}/x`.

- Capybara finds by words. `fill_in "a", with: "x"` is `type` into
  `{ "css": "#a, [name='a'], [placeholder='a']", "or": { "label": "a" } }`; `click_button "a"` is a `click` on
  `{ "role": "button", "name": "a", "or": { "css": "#a, [name='a'], [value='a']" } }`, `click_link "a"` on
  `{ "role": "link", "name": "a", "or": { "css": "#a" } }`, `click_on` on either. `select "x", from: "a"` is `choose`
  from the field's locator, `check "a"` `tick`, `attach_file "a", "f.pdf"` `upload`. `find(…)` stays as it is, and
  `within(…) do` is `in`.
- `have_content "x"` and `have_text` are `textOnPage` (capitals count), of an element `text contains`; `have_css "a"` is
  `shown`, with `count: 3` `{ "check": "count", "on": { "css": "a", "visible": true }, "is": 3 }`; `have_no_css` is
  `notShown`; `have_field` and `have_button` are `shown` and `enabled` of its locator, `have_link` `shown`,
  `have_title` `title contains`.
- `have_current_path "/x"` compares the path and the query together, so it is two checks: `address` with `"part": "path"`,
  and `{ "check": "address", "part": "search", "empty": true }` (for `"/x?y=1"`: `"is": "?y=1"`). With
  `ignore_query: true` the path alone; with a whole address (`"https://…"`) `address is`.
- `accept_alert { click_button "a" }` is the click, then `dialog` `accept`; `accept_confirm` the same, `dismiss_confirm`
  with `dismiss`.
