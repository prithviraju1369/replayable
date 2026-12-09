import { expect } from '@playwright/test';

export class CheckoutPage {
  constructor(page) {
    this.page = page;
  }

  async confirm() {
    await this.page.click('#confirm');
    await expect(this.page.locator('#done')).toHaveText('Thank you');
  }
}
