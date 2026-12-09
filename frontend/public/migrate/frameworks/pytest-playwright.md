# pytest-playwright

`source.framework` is `playwright`, `source.language` `python`. Read `playwright.md` with the names in snake_case
(`to_have_text` is `toHaveText`; `get_by_role("button", name="Save")` is `{ "role": "button", "name": "Save" }`), and
the pytest part of `selenium.md`.

- The `page` fixture is a fresh browser for each test. A fixture of the suite that signs in is a piece; what comes after
  its `yield` becomes the last steps.
- `--reruns N` is `source.retries`, `@pytest.mark.flaky(reruns=N)` a test's own `retries`; a marker that keeps a test
  from being tried again (`no_rerun`) is `"retries": 0`.
- `--base-url` is `BASE_URL`. `browser_context_args` (language, size, permissions) is listed once (`"all": "settings"`).
- `with page.expect_response(…)` is a check `request` after the steps inside the `with`; `expect_popup` is a
  `switchTab` after them, `expect_download` a check `download`.
- `page.on("dialog", …)` is a `dialog` step after each step that opens one. `click(button="right")` is `rightClick`.
- `assert page.title() == "x"` is `title is`, `assert "x" in page.url` `address contains`. `page.request` is a `call`
  (`frameworks/api.md`), and so is a call made with `requests`: in its form fields (`data=`) a `True` or a `1.0` is
  written as the text Python sends, `"True"`, `"1.0"`.
