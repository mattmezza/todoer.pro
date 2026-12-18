import { test, expect } from '@playwright/test';
import { login, button, navigate, pauseRequest } from './spa-support.js';

// Hold each network stage separately. A fast response must not hide a gap
// between route selection, module loading and the first screen data.
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('mobile navigation gives feedback during module and data loads', async ({
  page,
}) => {
  await login(page, '/spaces');
  await expect(page.getByRole('heading', { name: 'Spaces', exact: true })).toBeVisible();
  const module = await pauseRequest(page, '**/assets/bundles/Planning-*.js');
  const data = await pauseRequest(page, '**/api/v1/timeline?*');
  const toggle = button(page, 'Toggle navigation');
  const main = page.getByRole('main');
  await toggle.click();
  await navigate(page, '/today');
  await module.started;
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(main.locator('.loading-spinner')).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Spaces' })).toHaveCount(0);
  module.release();
  await data.started;
  await expect(main.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(main.locator('.skeleton-row').first()).toBeVisible();
  await expect(main.locator('[data-workbench-content]')).toHaveCount(0);
  data.release();
  await expect(main.locator('[data-workbench-content]')).toBeVisible();
  await expect(main.locator('.loading-placeholder')).toHaveCount(0);
});

test('an unavailable screen module offers a fresh document at the selected URL', async ({
  page,
}) => {
  await login(page);
  await expect(page.locator('[data-workbench-content]')).toBeVisible();
  // An open tab may request a module from a release that has been retired.
  await page.route(
    '**/assets/bundles/Calendar-*.js',
    (route) => route.fulfill({ status: 404 }),
    { times: 1 },
  );
  await button(page, 'Toggle navigation').click();
  await navigate(page, '/plan');
  const main = page.getByRole('main');
  await expect(main.getByRole('alert')).toBeVisible();
  await expect(main.locator('[data-workbench-content]')).toHaveCount(0);
  const document = page.waitForRequest(
    (request) =>
      request.isNavigationRequest() && new URL(request.url()).pathname === '/plan',
  );
  await button(main, 'Reload').click();
  await document;
  await expect(main.locator('.calendar-time-board')).toBeVisible();
  await expect(main.getByRole('alert')).toHaveCount(0);
});
