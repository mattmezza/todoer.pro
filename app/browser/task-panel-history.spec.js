import { test, expect } from '@playwright/test';
import {
  listWithTask,
  openPanel,
  button,
  panel,
  row,
  createTask,
} from './spa-support.js';
for (const width of [390, 1280])
  test(
    'open, switch, dismiss and restore a panel in one history entry at ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 810 });
      const first = await listWithTask(page);
      const second = await createTask(page);
      await page.reload();
      const background = page.locator('#task-list');
      await expect(row(page, second.title)).toBeVisible();
      const handle = await background.elementHandle();
      const count = await page.evaluate(() => history.length);
      const details = await openPanel(page, first.title);
      await expect(details.getByRole('heading', { name: first.title })).toBeVisible();
      await expect(page).toHaveURL(/\?task=/);
      if (width > 1000) {
        await openPanel(page, second.title);
        await expect(details.getByRole('heading', { name: second.title })).toBeVisible();
      }
      expect(await page.evaluate(() => history.length)).toBe(count + 1);
      await button(page, 'Close task details').click();
      await expect(panel(page)).toHaveCount(0);
      await page.goForward();
      await expect(panel(page)).toBeVisible();
      expect(await handle.evaluate((el) => el.isConnected)).toBe(true);
    },
  );
