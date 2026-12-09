import { Page } from '@playwright/test';

export class ProductsPage {
  constructor(private page: Page) {}

  async seeMore() {
    await this.page.click('#see-more');
  }

  async openAll() {
    await this.seeMore();
    await this.seeMore();
  }
}
