import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareProperties, compareProperty, parseCssColor, IGNORED_FOR_SCORE, TOLERANCES, COLOR_TOLERANCE, PROPERTY_GROUPS, GROUP_IDS, DEFAULT_GROUPS, groupOf, normalizeGroups, COMPARE_THINGS, THING_IDS, DEFAULT_THINGS, thingOf, thingsOfGroups, normalizeThings } from './comparisonService.js';
import { extractStyles } from './figmaService.js';

// PINNED: the extension's src/inspector/PropertyComparator.test.js asserts the very same
// literals. Changing a value here means changing it there (and in both modules), or the
// inspector, a browser run and a worker run score the same check differently.
test('shared constants are pinned (must equal the extension\'s PropertyComparator)', () => {
  assert.deepEqual([...IGNORED_FOR_SCORE].sort(), ['height', 'marginBottom', 'marginLeft', 'marginRight', 'marginTop', 'paddingBottom', 'paddingLeft', 'paddingRight', 'paddingTop', 'width']);
  assert.deepEqual(TOLERANCES, {
    width: 2, height: 2,
    paddingLeft: 1, paddingRight: 1, paddingTop: 1, paddingBottom: 1,
    fontSize: 1, fontWeight: 1, lineHeight: 2, letterSpacing: 0.5,
    opacity: 0.05, gap: 1,
    borderWidth: 1, borderRadius: 1,
    borderTopLeftRadius: 1, borderTopRightRadius: 1,
    borderBottomRightRadius: 1, borderBottomLeftRadius: 1,
  });
  assert.equal(COLOR_TOLERANCE, 5);
});

test('line-height: normal is a mismatch against a design value, and nothing to compare when the design is automatic too', () => {
  assert.deepEqual(compareProperty('lineHeight', 24, 'normal'), { match: false, expected: '24', actual: 'normal' });
  assert.deepEqual(compareProperty('lineHeight', 24, NaN), { match: false, expected: '24', actual: 'normal' });
  assert.equal(compareProperty('lineHeight', 24, 'normal', { auto: true }), null);
  assert.equal(compareProperty('lineHeight', 24, 25.5).match, true);
  assert.equal(compareProperty('lineHeight', 24, 27).match, false);
  // any other number that is not a number is a mismatch, never a silent match
  assert.equal(compareProperty('fontSize', 16, NaN).match, false);
});

test('colours in any CSS form are compared; one that cannot be read is a reported mismatch', () => {
  const red = { r: 1, g: 0, b: 0, a: 1 };
  for (const css of ['rgb(255, 0, 0)', 'rgba(255,0,0,1)', 'rgb(255 0 0 / 100%)', 'color(srgb 1 0 0)', 'color(srgb 1 0 0 / 1)', '#f00', '#ff0000', '#FF0000FF', 'rgb(252, 3, 4)']) {
    assert.equal(compareProperty('color', red, css).match, true, css);
  }
  assert.equal(compareProperty('color', red, 'color(srgb 0 0 1)').match, false);
  assert.deepEqual(parseCssColor('rgb(0 0 0 / 50%)'), { r: 0, g: 0, b: 0, a: 0.5 });
  assert.deepEqual(parseCssColor('transparent'), { r: 0, g: 0, b: 0, a: 0 });
  assert.equal(parseCssColor('oklch(0.6 0.2 30)'), null);
  assert.deepEqual(compareProperty('backgroundColor', red, { raw: 'lab(50% 40 59.5)' }), { match: false, expected: 'rgba(255, 0, 0, 1.00)', actual: 'lab(50% 40 59.5)' });
  assert.equal(compareProperty('borderColor', red, { r: 1, g: 0, b: 0, a: 0.5 }).match, false, 'alpha counts');
});

test('Figma and CSS spellings of the same value match: justified/justify, strikethrough/line-through, text case', () => {
  assert.equal(compareProperty('textAlign', 'justified', 'justify').match, true);
  assert.equal(compareProperty('textAlign', 'JUSTIFIED', 'justify').match, true);
  assert.equal(compareProperty('textAlign', 'left', 'start').match, true);
  assert.equal(compareProperty('textAlign', 'center', '-webkit-center').match, true);
  assert.equal(compareProperty('textAlign', 'left', 'right').match, false);
  assert.equal(compareProperty('textDecoration', 'strikethrough', 'line-through').match, true);
  assert.equal(compareProperty('textDecoration', 'STRIKETHROUGH', 'underline line-through').match, true);
  assert.equal(compareProperty('textDecoration', 'underline', 'none').match, false);
  assert.equal(compareProperty('textDecoration', 'none', 'underline').match, false, 'no decoration in the design means none on the page');
  assert.equal(compareProperty('textDecoration', 'none', 'none').match, true);
  assert.equal(compareProperty('textTransform', 'UPPER', 'uppercase').match, true);
  assert.equal(compareProperty('textTransform', 'uppercase', 'uppercase').match, true);
  assert.equal(compareProperty('textTransform', 'none', 'uppercase').match, false);
  assert.equal(compareProperty('textTransform', 'SMALL_CAPS', 'none'), null);
  assert.equal(compareProperty('fontStyle', 'italic', 'oblique 10deg').match, true);
  assert.equal(compareProperty('fontFamily', 'Inter', '"Inter", sans-serif').match, true);
});

test('extractStyles: the same property set as the extension (border, gap, per-corner radii) in CSS terms', () => {
  const frame = extractStyles({
    type: 'FRAME', absoluteBoundingBox: { width: 320, height: 48 }, layoutMode: 'HORIZONTAL', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'FIXED',
    paddingLeft: 16, paddingRight: 16, itemSpacing: 8,
    fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 0.5 }],
    strokes: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 } }], strokeWeight: 2,
    rectangleCornerRadii: [4, 8, 0, 0],
  });
  assert.deepEqual({ ...frame }, {
    height: 48, paddingLeft: 16, paddingRight: 16, paddingTop: 0, paddingBottom: 0, gap: 8,
    backgroundColor: { r: 1, g: 1, b: 1, a: 0.5 }, borderWidth: 2, borderColor: { r: 0, g: 0, b: 0, a: 1 },
    borderTopLeftRadius: 4, borderTopRightRadius: 8, borderBottomRightRadius: 0, borderBottomLeftRadius: 0, opacity: 1,
  }, 'a hug width is not a design value; width is left out');
  assert.equal(extractStyles({ type: 'FRAME', layoutMode: 'NONE', itemSpacing: 8 }).gap, undefined);
  assert.equal(extractStyles({ type: 'FRAME', layoutMode: 'VERTICAL', itemSpacing: 8, primaryAxisAlignItems: 'SPACE_BETWEEN' }).gap, undefined);
  assert.equal(extractStyles({ type: 'RECTANGLE', cornerRadius: 6 }).borderRadius, 6);

  const text = extractStyles({ type: 'TEXT', style: { fontFamily: 'Inter', fontSize: 16, fontWeight: 600, lineHeightPx: 19.4, lineHeightUnit: 'INTRINSIC_%', textAlignHorizontal: 'JUSTIFIED', textDecoration: 'STRIKETHROUGH', textCase: 'UPPER', italic: true }, fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 } }] });
  assert.equal(text.textAlign, 'justified'); assert.equal(text.textDecoration, 'strikethrough'); assert.equal(text.textTransform, 'uppercase'); assert.equal(text.fontStyle, 'italic');
  assert.ok(text.autoProps.has('lineHeight')); assert.ok(!Object.keys(text).includes('autoProps'));
  const plain = extractStyles({ type: 'TEXT', style: { fontFamily: 'Inter', fontSize: 16, fontWeight: 400, lineHeightPx: 24 } });
  assert.equal(plain.textDecoration, 'none'); assert.equal(plain.textTransform, 'none'); assert.equal(plain.letterSpacing, undefined);
  assert.equal(extractStyles({ type: 'TEXT', style: { textCase: 'SMALL_CAPS' } }).textTransform, null);
});

test('compareProperties: runner result shape, borders and radii compared, score from scored properties only', () => {
  const figma = extractStyles({
    type: 'FRAME', absoluteBoundingBox: { width: 320, height: 48 }, layoutMode: 'HORIZONTAL', itemSpacing: 8, paddingLeft: 16,
    fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 } }], strokes: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 } }], strokeWeight: 2, cornerRadius: 8,
  });
  const web = { width: 300, height: 48, paddingLeft: 16, paddingRight: 0, paddingTop: 0, paddingBottom: 0, gap: 8, backgroundColor: { r: 1, g: 1, b: 1, a: 1 }, borderWidth: 0, borderColor: { r: 0, g: 0, b: 0, a: 1 }, borderRadius: 8, opacity: 1 };
  const r = compareProperties(figma, web);
  assert.deepEqual(r.mismatches, [
    { property: 'width', expected: '320', actual: '300', difference: '20', ignored: true },
    { property: 'borderWidth', expected: '2', actual: '0', difference: '2', ignored: false },
  ]);
  assert.deepEqual(r.scoredProperties, ['gap', 'backgroundColor', 'borderWidth', 'borderColor', 'borderRadius', 'opacity']);
  assert.equal(r.matchScore, 83.33); assert.equal(r.passed, false);
  assert.deepEqual(Object.keys(r), ['matchScore', 'mismatches', 'propertiesCompared', 'scoredProperties', 'informationalProperties', 'rows', 'passed']);
  assert.equal(compareProperties(figma, { ...web, borderWidth: 2 }).passed, true, 'an informational width difference does not fail the check');
  // a design that leaves line height to the font vs CSS normal: not compared at all
  const auto = extractStyles({ type: 'TEXT', style: { fontSize: 16, lineHeightPx: 19, lineHeightUnit: 'INTRINSIC_%' } });
  assert.ok(!compareProperties(auto, { fontSize: 16, lineHeight: 'normal', textDecoration: 'none', textTransform: 'none', fontStyle: 'normal', opacity: 1 }).propertiesCompared.includes('lineHeight'));
});

// ── choosing what a design check compares (visual_check_data.compareGroups) ────────────
const BUTTON = () => extractStyles({ type: 'FRAME', layoutMode: 'HORIZONTAL', absoluteBoundingBox: { width: 120, height: 40 }, paddingLeft: 16, paddingRight: 16, paddingTop: 8, paddingBottom: 8, itemSpacing: 8, cornerRadius: 6, strokes: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 } }], strokeWeight: 1, fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 } }] });
const WEB = { width: 120, height: 40, paddingLeft: 16, paddingRight: 16, paddingTop: 8, paddingBottom: 8, gap: 8, backgroundColor: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, borderWidth: 1, borderColor: { r: 0, g: 0, b: 0, a: 1 }, borderRadius: 6 };

// PINNED like the tolerances: the extension's PropertyComparator.test.js asserts the same literals.
test('groups are pinned (must equal the extension\'s PropertyComparator) and cover every compared property once', () => {
  assert.deepEqual(GROUP_IDS, ['color', 'typography', 'size', 'spacing', 'border']);
  assert.deepEqual(DEFAULT_GROUPS, ['color', 'typography', 'border']);
  assert.deepEqual(PROPERTY_GROUPS, {
    color: ['color', 'backgroundColor', 'opacity'],
    typography: ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'textAlign', 'textDecoration', 'textTransform'],
    size: ['width', 'height'],
    spacing: ['paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'marginLeft', 'marginRight', 'marginTop', 'marginBottom', 'gap'],
    border: ['borderWidth', 'borderColor', 'borderRadius', 'borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'],
  });
  const all = Object.values(PROPERTY_GROUPS).flat();
  assert.equal(new Set(all).size, all.length, 'no property in two groups');
  for (const prop of [...IGNORED_FOR_SCORE, ...Object.keys(TOLERANCES)]) assert.ok(groupOf(prop), `${prop} has a group`);
  // everything the Figma extractor can produce has a group
  const text = extractStyles({ type: 'TEXT', absoluteBoundingBox: { width: 1, height: 1 }, style: { fontFamily: 'Inter', fontSize: 16, fontWeight: 400, lineHeightPx: 24, letterSpacing: 0, textAlignHorizontal: 'LEFT' }, fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 } }] });
  const corners = extractStyles({ type: 'RECTANGLE', rectangleCornerRadii: [1, 2, 3, 4] });
  for (const prop of [...Object.keys(BUTTON()), ...Object.keys(text), ...Object.keys(corners)]) assert.ok(groupOf(prop), `${prop} has a group`);
  assert.equal(groupOf('zIndex'), null);
});

test('normalizeGroups: no choice is null; a choice is the known groups in a fixed order', () => {
  for (const none of [undefined, null, 'color', {}, [], ['shadow'], [1]]) assert.equal(normalizeGroups(none), null);
  assert.deepEqual(normalizeGroups(['border', 'color', 'shadow', 'color']), ['color', 'border']);
});

test('without a choice a check is exactly what it was: everything compared, layout for information only, no new fields', () => {
  const before = compareProperties(BUTTON(), { ...WEB, width: 300, paddingLeft: 40 });
  assert.equal(before.passed, true); assert.equal(before.matchScore, 100);
  assert.deepEqual(before.mismatches.map(m => [m.property, m.ignored]), [['width', true], ['paddingLeft', true]]);
  assert.deepEqual(before.scoredProperties, ['gap', 'backgroundColor', 'borderWidth', 'borderColor', 'borderRadius', 'opacity']);
  assert.deepEqual(before.informationalProperties, ['width', 'height', 'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom']);
  for (const key of ['groupsCompared', 'groupsSkipped', 'skippedProperties', 'thingsCompared']) assert.equal(key in before, false, key);
  assert.deepEqual(compareProperties(BUTTON(), WEB, { groups: null }), compareProperties(BUTTON(), WEB));
  assert.deepEqual(compareProperties(BUTTON(), WEB, { groups: [] }), compareProperties(BUTTON(), WEB));
});

test('a mismatch in a group that was left out does not fail the check, and the result names what was left out', () => {
  const wrongColour = { ...WEB, backgroundColor: { r: 0, g: 0, b: 1, a: 1 } };
  const without = compareProperties(BUTTON(), wrongColour, { groups: ['border'] });
  assert.equal(without.passed, true); assert.equal(without.matchScore, 100);
  assert.deepEqual(without.mismatches, []);
  assert.deepEqual(without.groupsCompared, ['border']);
  assert.deepEqual(without.groupsSkipped, ['color', 'typography', 'size', 'spacing']);
  assert.deepEqual(without.propertiesCompared, ['borderWidth', 'borderColor', 'borderRadius']);
  assert.deepEqual(without.skippedProperties, ['width', 'height', 'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'gap', 'backgroundColor', 'opacity']);
  const withColour = compareProperties(BUTTON(), wrongColour, { groups: ['border', 'color'] });
  assert.equal(withColour.passed, false);
  assert.deepEqual(withColour.mismatches, [{ property: 'backgroundColor', expected: 'rgba(255, 0, 0, 1.00)', actual: 'rgba(0, 0, 255, 1.00)', ignored: false }]);
  assert.deepEqual(withColour.groupsCompared, ['color', 'border']);
});

test('a chosen layout group counts toward the verdict (choosing size means checking it)', () => {
  const wide = { ...WEB, width: 300, paddingLeft: 40 };
  assert.equal(compareProperties(BUTTON(), wide).passed, true, 'no choice: informational');
  const size = compareProperties(BUTTON(), wide, { groups: ['size'] });
  assert.equal(size.passed, false); assert.equal(size.matchScore, 50);
  assert.deepEqual(size.mismatches, [{ property: 'width', expected: '120', actual: '300', difference: '180', ignored: false }]);
  assert.deepEqual(size.informationalProperties, []);
  const spacing = compareProperties(BUTTON(), wide, { groups: ['spacing'] });
  assert.deepEqual(spacing.mismatches.map(m => m.property), ['paddingLeft']);
  assert.deepEqual(spacing.scoredProperties, ['paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'gap']);
});

test('things are pinned (must equal the extension\'s PropertyComparator): 19, each property in one thing, in the groups\' order', () => {
  assert.deepEqual(THING_IDS, ['color', 'backgroundColor', 'opacity', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'fontStyle', 'textAlign', 'textDecoration', 'textTransform', 'borderRadius', 'borderWidth', 'borderColor', 'width', 'height', 'padding', 'gap']);
  const all = THING_IDS.flatMap(t => COMPARE_THINGS[t]);
  assert.equal(new Set(all).size, all.length);
  for (const p of all) assert.ok(groupOf(p), p);
  assert.equal(thingOf('borderTopLeftRadius'), 'borderRadius'); assert.equal(thingOf('paddingTop'), 'padding'); assert.equal(thingOf('marginTop'), null);
  assert.deepEqual(DEFAULT_THINGS, THING_IDS.slice(0, 15));
  assert.deepEqual(thingsOfGroups(['size', 'spacing']), ['width', 'height', 'padding', 'gap']);
  assert.equal(normalizeThings(null), null); assert.equal(normalizeThings([]), null); assert.equal(normalizeThings(['nope']), null);
  assert.deepEqual(normalizeThings(['gap', 'color', 'nope']), ['color', 'gap']);
});

test('ticked things: only their properties are compared, all of them count, and every compared property has a row', () => {
  const wrong = { ...WEB, backgroundColor: { r: 0, g: 0, b: 1, a: 1 }, paddingLeft: 40 };
  const radiusOnly = compareProperties(BUTTON(), wrong, { things: ['borderRadius'] });
  assert.equal(radiusOnly.passed, true); assert.deepEqual(radiusOnly.propertiesCompared, ['borderRadius']); assert.deepEqual(radiusOnly.thingsCompared, ['borderRadius']);
  assert.deepEqual(radiusOnly.rows, [{ property: 'borderRadius', expected: '6', actual: '6', match: true }]);
  const withPadding = compareProperties(BUTTON(), wrong, { things: ['padding', 'backgroundColor'], groups: ['border'] });
  assert.equal(withPadding.passed, false, 'things win over groups, and a ticked layout thing counts');
  assert.deepEqual(withPadding.mismatches.map(m => [m.property, m.ignored]), [['paddingLeft', false], ['backgroundColor', false]]);
  assert.equal(withPadding.rows.length, 5); assert.equal('groupsCompared' in withPadding, false);
});
