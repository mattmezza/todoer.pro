import { expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
export const button = (page, name) => page.getByRole('button', { name, exact: true });
export const link = (page, name) => page.getByRole('link', { name, exact: true });
export const panel = (page) => page.getByRole('complementary', { name: 'Task details' });
export const row = (page, title) =>
  page.locator('article.task').filter({ has: link(page, title) });
export const unique = () => 'Test ' + randomUUID().slice(0, 12);
export const navigate = (page, href) =>
  page.locator('.primary-navigation a[href="' + href + '"]').click();

export async function login(page, path = '/inbox') {
  await page.goto('/signin');
  await button(page, 'Enter development workspace').click();
  // WebKit may return from click before the session cookie is installed.
  await page.waitForURL((url) => url.pathname !== '/signin', { waitUntil: 'commit' });
  await page.goto(path);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
}
export async function write(page, path, data, method = 'POST') {
  const result = await page.request.fetch('/api/v1/' + path, {
    method,
    data,
    headers: {
      'X-CSRF-Token': await page
        .locator('meta[name="csrf-token"]')
        .getAttribute('content'),
      'Idempotency-Key': randomUUID(),
    },
  });
  expect(result.ok(), await result.text()).toBeTruthy();
  return result.status() === 204 ? null : result.json();
}
export async function createTask(page, options = {}) {
  const { parent_id, list_id = 'groceries', metadata } = options;
  const [task] = await write(page, 'capture', {
    list_id,
    tasks: [{ title: unique(), parent_id }],
    metadata,
  });
  return task;
}
export async function listWithTask(page, options = {}) {
  await login(page);
  const task = await createTask(page, options);
  await page.goto('/lists/' + task.list_id);
  await expect(row(page, task.title)).toBeVisible();
  return task;
}
export async function openPanel(page, title) {
  const item = row(page, title);
  await item.getByLabel('Actions for ' + title).click();
  await button(item, 'Open details').click();
  return panel(page);
}
export async function pauseRequest(page, url) {
  const { promise: paused, resolve: release } = Promise.withResolvers();
  // Seeing a request does not guarantee the network handler has intercepted it.
  const { promise: started, resolve: intercepted } = Promise.withResolvers();
  await page.route(
    url,
    async (route) => {
      intercepted();
      await paused;
      await route.continue().catch(() => {});
    },
    { times: 1 },
  );
  return { release, started };
}
export function failure(route) {
  return route.fulfill({
    status: 503,
    json: { error: { message: 'Service unavailable' } },
  });
}

export function limitPlanEntries(page, ...taskIds) {
  const included = new Set(taskIds);
  return page.route('**/api/v1/plan?*', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    await route.fulfill({
      response,
      json: {
        ...data,
        entries: data.entries.filter(({ task }) => included.has(task.id)),
      },
    });
  });
}
