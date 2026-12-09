exports.config = {
  tests: './tests/*_test.js',
  helpers: { Playwright: { url: 'https://shop.example.com', browser: 'chromium' } },
  include: { I: './steps_file.js', cartPage: './pages/cart.js', wishlistPage: './pages/wishlist.js' },
  name: 'shop',
};
