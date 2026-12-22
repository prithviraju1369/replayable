// A tag in the page's code (`assert-page` { what: 'tag' }): every such tag is looked at, a negative
// check is never answered by the first one, and the failure says what is there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { parsePageSpec, judgePage, pageFailureMessage, pageWords, tagsInPage, askTags, tagClock, setPatternRunner, TAG_OPS } from './valueCompare.js';
import { assertPage } from './assertHandlers.js';

const PAGE = `<!doctype html><html lang="en-GB"><head><title>Shop</title>
<meta charset="utf-8"><meta name="Description" content="Best  shop"><meta property="og:title" content="Shop"><meta name="robots" content="NOINDEX, follow">
<link rel="canonical" href="/shop"><link rel="stylesheet preload" href="/a.css"><link rel="alternate" hreflang="de" href="/de">
<script>var early = 1</script><script src="/first.js"></script><script src="https://cdn.example/launch-EN123.min.js" async></script>
<script type="application/ld+json">{ "@type": "Hotel" }</script></head><body><iframe src="/Chat"></iframe><input type="password" value="hush"><div id="host"></div></body></html>`;
function inPage(html = PAGE) {
  const { window } = new JSDOM(html, { url: 'https://shop.example/x' });
  return (looked) => { const was = [globalThis.document]; globalThis.document = window.document; try { return tagsInPage(looked); } finally { [globalThis.document] = was; } };
}
const ask = (spec, html, more = {}) => { const s = parsePageSpec(JSON.stringify({ what: 'tag', ...spec })); return { s, ...judgePage(s, { tags: inPage(html)(askTags(s)), ...more }) }; };
const says = (spec, html) => { const r = ask(spec, html); return pageFailureMessage(r.s, r); };

test('one script that fits is enough; none may fit for a negative check', () => {
  const script = (op, value) => ask({ tag: 'script', read: 'src', op, value });
  assert.equal(script('contains', 'EN123').passed, true); assert.equal(script('contains', 'EN123').actual, 'https://cdn.example/launch-EN123.min.js');
  assert.equal(script('notContains', 'EN123').passed, false, 'a later script has it');
  assert.equal(script('notContains', 'gtm.js').passed, true); assert.equal(script('contains', 'gtm.js').passed, false);
  assert.equal(script('equals', '/first.js').passed, true, 'as written'); assert.equal(script('equals', 'https://shop.example/first.js').passed, true, 'as the browser reads it');
  assert.equal(script('equals', 'first.js').passed, false); assert.equal(script('notEquals', '/first.js').passed, false);
  assert.equal(script('matches', 'launch-EN\\d+').passed, true); assert.equal(script('notMatches', 'launch-EN\\d+').passed, false);
  assert.equal(script('contains', 'en123').passed, false, 'an address counts capitals');
  assert.equal(script('notMatches', '(').passed, false, 'a pattern that cannot be read never passes'); assert.equal(script('matches', '(').passed, false);
});
test('meta, link, html, iframe and what is inside a script', () => {
  const ok = (spec, want = true) => assert.equal(ask(spec).passed, want, JSON.stringify(spec));
  ok({ tag: 'meta', which: 'description', read: 'content', op: 'equals', value: 'Best shop' }); ok({ tag: 'META', which: 'og:title', read: 'content', op: 'contains', value: 'sho' });
  ok({ tag: 'meta', which: 'robots', read: 'content', op: 'notContains', value: 'noindex' }, false);
  ok({ tag: 'meta', which: 'keywords', read: 'content', op: 'notContains', value: 'x' }); ok({ tag: 'meta', which: 'keywords', read: 'content', op: 'contains', value: 'x' }, false);
  ok({ tag: 'meta', which: 'keywords', op: 'absent' }); ok({ tag: 'meta', which: 'keywords', op: 'present' }, false); ok({ tag: 'meta', which: 'robots', op: 'absent' }, false);
  ok({ tag: 'meta', read: 'charset', op: 'equals', value: 'utf-8' });
  ok({ tag: 'link', which: 'canonical', read: 'href', op: 'equals', value: 'https://shop.example/shop' }); ok({ tag: 'link', which: 'stylesheet', op: 'present' }); ok({ tag: 'link', which: 'alternate', read: 'hreflang', op: 'equals', value: 'de' });
  ok({ tag: 'html', read: 'lang', op: 'contains', value: 'en' }); ok({ tag: 'html', read: 'lang', op: 'equals', value: 'en' }, false);
  ok({ tag: 'iframe', read: 'src', op: 'contains', value: '/Chat' }); ok({ tag: 'video', op: 'absent' }); ok({ tag: 'iframe', op: 'absent' }, false);
  ok({ tag: 'script', read: ':text', op: 'contains', value: '"@type": "Hotel"' }); ok({ tag: 'script', read: ':text', op: 'notContains', value: 'early' }, false);
  ok({ tag: 'script', read: 'async', op: 'exists' }); ok({ tag: 'script', read: 'defer', op: 'notExists' }); ok({ tag: 'script', read: 'async', op: 'notExists' }, false);
});
test('a failure says what the page has; a password is never read', () => {
  assert.equal(says({ tag: 'script', read: 'src', op: 'contains', value: 'gtm.js' }), 'A script tag should have an address that contains “gtm.js” (none of the 2 that have one fits: “/first.js”, “https://cdn.example/launch-EN123.min.js”)');
  assert.equal(says({ tag: 'script', read: 'src', op: 'notContains', value: 'EN123' }), 'No script tag should have an address that contains “EN123” (one of 4 has: “https://cdn.example/launch-EN123.min.js”)');
  assert.equal(says({ tag: 'meta', which: 'description', read: 'content', op: 'equals', value: 'X' }), 'The meta tag “description” should have content that is “X” (it is “Best shop”)');
  assert.equal(says({ tag: 'meta', which: 'robots', read: 'content', op: 'notContains', value: 'noindex' }), 'The meta tag “robots” should not have content that contains “noindex” (it has: “NOINDEX, follow”)');
  assert.equal(says({ tag: 'meta', which: 'keywords', read: 'content', op: 'contains', value: 'x' }), 'The meta tag “keywords” should have content that contains “x” (the page has no such tag)');
  assert.equal(says({ tag: 'iframe', op: 'absent' }), 'No iframe tag should be on the page (it is there)');
  assert.equal(says({ tag: 'video', op: 'present' }), 'A video tag should be on the page (the page has no such tag)');
  assert.equal(says({ tag: 'input', read: 'value', op: 'contains', value: 'hush' }), 'An input tag should have an attribute “value” that contains “hush” (it has none)');
  assert.equal(pageWords({ what: 'tag', tag: 'script', read: 'src', op: 'notContains', value: 'gtm.js' }), 'no script tag has an address that contains “gtm.js”');
});
test('too much to read is never a pass for “none has it”', () => {
  const long = `<script>${'a'.repeat(500100)}secretword</script>`;
  assert.equal(ask({ tag: 'script', read: ':text', op: 'notContains', value: 'secretword' }, long).passed, false);
  assert.match(says({ tag: 'script', read: ':text', op: 'notContains', value: 'secretword' }, long), /too much of it to be sure/);
});
test('what a check must say', () => {
  for (const bad of [{ tag: 'a b', op: 'present' }, { op: 'present' }, { tag: 'script', op: 'contains', value: 'x' }, { tag: 'script', read: 'src', op: 'contains', value: ' ' }, { tag: 'script', read: 'src', op: 'gt', value: '1' }, { tag: 'script', which: 'x', op: 'present' }]) assert.throws(() => parsePageSpec({ what: 'tag', ...bad }), /This check/, JSON.stringify(bad));
  assert.equal(TAG_OPS.length, 10);
});
test('the step waits for a tag that comes late, and for one that has to go', async () => {
  let n = 0;
  const page = { evaluate: async (_f, looked) => { n++; if (n === 1) throw new Error('Execution context was destroyed'); return n < 4 ? { count: 0, list: [], cut: false } : inPage()(looked); } };
  const r = await assertPage(page, { value: JSON.stringify({ what: 'tag', tag: 'script', read: 'src', op: 'contains', value: 'EN123' }) }, { timeoutMs: 3000 });
  assert.deepEqual(r.visualComparison, { kind: 'page', what: 'tag', op: 'contains', expected: 'EN123', actual: 'https://cdn.example/launch-EN123.min.js' });
  let m = 0;
  const going = { evaluate: async (_f, looked) => (++m < 3 ? inPage()(looked) : { count: 0, list: [], cut: false }) };
  assert.equal((await assertPage(going, { value: JSON.stringify({ what: 'tag', tag: 'iframe', op: 'absent' }) })).selectorUsed, null);
  await assert.rejects(assertPage({ evaluate: async (_f, l) => inPage()(l) }, { value: JSON.stringify({ what: 'tag', tag: 'iframe', op: 'absent' }) }), /No iframe tag should be on the page/);
});
test('structured data is read apart from other code; two canonical addresses must both be right', () => {
  const html = `<link rel="canonical" href="/a"><link rel="canonical" href="/WRONG"><link rel="alternate" href="/a"><link rel="alternate" href="/b"><script>var promo="Acme"</script><script type="application/ld+json">{ "@type" : "Product", "name": "Red mug" }</script>`;
  const data = (op, value) => ask({ tag: 'script', read: ':data', op, value }, html);
  assert.equal(data('contains', 'Acme').passed, false); assert.equal(data('contains', 'red mug').passed, true); assert.equal(data('contains', '"@type":"Product"').passed, true, 'however it is spaced'); assert.equal(data('notContains', 'Acme').passed, true);
  assert.equal(says({ tag: 'script', read: ':data', op: 'contains', value: 'x' }, '<script>1</script>'), 'A script tag should have structured data that contains “x” (the page has no such tag)');
  assert.equal(says({ tag: 'link', which: 'canonical', read: 'href', op: 'equals', value: '/a' }, html), 'The link tag “canonical” should have an address that is “/a” (the page has 2, and one of them is “/WRONG”)');
  assert.equal(ask({ tag: 'link', which: 'alternate', read: 'href', op: 'equals', value: '/a' }, html).passed, true);
  assert.equal(ask({ tag: 'link', which: 'canonical', read: 'href', op: 'notContains', value: 'WRONG' }, html).passed, false);
});
test('what may be a sign-in, and the code of a script, are compared and never said', () => {
  const html = `<meta name="csrf-token" content="abc123def"><meta name="author" content="tok-9"><input type="hidden" name="cart" value="hiddenvalue"><script nonce="n0nce99" src="/a.js?access_token=zzz111"></script><script src="/b.js"></script><script>var user={email:"a@b.c",sid:"s3cr3t"}; launch()</script>`;
  const both = (spec, private_, more) => { const r = ask(spec, html, more), all = JSON.stringify([r.note, r.actual, pageFailureMessage(r.s, r)]); for (const p of private_) assert.ok(!all.includes(p), `${p} in ${all}`); return r; };
  both({ tag: 'meta', which: 'csrf-token', read: 'content', op: 'equals', value: 'x' }, ['abc123']); assert.equal(both({ tag: 'meta', which: 'csrf-token', read: 'content', op: 'equals', value: 'abc123def' }, []).passed, true);
  assert.match(both({ tag: 'meta', read: 'content', op: 'contains', value: 'nothing' }, ['abc123']).note, /one not shown, it may be a sign-in, “tok-9”/);
  both({ tag: 'input', read: 'value', op: 'contains', value: 'x' }, ['hiddenvalue']); both({ tag: 'script', read: 'nonce', op: 'equals', value: 'x' }, ['n0nce99']);
  assert.match(both({ tag: 'script', read: 'src', op: 'contains', value: 'gtm' }, ['zzz111']).note, /“\/b\.js”/);
  for (const op of ['contains', 'notContains', 'equals', 'matches', 'notMatches']) both({ tag: 'script', read: ':text', op, value: 'launch' }, ['s3cr3t', 'a@b.c']);
  assert.equal(both({ tag: 'script', read: ':text', op: 'notContains', value: 'launch' }, []).note, 'one of 3 has it');
  both({ tag: 'meta', which: 'author', read: 'content', op: 'equals', value: 'x' }, ['tok-9'], { secrets: ['tok-9'] });
});
test('patterns: tried once for the same text, stopped when it is settled, and all of a step together have a limit', () => {
  let ran = 0, ms = 0;
  const slowly = (source, flags, text) => { ran++; const until = Date.now() + ms; while (Date.now() < until); const m = new RegExp(source, flags).exec(text); return { match: m ? [...m] : null }; };
  const list = Array.from({ length: 300 }, (_, i) => ({ v: `/s${i}.js` })), spec = parsePageSpec({ what: 'tag', tag: 'script', read: 'src', op: 'matches', value: 'nope' });
  setPatternRunner(slowly);
  try {
    const clock = tagClock();
    for (let i = 0; i < 5; i++) assert.equal(judgePage(spec, { tags: { count: 300, list }, clock }).passed, false);
    assert.equal(ran, 300, 'the next looks ran none again');
    ran = 0; assert.equal(judgePage({ ...spec, value: 's0' }, { tags: { count: 300, list } }).passed, true); assert.equal(ran, 1);
    ran = 0; ms = 60; const from = Date.now(), r = judgePage({ ...spec, op: 'notMatches' }, { tags: { count: 300, list } });
    assert.deepEqual([r.passed, r.over], [false, true]); assert.match(r.note, /took too long to run/); assert.ok(Date.now() - from < 3500 && ran < 60, `${ran}`);
  } finally { setPatternRunner((source, flags, text) => { const m = new RegExp(source, flags).exec(text); return { match: m ? [...m] : null }; }); }
});
test('a page full of tags is read up to a limit', () => {
  const read = inPage('<script></script>'.repeat(20).replaceAll('><', `>${'a'.repeat(400000)}<`))({ tag: 'script', read: ':text' });
  assert.equal(read.cut, true); assert.ok(read.list.reduce((n, t) => n + t.v.length, 0) <= 4000000);
  const based = inPage(`<base href="https://x.test/${'b'.repeat(300000)}/">${'<script src="a.js"></script>'.repeat(40)}`)({ tag: 'script', read: 'src' });
  assert.equal(based.cut, true); assert.ok(based.list.reduce((n, t) => n + t.v.length + (t.r || '').length, 0) <= 4000000);
  assert.deepEqual(inPage('<base href="https://x.test/p/"><script src="a.js"></script><script src="https://y.test/b.js"></script>')({ tag: 'script', read: 'src' }).list.map(t => t.r), ['https://x.test/p/a.js', undefined]);
});
