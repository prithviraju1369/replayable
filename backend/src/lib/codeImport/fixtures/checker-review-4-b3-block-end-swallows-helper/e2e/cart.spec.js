const { test } = require('@playwright/test');
const { verifyTotal } = require('./pages/cart');

test('shows the total', async ({ page }) => {
  await page.goto('https://shop.example.com/');
  await page.click('#add');
  await verifyTotal(page, '$10');
});
