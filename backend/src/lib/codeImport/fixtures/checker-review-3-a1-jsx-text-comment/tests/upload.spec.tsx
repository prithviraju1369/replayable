import { test, expect } from '@playwright/experimental-ct-react';
import { Upload } from '../src/Upload';

test('shows the accepted files', async ({ mount, page }) => {
  const panel = await mount(
    <Upload>
      /*.pdf and /*.docx are accepted
    </Upload>,
  );
  await expect(panel.locator('.hint')).toBeVisible();
  await panel.locator('#open').click();
  await expect(page.locator('#dialog')).toHaveText('Choose a file');
});

/**
 * Without children the hint is not shown.
 */
test('shows nothing', async ({ mount }) => {
  const panel = await mount(<Upload />);
  await expect(panel.locator('.hint')).toBeHidden();
});
