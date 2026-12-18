import { test, expect } from '@playwright/test';
import {
  listWithTask,
  row,
  link,
  button,
  write,
  unique,
  navigate,
} from './spa-support.js';

test('an incoming revision does not overwrite the current draft or silently lose the other edit', async ({
  page,
}) => {
  const task = await listWithTask(page);
  const mine = unique(),
    other = unique();
  await link(page, task.title).click({ button: 'right' });
  const title = page.getByLabel('Task title', { exact: true });
  await title.fill(mine);
  await write(
    page,
    'tasks/' + task.id,
    { title: other, revision: task.revision },
    'PATCH',
  );
  const editor = page.locator('.inline-task-editor');
  const retry = button(editor, 'Use latest revision with my draft');
  await expect(retry).toBeVisible();
  await expect(title).toHaveValue(mine);
  await button(editor, 'Save').click();
  await expect(page.locator('.task-row-error')).toBeVisible();
  await expect(title).toHaveValue(mine);
  await retry.click();
  await button(editor, 'Save').click();
  await expect(link(page, mine)).toBeVisible();
  await page.reload();
  await expect(link(page, mine)).toBeVisible();
});
test('task trash and restore preserve sub-tasks and sanitized descriptions', async ({
  page,
}) => {
  const task = await listWithTask(page);
  const child = unique();
  await write(page, 'capture', {
    list_id: task.list_id,
    tasks: [{ title: child, parent_id: task.id }],
  });
  await write(
    page,
    'tasks/' + task.id,
    {
      revision: task.revision,
      description: '**Safe** <script>window.injected=true</script>',
    },
    'PATCH',
  );
  await page.reload();
  const item = row(page, task.title);
  await expect(item.locator('strong')).toHaveText('Safe');
  expect(await page.evaluate(() => window.injected)).toBeUndefined();
  await item.getByLabel('Actions for ' + task.title).click();
  await button(item, 'Move to trash…').click();
  await button(page.getByRole('dialog'), 'Move to trash').click();
  await expect(item).toHaveCount(0);
  await navigate(page, '/trash');
  const deleted = page.locator('main article').filter({ hasText: task.title });
  await button(deleted, 'Restore').click();
  await expect(deleted).toHaveCount(0);
  await page.goBack();
  await link(page, task.title).click();
  await expect(link(page, child)).toBeVisible();
});
