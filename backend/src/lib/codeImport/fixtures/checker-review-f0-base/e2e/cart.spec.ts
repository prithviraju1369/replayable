import { test, expect } from '@playwright/test';

test('adds products', async ({ page }) => {
  await page.goto('https://shop.example.com/');
  await page.click('#add');
  await expect(page.locator('#badge')).toHaveText('1');
});
