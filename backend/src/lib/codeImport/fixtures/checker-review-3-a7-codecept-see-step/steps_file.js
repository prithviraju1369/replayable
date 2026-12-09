// in this file you can append custom step methods to 'I' object

module.exports = function () {
  return actor({
    seeCartCount(n) {
      this.see(String(n), '#badge');
    },
  });
};
