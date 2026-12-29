import { expect, test } from '@playwright/test';
import {
  button,
  createTask,
  link,
  login,
  navigate,
  pauseRequest,
  unique,
  write,
} from './spa-support.js';

test.use({ serviceWorkers: 'block' });

test('capture closes before the response and shows a pending task in Inbox', async ({
  page,
}) => {
  await login(page);
  const capture = await pauseRequest(page, '**/api/v1/capture');
  const title = unique();
  await button(page, 'Capture a task…').click();
  const dialog = page.getByRole('dialog', { name: 'Add a task' });
  await dialog.getByLabel('Task', { exact: true }).fill(`${title} today p0 +review`);
  await button(dialog, 'Add task').click();
  await capture.started;
  const inbox = page.getByRole('region', { name: 'Inbox tasks' });
  const pending = inbox
    .locator('article.inbox-task.pending-task')
    .filter({ hasText: title });
  const update = await pauseRequest(page, '**/api/v1/inbox?*');
  let node;
  try {
    await expect(dialog).toHaveCount(0);
    await expect(pending).toContainText('Saving');
    await expect(pending.locator('.inbox-meta')).toContainText('Due');
    await expect(pending.locator('.inbox-tag')).toHaveText('+review');
    await expect(pending.locator('[data-completion-control]')).toBeDisabled();
    await expect(link(inbox, title)).toHaveCount(0);
    await expect(page.locator('#pending-captures')).toHaveCount(0);
    await expect(page.getByText('Saving task…', { exact: true })).toHaveCount(0);
    node = await pending.elementHandle();
  } finally {
    capture.release();
  }
  try {
    await update.started;
    await expect(pending).toBeVisible();
    await expect(link(inbox, title)).toHaveCount(0);
  } finally {
    update.release();
  }
  const saved = inbox.locator('article.inbox-task').filter({ has: link(page, title) });
  await expect(saved).toHaveCount(1);
  expect(await saved.evaluate((element, before) => element === before, node)).toBe(true);
  await expect(pending).toHaveCount(0);
});

test('capture shows progress in the queue when its destination is offscreen', async ({
  page,
}) => {
  await login(page, '/recurring');
  const capture = await pauseRequest(page, '**/api/v1/capture');
  const title = unique();
  await page.keyboard.press('q');
  const dialog = page.getByRole('dialog', { name: 'Add a task' });
  await dialog.getByLabel('Task', { exact: true }).fill(title);
  await button(dialog, 'Add task').click();
  await capture.started;
  const queue = page.locator('#pending-captures');
  try {
    await expect(dialog).toHaveCount(0);
    await expect(queue).toContainText(title);
    await expect(queue).toContainText('Saving');
    await expect(queue.getByRole('button', { name: /Discard/ })).toHaveCount(0);
    await navigate(page, '/inbox');
    const inbox = page.getByRole('region', { name: 'Inbox tasks' });
    await expect(
      inbox.locator('article.pending-task').filter({ hasText: title }),
    ).toBeVisible();
    await expect(queue).toHaveCount(0);
  } finally {
    capture.release();
  }
  await expect(queue).toHaveCount(0);
  await expect(link(page, title)).toHaveCount(1);
});

test('opening Inbox during capture shows committed tasks once', async ({ page }) => {
  await login(page, '/lists/groceries');
  const title = unique();
  await write(page, 'capture', { list_id: 'groceries', tasks: [{ title }] });
  const board = page.locator('#task-list');
  await expect(link(board, title)).toHaveCount(1);

  const committed = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route(
    '**/api/v1/capture',
    async (route) => {
      const response = await route.fetch();
      committed.resolve(response.ok());
      await release.promise;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  await page.locator('#capture-open').click();
  const form = page.locator('#capture-form');
  await form.getByLabel('Task name').fill(title);
  await button(form, 'Add task').click();
  const inbox = page.getByRole('region', { name: 'Inbox tasks' });
  const rows = inbox.locator('article.task').filter({ hasText: title });
  const queue = page.getByRole('region', { name: 'Pending captures' });
  let savedRows;
  try {
    expect(await committed.promise).toBe(true);
    await expect(
      board.locator('article.pending-task').filter({ hasText: title }),
    ).toHaveCount(1);
    await expect(link(board, title)).toHaveCount(1);
    await navigate(page, '/inbox');
    await expect(link(inbox, title)).toHaveCount(2);
    await expect(rows).toHaveCount(2);
    await expect(queue).toContainText(title);
    await expect(queue).toContainText('Saving');
    savedRows = await rows.elementHandles();
  } finally {
    release.resolve();
  }
  await expect(queue).toHaveCount(0);
  await expect(link(inbox, title)).toHaveCount(2);
  expect(
    await rows.evaluateAll(
      (elements, before) => elements.every((element) => before.includes(element)),
      savedRows,
    ),
  ).toBe(true);
});

test('inline capture closes and settles in its section without duplicating a live update', async ({
  page,
}) => {
  await login(page);
  const section = await write(page, 'lists/groceries/sections', { title: unique() });
  await page.addInitScript(() => {
    const listen = EventSource.prototype.addEventListener;
    EventSource.prototype.addEventListener = function (type, listener, options) {
      if (type !== 'changes') return listen.call(this, type, listener, options);
      listen.call(
        this,
        type,
        (event) => {
          if (window.watchCaptureUpdate && JSON.parse(event.data).count)
            window.captureUpdateReceived = true;
          listener.call(this, event);
        },
        options,
      );
    };
  });
  await page.goto('/lists/groceries');
  await expect(page.locator('body')).toHaveAttribute('data-connected', 'true');
  const group = page.locator(`[data-section-id="${section.id}"]`);
  const capture = Promise.withResolvers();
  await page.route(
    '**/api/v1/capture',
    async (route) => {
      await page.evaluate(() => (window.watchCaptureUpdate = true));
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      await capture.promise;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  const title = unique();
  await button(group, 'Add task').click();
  const form = group.getByRole('form', { name: 'Add task' });
  await form.getByLabel('Task name').fill(title);
  await button(form, 'Add task').click();
  const pending = group
    .locator('.task-branch > article.task.pending-task')
    .filter({ hasText: title });
  const otherTitle = page.locator('#capture-form').getByLabel('Task name');
  try {
    await expect(form).toHaveCount(0);
    await expect(pending).toContainText('Saving');
    await page.locator('#capture-open').click();
    await otherTitle.fill('Keep this other draft');
    await page.waitForFunction(() => window.captureUpdateReceived);
    await expect(link(group, title)).toHaveCount(0);
  } finally {
    capture.resolve();
  }
  await expect(link(group, title)).toHaveCount(1);
  await expect(pending).toHaveCount(0);
  await expect(otherTitle).toHaveValue('Keep this other draft');
  const externalTitle = unique();
  await write(page, 'capture', {
    list_id: 'groceries',
    section_id: section.id,
    tasks: [{ title: externalTitle }],
  });
  await expect(link(group, externalTitle)).toBeVisible();
  await expect(otherTitle).toHaveValue('Keep this other draft');
});

test('an offline list capture stays queued and settles when the connection returns', async ({
  page,
  context,
}) => {
  await login(page, '/lists/groceries');
  await page.locator('#capture-open').click();
  const title = unique();
  const form = page.locator('#capture-form');
  await form.getByLabel('Task name').fill(title);
  await context.setOffline(true);
  await button(form, 'Add task').click();
  await expect(form).toHaveCount(0);
  const pending = page.locator('#task-list .pending-task').filter({ hasText: title });
  await expect(pending).toContainText('Pending sync');
  await expect(page.locator('#pending-captures')).toContainText(title);
  await context.setOffline(false);
  await expect(link(page, title)).toHaveCount(1);
  await expect(pending).toHaveCount(0);
  await expect(page.locator('#pending-captures')).toHaveCount(0);
});

test('a rejected subtask can be edited and retried without losing its description', async ({
  page,
}) => {
  await login(page);
  const parent = await createTask(page);
  await page.goto(`/tasks/${parent.id}`);
  const rejection = Promise.withResolvers();
  await page.route(
    '**/api/v1/capture',
    async (route) => {
      await rejection.promise;
      await route.fulfill({
        status: 422,
        json: { error: { message: 'Test rejection' } },
      });
    },
    { times: 1 },
  );
  const checklist = page.getByRole('region', { name: 'Sub-tasks' });
  await button(checklist, 'Add sub-task').click();
  const form = checklist.getByRole('form', { name: 'Add sub-task' });
  const title = unique();
  await form.getByLabel('Sub-task title').fill(title);
  await form.getByLabel('Sub-task description').fill('Keep these notes');
  await button(form, 'Add sub-task').click();
  try {
    await expect(form).toHaveCount(0);
    const pending = checklist.locator('.task-page-child > article.task.pending-task');
    await expect(pending).toContainText(title);
    await expect(pending.locator('.task-description')).toHaveText('Keep these notes');
  } finally {
    rejection.resolve();
  }
  await expect(checklist.locator('.pending-task')).toHaveCount(0);
  const failed = page.locator('#pending-captures');
  await expect(failed.getByRole('alert')).toContainText('Test rejection');
  await button(failed, 'Edit and retry').click();
  const retry = page.getByRole('dialog', { name: 'Add a task' });
  await expect(retry.getByLabel('Sub-task title')).toHaveValue(title);
  await expect(retry.getByLabel('Sub-task description')).toHaveValue('Keep these notes');
  const revised = unique();
  await retry.getByLabel('Sub-task title').fill(revised);
  await button(retry, 'Add sub-task').click();
  await expect(retry).toHaveCount(0);
  await expect(link(checklist, revised)).toBeVisible();
  await expect(link(checklist, title)).toHaveCount(0);
  await expect(failed).toHaveCount(0);
});

test('a saved subtask takes over its pending checklist row', async ({ page }) => {
  await login(page);
  const parent = await createTask(page);
  await createTask(page, { parent_id: parent.id });
  await page.goto(`/tasks/${parent.id}`);
  const checklist = page.getByRole('region', { name: 'Sub-tasks' });
  await expect(checklist.locator('.task-page-child')).toHaveCount(1);
  await button(checklist, 'Add sub-task').click();
  const form = checklist.getByRole('form', { name: 'Add sub-task' });
  const title = unique();
  await form.getByLabel('Sub-task title').fill(title);
  const capture = await pauseRequest(page, '**/api/v1/capture');
  await button(form, 'Add sub-task').click();
  const pending = checklist.locator('li:last-child > article.task.pending-task');
  let node;
  try {
    await capture.started;
    await expect(pending.locator('.task-title')).toHaveText(title);
    node = await pending.elementHandle();
  } finally {
    capture.release();
  }
  const saved = checklist
    .locator('li:last-child > article.task')
    .filter({ has: link(page, title) });
  await expect(saved).toHaveCount(1);
  expect(await saved.evaluate((element, before) => element === before, node)).toBe(true);
  await expect(pending).toHaveCount(0);
});
