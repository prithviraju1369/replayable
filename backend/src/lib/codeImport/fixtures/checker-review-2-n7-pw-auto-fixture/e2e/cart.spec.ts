import { test, expect } from './fixtures';

test('adds a product', async ({ page }) => {
  await page.goto('https://shop.example.com/');
  await page.click('#add');
  await expect(page.locator('#badge')).toHaveText('1');
});
