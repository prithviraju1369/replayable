Feature('Cart');

Scenario('adds a product', ({ I }) => {
  I.amOnPage('/');
  I.click('#add');
  I.seeCartCount(1);
  I.seeInTitle('Shop');
});
