import { test } from '@playwright/test';
import { CheckoutPage } from '../pages/checkout.page.js';
import { createCartFlow } from '../flows/cart.flow.js';

test('confirms on the checkout page', async ({ page }) => {
  const checkout = new CheckoutPage(page);
  await page.goto('https://shop.example.com/checkout');
  await checkout.confirm();
});

test('confirms through the cart', async ({ page }) => {
  const cart = createCartFlow({ checkout: new CheckoutPage(page) });
  await page.goto('https://shop.example.com/cart');
  await cart.confirm();
});
