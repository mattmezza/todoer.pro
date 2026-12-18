import { test, expect } from '@playwright/test';
import { login, pauseRequest, failure } from './spa-support.js';
test.use({ serviceWorkers: 'block' });
for (const [path, endpoint, loaded] of [
  ['/inbox', '/inbox?*', '[data-workbench-content]'],
  ['/today', '/timeline?*', '[data-workbench-content]'],
  ['/plan', '/plan?*', '.calendar-time-board'],
  ['/lists/groceries', '/lists/*/board', '#capture-open'],
  ['/notifications', '/notifications?unread=*', 'main button[aria-pressed]:enabled'],
  ['/settings', '/notification-preferences', 'main input'],
  // Both the placeholder and the result count announce status. Wait until
  // the first search has really finished before intercepting the next one.
  ['/search', '/query', '.spa-results[aria-busy=false] > p[role=status]'],
]) {
  test(
    path + ' shows loading, handles a failure and retries the correct resource',
    async ({ page }) => {
      await login(page, '/spaces');
      const route = '**/api/v1' + endpoint;
      const slow = await pauseRequest(page, route);
      await page.goto(path);
      await slow.started;
      const main = page.getByRole('main');
      await expect(main.getByRole('status').first()).toBeVisible();
      if (path === '/plan') {
        await expect(main.locator('.skeleton-calendar')).toBeVisible();
        await expect(main.locator(loaded)).toHaveCount(0);
      }
      if (path === '/settings') await expect(main.locator('input')).toHaveCount(0);
      if (path === '/search') await expect(main.locator(loaded)).toHaveCount(0);
      slow.release();
      await expect(page.locator(loaded).first()).toBeVisible();
      // Keep the service offline through any background refresh. Restore it for Retry.
      await page.route(route, failure);
      await page.reload();
      await expect(main.getByRole('alert').first()).toContainText('Service unavailable');
      await page.unroute(route, failure);
      await main.getByRole('button', { name: /Retry/ }).click();
      await expect(main.getByRole('alert')).toHaveCount(0);
      await expect(page.locator(loaded).first()).toBeVisible();
    },
  );
}
test('aborted search cannot replace the next results', async ({ page }) => {
  await login(page, '/search');
  const search = page.getByRole('searchbox');
  await expect(page.locator('.spa-results')).toContainText('results');
  const slow = await pauseRequest(page, '**/api/v1/query');
  await search.fill('groceries');
  await slow.started;
  await search.fill('nothingmatchesthisquery');
  await expect(page.locator('.spa-results')).toContainText('0 results');
  slow.release();
  await expect(page.locator('.spa-results a')).toHaveCount(0);
});
