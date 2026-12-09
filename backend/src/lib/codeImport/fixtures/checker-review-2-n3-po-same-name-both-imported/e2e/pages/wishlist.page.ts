import { expect, Page } from '@playwright/test';

export class WishlistPage {
  constructor(private page: Page) {}

  async verifyCount(count: string) {
    await expect(this.page.locator('#wishbadge')).toHaveText(count);
  }
}
