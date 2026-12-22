// A step added by hand on the test's page finds its element by WORDS A PERSON SEES: what a
// button says, a field's label or placeholder, an option of a list. A product owner who
// repairs a test does not know selectors (independent review, 2026-11-28: "Add step" asked
// for a CSS selector and had no "choose from a list"). The words become XPaths the
// engines already replay; a selector can still be typed by those who prefer one.

/** A string as an XPath 1.0 literal (no escaping there: a text with both quotes is joined). */
export function xpathLiteral(text: string): string {
  if (!text.includes("'")) return `'${text}'`;
  if (!text.includes('"')) return `"${text}"`;
  return `concat(${text.split("'").map(part => `'${part}'`).join(`, "'", `)})`;
}

/** What is found: something to click, a field to type into, a list to choose from. */
export type WordsKind = 'control' | 'field' | 'list' | 'anything' | 'there';

/** The selector chain for an element named by its words, the likeliest first.
 *  A list with no label of its own is found by the option to choose (`option`). */
export function wordsLocators(kind: WordsKind, words: string, option = ''): string[] {
  const w = xpathLiteral(words.trim());
  if (kind === 'field') return [
    `//*[self::input or self::textarea][@placeholder=${w} or @aria-label=${w} or @name=${w}]`,
    `//label[normalize-space(.)=${w}]//*[self::input or self::textarea]`,
    `//*[self::input or self::textarea][@id=//label[normalize-space(.)=${w}]/@for]`,
  ];
  // Anything a check looks at ("Check something on the page"): what reads exactly these words, a field
  // or picture named by them, then the smallest thing whose words BEGIN with them ("Total" of
  // "Total: $32.39", never "Price Total"), and last the smallest thing whose words hold them.
  if (kind === 'anything') return [
    `//*[normalize-space(.)=${w} and not(.//*[normalize-space(.)=${w}])]`,
    `//*[self::input or self::textarea or self::select][@placeholder=${w} or @aria-label=${w} or @name=${w} or @id=//label[normalize-space(.)=${w}]/@for]`,
    `//*[@aria-label=${w} or @title=${w} or @alt=${w}]`,
    `//*[starts-with(normalize-space(.), ${w}) and not(.//*[starts-with(normalize-space(.), ${w})])]`,
    `//*[contains(normalize-space(.), ${w}) and not(.//*[contains(normalize-space(.), ${w})])]`,
  ];
  // The same, for "it is on the page, shown or hidden" and "it is not on the page at all": what is hidden counts there, so the words of the page's
  // scripts, styles and head must not (a site keeps whole pages of text in them).
  if (kind === 'there') { const seen = '//body//*[not(self::script or self::style or self::noscript or self::template)]'; return [
    `${seen}[normalize-space(.)=${w}]`,
    `${seen}[self::input or self::textarea or self::select][@placeholder=${w} or @aria-label=${w} or @name=${w} or @id=//label[normalize-space(.)=${w}]/@for]`,
    `${seen}[@aria-label=${w} or @title=${w} or @alt=${w}]`,
    `${seen}[text()[contains(normalize-space(.), ${w})] or starts-with(normalize-space(.), ${w})]`,
  ]; }
  if (kind === 'list') return words.trim()
    ? [`//select[@aria-label=${w} or @name=${w}]`, `//label[normalize-space(.)=${w}]//select`, `//select[@id=//label[normalize-space(.)=${w}]/@for]`]
    : [`//select[option[normalize-space(.)=${xpathLiteral(option.trim())}]]`];
  return [
    `//*[self::button or self::a or @role='button' or @role='link' or @role='tab' or @role='menuitem' or self::input[@type='submit' or @type='button']][normalize-space(.)=${w} or @value=${w} or @aria-label=${w}]`,
    `//*[normalize-space(.)=${w} and not(.//*[normalize-space(.)=${w}])]`,
  ];
}
