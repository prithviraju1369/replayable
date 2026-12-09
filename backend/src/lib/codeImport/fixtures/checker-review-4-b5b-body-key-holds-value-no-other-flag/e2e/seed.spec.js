const { test, expect } = require('@playwright/test');
const { openTab } = require('./helpers');

test('shows the orders', async ({ page, request }) => {
  await request.post('https://shop.example.com/api/seed', { data: { orders: 2 } });
  await page.goto('https://shop.example.com/account');
  await openTab(page, 'orders');
  await expect(page.locator('#count')).toHaveText('2');
});
