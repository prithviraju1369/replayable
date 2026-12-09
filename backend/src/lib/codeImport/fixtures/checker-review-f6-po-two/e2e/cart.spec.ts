import { test } from '@playwright/test';
import { CartPage } from './pages/cart.page';

test('adds products', async ({ page }) => {
  const cart = new CartPage(page);
  await page.goto('https://shop.example.com/');
  await page.click('#add');
  await cart.verifyCart('1');
});
