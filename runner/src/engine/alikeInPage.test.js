// "The ones like it" on pages as they are built (each found by a bug review of 2026-12-26, or a case it must not break).
// What cannot be told apart is refused ('?'), never guessed: a total of the wrong things would pass unseen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { alikeInPage } from './alikeInPage.js';

const card = (inner, more = '') => `<div class="card${more}">${inner}</div>`, price = (n, more = '') => `<span class="price${more}">${n}</span>`;
const row = (cells, attrs = '') => `<tr${attrs}>${cells}</tr>`, me = (html) => html.replace(/>/, ' id=t>');
const CASES = {
  'a column, without head and foot': [`<table><thead><tr><th>N<th>P</thead><tbody>${row('<td>a<td id=t>1')}${row('<td>b<td>2')}</tbody><tfoot><tr><td>Total<td>3</tfoot></table>`, '1|2'],
  'a column whose head is a row like the others': [`<table>${row('<th>N<th>P')}${row('<td>a<td id=t>1')}${row('<td>b<td>2')}</table>`, '1|2'],
  'merged cells before it': [`<table>${row('<td>a<td>q<td id=t>1')}${row('<td colspan=2>m<td>2')}${row('<td>b<td>q<td>3')}</table>`, '1|2|3'],
  'a cell over two rows before it': [`<table>${row('<td rowspan=2>a<td id=t>1')}${row('<td>2')}${row('<td>b<td>3')}</table>`, '1|2|3'],
  'every other row has a class': [`<table>${row('<td>a<td id=t>1')}${row('<td>b<td>2', ' class=odd')}${row('<td>c<td>3')}${row('<td>d<td>4', ' class=odd')}</table>`, '1|2|3|4'],
  'a total row': [`<table>${row('<td>a<td class=p id=t>1')}${row('<td>b<td class=p>2')}${row('<td>all<td class=p>3', ' class=total')}</table>`, '1|2'],
  'a link in a cell': [`<table>${row('<td><a id=t>x</a><td>1')}${row('<td><a>y</a><td>2')}</table>`, 'x|y'],
  'a badge on one card': [card(`<h3>a</h3>${me(price('$1'))}`) + card(`<b class=badge>new</b>${price('$2')}`), '$1|$2'],
  'a badge and no names': [card('<div id=t>$1</div>') + card('<div>Sale!</div><div>$2</div>'), '?'],
  'an old price under the same name': [card(me(price('$10'))) + card(price('$30') + price('$20')), '?'],
  'an old price under a name more': [card(me(price('$10'))) + card(price('$30', ' old') + price('$20')), '$10|$20'],
  'a price with a name more': [card(me(price('$10'))) + card(price('$20', ' sale')), '$10|$20'],
  'an old price without a name': [card('<p><i id=t>$10</i></p>') + card('<p><i>$30</i> <i>$20</i></p>'), '?'],
  'names made by a build': ['<div class="Card_root__a1B2c"><i class="Card_price__x9Y" id=t>1</i></div><div class="Card_root__a1B2c Card_sale__zz1"><b class="Card_tag__q1">S</b><i class="Card_price__x9Y">2</i></div>', '1|2'],
  'a menu with a menu in it': ['<ul><li><a id=t>Home</a><li><a>Shop</a><ul><li><a>Shoes</a><li><a>Hats</a></ul><li><a>About</a></ul>', 'Home|Shop|About'],
  'two sections': [`<section>${card(me(price(1))) + card(price(2))}</section><section>${card(price(3)) + card(price(4))}</section>`, '1|2|3|4'],
  'two sections, one card in the first': [`<section>${card(me(price(1)))}</section><section>${card(price(3)) + card(price(4))}</section>`, '1|3|4'],
  'rows of a grid': ['<div class=row><div class="col-6"><p class=price id=t>1</p></div><div class="col-6"><p class=price>2</p></div></div><div class=row><div class="col-6"><p class=price>3</p></div><div class="col-6"><p class=price>4</p></div></div>', '1|2|3|4'],
  'the basket at the top has a price too': [`<header><div class=basket>${price(9)}</div></header><main>${card(me(price(1))) + card(price(2))}</main>`, '1|2'],
  'a menu, and the footer': ['<nav><ul><li class=item><a id=t>A</a><li class="item is-active"><a>B</a><li class=item><a>C</a></ul></nav><footer><ul><li class=item><a>Z</a></ul></footer>', 'A|B|C'],
  'links with one more beside them': ['<nav><a class=nav-link id=t>A</a><a class="nav-link active">B</a><a class=nav-link>C</a><a class=btn>Sign up</a></nav>', 'A|B|C'],
  'a total line in a list': ['<ul><li class=row><i class=p id=t>1</i><li class=row><i class=p>2</i><li class="row total"><i class=p>3</i></ul>', '1|2'],
  'one more wrapper in one card': [card(`<div class=body>${me(price(1))}</div>`) + card(`<i class=ribbon>x</i><div class=body>${price(2)}</div>`) + card(`<div class=body><div class=deal>${price(3)}</div></div>`), '1|2|3'],
  'words side by side in one line': [card('<i>From</i><i id=t>$1</i><i>per night</i>') + card('<i>From</i><i>$2</i><i>per night</i>'), '$1|$2'],
  'cards without names': ['<main><div><h3>a</h3><p id=t>1</p></div><div><h3>b</h3><p>2</p></div><div><h3>c</h3><p>3</p></div></main>', '1|2|3'],
  'a card that is hidden': [card(me(price(1))) + `<div class=card style="display:none">${price(5)}</div>` + card(price(2)), '1|2'],
  'a card without a price': [card(me(price(1))) + card('<h3>Sold out</h3>') + card(price(2)), '1|2'],
  'a list itself': ['<ul><li id=t>a<li>b<li>c</ul>', 'a|b|c'],
  'one alone': ['<main><h1 id=t>Title</h1><p>text</p></main>', 'Title'],
  'elements with their own insides': ['<div id=h></div><script>for(const n of [1,2,3]){const c=document.createElement("x-card");h.append(c);c.attachShadow({mode:"open"}).innerHTML="<i class=price>"+n+"</i>"}</script>', '1|2|3', () => document.querySelector('x-card').shadowRoot.querySelector('i')],
  'all of them inside one': ['<div id=h></div><script>h.attachShadow({mode:"open"}).innerHTML="<div class=c><b>1</b></div><div class=c><b>2</b></div><div class=c><b>3</b></div>"</script>', '1|2|3', () => document.querySelector('#h').shadowRoot.querySelector('b')],
};
test('the ones like it are found in tables, cards and lists, or refused', async (t) => {
  const b = await chromium.launch();
  try {
    const p = await b.newPage();
    for (const [name, [html, want, at]] of Object.entries(CASES)) await t.test(name, async () => {
      await p.setContent(`<!doctype html><body>${html}`);
      const el = await p.evaluateHandle(at || (() => document.getElementById('t')));
      const got = await el.evaluate(new Function(`return (el) => { const r = (${alikeInPage})(el); return r.items ? r.items.map(e => e.innerText.trim()).join('|') : '?'; }`)());
      assert.equal(got, want);
    });
  } finally { await b.close(); }
});
