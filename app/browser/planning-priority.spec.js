import { test, expect } from '@playwright/test';
import { login, write, createTask, button, failure } from './spa-support.js';

test.use({ serviceWorkers: 'block' });

test('Plan opens at the current hour and its completion control offers Undo', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date('2026-12-28T15:15:00Z'));
  await login(page);
  const task = await createTask(page);
  await write(
    page,
    `tasks/${task.id}/placement`,
    {
      date: '2026-12-28',
      time: '15:15',
      timezone: 'UTC',
      revision: task.revision,
    },
    'PUT',
  );
  await page.route('**/api/v1/plan?*', async (route) => {
    const response = await route.fetch();
    const report = await response.json();
    await route.fulfill({
      response,
      json: {
        ...report,
        entries: report.entries.filter((entry) => entry.task.id === task.id),
      },
    });
  });
  await page.goto('/plan');
  const shell = page.locator('.calendar-shell');
  const now = shell.locator('.calendar-now');
  await expect(now).toBeInViewport();
  const scroll = await shell.evaluate((element) => element.scrollTop);
  expect(scroll).toBeGreaterThan(600);
  const check = page.locator(`[data-task-id="${task.id}"] [data-completion-control]`);
  const toast = page.locator('.spa-toast');
  await check.click();
  await expect(check).toHaveAttribute('aria-pressed', 'true');
  await expect(toast).toContainText('Completed');
  await button(toast, 'Undo').click();
  await expect(check).toHaveAttribute('aria-pressed', 'false');
  await check.click();
  await expect(check).toHaveAttribute('aria-pressed', 'true');
  await check.click();
  await expect(toast).toContainText('Reopened');
  await button(toast, 'Undo').click();
  await expect(check).toHaveAttribute('aria-pressed', 'true');
});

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
  await expect(page.getByRole('link', { name: tasks[4].title })).toBeVisible();
  const selected = page
    .locator('.calendar-all-day[data-current-period] .calendar-event')
    .filter({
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
  await page.locator('.calendar-filters summary').click();
  await page.getByRole('combobox', { name: 'Priority' }).selectOption('0');
  await expect(selected).toHaveCount(1);
  await expect(page.getByRole('link', { name: tasks[0].title })).toHaveAttribute(
    'data-priority',
    '0',
  );
  await button(page, 'Next').click();
  await expect(selected).toHaveCount(0);
  await page.goBack();
  await expect(selected).toHaveCount(1);
  await button(page, 'Month').click();
  await expect(
    page.locator('[data-current-period] .calendar-month-day:not(.outside-month)'),
  ).toHaveCount(31);
  await expect(
    page.locator('[data-current-period] .calendar-month-day.outside-month'),
  ).toHaveCount(4);
  await page.goBack();
  await expect(page.locator('.calendar-day-track[data-current-period]')).toHaveCount(1);
});

test('calendar drop changes the day and time and Undo restores both', async ({
  page,
}) => {
  await login(page);
  const task = await createTask(page);
  await write(
    page,
    `tasks/${task.id}/placement`,
    {
      date: '2026-10-26',
      priority: 1,
      timezone: 'UTC',
      revision: task.revision,
    },
    'PUT',
  );
  await page.goto('/plan?view=custom&from=2026-10-26&to=2026-10-27');
  const card = page.locator(`.calendar-event[data-task-id="${task.id}"]`);
  await expect(card).toBeVisible();
  const slot = page
    .locator('.calendar-day-track[data-calendar-date="2026-10-27"] .calendar-hour-slot')
    .nth(10);
  await card.dragTo(slot, { targetPosition: { x: 18, y: 5 } });
  await expect(card).toHaveClass(/calendar-timed-event/);
  await expect(card.locator('..')).toHaveAttribute('data-calendar-date', '2026-10-27');
  await expect(card.getByRole('link')).toHaveAttribute('title', `10:00 · ${task.title}`);
  await button(page, 'Undo').click();
  await expect(card).not.toHaveClass(/calendar-timed-event/);
  await expect(card.locator('../..')).toHaveAttribute('data-calendar-date', '2026-10-26');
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

test('Today aligns the timezone and centers the empty-state add action', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1274, height: 720 });
  await page.route('**/api/v1/timeline?*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), entries: [] } });
  });
  await login(page, '/today?tz=Europe%2FZurich');

  const timezone = page.getByTitle('Temporarily change timezone');
  const priorities = button(page, 'All priorities');
  const tasks = page.getByRole('region', { name: 'Planned tasks' });
  const heading = tasks.getByRole('heading', { name: 'No planned tasks for this range' });
  const add = button(tasks, 'Add a task');
  await expect(heading).toBeVisible();
  const zoneBox = await timezone.boundingBox();
  const priorityBox = await priorities.boundingBox();
  expect(
    Math.abs(zoneBox.y + zoneBox.height / 2 - (priorityBox.y + priorityBox.height / 2)),
  ).toBeLessThan(1);

  for (const width of [1274, 320]) {
    await page.setViewportSize({ width, height: 720 });
    const headingBox = await heading.boundingBox();
    const addBox = await add.boundingBox();
    expect(
      Math.abs(headingBox.x + headingBox.width / 2 - (addBox.x + addBox.width / 2)),
    ).toBeLessThan(1);
    expect(addBox.height).toBeGreaterThanOrEqual(44);
  }
  await timezone.click();
  await expect(page.getByLabel('View in timezone')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await add.click();
  await expect(page.getByRole('dialog', { name: /Add to/ })).toBeVisible();
});

test('a narrow calendar keeps its week when changing layout and opens a compact month day', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await login(page);
  const date = '2027-06-16';
  const task = await createTask(page, { metadata: { planned_date: date } });
  let loads = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/v1/plan') loads++;
  });
  await page.goto('/plan?view=week&date=' + date);
  const entry = page.locator('.calendar-event[data-task-id="' + task.id + '"]');
  await expect(entry).toBeInViewport();
  const allDay = button(page, 'All day');
  await allDay.click();
  await expect(entry).toBeHidden();
  await allDay.click();
  await expect(entry).toBeVisible();
  const requests = loads;
  await button(page, 'Agenda').click();
  await expect(page.locator('[data-current-period] .calendar-agenda')).toContainText(
    task.title,
  );
  await expect(page).toHaveURL(/view=agenda/);
  expect(loads).toBe(requests);
  const day = page.locator('[data-current-period] [data-calendar-date="' + date + '"]');
  const count = await day.locator('.calendar-event').count();
  expect(count).toBeGreaterThan(0);
  await day.getByRole('button', { name: /Add task on/ }).click();
  const dialog = page.getByRole('dialog', { name: /Add to/ });
  await expect(dialog.getByLabel('Task title')).toBeFocused();
  await button(dialog, 'Cancel').click();
  await button(page, 'Month').click();
  const target = day.locator('.calendar-month-date');
  await expect(target).toHaveAccessibleDescription(
    count === 1 ? '1 task' : count + ' tasks',
  );
  await expect(target.locator('.calendar-month-count')).toBeVisible();
  await target.click();
  await expect(page).toHaveURL(/view=day&date=2027-06-16/);
  await expect(entry).toBeInViewport();
  await expect(page.locator('.calendar-day-track[data-current-period]')).toHaveCount(1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
});

test('Today and Plan agree on the start time of a timed task', async ({ page }) => {
  await login(page);
  const task = await createTask(page);
  const date = new Date().toISOString().slice(0, 10);
  await write(
    page,
    'tasks/' + task.id + '/placement',
    { revision: task.revision, date, time: '14:25', timezone: 'UTC' },
    'PUT',
  );
  await page.goto('/today?tz=UTC');
  const item = page.locator('[data-planning-task="' + task.id + '"]');
  await expect(item.locator('time')).toHaveText('14:25');
  await expect(item.locator('time')).toHaveAttribute('datetime', date + 'T14:25');
  await page.goto('/plan?view=agenda&date=' + date);
  await expect(item.locator('.agenda-time')).toHaveText('14:25');
});
