import { test, expect } from '@playwright/test';
import { ProductsPage } from './pages/products.page';

test('lists all products', async ({ page }) => {
  const products = new ProductsPage(page);
  await page.goto('https://shop.example.com/');
  await products.openAll();
  await expect(page.locator('.product')).toHaveCount(30);
});
