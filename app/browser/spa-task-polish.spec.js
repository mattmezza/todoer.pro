import { expect, test } from '@playwright/test';
import { button, createTask, login } from './spa-support.js';

test.use({ serviceWorkers: 'block' });

test('task actions align on narrow and wide layouts when AI and storage are available', async ({
  page,
}) => {
  await login(page);
  const task = await createTask(page);
  await page.route('**/api/v1/assist/status', (route) =>
    route.fulfill({ json: { enabled: true } }),
  );
  await page.route('**/api/v1/tasks/*/discussion', (route) =>
    route.fulfill({
      json: { can_write: true, storage_enabled: true, files: [], comments: [] },
    }),
  );
  await page.goto('/tasks/' + task.id);
  const child = button(page, 'Add sub-task');
  const breakdown = button(page, 'AI breakdown…');
  const attach = button(page, 'Attach file');
  const comment = page.locator('.discussion-composer > summary');
  await expect(breakdown).toBeVisible();
  await expect(attach).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const row = await page.locator('.task-checklist-actions').boundingBox();
    const left = await child.boundingBox();
    const right = await breakdown.boundingBox();
    expect(left.y).toBeCloseTo(right.y, 0);
    expect(left.x + left.width).toBeLessThan(right.x);
    expect(right.x + right.width).toBeCloseTo(row.x + row.width, 0);
    for (const action of [attach, comment]) {
      const box = await action.boundingBox();
      expect(box.x).toBeCloseTo(left.x, 0);
      expect(box.height).toBe(left.height);
      for (const prop of ['font-size', 'font-weight', 'padding', 'gap', 'color']) {
        await expect(action).toHaveCSS(
          prop,
          await child.evaluate(
            (el, key) => getComputedStyle(el).getPropertyValue(key),
            prop,
          ),
        );
      }
    }
  }
  const chooser = page.waitForEvent('filechooser');
  await attach.click();
  await chooser;
  await breakdown.click();
  await expect(page.getByRole('dialog', { name: 'Break down task' })).toBeVisible();
});
