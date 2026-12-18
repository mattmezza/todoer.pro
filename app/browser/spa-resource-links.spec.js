import { test, expect } from '@playwright/test';
import { button, createTask, link, login, openPanel, panel, row } from './spa-support.js';

async function reference(page, task) {
  const response = await page.request.get('/api/v1/tasks/' + task.id + '/details');
  expect(response.ok()).toBe(true);
  const {
    task: { public_reference },
  } = await response.json();
  expect(public_reference).toMatch(/^[a-z0-9]{7}$/);
  return public_reference;
}

test('Inbox, Today, calendar, search and task panels agree on the public address', async ({
  page,
}) => {
  await login(page);
  const { list_id } = await (await page.request.get('/api/v1/inbox')).json();
  const task = await createTask(page, {
    list_id,
    metadata: { planned_date: new Date().toISOString().slice(0, 10) },
  });
  const id = await reference(page, task);
  const href = '/tasks/' + id;
  for (const path of [
    '/inbox',
    '/plan?view=day',
    '/search?text=' + encodeURIComponent(task.title),
    '/today',
  ]) {
    await page.goto(path);
    await expect(
      page
        .locator('main a[href="' + href + '"]')
        .filter({ hasText: task.title })
        .first(),
    ).toBeVisible();
  }
  const item = page.locator('[data-planning-task="' + task.id + '"]');
  await item.getByLabel('Actions for ' + task.title).click();
  await button(item, 'Open details').click();
  await expect(page).toHaveURL(new RegExp('task=' + id + '$'));
  await link(panel(page), 'Open full task').click();
  await expect(page).toHaveURL(href);
  await page.goBack();
  await expect(panel(page)).toBeVisible();
  await page.goBack();
  await expect(panel(page)).toHaveCount(0);
});

test('legacy task and list links keep their query and expose stable subtask breadcrumbs', async ({
  page,
}) => {
  await login(page);
  const root = await createTask(page);
  const child = await createTask(page, { parent_id: root.id });
  const parentId = await reference(page, root);
  const childId = await reference(page, child);
  const { lists } = await (await page.request.get('/api/v1/session')).json();
  const listId = lists.find((item) => item.id === root.list_id).reference;
  await page.goto('/lists/' + root.list_id + '?task=' + root.id + '&browser=1');
  await expect(page).toHaveURL('/lists/' + listId + '?task=' + parentId + '&browser=1');
  await expect(link(panel(page), 'Open full task')).toHaveAttribute(
    'href',
    '/tasks/' + parentId,
  );
  await page.goto('/tasks/' + child.id + '?browser=1');
  await expect(page).toHaveURL('/tasks/' + childId + '?browser=1');
  await expect(
    page.locator('.breadcrumbs a[href="/tasks/' + parentId + '"]'),
  ).toBeVisible();
  await expect(
    page.locator('.breadcrumbs a[href="/lists/' + listId + '"]'),
  ).toBeVisible();
  await page.locator('.breadcrumbs a[href="/lists/' + listId + '"]').click();
  await expect(
    row(page, root.title).getByRole('link', { name: root.title }),
  ).toHaveAttribute('href', '/tasks/' + parentId);
  await openPanel(page, root.title);
  await expect(page).toHaveURL('/lists/' + listId + '?task=' + parentId);
});

test('quick add and keyboard Undo preserve the current screen', async ({ page }) => {
  await login(page);
  await button(page, 'Quick add task').click();
  await expect(page.getByRole('dialog', { name: 'Add a task' })).toBeVisible();
  await page.keyboard.press('Escape');
  const { list_id } = await (await page.request.get('/api/v1/inbox')).json();
  const task = await createTask(page, { list_id });
  await page.reload();
  const item = page.locator('[data-planning-task="' + task.id + '"]');
  await item.locator('.inbox-plan-menu summary').click();
  await button(item, 'Today').click();
  await expect(page.locator('.spa-toast')).toContainText('Planned for Today');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.spa-toast')).toHaveCount(0);
  await expect(item.locator('.inbox-meta')).not.toContainText('Planned');
  await expect(page).toHaveURL('/inbox');
  await page.setViewportSize({ width: 390, height: 840 });
  await expect(link(page.locator('.reference-mobile-bar'), 'Inbox')).toHaveAttribute(
    'aria-current',
    'page',
  );
});
