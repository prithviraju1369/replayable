function verifyBadge(n) {
  expect(element(by.css('#badge')).getText()).toEqual(n);
}
