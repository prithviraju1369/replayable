describe('cart', () => {
  it('adds a product', () => {
    browser.get('https://shop.example.com/');
    element(by.css('#add')).click();
    verifyBadge('1');
  });

  it('opens the shop', () => {
    browser.get('https://shop.example.com/');
    element(by.css('#menu')).click();
  });
});
