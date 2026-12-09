import { expect, Page } from '@playwright/test';

export class LoginPage {
  constructor(private page: Page) {}

  async verify() {
    await expect(this.page.locator('form#login')).toBeVisible();
  }
}
