async function openTab(page, name) {
  await page.evaluate((n) => window.showTab(n), name);
}

module.exports = { openTab };
