import { expect, test } from '@playwright/test';
import { button, login } from './spa-support.js';

const files = (page) =>
  page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter(({ name }) => /\.(js|css|woff2|svg|png)$/.test(name))
      .map(({ name, transferSize }) => ({ path: new URL(name).pathname, transferSize })),
  );

test('cold Inbox loads its own modules and warm visits reuse static files', async ({
  page,
  browser,
  baseURL,
}) => {
  await login(page);
  const cold = await browser.newPage({
    baseURL,
    serviceWorkers: 'block',
    storageState: await page.context().storageState(),
  });
  try {
    const response = await cold.goto('/inbox');
    expect(response.headers()['cache-control']).toContain('no-store');
    await expect(cold.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();
    await cold.evaluate(() => document.fonts.ready);
    const assets = await files(cold);
    const scripts = assets.filter(({ path }) => path.endsWith('.js'));
    expect(scripts.some(({ path }) => path.includes('/Planning-'))).toBe(true);
    expect(scripts.length).toBeLessThanOrEqual(24);
    expect(
      scripts.filter(({ path }) =>
        /\/(Calendar|MoveDialog|PlacementDialog|Task|Settings|Admin)-/.test(path),
      ),
    ).toEqual([]);
    expect(assets.some(({ path }) => /\/app-[a-f0-9]{16}\.css$/.test(path))).toBe(true);
    expect(assets.some(({ path }) => /-[a-f0-9]{16}\.woff2$/.test(path))).toBe(true);
    const entry = scripts.find(({ path }) => path.endsWith('/site.js')).path;
    expect(entry).toMatch(/^\/static\/[a-f0-9]{64}\/bundles\/site\.js$/);
    const session = cold.waitForResponse('**/api/v1/session');
    await cold.reload();
    expect((await session).headers()['cache-control']).toContain('no-store');
    await expect(cold.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();
    await cold.evaluate(() => document.fonts.ready);
    const warm = await files(cold);
    expect(warm.length).toBeGreaterThan(0);
    const known = new Set(assets.map(({ path }) => path));
    expect(
      warm.filter(({ path, transferSize }) => known.has(path) && transferSize > 0),
    ).toEqual([]);
  } finally {
    await cold.close();
  }
});

test('sign-out clears offline lists in every tab but keeps public files', async ({
  page,
  context,
}) => {
  await login(page);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const scope = await caches.match('/__todoer_offline_scope__');
        return !!navigator.serviceWorker.controller && !!scope;
      }),
    )
    .toBe(true);
  const other = await context.newPage();
  await other.goto('/lists/groceries');
  await expect(other.locator('#capture-open')).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(async () => !!(await caches.match('/api/v1/lists/groceries/board'))),
    )
    .toBe(true);
  await page.bringToFront();
  await page.locator('.account-menu summary').click();
  await button(page, 'Sign out').click();
  await expect(page).toHaveURL(/\/signin$/);
  await expect(other).toHaveURL(/\/signin$/);
  const names = await page.evaluate(() => caches.keys());
  expect(names.some((key) => key.startsWith('todoer-static-'))).toBe(true);
  expect(names.some((key) => key.startsWith('todoer-page-'))).toBe(false);
  expect(
    await page.evaluate(async () => !!(await caches.match('/__todoer_offline_scope__'))),
  ).toBe(false);
});
