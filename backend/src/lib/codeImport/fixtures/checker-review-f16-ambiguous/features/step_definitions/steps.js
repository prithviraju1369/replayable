const { Given, When, Then, defineParameterType } = require('@cucumber/cucumber');
const { expect } = require('@playwright/test');

defineParameterType({ name: 'color', regexp: /red|blue/ });

Given('I open the shop', async function () {
  await this.page.goto('https://shop.example.com/');
});

When('I add a product', async function () {
  await this.page.click('#add');
});

When('I pick {color} shirt', async function (c) {
  await this.page.click(`#shirt-${c}`);
});

When('I pick {int} shirt', async function (n) {
  await this.page.click(`#size-${n}`);
});

Then('the badge shows {string}', async function (n) {
  await expect(this.page.locator('#badge')).toHaveText(n);
});
