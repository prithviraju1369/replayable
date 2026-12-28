import test from 'node:test';
import assert from 'node:assert/strict';
import { plainStep, plainTarget, hasElement, spacingSentence } from './stepLabels.js';

const step = (action_type: string, over: Record<string, unknown> = {}) => ({ action_type, value: null, url: null, ...over });

test('a step is said as what it does on the page, not how the element was found', () => {
  assert.equal(plainStep(step('navigate', { url: 'https://shop.example.com/login' })), 'Go to shop.example.com/login');
  assert.equal(plainStep(step('navigate', { url: 'https://shop.example.com/login', value: 'reload' })), 'Reload shop.example.com/login');
  assert.equal(plainStep(step('navigate', { url: 'https://shop.example.com/login', value: 'fresh' })), 'Go to shop.example.com/login');
  assert.deepEqual(['back', 'forward', 'reload'].map(value => plainStep(step('history', { value }))), ['Go back', 'Go forward', 'Reload the page']);
  assert.equal(plainStep(step('click', { locator_value_1: '[data-testid="email"]' })), 'Click “email”');
  assert.equal(plainStep(step('click', { locator_value_1: 'div > span:nth-child(3)', locator_value_2: "//button[normalize-space(.)='Add to cart']" })), 'Click “Add to cart”', 'the words on the page win over a test id or structure');
  assert.equal(plainStep(step('click', { locator_value_1: 'div > span:nth-child(3)' })), 'Click something on the page');
  assert.equal(plainStep(step('fill', { locator_value_1: '[data-testid="email"]', value: '{{USER_EMAIL}}' })), 'Type {{USER_EMAIL}} into “email”');
  assert.equal(plainStep(step('fill', { locator_value_1: '#search', value: 'linen shirt' })), 'Type “linen shirt” into “search”');
  assert.equal(plainStep(step('press', { locator_value_1: '#password', value: 'Enter' })), 'Press Enter');
  assert.equal(plainStep(step('wait-for-url', { value: '/account', url: 'https://shop.example/account' })), 'Wait for the page /account (automatic)');
  assert.equal(plainStep(step('wait-for-url', { value: '/account' })), 'Wait for the page /account', 'one a person added');
  const opens = (url: string) => plainStep(step('navigate', { url }));
  assert.equal(opens('https://shop.example/products?sort=price#top'), 'Go to shop.example/products?sort=price#top');
  assert.equal(opens('https://shop.example/?page=2'), 'Go to shop.example/?page=2');
  assert.equal(opens('https://shop.example/'), 'Go to shop.example');
  assert.equal(opens('https://shop.example/#/cart/items'), 'Go to shop.example/#/cart/items');
  // Only what is known to be harmless is shown with its value; of the rest the name, or nothing.
  for (const [q, said] of [['?ticket=AB12&page=2', '?ticket=…&page=2'], ['?user=ana%40shop.example', '?user=…'], ['?token=abc', '?token=…'], ['?sort=aB3dE5fG7hJ9kL1mN3pQ5rS7', '?sort=…'], ['?eyJhbGciOi', '?…'],
    ['#access_token=abc', '#…'], ['#/reset/9f8a7b', '#…'], ['?a=1&b=2&c=3&d=4&e=5&f=6&g=7&h=8&i=9&j=10&k=11&l=12&m=13&n=14&o=15&p=16', '?…']]) assert.equal(opens(`https://shop.example/in${q}`), `Go to shop.example/in${said}`);
  assert.equal(plainStep(step('select', { locator_value_1: '#size', value: 'Large' })), 'Choose “Large” in “size”');
  assert.equal(plainStep(step('check', { locator_value_1: "//input[@aria-label='Remember me']", value: 'false' })), 'Untick “Remember me”');
  assert.equal(plainStep(step('wait', { value: '1500' })), 'Wait 1.5 seconds');
  assert.equal(plainStep(step('scroll')), 'Scroll the page');
  // The words on the button and the item it sits in, when the recorder kept them: never the name from the code.
  const kept = { visual_check_data: { label: 'Add to cart', within: 'Sauce Labs Backpack' } };
  assert.equal(plainStep(step('click', { locator_value_1: "//button[@data-test='add-to-cart-sauce-labs-backpack']", ...kept })), 'Click “Add to cart” in “Sauce Labs Backpack”');
  assert.equal(plainStep(step('hover', { locator_value_1: '#menu', visual_check_data: { label: 'Products' } })), 'Point at “Products”');
  assert.equal(plainStep(step('click', { locator_value_1: "//button[@data-test='add-to-cart-sauce-labs-backpack']" })), 'Click “add to cart sauce labs backpack”', 'a step recorded before reads as it did');
});

test('a password that was typed is never shown, a variable is', () => {
  assert.equal(plainStep(step('fill', { locator_value_1: '#password', value: 'hunter2', input_type: 'password' })), 'Type a password into “password”');
  assert.equal(plainStep(step('fill', { locator_value_1: '#password', value: '{{PASSWORD}}', input_type: 'password' })), 'Type the saved password into “password”');
  // A value the run makes up is not a saved password, wherever it is typed.
  assert.equal(plainStep(step('fill', { locator_value_1: '#password', value: '{{RANDOM_LETTERS_12}}', input_type: 'password' })), 'Type {{RANDOM_LETTERS_12}} into “password”');
  assert.equal(plainStep(step('fill', { locator_value_1: '#password', value: '{{UNIQUE_TEXT}}', input_type: 'password' })), 'Type {{UNIQUE_TEXT}} into “password”');
  assert.equal(plainStep(step('fill', { locator_value_1: '#birth', value: '{{TODAY_MINUS_18_YEARS}}' })), 'Type {{TODAY_MINUS_18_YEARS}} into “birth”');
  // A name of the person's own that only looks like one stays theirs.
  assert.equal(plainStep(step('fill', { locator_value_1: '#password', value: '{{RANDOM_PASSWORD}}', input_type: 'password' })), 'Type the saved password into “password”');
});

test('checks say what should be true', () => {
  assert.equal(plainStep(step('assert-text-visible', { locator_value_1: 'h1.page-title', value: 'Welcome back' })), 'Check that the page says “Welcome back”');
  assert.equal(plainStep(step('assert-text-not-visible', { value: 'Out of stock' })), 'Check that the page does not say “Out of stock”');
  assert.equal(plainStep(step('assert-element-visible', { locator_value_1: '[data-testid="cart-badge"]' })), 'Check that “cart badge” is shown');
  assert.equal(plainStep(step('assert-element-visible', { locator_value_1: '.x', value: 'Order placed' })), 'Check that “Order placed” is shown');
  assert.equal(plainStep(step('assert-url-contains', { value: '/checkout' })), 'Check that the address contains /checkout');
  assert.equal(plainStep(step('assert-network-request', { value: JSON.stringify({ urlPattern: '/api/session', method: 'POST', checks: [{ field: 'status', op: 'equals', value: 200 }] }) })), 'Check that the page sends “session” to the server and it works (code 200)');
  assert.equal(plainStep(step('assert-network-request', { value: JSON.stringify({ urlPattern: '/api/cart', method: 'GET', checks: [{ field: 'status', op: 'equals', value: 200 }, { field: 'responseBody', op: 'contains', value: 'sku' }] }) })), 'Check that the page asks the server for “cart” and it works (code 200), and 1 more');
  assert.equal(plainStep(step('assert-network-request', { value: JSON.stringify({ urlPattern: '/api/track' }) })), 'Check that the page contacts the server about “track”');
  assert.equal(plainStep(step('assert-network-not-called', { value: JSON.stringify({ urlPattern: '/api/pay', method: 'POST' }) })), 'Check it never happens that the page sends “pay” to the server');
  assert.equal(plainStep(step('assert-network-request', { value: 'not json' })), 'Check that the page contacts the server');
  // A check from code that reads one of several says which ("nth": "next" at a later cy.wait); a recorded one reads as before.
  const notified = (over: Record<string, unknown>) => plainStep(step('assert-network-request', { value: JSON.stringify({ urlPattern: '/notifications*', method: 'GET', checks: [], ...over }) }));
  assert.equal(notified({ glob: 'code', since: 'start', occurrence: 2 }), 'Check that the page asks the server for “notifications”, the 2nd time');
  assert.equal(notified({ glob: 'code', occurrence: 4, checks: [{ field: 'status', op: 'equals', value: 200 }] }), 'Check that the page asks the server for “notifications”, the 4th time and it works (code 200)');
  assert.equal(notified({ glob: 'code', occurrence: -1 }), 'Check that the page asks the server for “notifications”, the last time');
  for (const over of [{ occurrence: 2 }, { glob: 'code' }, { glob: 'code', occurrence: 'all' }, { glob: 'code', occurrence: 0 }]) assert.equal(notified(over), 'Check that the page asks the server for “notifications”', JSON.stringify(over));
  // "Compare values…": the relation, by the names the values were given.
  assert.equal(plainStep(step('assert-compare', { value: JSON.stringify({ left: { kind: 'element', label: 'Total', locators: ['#t'] }, op: 'equals', as: 'number', right: [{ kind: 'element', label: 'Subtotal', locators: ['#s'] }, { kind: 'element', label: 'Discount', locators: ['#d'], sign: '-' }, { kind: 'value', label: '1', value: '1' }] }) })), 'Check that Total is Subtotal − Discount + 1');
  assert.equal(plainStep(step('assert-compare', { value: JSON.stringify({ left: { kind: 'element', label: 'Results', locators: ['#r'] }, op: 'equals', right: [{ kind: 'list', agg: 'count', label: 'cards', locators: ['#c'], items: { selector: 'li' } }] }) })), 'Check that Results is how many cards there are');
  // "Wait for an email": what it waits for and what it keeps; never the mailbox.
  assert.equal(plainStep(step('email', { value: JSON.stringify({ mailbox: 'imaps://qa@shop.com:hunter22@imap.shop.com', to: '{{UNIQUE_EMAIL}}', subject: 'Your code', checks: [{ kind: 'body', op: 'contains', value: 'code' }], remember: [{ name: 'CODE', from: 'body', pattern: '\\d{6}' }] }) })), 'Wait for an email to {{UNIQUE_EMAIL}} with “Your code” in its subject (and check 1 thing about it), remembering CODE');
  assert.equal(plainStep(step('email', { value: JSON.stringify({ mailbox: '{{MAILBOX}}' }) })), 'Wait for an email');
  // "Looks the same as last time": the part by its own words, the page when the step has no element.
  assert.equal(plainStep(step('assert-looks-same', { locator_value_1: '#card', value: JSON.stringify({ target: 'card “Linen shirt”', ignore: ['#clock'], strictness: 'normal' }) })), 'Check that card “Linen shirt” looks the same as last time, 1 part left out');
  assert.equal(plainStep(step('assert-looks-same', { value: JSON.stringify({ ignore: [], strictness: 'exact' }) })), 'Check that the page looks the same as last time');
  assert.equal(plainStep(step('assert-looks-same', { locator_value_1: '[data-testid="hero"]', value: '' })), 'Check that hero looks the same as last time');
  // A step from code: the page from top to bottom, how much of it the code lets differ; parts left out of a scan.
  assert.equal(plainStep(step('assert-looks-same', { value: JSON.stringify({ target: '', ignore: [], strictness: 'normal', whole: true, mayDiffer: { share: 0.02 } }) })), 'Check that the page from top to bottom looks the same as last time, up to 2% may differ');
  assert.equal(plainStep(step('assert-looks-same', { locator_value_1: '#card', value: JSON.stringify({ target: 'card “Linen shirt”', ignore: ['#clock'], strictness: 'normal', whole: true, mayDiffer: { share: 0.0025 } }) })), 'Check that card “Linen shirt” looks the same as last time, up to 0.25% may differ, 1 part left out');
  assert.equal(plainStep(step('assert-looks-same', { value: JSON.stringify({ ignore: [], mayDiffer: { share: 0 } }) })), 'Check that the page looks the same as last time, nothing may differ');
  assert.equal(plainStep(step('assert-accessible', { value: JSON.stringify({ standard: 'wcag21aa', failOn: 'critical', ignore: ['iframe', '[data-sonner-toaster]', '.ad', '#a', '#b'] }) })), 'Check the accessibility of the page, 5 parts left out');
  assert.equal(plainStep(step('assert-accessible', { value: JSON.stringify({ standard: 'wcag22aa', failOn: 'serious', target: 'dialog “Pay”', ignore: ['.ad'] }) })), 'Check the accessibility of dialog “Pay”, 1 part left out');
  assert.equal(plainStep(step('assert-accessible', { value: JSON.stringify({ standard: 'wcag21aa', failOn: 'serious', known: [] }) })), 'Check the accessibility of the page');
  // Set by a person on the test page (APP-SIDE.md features 13 and 15).
  assert.equal(plainStep(step('assert-accessible', { value: JSON.stringify({ standard: 'wcag21aa', failOn: 'serious', bestPractice: true, ignore: ['#chat', '.toast'], partNames: { '#chat': 'the chat window' } }) })), 'Check the accessibility of the page, 2 parts left out');
  assert.equal(plainStep(step('assert-accessible', { value: JSON.stringify({ standard: 'wcag21aa', bestPractice: false }) })), 'Check the accessibility of the page');
  assert.equal(plainStep(step('assert-looks-same', { value: JSON.stringify({ target: '', ignore: [], strictness: 'normal', whole: true, mayDiffer: { share: 0.02 } }) })), 'Check that the page from top to bottom looks the same as last time, up to 2% may differ');
});

test('a kind this page does not know is named, never blank', () => {
  assert.equal(plainStep(step('something-new')), 'something-new');
  assert.equal(plainStep(step('visual-check', { visual_check_data: { label: 'Order summary card' } })), 'Check that “Order summary card” matches its Figma design');
  assert.equal(plainTarget(step('click', { locator_value_1: '#btn-pay' })), 'btn-pay');
  assert.equal(plainTarget(step('click', {})), null);
});

test('a step of the whole page has no element to speak of; one recorded on an element, or from code, has', () => {
  assert.equal(hasElement({ locator_value_1: null }), false, 'Scroll the page down 1500 px');
  assert.equal(hasElement({ locator_value_1: '  ' }), false);
  assert.equal(hasElement({ locator_value_1: '#zone' }), true);
  assert.equal(hasElement({ locator_value_3: "//div[@id='x']" }), true);
  assert.equal(hasElement({ code: { locator: { kind: 'css', value: '#a' } } }), true);
});

// Review of 2026-12-07 (R1, R2, Q6): a step's plain name says what it checks and nothing of its settings.
test('plain names: every rule of a page-health check, no standard on an accessibility check, a spacing check by its two parts', () => {
  assert.equal(plainStep(step('assert-page-health', { value: JSON.stringify({ rules: [{ kind: 'errors' }, { kind: 'images' }] }) })), 'Check that the page is healthy: no errors on the page and every image loaded');
  assert.equal(plainStep(step('assert-page-health', { value: JSON.stringify({ rules: [{ kind: 'errors' }] }) })), 'Check that the page is healthy: no errors on the page');
  assert.equal(plainStep(step('assert-accessible', { value: JSON.stringify({ standard: 'wcag21aa', failOn: 'serious', known: [], frames: true }) })), 'Check the accessibility of the page');
  const between = { label: 'the button “Remove” → the button “Add to cart”', expectedH: 395, element1Text: 'Remove', element2Text: 'Add to cart', element1Label: 'the button “Remove”', element2Label: 'the button “Add to cart”', element1Selector: "//button[@data-test='remove']", element2Selector: "//button[@data-test='add']" };
  assert.equal(plainStep(step('spacing-check', { visual_check_data: between })), 'Check the space between “Remove” and “Add to cart”');
  assert.equal(spacingSentence({ mode: 'padding', element1Text: 'Thank you for your order!', element2Text: '', element2Label: 'the box “checkout complete container”' }), 'Check the space around “Thank you for your order!” inside the box “checkout complete container”');
  assert.equal(spacingSentence({ mode: 'padding', element1Text: 'Thank you for your order!' }), 'Check the space around “Thank you for your order!” inside its box');
  // A check made on the test page from two selectors: the name its selector gives, never the selector itself.
  assert.equal(spacingSentence({ element1Selector: '[data-testid="total"]', element2Selector: '#pay' }), 'Check the space between “total” and “pay”');
  assert.equal(spacingSentence(null), 'Check the space between two parts of the page');
});

test('is it on the page at all, of a text and of a thing', () => {
  assert.equal(plainStep(step('assert-page', { value: JSON.stringify({ what: 'text', op: 'absent', value: 'Settings' }) })), 'Check that “Settings” is not on the page at all');
  assert.equal(plainStep(step('assert-page', { value: JSON.stringify({ what: 'text', op: 'present', value: 'Settings' }) })), 'Check that “Settings” is on the page (shown or hidden)');
  assert.equal(plainStep(step('assert-element-has', { locator_value_1: 'div.t', value: JSON.stringify({ target: 'the text “Settings”', rules: [{ kind: 'state', name: 'absent' }] }) })), 'Check that the text “Settings” is not on the page at all');
});
