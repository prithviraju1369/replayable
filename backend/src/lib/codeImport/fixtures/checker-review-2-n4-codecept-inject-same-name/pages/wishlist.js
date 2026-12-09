const { I } = inject();

module.exports = {
  verifyCount(n) {
    I.see(n, '#wishbadge');
  },
};
