import { test, expect } from '@playwright/test';
import { button, login, unique, write } from './spa-support.js';

test('mobile list and confirmation dialogs stay centered within the viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  const space = await write(page, 'workspaces', { title: unique() });
  await page.goto(`/space/${space.id}`);
  await button(page.locator('#main'), 'Add list').click();
  const dialog = page.getByRole('dialog', { name: 'Add a new list' });
  await expect(dialog).toBeVisible();
  await expect
    .poll(async () => {
      const bounds = await dialog.boundingBox();
      return Math.abs(bounds.y + bounds.height / 2 - 422);
    })
    .toBeLessThan(3);
  expect((await dialog.boundingBox()).height).toBeLessThanOrEqual(828);
  await button(dialog, 'Close').click();
  await page.goto('/lists/groceries');
  await button(page, 'List actions').click();
  await button(page, 'Archive list…').click();
  const confirmation = page.getByRole('dialog', { name: 'Archive list?' });
  await expect(confirmation).toBeVisible();
  await expect
    .poll(async () => {
      const bounds = await confirmation.boundingBox();
      return Math.abs(bounds.y + bounds.height / 2 - 422);
    })
    .toBeLessThan(3);
  await button(confirmation, 'Cancel').click();
});
