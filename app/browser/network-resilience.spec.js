import { test, expect } from '@playwright/test';
import { login, button, unique, row, pauseRequest } from './spa-support.js';

test.use({ serviceWorkers: 'block' });

test('uncertain capture retains the idempotency key when the user retries', async ({
  page,
}) => {
  await login(page);
  const keys = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/api/v1/capture')) keys.push(r.headers()['idempotency-key']);
  });
  await page.route(
    '**/api/v1/capture',
    async (route) => {
      const sent = await route.fetch();
      expect(sent.ok()).toBeTruthy();
      await route.abort('failed');
    },
    { times: 1 },
  );
  const title = unique();
  await button(page, 'Capture a task…').click();
  await page.getByLabel('Task', { exact: true }).fill(title);
  await button(page, 'Add task').click();
  await expect(page.locator('#pending-captures')).toContainText(title);
  await button(page, 'Sync pending captures').click();
  await expect(page.locator('#pending-captures')).toHaveCount(0);
  await expect(row(page, title)).toHaveCount(1);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
});
test('search clears stale content immediately and supports keyboard navigation', async ({
  page,
}) => {
  await login(page, '/search');
  const input = page.getByRole('searchbox');
  await input.fill('groceries');
  await expect(page.locator('.spa-results a').first()).toBeVisible();
  await input.press('ArrowDown');
  await expect(page.locator('.spa-results a').first()).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(input).toBeFocused();
  const next = await pauseRequest(page, '**/api/v1/query');
  await input.fill('nothingmatchesthisquery');
  await expect(page.locator('.spa-results a')).toHaveCount(0);
  await next.started;
  next.release();
  await expect(page.locator('.spa-results')).toContainText('0 results');
});
test('network helper never retries an uncertain write and preserves cancellation', async ({
  page,
}) => {
  await page.goto('/signin');
  const result = await page.evaluate(async () => {
    const { request } = await import('/assets/request.js');
    const original = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      throw new TypeError('Failed to fetch');
    };
    let message;
    try {
      await request('/api/v1/capture', { method: 'POST' });
    } catch (e) {
      message = e.message;
    }
    const controller = new AbortController();
    controller.abort();
    globalThis.fetch = async () => {
      throw new DOMException('Aborted', 'AbortError');
    };
    let cancelled;
    try {
      await request('/api/v1/query', { signal: controller.signal });
    } catch (e) {
      cancelled = e.name;
    }
    globalThis.fetch = original;
    return { calls, message, cancelled };
  });
  expect(result.calls).toBe(1);
  expect(result.message).toContain('server may have received');
  expect(result.cancelled).toBe('AbortError');
});
