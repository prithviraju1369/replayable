const { Given, Then } = require('@cucumber/cucumber');
const { expect } = require('@playwright/test');

Given('I open the product {word}', async function (code) {
  await this.page.goto(`https://shop.example.com/p/${code}`);
});

Then('the price is shown', async function () {
  await expect(this.page.locator('#price')).toBeVisible();
});

Then('the price is hidden', async function () {
  await expect(this.page.locator('#price')).toBeHidden();
});
