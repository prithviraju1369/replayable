import { test, expect } from './fixtures';

test('adds products', async ({ shop }) => {
  await shop.click('#add');
  await expect(shop.locator('#badge')).toHaveText('1');
});
