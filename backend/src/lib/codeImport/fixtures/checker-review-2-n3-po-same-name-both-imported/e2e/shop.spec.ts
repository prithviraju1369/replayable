import { test } from '@playwright/test';
import { CartPage } from './pages/cart.page';
import { WishlistPage } from './pages/wishlist.page';

test('adds to the cart', async ({ page }) => {
  const cart = new CartPage(page);
  await page.goto('https://shop.example.com/');
  await page.fill('#qty', '1');
  await page.click('#add');
  await cart.verifyCount('1');
});

test('adds to the wishlist', async ({ page }) => {
  const wishlist = new WishlistPage(page);
  await page.goto('https://shop.example.com/');
  await page.click('#wish');
  await wishlist.verifyCount('1');
});

test('adds two to the cart', async ({ page }) => {
  const cart = new CartPage(page);
  await page.goto('https://shop.example.com/');
  await page.fill('#qty', '2');
  await page.click('#add');
  await cart.verifyCount('2');
});
