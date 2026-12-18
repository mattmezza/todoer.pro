import { test, expect } from '@playwright/test';
import {
  login,
  button,
  navigate,
  unique,
  link,
  pauseRequest,
  listWithTask,
} from './spa-support.js';
test('the navigation shell and event stream survive Back, Forward and superseded reads', async ({
  page,
}) => {
  let streams = 0;
  page.on('request', (req) => {
    if (req.url().includes('/api/v1/events?')) streams++;
  });
  await login(page);
  await expect(page.locator('body')).toHaveAttribute('data-connected', 'true');
  const count = streams;
  const nav = await page.locator('#navigation').elementHandle();
  const request = await pauseRequest(page, '**/api/v1/timeline?*');
  await navigate(page, '/today');
  await request.started;
  await navigate(page, '/plan');
  request.release();
  await expect(page.locator('main')).toHaveAttribute('data-workbench', 'plan');
  await page.goBack();
  await expect(page).toHaveURL(/\/today$/);
  await page.goForward();
  await expect(page).toHaveTitle(/Plan/);
  expect(await nav.evaluate((el) => el.isConnected)).toBeTruthy();
  expect(streams).toBe(count);
});
test('a remounted list restores its draft and submits once with CSRF', async ({
  page,
}) => {
  const task = await listWithTask(page);
  const title = unique();
  await page.locator('#capture-open').click();
  const field = page.getByLabel('Task name', { exact: true });
  await field.fill(title);
  await navigate(page, '/plan');
  await page.goBack();
  await page.locator('#capture-open').click();
  await expect(field).toHaveValue(title);
  const writes = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/capture')) writes.push(r);
  });
  await button(page.locator('#capture-form'), 'Add task').click();
  await link(page, title).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0].postDataJSON().list_id).toBe(task.list_id);
  expect(writes[0].headers()['x-csrf-token']).toBe(
    await page.locator('meta[name=csrf-token]').getAttribute('content'),
  );
});
test('previously loaded list data is readable after offline reload', async ({
  page,
  context,
}) => {
  const task = await listWithTask(page);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  // An active worker can still be claiming the page and receiving its account.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const account = document.querySelector('meta[name="account-id"]').content;
        const scope = await caches.match('/__todoer_offline_scope__');
        return !!navigator.serviceWorker.controller && (await scope?.text()) === account;
      }),
    )
    .toBe(true);
  await page.reload();
  await expect(link(page, task.title)).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const keys = (await caches.keys()).filter((k) => k.startsWith('todoer-page-'));
        if (!keys.length) return false;
        const urls = (await (await caches.open(keys[0])).keys()).map((r) => r.url);
        return (
          urls.some((u) => u.endsWith('/session')) &&
          urls.some((u) => u.endsWith('/board'))
        );
      }),
    )
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(link(page, task.title)).toBeVisible();
  await expect(page.getByText(/Offline ·/)).toBeVisible();
});
