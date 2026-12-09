import { test } from '@playwright/test';
import { CartPage } from './pages/cart.page';

test('adds a product', async ({ page }) => {
  const cart = new CartPage(page);
  await page.goto('https://shop.example.com/');
  await page.click('#add');
  await cart.verify('1');
});

test('adds two products', async ({ page }) => {
  const cart = new CartPage(page);
  await page.goto('https://shop.example.com/');
  await page.click('#add');
  await page.click('#add');
  await cart.verify('2');
});
