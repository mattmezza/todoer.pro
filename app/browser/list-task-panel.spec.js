import { test, expect } from '@playwright/test';
import { listWithTask, button, panel, row, openPanel, failure } from './spa-support.js';

// Keep the service worker from bypassing the simulated details failure.
test.use({ serviceWorkers: 'block' });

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
      const actions = button(details, 'Task actions');
      const close = button(details, 'Close task details');
      const iconCenters = await Promise.all(
        [actions, close].map(async (control) => {
          const icon = await control.locator('svg').boundingBox();
          return icon.y + icon.height / 2;
        }),
      );
      expect(Math.abs(iconCenters[0] - iconCenters[1])).toBeLessThan(0.5);
      await close.click();
      await expect(panel(page)).toHaveCount(0);
    },
  );
  test(
    'inline title and description editing stay separate at ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const task = await listWithTask(page);
      const item = row(page, task.title);
      await item.locator('.task-title').click({ button: 'right' });
      const editor = page.locator('.inline-task-editor');
      await expect(editor.getByLabel('Task title')).toHaveValue(task.title);
      await expect(editor.getByLabel('Task description')).toHaveCount(0);
      await editor.getByLabel('Task title').press('Escape');
      await button(item, 'Actions for ' + task.title).click();
      await button(item, 'Add description').click();
      await expect(editor.getByLabel('Task title')).toHaveCount(0);
      await expect(item.locator('.task-title')).toHaveText(task.title);
      await editor.getByLabel('Task description').fill('Reread instructions');
      await button(editor, 'Save').click();
      await expect(row(page, task.title)).toContainText('Reread instructions');
      await expect(panel(page)).toHaveCount(0);
    },
  );
}
