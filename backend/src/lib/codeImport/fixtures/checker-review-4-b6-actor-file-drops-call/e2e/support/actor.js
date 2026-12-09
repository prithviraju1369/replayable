const { expect } = require('@playwright/test');

class Shopper {
  constructor(page) { this.page = page; }

  async seeBadge(n) {
    await expect(this.page.locator('#badge')).toHaveText(n);
  }
}

const actor = (page) => new Shopper(page);

module.exports = { actor };
