Feature('Shop');

Scenario('adds to the cart', ({ I, cartPage }) => {
  I.amOnPage('/');
  I.fillField('#qty', '1');
  I.click('#add');
  cartPage.verifyCount('1');
});

Scenario('adds to the wishlist', ({ I, wishlistPage }) => {
  I.amOnPage('/');
  I.click('#wish');
  wishlistPage.verifyCount('1');
});

Scenario('adds two to the cart', ({ I, cartPage }) => {
  I.amOnPage('/');
  I.fillField('#qty', '2');
  I.click('#add');
  cartPage.verifyCount('2');
});
