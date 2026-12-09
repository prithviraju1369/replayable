import { test, expect } from '@playwright/test';

async function badgeShows(page, n) {
  await expect(page.locator('#badge')).toHaveText(n);
}

test('adds products', async ({ page }) => {
  await page.goto('https://shop.example.com/');
  await page.click('#add');
  await badgeShows(page, '1');
  await page.click('#add');
  await badgeShows(page, '2');
});
