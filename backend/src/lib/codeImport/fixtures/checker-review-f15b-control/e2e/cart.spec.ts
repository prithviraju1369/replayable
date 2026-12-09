import { test, expect } from '@playwright/test';
const TRAILING_SLASHES = new RegExp("/*$");

test('adds products', async ({ page }) => {
  await page.goto('https://shop.example.com/'.replace(TRAILING_SLASHES, '/'));
  await page.click('#add');
  await expect(page.locator('#badge')).toHaveText('1');
});
