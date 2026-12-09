const assert = require('node:assert');

async function badgeIs(tab, expected) {
  const text = await tab.$eval('#badge', (el) => el.textContent);
  assert.strictEqual(text.trim(), expected);
}

module.exports = { badgeIs };
