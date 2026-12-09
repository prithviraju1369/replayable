import { test, expect } from '@playwright/experimental-ct-react';
import { HelpPanel } from '../src/HelpPanel';

test('shows the upload hint', async ({ mount, page }) => {
  const panel = await mount(<HelpPanel>Drop files such as docs/*.pdf here</HelpPanel>);
  await expect(panel.locator('.hint')).toHaveText('Drop files such as docs/*.pdf here');
  await panel.locator('#open').click();
  await expect(page.locator('#dialog')).toBeVisible();
});

/** The panel without children. */
test('shows nothing', async ({ mount }) => {
  const panel = await mount(<HelpPanel />);
  await expect(panel.locator('.hint')).toBeHidden();
});
