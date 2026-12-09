const assert = require('assert');
const { I } = inject();

module.exports = {
  async verifyCount(n) {
    assert.equal(await I.grabTextFrom('#wishes'), String(n));
  },
};
