import { test, expect } from '@playwright/test';
import { login, unique, write } from './spa-support.js';

test.use({ serviceWorkers: 'block' });

test('cold space requests stay bounded and app icons reuse immutable HTTP cache', async ({
  page,
  browser,
  baseURL,
}) => {
  await login(page);
  const { space } = await write(page, 'organization/spaces', { title: unique() });
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  await context.addCookies(await page.context().cookies());
  const cold = await context.newPage();
  try {
    const requests = [];
    const images = [];
    cold.on('request', (request) => requests.push(request));
    cold.on('response', (response) => {
      if (/\/assets\/images\//.test(response.url())) images.push(response);
    });
    await cold.goto(`/space/${space.reference}`);
    const heading = cold.getByRole('heading', { name: '@' + space.title });
    await expect(heading).toBeVisible();
    await cold.evaluate(() => document.fonts.ready);
    await expect
      .poll(() => new Set(images.map((r) => r.url())).size)
      .toBeGreaterThanOrEqual(2);
    expect(
      requests.filter(
        (request) => new URL(request.url()).origin !== new URL(cold.url()).origin,
      ),
    ).toHaveLength(0);
    expect(requests.length).toBeLessThanOrEqual(40);
    expect(
      requests.filter((request) => request.resourceType() === 'font').length,
    ).toBeLessThanOrEqual(3);
    expect(
      requests.some((request) =>
        /\/assets\/(?:icons\.svg|icon192-v2\.png)$/.test(request.url()),
      ),
    ).toBe(false);
    for (const image of images)
      expect(image.headers()['cache-control']).toBe(
        'public, max-age=31536000, immutable',
      );
    console.log(
      `Cold space: ${requests.length} requests, ${requests.filter((request) => request.resourceType() === 'script').length} scripts, no third-party font requests`,
    );
    await cold.reload();
    await expect(heading).toBeVisible();
    await cold.evaluate(() => document.fonts.ready);
    const icons = await cold.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .filter((entry) => entry.name.includes('/assets/images/'))
        .map((entry) => ({ url: entry.name, transfer: entry.transferSize })),
    );
    expect(icons.length).toBeGreaterThanOrEqual(1);
    for (const icon of icons) expect(icon.transfer, icon.url).toBe(0);
  } finally {
    await context.close();
  }
});
