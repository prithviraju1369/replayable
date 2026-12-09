import { expect, Page } from '@playwright/test';

export class CartPage {
  constructor(private page: Page) {}

  async verifyCount(count: string) {
    await expect(this.page.locator('#cartbadge')).toHaveText(count);
  }
}
