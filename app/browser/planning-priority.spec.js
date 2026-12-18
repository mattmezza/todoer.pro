import { test, expect } from '@playwright/test';
import { login, write, createTask, row, button, failure } from './spa-support.js';
test('calendar preserves priority order, filters, dates and the selected view across Back', async ({
  page,
}) => {
  await login(page);
  const date = '2026-10-27';
  const tasks = [];
  for (const priority of [3, 0, 4, 1]) {
    const task = await createTask(page);
    tasks[priority] = task;
    await write(
      page,
      'tasks/' + task.id + '/placement',
      { date, priority, timezone: 'UTC', revision: task.revision },
      'PUT',
    );
  }
  await page.goto('/plan?view=day&date=' + date);
  const ids = [0, 1, 3, 4].map((i) => tasks[i].id);
  await expect(row(page, tasks[4].title)).toBeVisible();
  const selected = page.locator('.spa-entry').filter({
    hasText: new RegExp(
      tasks
        .filter(Boolean)
        .map((t) => t.title)
        .join('|'),
    ),
  });
  expect(
    await selected.evaluateAll((rows) => rows.map((row) => row.dataset.taskId)),
  ).toEqual(ids);
  await page.getByLabel('Priority').selectOption('0');
  await expect(selected).toHaveCount(1);
  await expect(row(page, tasks[0].title).locator('.task-title')).toHaveAttribute(
    'data-priority',
    '0',
  );
  await button(page, 'Next').click();
  await expect(selected).toHaveCount(0);
  await page.goBack();
  await expect(selected).toHaveCount(1);
  await button(page, 'Month').click();
  await expect(page.locator('.spa-date')).toHaveCount(31);
  await page.goBack();
  await expect(page.locator('.spa-date')).toHaveCount(1);
});
test('Today filter failures preserve prior data, retry and support Back', async ({
  page,
}) => {
  await login(page, '/today');
  const content = page.locator('[data-workbench-content]');
  await expect(content).toBeVisible();
  const previous = await content.innerText();
  await page.route('**/api/v1/timeline?*', failure, { times: 1 });
  const ranges = page.getByRole('navigation', { name: 'Date ranges' });
  await ranges.getByText('Tomorrow', { exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Service unavailable');
  expect(await content.innerText()).toBe(previous);
  await button(page, 'Retry').click();
  await expect(content).toHaveAttribute('aria-busy', 'false');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.goBack();
  await expect(ranges.getByText('Today', { exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
});
