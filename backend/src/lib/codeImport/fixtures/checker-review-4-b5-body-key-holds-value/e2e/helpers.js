async function openTab(page, name) {
  await page.click(`#tab-${name}`);
}

module.exports = { openTab };
