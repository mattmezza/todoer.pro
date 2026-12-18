import { test, expect } from '@playwright/test';
import {
  listWithTask,
  button,
  panel,
  row,
  openPanel,
  pauseRequest,
  failure,
} from './spa-support.js';
for (const width of [390, 1280]) {
  test(
    'task panel loads one details snapshot and retries at ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const task = await listWithTask(page);
      const endpoint = '**/api/v1/tasks/*/details';
      let reads = 0;
      page.on('request', (r) => {
        if (r.url().endsWith('/details')) reads++;
      });
      await page.route(endpoint, failure, { times: 1 });
      const details = await openPanel(page, task.title);
      await expect(details.getByRole('alert')).toContainText('Service unavailable');
      const slow = await pauseRequest(page, endpoint);
      await button(details, 'Retry').click();
      await slow.started;
      await expect(details.getByLabel('Loading task')).toBeVisible();
      slow.release();
      await expect(details.getByRole('heading', { name: task.title })).toBeVisible();
      expect(reads).toBe(2);
      await button(page, 'Close task details').click();
      await expect(panel(page)).toHaveCount(0);
    },
  );
  test(
    'context edit saves a brief without opening the panel at ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const task = await listWithTask(page);
      await row(page, task.title).locator('.task-title').click({ button: 'right' });
      const editor = page.locator('.inline-task-editor');
      await editor.getByLabel('Task description').fill('Reread instructions');
      await button(editor, 'Save').click();
      await expect(row(page, task.title)).toContainText('Reread instructions');
      await expect(panel(page)).toHaveCount(0);
    },
  );
}
