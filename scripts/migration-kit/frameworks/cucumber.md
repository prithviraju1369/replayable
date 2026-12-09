# Cucumber, Behave, SpecFlow

`source.framework` is what drives the browser: read its page too. `from` is the `.feature` file and the scenario, `src` the line in the
step definition. `Examples` are `rows` of one test, unless an `if` on a row's value
changes the steps: then a test for each branch, each with its rows. `Background` is the first steps. Each `Then` is at least one check.
