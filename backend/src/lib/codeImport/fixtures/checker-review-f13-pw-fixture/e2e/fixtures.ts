import { test as base, expect, Page } from '@playwright/test';

export const test = base.extend<{ shop: Page }>({
  shop: async ({ page }, use) => {
    await page.goto('https://shop.example.com/');
    await expect(page.locator('#welcome')).toHaveText('Welcome');
    await use(page);
  },
});
export { expect };
