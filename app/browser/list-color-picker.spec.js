import { test, expect } from '@playwright/test';
import { login, button, unique, write } from './spa-support.js';
for (const width of [390, 1280])
  test(
    'list color suggestion, custom color and emoji persist at ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 810 });
      await login(page);
      const space = await write(page, 'workspaces', { title: unique() });
      await write(page, 'lists', {
        workspace_id: space.id,
        title: 'Blue',
        color: '#4e89f7',
      });
      await page.goto('/space/' + space.id);
      const next = page.waitForResponse('**/list-color-suggestion');
      await button(page.getByRole('main'), 'Add list').click();
      const suggested = (await (await next).json()).color;
      expect(suggested).not.toBe('#4e89f7');
      const form = page.getByRole('dialog');
      await expect(form.getByLabel('List name')).toBeFocused();
      const color = form.getByLabel('Color', { exact: true });
      await expect(color).toBeHidden();
      await form.getByLabel('List name').fill('Color test');
      await form.getByText('Customize list', { exact: true }).click();
      await expect(color).toHaveValue(suggested);
      const purple = button(form, 'Purple');
      await purple.click();
      await expect(purple).toHaveAttribute('aria-pressed', 'true');
      await expect(color).toHaveValue('#8b67f7');
      await button(form, 'Pin').click();
      await expect(form.getByLabel('Emoji (optional)')).toHaveValue('📌');
      await color.fill('#14b8a6');
      await form.getByLabel('Emoji (optional)').fill('🛒');
      await button(form, 'Create list').click();
      const heading = page.locator('main h1 button');
      await expect(heading).toBeVisible();
      await page.reload();
      const mark = page.locator('.list-header-color');
      await expect(mark).toHaveText('🛒');
      await heading.click();
      await expect(color).toHaveValue('#14b8a6');
      await expect(form.getByLabel('Emoji (optional)')).toHaveValue('🛒');
      await form.getByLabel('Emoji (optional)').fill('');
      await button(form, 'Save').click();
      await expect(form).toHaveCount(0);
      await expect(mark).toHaveText('');
      await expect(mark.locator('svg')).toBeVisible();
    },
  );
