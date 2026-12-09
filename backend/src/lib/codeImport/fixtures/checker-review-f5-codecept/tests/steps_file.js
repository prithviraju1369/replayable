// in this file you can append custom step methods to 'I' object

module.exports = function () {
  return actor({
    addProduct: function () {
      this.amOnPage('/');
      this.click('#add');
      this.see('1', '#badge');
    },
  });
};
