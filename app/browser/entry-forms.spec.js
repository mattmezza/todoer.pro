import { test, expect } from '@playwright/test';
import { login, button, unique, failure } from './spa-support.js';
for (const width of [390, 1280])
  test(
    'entity editors preserve drafts after a save failure at ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 810 });
      await login(page, '/spaces');
      await button(page.getByRole('main'), 'Add space').click();
      const dialog = page.getByRole('dialog', { name: 'Add a new space' });
      const name = unique();
      const title = dialog.getByLabel('Space name');
      await title.fill(name);
      await dialog.getByLabel('Description').fill('First line\nSecond line');
      await page.route('**/api/v1/organization/spaces', failure, { times: 1 });
      await button(dialog, 'Create space').click();
      await expect(dialog.getByRole('alert')).toContainText('Service unavailable');
      await expect(title).toHaveValue(name);
      await expect(dialog.getByLabel('Description')).toHaveValue(
        'First line\nSecond line',
      );
      expect(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBeTruthy();
      await button(dialog, 'Create space').click();
      await expect(page.getByRole('heading', { name: '@' + name })).toBeVisible();
    },
  );
