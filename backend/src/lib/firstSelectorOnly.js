// "Use only selector 1" on a step: a run is given that one alone. No other selector steps in for it,
// and no other item of its kind (by_kind) is taken. Done where a run's steps are put together, so it
// holds for every engine, an app that does not know the mark included.
export function onlyFirstSelectors(actions) {
  return (actions || []).map((a) => {
    if (a?.first_selector_only !== true || !a.locator_value_1) return a;
    return { ...a, locator_value_2: null, locator_value_3: null, locator_value_4: null, locator_value_5: null, locator_value_6: null, locator_value_7: null, by_kind: null };
  });
}
