const { test, expect } = require('@playwright/test');
const { verifyTotal } = require('./pages/cart');

test('shows the total', async ({ page }) => {
  await page.goto('https://shop.example.com/');
  await page.click('#add');
  await expect(page.locator('#badge')).toHaveText('1');
  await verifyTotal(page, '$10');
});
