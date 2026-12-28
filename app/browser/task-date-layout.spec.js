import { test, expect } from '@playwright/test';
import { button, createTask, login, row, unique, write } from './spa-support.js';

test.use({ serviceWorkers: 'block' });

async function checkDateBounds(item, metadataSelector, dateSelector) {
  await expect(item.locator(metadataSelector).locator(dateSelector)).toHaveCount(2);
  const fits = await item.evaluate(
    (element, { metadataSelector, dateSelector }) => {
      const metadata = element.querySelector(metadataSelector);
      const bounds = metadata.getBoundingClientRect();
      const row = element.getBoundingClientRect();
      return [...metadata.querySelectorAll(dateSelector)].every((date) => {
        const range = document.createRange();
        range.selectNodeContents(date);
        return [...range.getClientRects()].every(
          (line) =>
            line.left >= Math.max(bounds.left, row.left) - 1 &&
            line.right <= Math.min(bounds.right, row.right) + 1,
        );
      });
    },
    { metadataSelector, dateSelector },
  );
  expect(fits).toBe(true);
}

test('planned and due dates fit in task and subtask rows on narrow screens', async ({
  page,
}) => {
  await login(page, '/today');
  const { from: date } = await (
    await page.request.get('/api/v1/timeline?range=today')
  ).json();
  const space = await write(page, 'workspaces', { title: unique() });
  const list = await write(page, 'lists', { workspace_id: space.id, title: 'Planning' });
  const task = await createTask(page, { list_id: list.id });
  const child = await createTask(page, { list_id: list.id, parent_id: task.id });
  const { list_id: inbox } = await (await page.request.get('/api/v1/inbox')).json();
  const inboxTask = await createTask(page, { list_id: inbox });
  for (const item of [task, child, inboxTask]) {
    const current = await (
      await page.request.get(`/api/v1/tasks/${item.id}/schedule`)
    ).json();
    const due = {
      kind: 'timed',
      local: date + 'T12:15:00',
      timezone: 'America/Argentina/ComodRivadavia',
    };
    await write(
      page,
      `tasks/${item.id}/schedule`,
      {
        revision: current.task_revision,
        schedule: { ...current.schedule, planned: { kind: 'date', date }, due },
      },
      'PUT',
    );
    if (item !== inboxTask)
      await write(page, `tasks/${item.id}/comments`, { body: 'Review' });
  }
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto('/lists/' + list.id);
  await button(page, 'Toggle sub-tasks for ' + task.title).click();
  for (const item of [task, child])
    await checkDateBounds(row(page, item.title), '.task-row-meta', ':scope > span');

  await button(page, 'List actions').click();
  await button(page, 'Switch to columns').click();
  for (const item of [task, child])
    await checkDateBounds(row(page, item.title), '.task-row-meta', ':scope > span');

  await page.goto('/inbox');
  await checkDateBounds(row(page, inboxTask.title), '.inbox-meta', 'time');

  await page.goto('/today');
  await checkDateBounds(row(page, task.title), '.planning-row-meta', '.planning-date');
});
