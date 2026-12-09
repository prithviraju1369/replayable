# Playwright for .NET

`source.framework` is `playwright`, `source.language` `csharp`. Read `playwright.md`: the names are the same in
PascalCase with `Async` (`ToHaveTextAsync` is `toHaveText`); `GetByRole(AriaRole.Button, new() { Name = "Save" })` is
`{ "role": "button", "name": "Save" }`, `Exact = true` `"exact": true`.

- NUnit's `[SetUp]`, MSTest's `[TestInitialize]` and an xUnit constructor are the first steps; `[TearDown]`,
  `[TestCleanup]` and `Dispose` the last. `[OneTimeSetUp]` and `[OneTimeTearDown]`, once for a class, are the first and
  last steps of every test of it.
- `[TestCase]`, `[TestCaseSource]`, `[DataRow]` and `[InlineData]` are `rows`.
- FluentAssertions: `.Should().Be(x)` is `is`, `.Contain(x)` `contains`, `.BeTrue()` of `IsVisibleAsync()` `shown`; each
  part of an `.And` chain is a check. The text of `because:` is not compared.
- `RunAndWaitForResponseAsync` is a check `request` after the steps inside it. `PostAsync` and `GetAsync` of an
  `APIRequestContext` are a `call` (`frameworks/api.md`).
