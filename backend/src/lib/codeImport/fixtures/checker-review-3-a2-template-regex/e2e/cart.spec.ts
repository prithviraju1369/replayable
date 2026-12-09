import { test, expect } from '@playwright/test';

const HIDE = `
/* the cookie banner covers the badge
#cookies { display: none }
`;
const files = /\/*\.pdf$/;
const label = (n: number) => `${n > 1 ? `${n} items /* many` : '1 item'}`;

test('adds products', async ({ page }) => {
  await page.goto('https://shop.example.com/');
  await page.addStyleTag({ content: HIDE });
  await page.click('#add');
  await expect(page.locator('#badge')).toHaveText(label(1));
  await expect(page.locator('#file')).toHaveText(files);
});

/**
 * Removing empties the cart.
 */
test('removes products', async ({ page }) => {
  await page.goto('https://shop.example.com/');
  await page.click('#remove');
  await expect(page.locator('#badge')).toBeHidden();
});
