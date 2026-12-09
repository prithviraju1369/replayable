import { test as base, expect } from '@playwright/test';

type Fixtures = { shopUrl: string; noPageErrors: void };

export const test = base.extend<Fixtures>({
  shopUrl: async ({}, use) => {
    await use('https://shop.example.com/');
  },
  noPageErrors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await use();
    expect(errors).toEqual([]);
  }, { auto: true }],
});

export { expect };
