const assert = require('assert');
const { I } = inject();

module.exports = {
  async verifyCount(n) {
    await tryTo(() =>
      I.click('#dismiss-tooltip')); assert.equal(await I.grabTextFrom('#badge'), String(n));
  },
};
