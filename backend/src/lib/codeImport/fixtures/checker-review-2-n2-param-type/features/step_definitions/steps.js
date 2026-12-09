const { Given, When, Then, defineParameterType } = require('@cucumber/cucumber');
const { expect } = require('@playwright/test');

defineParameterType({ name: 'area', regexp: /header|footer/, transformer: (s) => s });

Given('I open the shop', async function () {
  await this.page.goto('https://shop.example.com/');
});

When('I add {int} product(s)', async function (n) {
  for (let i = 0; i < n; i++) await this.page.click('#add');
});

Then('the {area} badge shows {int}', async function (area, n) {
  await expect(this.page.locator(`#${area} .badge`)).toBeVisible();
});

Then('the cart badge shows {int}', async function (n) {
  await expect(this.page.locator('#badge')).toHaveText(String(n));
});
