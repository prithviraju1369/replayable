import { test } from 'node:test';
import { strictEqual } from 'node:assert/strict';
import { chromium } from 'playwright';

test('adds a product', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('https://shop.example.com/');
  await page.click('#add');
  await page.waitForSelector('#badge');
  strictEqual(await page.textContent('#badge'), '1');
  await browser.close();
});
