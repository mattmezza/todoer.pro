import { test, expect } from '@playwright/test';
import { login, button, pauseRequest } from './spa-support.js';

// Keep the pending options request under the page's network handler.
test.use({ serviceWorkers: 'block' });

for (const width of [390, 1280])
  test(
    'quick capture accepts typing and closes while options load at ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await login(page);
      const options = await pauseRequest(page, '**/api/v1/capture/options');
      await button(page, 'Capture a task…').click();
      await options.started;
      const dialog = page.getByRole('dialog');
      const destination = dialog.getByLabel('Destination').locator('option:checked');
      await expect(destination).toHaveText('Inbox');
      const input = dialog.getByLabel('Task', { exact: true });
      await input.fill('Check travel +errands');
      await expect(input).toHaveValue('Check travel +errands');
      expect(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBeTruthy();
      await page.keyboard.press('Escape');
      options.release();
      await expect(dialog).toHaveCount(0);
      await button(page, 'Capture a task…').click();
      await expect(destination).toHaveText('Inbox');
      await expect(dialog.locator('.tag-pill')).toContainText('errands');
      await expect(input).toHaveValue('Check travel +errands');
    },
  );

test('a late default cannot undo an explicit Keep adding choice', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 710 });
  await login(page);
  const options = Promise.withResolvers();
  await page.route('**/api/v1/capture/options', async (route) => {
    await options.promise;
    await route.fulfill({
      json: { preferences: { repeat_capture: false, smart_enabled: false } },
    });
  });
  await button(page, 'Capture a task…').click();
  const dialog = page.getByRole('dialog');
  const repeat = dialog.getByLabel('Keep adding');
  await dialog.getByLabel('Task', { exact: true }).fill('Check travel +errands');
  await expect(dialog.locator('.tag-pill')).toBeVisible();
  await repeat.check();
  options.resolve();
  await expect(dialog.locator('.tag-pill')).toHaveCount(0);
  await expect(repeat).toBeChecked();
  await button(dialog, 'Add task').click();
  await expect(dialog.getByLabel('Task', { exact: true })).toHaveValue('');
  await expect(repeat).toBeChecked();
});
