import { test, expect } from '@playwright/test';
import { listWithTask, button, panel, row, openPanel, failure } from './spa-support.js';
for (const width of [390, 1280]) {
  test(
    'task panel loads one details snapshot and retries at ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const task = await listWithTask(page);
      const endpoint = '**/api/v1/tasks/*/details';
      let reads = 0;
      // Keep one interceptor installed across both requests. Replacing a
      // one-shot route can let Chromium send the retry before it is paused.
      const { promise: paused, resolve: release } = Promise.withResolvers();
      await page.route(endpoint, async (route) => {
        if (++reads === 1) return failure(route);
        await paused;
        await route.continue();
      });
      const details = await openPanel(page, task.title);
      await expect(details.getByRole('alert')).toContainText('Service unavailable');
      const retry = page.waitForRequest(endpoint);
      await button(details, 'Retry').click();
      await retry;
      await expect(details.getByLabel('Loading task')).toBeVisible();
      release();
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
