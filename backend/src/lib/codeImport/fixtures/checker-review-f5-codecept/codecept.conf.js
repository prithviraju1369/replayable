exports.config = {
  tests: './tests/*_test.js',
  helpers: { Playwright: { url: 'https://shop.example.com', browser: 'chromium' } },
  include: { I: './tests/steps_file.js' },
};
