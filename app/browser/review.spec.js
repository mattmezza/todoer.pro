import { test, expect } from '@playwright/test';
import { createTask, login, pauseRequest, unique, write } from './spa-support.js';

test('Review keeps its list scope and date range as sections change', async ({
  page,
}) => {
  await login(page);
  const workspace = await write(page, 'workspaces', { title: unique() });
  const list = await write(page, 'lists', {
    workspace_id: workspace.id,
    title: unique(),
  });
  const finished = await createTask(page, { list_id: list.id });
  const scheduled = await createTask(page, { list_id: list.id });
  const { today, timezone } = await (
    await page.request.get('/api/v1/review?range=today')
  ).json();
  await write(
    page,
    'tasks/' + finished.id,
    { revision: finished.revision, complete: true },
    'PATCH',
  );
  await write(
    page,
    'tasks/' + scheduled.id + '/placement',
    {
      revision: scheduled.revision,
      date: today,
      timezone,
    },
    'PUT',
  );

  await page.goto('/review?list=' + list.reference);
  const plot = page.getByRole('img', { name: /Completed tasks by day/ });
  await expect(plot).toBeVisible();
  const views = page.getByRole('navigation', { name: 'Review sections' });
  await views.getByRole('link', { name: 'Upcoming' }).click();
  await expect(page.getByRole('link', { name: scheduled.title })).toBeVisible();
  await views.getByRole('link', { name: 'Overdue' }).click();
  await expect(page.getByRole('heading', { name: 'Overdue trend' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('list')).toBe(list.reference);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Upcoming commitments' })).toBeVisible();
  await views.getByRole('link', { name: 'Progress' }).click();
  const pending = await pauseRequest(page, '**/api/v1/review?*range=custom*');
  await page.getByLabel('Date range').selectOption('custom');
  await pending.started;
  await page.getByLabel('From', { exact: true }).fill(today);
  await page.getByLabel('Through', { exact: true }).fill(today);
  pending.release();
  await expect(plot).toBeVisible();
  await expect(page.getByLabel('From', { exact: true })).toHaveValue(today);
  await page.getByRole('button', { name: 'Apply dates' }).click();
  await expect(plot).toBeVisible();
  await page.getByText('Daily counts').click();
  await expect(page.locator('.review-workspace tbody tr')).toHaveCount(1);

  await page.setViewportSize({ width: 320, height: 740 });
  expect(
    await page
      .locator('.review-workspace')
      .evaluate((node) => node.scrollWidth - node.clientWidth),
  ).toBe(0);
});
