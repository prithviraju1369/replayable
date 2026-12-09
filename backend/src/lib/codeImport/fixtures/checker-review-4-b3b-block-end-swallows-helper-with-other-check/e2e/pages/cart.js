const { expect } = require('@playwright/test');

const hasNote = (t) => /\(/.test(t);

async function verifyTotal(page, total) {
  await expect(page.locator('#total')).toHaveText(total);
}

const noNote = (t) => /\)/.test(t);

module.exports = { hasNote, noNote, verifyTotal };
