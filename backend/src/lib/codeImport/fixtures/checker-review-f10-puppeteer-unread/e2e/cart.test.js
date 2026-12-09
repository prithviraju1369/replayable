const puppeteer = require('puppeteer');
const { badgeIs } = require('../test-utils/checks');

describe('cart', () => {
  let browser, page;
  beforeAll(async () => { browser = await puppeteer.launch(); page = await browser.newPage(); });
  afterAll(async () => { await browser.close(); });

  it('adds a product', async () => {
    await page.goto('https://shop.example.com/');
    await page.click('#add');
    await badgeIs(page, '1');
    expect(await page.title()).toBe('Shop');
  });
});
