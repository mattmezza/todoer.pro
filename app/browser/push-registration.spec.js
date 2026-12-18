import { test, expect } from '@playwright/test';
import { button, login } from './spa-support.js';

test.use({ serviceWorkers: 'block' });
const enable = (page) => button(page, 'Enable notifications');
const status = (page) =>
  page
    .locator('.device-account-toggle')
    .first()
    .locator('..')
    .locator('[role=alert], p[role=status]');

// Exercise the actual Svelte page. Only browser push and its endpoints are simulated.
async function fixture(page, mode = 'abort') {
  await login(page);
  const settings = { devices: [], opt_in: true, show_task_details: false };
  await page.route('**/api/v1/account/settings', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), push_available: true },
    });
  });
  await page.route('**/api/v1/push/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/key'))
      return route.fulfill({ json: { available: true, public_key: 'BA' } });
    if (path.endsWith('/devices/synthetic')) return route.fulfill({ status: 204 });
    if (path.endsWith('/preferences')) {
      Object.assign(settings, route.request().postDataJSON());
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/devices'))
      return route.fulfill({
        json:
          route.request().method() === 'POST'
            ? { id: 'synthetic', active: true, session_live: true }
            : settings,
      });
    return route.abort();
  });
  await page.addInitScript((mode) => {
    window.PushManager = class {};
    window.Notification = { permission: 'granted' };
    window.subscribeCalls = 0;
    const subscription = {
      unsubscribe: async () => true,
      toJSON: () => ({ endpoint: 'https://synthetic.invalid/push', keys: {} }),
    };
    let resolve;
    const pending = new Promise((done) => (resolve = done));
    window.finishSubscription = () => resolve(subscription);
    const registration = {
      active: {},
      showNotification: async () => {
        window.testShown = true;
      },
      pushManager: {
        getSubscription: async () => null,
        subscribe: () => {
          window.subscribeCalls++;
          if (mode === 'pending') return pending;
          if (mode === 'success') return Promise.resolve(subscription);
          return Promise.reject(
            new DOMException('Push service unavailable', 'AbortError'),
          );
        },
      },
    };
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { register: async () => registration },
    });
  }, mode);
  await page.goto('/settings/devices');
  await expect(enable(page)).toBeVisible();
}

test('browser AbortError is visible and retryable, without a registration POST', async ({
  page,
}) => {
  let posts = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/push/devices')) posts++;
  });
  await fixture(page);
  await enable(page).click();
  await expect(status(page)).toContainText('Push service unavailable');
  await expect(enable(page)).toBeEnabled();
  await enable(page).click();
  await expect.poll(() => page.evaluate(() => window.subscribeCalls)).toBe(2);
  expect(posts).toBe(0);
});

test('pending subscription times out and retries reuse it; late result saves once', async ({
  page,
}) => {
  let posts = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/push/devices')) posts++;
  });
  await fixture(page, 'pending');
  await page.clock.install();
  await enable(page).click();
  await expect(page.getByRole('status', { name: 'Working…' })).toBeVisible();
  await expect(enable(page)).toBeDisabled();
  await page.clock.fastForward(31000);
  await expect(status(page)).toContainText('did not respond');
  await expect(enable(page)).toBeEnabled();
  expect(posts).toBe(0);
  await enable(page).click();
  await page.evaluate(() => window.finishSubscription());
  await expect(status(page)).toHaveText('Notifications enabled in this browser.');
  expect(await page.evaluate(() => window.subscribeCalls)).toBe(1);
  expect(posts).toBe(1);
});

test('test notification checks local display and explains its scope', async ({
  page,
}) => {
  await fixture(page, 'success');
  await button(page, 'Test notification').click();
  await expect(status(page)).toContainText('local display only');
  expect(await page.evaluate(() => window.testShown)).toBe(true);
});

test('failed server save can retry the same subscription', async ({ page }) => {
  await fixture(page, 'success');
  await page.route('**/api/v1/push/devices', (route) =>
    route.fulfill({
      status: 503,
      json: { error: { message: 'Synthetic save failure' } },
    }),
  );
  await enable(page).click();
  await expect(status(page)).toContainText('Synthetic save failure');
  await expect(enable(page)).toBeEnabled();
  await page.unroute('**/api/v1/push/devices');
  await enable(page).click();
  await expect(status(page)).toHaveText('Notifications enabled in this browser.');
  expect(await page.evaluate(() => window.subscribeCalls)).toBe(1);
});

test('late subscription after timeout waits for explicit retry before saving', async ({
  page,
}) => {
  let posts = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/push/devices')) posts++;
  });
  await fixture(page, 'pending');
  await page.clock.install();
  await enable(page).click();
  await page.clock.fastForward(31000);
  await expect(status(page)).toContainText('did not respond');
  await page.evaluate(async () => {
    window.finishSubscription();
    await Promise.resolve();
  });
  await expect(status(page)).toContainText('did not respond');
  expect(posts).toBe(0);
  await enable(page).click();
  await expect(status(page)).toHaveText('Notifications enabled in this browser.');
  expect(posts).toBe(1);
});

test('enable after disabling creates a fresh browser subscription', async ({ page }) => {
  await fixture(page, 'success');
  await enable(page).click();
  await expect(status(page)).toHaveText('Notifications enabled in this browser.');
  await button(page, 'Disable this browser').click();
  await expect(status(page)).toHaveText('Device disabled.');
  await enable(page).click();
  await expect(status(page)).toHaveText('Notifications enabled in this browser.');
  expect(await page.evaluate(() => window.subscribeCalls)).toBe(2);
});

test('task previews are opt-in, independent of delivery, and survive reload', async ({
  page,
}) => {
  await fixture(page);
  const delivery = page.getByRole('checkbox', { name: /Allow push notifications/ });
  const preview = page.getByRole('checkbox', { name: /Show task details/ });
  await expect(preview).not.toBeChecked();
  const saved = page.waitForRequest('**/api/v1/push/preferences');
  await preview.check();
  expect((await saved).postDataJSON()).toEqual({ show_task_details: true });
  await expect(status(page)).toHaveText('Push preference saved.');
  await page.reload();
  await expect(preview).toBeChecked();
  await expect(delivery).toBeChecked();
  await expect(preview).toBeEnabled();
  await page.route('**/api/v1/push/preferences', (route) =>
    route.fulfill({ status: 503, json: { error: { message: 'Please retry' } } }),
  );
  // A fast failure may already have restored the switch before the click returns.
  await preview.click();
  await expect(status(page)).toHaveText('Please retry');
  await expect(preview).toBeChecked();
});
