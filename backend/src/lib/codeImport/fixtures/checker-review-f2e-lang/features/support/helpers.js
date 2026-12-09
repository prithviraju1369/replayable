const { expect } = require('@playwright/test');

async function badgeShows(page, n) {
  await expect(page.locator('#badge')).toHaveText(n);
}

module.exports = { badgeShows };
