Feature('Cart');

Scenario('adds a product', ({ I }) => {
  I.addProduct();
  I.seeElement('#checkout');
});
