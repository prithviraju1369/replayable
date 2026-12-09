Feature('Shop');

Scenario('adds a product', async ({ I }) => {
  I.amOnPage('/');
  const banner = await tryTo(() => I.seeElement('#cookie-banner'));
  if (banner) I.click('#cookie-accept');
  I.click('#add');
  I.see('1', '#badge');
});
