import { expect, Page } from '@playwright/test';

export class CartPage {
  constructor(private page: Page) {}

  async verifyCart(count: string) {
    await expect(this.page.locator('#badge')).toHaveText(count);
    await expect(this.page.locator('#total')).toBeVisible();
  }
}
