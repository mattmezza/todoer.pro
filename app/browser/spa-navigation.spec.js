import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const button = (root, name) => root.getByRole('button', { name, exact: true });
const item = (page, title) =>
  page
    .locator('.spa-entry')
    .filter({ has: page.getByRole('link', { name: title, exact: true }) });

test.beforeEach(async ({ page }) => {
  await page.goto('/signin');
  await button(page, 'Enter development workspace').click();
  await page.goto('/inbox');
  await expect(page.locator('main[data-workbench=inbox]')).toBeVisible();
  await page.evaluate(() => (window.originalDocument = document));
});
test.afterEach(async ({ page }) => {
  expect(await page.evaluate(() => document === window.originalDocument)).toBeTruthy();
});

async function add(page, title) {
  await button(page, 'Capture a task…').click();
  const dialog = page.getByRole('dialog', { name: 'Add a task' });
  await dialog.getByLabel('Task', { exact: true }).fill(title);
  await button(dialog, 'Add task').click();
  await expect(dialog).toHaveCount(0);
}

test('plan an Inbox task and use the task panel, history, date filters and search', async ({
  page,
}) => {
  const title = 'Launch ' + randomUUID().slice(0, 8);
  await add(page, title);
  const row = item(page, title);
  const menu = page.getByRole('group', { name: 'Actions for ' + title });
  await row.getByRole('link', { name: title }).click({ button: 'right' });
  await expect(button(menu, 'Open details')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await row.locator('.inbox-plan-menu summary').click();
  await button(row, 'Today').click();
  await expect(page.locator('.spa-toast')).toContainText('Planned for Today');
  await page.locator('.primary-navigation a[href="/today"]').click();
  await expect(row).toBeVisible();
  await row.getByLabel('Actions for ' + title).click();
  await button(row, 'Open details').click();
  const panel = page.getByRole('complementary', { name: 'Task details' });
  await expect(panel.getByRole('heading', { name: title })).toBeVisible();
  await page.goBack();
  await expect(panel).toHaveCount(0);
  await expect(row).toBeVisible();
  await page.goForward();
  await expect(panel).toBeVisible();
  await page.goBack();
  await page
    .getByRole('navigation', { name: 'Date ranges' })
    .getByText('Tomorrow', { exact: true })
    .click();
  await expect(row).toHaveCount(0);
  await page.goBack();
  await expect(row).toBeVisible();
  await page.locator('.primary-navigation a[href="/plan"]').click();
  await button(page, 'Day').click();
  const event = page.locator('.calendar-event').getByText(title, { exact: true });
  await expect(event).toBeVisible();
  await event.click({ button: 'right' });
  await expect(button(menu, 'Plan date and time…')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(event).toBeFocused();
  await page.keyboard.press('/');
  await page.getByRole('searchbox').fill(title);
  const results = page.getByRole('region', { name: 'Search results' });
  await results.getByText(title, { exact: true }).click();
  await expect(page).toHaveURL(/\/tasks\//);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
});

test('mobile navigation, slow capture and drafts stay usable through a read failure', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.keyboard.press('q');
  const title = page.getByLabel('Task', { exact: true });
  await title.fill('Remember this draft');
  await page.keyboard.press('Escape');
  await page.route(
    '**/api/v1/timeline?*',
    (route) => route.fulfill({ status: 503, json: { error: { message: 'Try later' } } }),
    { times: 1 },
  );
  await button(page, 'Toggle navigation').click();
  await page.locator('.primary-navigation a[href="/today"]').click();
  await expect(page.getByRole('alert')).toContainText('Try later');
  await button(page, 'Retry').click();
  await expect(page.locator('[data-workbench-content]')).toBeVisible();
  await page.goBack();
  await page.keyboard.press('q');
  await expect(title).toHaveValue('Remember this draft');
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test('offline captures survive navigation and sync exactly once', async ({
  page,
  context,
}) => {
  const title = 'Offline ' + randomUUID().slice(0, 8);
  await button(page, 'Capture a task…').click();
  await page.getByLabel('Task', { exact: true }).fill(title);
  await context.setOffline(true);
  await button(page, 'Add task').click();
  const pending = page.getByRole('region', { name: 'Pending captures' });
  await expect(pending).toContainText(title);
  const writes = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/v1/capture'))
      writes.push(r.headers()['idempotency-key']);
  });
  await context.setOffline(false);
  await expect(pending).toHaveCount(0);
  await expect(item(page, title)).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toBeTruthy();
});
