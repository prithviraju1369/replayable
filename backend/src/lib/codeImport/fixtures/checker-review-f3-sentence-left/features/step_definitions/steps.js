const { Given, When, Then } = require('@cucumber/cucumber');
const { badgeShows } = require('../support/helpers');

Given('I open the shop', async function () {
  await this.page.goto('https://shop.example.com/');
  await this.page.evaluate(() => window.localStorage.setItem('tour', 'seen'));
  await badgeShows(this.page, '0');
});

When('I add a product', async function () {
  await this.page.click('#add');
});

Then('the badge shows {string}', async function (n) {
  await badgeShows(this.page, n);
});
