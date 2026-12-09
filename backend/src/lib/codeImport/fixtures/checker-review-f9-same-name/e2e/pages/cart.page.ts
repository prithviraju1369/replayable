import { expect, Page } from '@playwright/test';

export class CartPage {
  constructor(private page: Page) {}

  async verify(count: string) {
    await expect(this.page.locator('#badge')).toHaveText(count);
  }
}
