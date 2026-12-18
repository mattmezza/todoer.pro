import { test, expect } from '@playwright/test';
import { listWithTask, createTask, link, row, button } from './spa-support.js';
for (const width of [390, 1280])
  test(
    'double click completes once and undo reopens the row at ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 810 });
      const task = await listWithTask(page);
      const writes = [];
      page.on('request', (r) => {
        if (r.method() === 'PATCH') writes.push(r.url());
      });
      await link(page, task.title).dblclick();
      await expect(row(page, task.title)).toHaveCount(0);
      expect(writes).toHaveLength(1);
      await button(page, 'Undo').click();
      await expect(row(page, task.title)).toBeVisible();
      await expect(page).toHaveURL(/\/lists\//);
    },
  );
test('editor double clicks leave fields alone and parent completion requires consent', async ({
  page,
}) => {
  const task = await listWithTask(page);
  await createTask(page, { parent_id: task.id });
  await page.reload();
  const title = link(page, task.title);
  await title.click({ button: 'right' });
  await page.getByLabel('Task title', { exact: true }).dblclick();
  await button(page, 'Cancel').click();
  await title.dblclick();
  const dialog = page.getByRole('dialog', { name: 'Complete sub-tasks?' });
  await button(dialog, 'Cancel').click();
  await expect(title).toBeVisible();
});
