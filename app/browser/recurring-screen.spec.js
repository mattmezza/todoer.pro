import { login } from './spa-support.js';
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const headers = { Authorization: 'Bearer local-integration-token-not-for-production' };

test('recurring screen links to the task and preserves pause and resume controls', async ({
  page,
  request,
}) => {
  const api = async (path, data) => {
    const response = await request.post(`/api/v1${path}`, {
      data,
      headers: { ...headers, 'Idempotency-Key': randomUUID() },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  const space = await api('/workspaces', { title: `Recurrence ${randomUUID()}` });
  const list = await api('/lists', { workspace_id: space.id, title: 'Routines' });
  const title = `Recurring task ${randomUUID()}`;
  const [task] = await api('/capture', { list_id: list.id, tasks: [{ title }] });
  await api(`/tasks/${task.id}/series`, {
    revision: task.revision,
    spec: {
      rule: { kind: 'daily', interval_days: 1 },
      start_local: '2030-05-01T10:00:00',
      timezone: 'Europe/Zurich',
    },
  });
  await login(page, '/recurring');
  const row = page.locator('.recurring-series-list li').filter({ hasText: title });
  await expect(row.getByRole('link', { name: title })).toBeVisible();
  await expect(row).toContainText('Every day · Active');
  await row.getByRole('button', { name: 'Pause' }).click();
  await expect(row).toContainText('Every day · Paused');
  await row.getByRole('link', { name: title }).click();
  await expect(page.getByRole('region', { name: 'Task schedule' })).toContainText(
    'Recurring · Paused',
  );
  await page.getByRole('button', { name: 'Task details', exact: true }).click();
  await expect(page.getByRole('tabpanel')).toContainText('Recurring · Paused');
  await expect(page.getByRole('tabpanel')).toContainText('Every day · Due date');
  await expect(page.getByRole('button', { name: 'Repeat this task' })).toHaveCount(0);

  await page.goto('/recurring');
  await row.getByRole('button', { name: 'Resume' }).click();
  await expect(row).toContainText('Every day · Active');
  await row.getByRole('link', { name: title }).click();
  await expect(page.locator('[data-task-page]')).toHaveAttribute('data-task-id', task.id);
  await expect(page.getByRole('region', { name: 'Task schedule' })).toContainText(
    'Recurring · Active',
  );
});

test('a planned series can be started from a task and edited from Recurring', async ({
  page,
  request,
}) => {
  const title = `Planned routine ${randomUUID()}`;
  const captured = await request.post('/api/v1/capture', {
    data: { list_id: 'inbox', tasks: [{ title }] },
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
  });
  expect(captured.ok(), await captured.text()).toBe(true);
  const [task] = await captured.json();
  const get = async (path) => {
    const response = await request.get(`/api/v1${path}`, { headers });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  const taskDetails = (id = task.id) => get(`/tasks/${id}/details`);

  await login(page, `/tasks/${task.id}`);
  expect((await taskDetails()).recurrence).toBeNull();
  await page.getByRole('button', { name: 'Task details', exact: true }).click();
  await page.getByRole('button', { name: 'Repeat this task' }).click();
  const repeat = page.getByRole('dialog', { name: 'Repeat this task' });
  await repeat.getByRole('radio', { name: 'Planned' }).check();
  await expect(repeat.getByLabel('Due time (optional)')).toHaveCount(0);
  await repeat.getByLabel('First occurrence').fill('2030-05-01');
  await repeat.getByRole('button', { name: 'Start recurring series' }).click();
  await expect(repeat).toBeHidden();
  const date = { kind: 'date', date: '2030-05-01' };
  await expect(page.getByRole('tabpanel')).toContainText('Recurring · Active');
  await expect(page.getByRole('tabpanel')).toContainText('Every day · Planned date');
  expect(await taskDetails()).toMatchObject({
    schedule: { schedule: { planned: date, due: null } },
    recurrence: { state: 'active', schedule_on: 'planned' },
  });

  await page.goto('/recurring');
  const row = page.locator('.recurring-series-list li').filter({ hasText: title });
  await expect(row).toContainText('Every day · Active · Planned date');
  await row.getByRole('button', { name: 'Edit dates' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit recurring dates' });
  await expect(edit.getByRole('radio', { name: 'Planned' })).toBeChecked();
  await edit.getByRole('radio', { name: 'Both' }).check();
  await edit.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(edit).toBeHidden();
  await expect(row).toContainText('Every day · Active · Planned and due dates');
  const first = await taskDetails();
  expect(first).toMatchObject({
    schedule: { schedule: { planned: date, due: date } },
    recurrence: { state: 'active', schedule_on: 'both' },
  });

  const response = await request.patch(`/api/v1/tasks/${task.id}`, {
    data: { revision: first.task.revision, complete: true },
    headers,
  });
  expect(response.ok(), await response.text()).toBe(true);
  const series = await get('/recurring');
  const next = series.find((item) => item.task.title === title).task;
  expect(next.id).not.toBe(task.id);
  const nextDate = { kind: 'date', date: '2030-05-02' };
  expect(await taskDetails(next.id)).toMatchObject({
    schedule: { schedule: { planned: nextDate, due: nextDate } },
    recurrence: { state: 'active', schedule_on: 'both' },
  });
  await page.reload();
  await row.getByRole('button', { name: 'Edit dates' }).click();
  await edit.getByRole('radio', { name: 'Due' }).check();
  await edit.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(edit).toBeHidden();
  expect(await taskDetails(next.id)).toMatchObject({
    schedule: { schedule: { planned: null, due: nextDate } },
    recurrence: { state: 'active', schedule_on: 'due' },
  });
  expect(await taskDetails()).toMatchObject({
    schedule: { schedule: { planned: date, due: date } },
    recurrence: { state: null, schedule_on: 'both' },
  });
  await page.goto(`/tasks/${task.id}`);
  await expect(page.getByRole('region', { name: 'Task schedule' })).toContainText(
    'Recurring · Past occurrence',
  );
});

test('Repeat shows all date modes up front and can plan on the due date on mobile', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const result = await request.post('/api/v1/capture', {
    data: { list_id: 'inbox', tasks: [{ title: 'Water the herbs' }] },
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
  });
  expect(result.ok(), await result.text()).toBe(true);
  const [task] = await result.json();
  await login(page, '/tasks/' + task.id);
  const schedule = page.getByRole('region', { name: 'Task schedule' });
  await schedule.getByRole('button', { name: 'Repeat', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Repeat this task' });
  const modes = dialog.getByRole('group', { name: 'On each repeat' });
  for (const name of ['Due', 'Planned', 'Both']) {
    await expect(modes.getByRole('radio', { name })).toBeInViewport({ ratio: 1 });
  }
  await expect(modes.getByRole('radio', { name: 'Due' })).toBeChecked();
  await modes.getByRole('radio', { name: 'Both' }).check();
  await expect(modes).toContainText('Plan each occurrence for the day it’s due.');
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByLabel('First occurrence').fill('2030-07-14');
  await dialog.getByLabel('Due time (optional)').fill('10:30');
  await dialog.getByRole('button', { name: 'Start recurring series' }).click();
  await expect(dialog).toBeHidden();
  await expect(schedule).toContainText('Every day · Planned and due dates');
  await expect(schedule.getByRole('button', { name: 'Repeat', exact: true })).toHaveCount(
    0,
  );
  const details = await request.get('/api/v1/tasks/' + task.id + '/details', { headers });
  expect(await details.json()).toMatchObject({
    schedule: {
      schedule: {
        planned: { kind: 'date', date: '2030-07-14' },
        due: { kind: 'timed', local: '2030-07-14T10:30:00' },
      },
    },
    recurrence: { schedule_on: 'both' },
  });
});
