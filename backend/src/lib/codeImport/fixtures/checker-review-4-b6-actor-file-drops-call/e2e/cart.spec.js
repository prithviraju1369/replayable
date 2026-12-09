const { test } = require('@playwright/test');
const { actor } = require('./support/actor');

test('adds a product', async ({ page }) => {
  const I = actor(page);
  await page.goto('https://shop.example.com/');
  await page.click('#add');
  await I.seeBadge('1');
});
