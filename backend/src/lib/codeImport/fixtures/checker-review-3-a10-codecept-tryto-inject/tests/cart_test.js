Feature('Cart');

Scenario('adds a product', async ({ I, cartPage }) => {
  I.amOnPage('/');
  I.click('#add');
  await cartPage.verifyCount(1);
});

Scenario('wishes a product', async ({ I, wishlistPage }) => {
  I.amOnPage('/');
  I.click('#wish');
  await wishlistPage.verifyCount(1);
});
