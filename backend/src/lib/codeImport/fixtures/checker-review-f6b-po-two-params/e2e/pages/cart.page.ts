import { expect, Page, Locator } from '@playwright/test';

export class CartPage {
  constructor(private page: Page) {}

  async verifyBoth(first: Locator, second: Locator, text: string) {
    await expect(first).toHaveText(text);
    await expect(second).toHaveText(text);
  }
}
