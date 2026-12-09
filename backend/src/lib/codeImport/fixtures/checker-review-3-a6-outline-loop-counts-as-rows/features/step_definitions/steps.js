const { Given, When, Then } = require('@cucumber/cucumber');
const { expect } = require('@playwright/test');

Given('I open the shop', async function () {
  await this.page.goto('https://shop.example.com/');
});

When('I add {int} products', async function (n) {
  for (let i = 0; i < n; i++) await this.page.click('#add');
});

Then('the badge shows {int}', async function (n) {
  await expect(this.page.locator('#badge')).toHaveText(String(n));
});

Then('the menu links are shown', async function () {
  for (const id of ['#home', '#shop', '#cart']) await expect(this.page.locator(id)).toBeVisible();
});
