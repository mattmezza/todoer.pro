import { test, expect } from '@playwright/test';
import { button, login, unique, write } from './spa-support.js';

test.use({ serviceWorkers: 'block' });

test('space list cards reorder and persist', async ({ page, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  const space = await write(page, 'workspaces', { title: unique() });
  const a = await write(page, 'lists', { workspace_id: space.id, title: 'First list' });
  const b = await write(page, 'lists', { workspace_id: space.id, title: 'Second list' });
  await page.goto(`/space/${space.id}`);
  const grid = page.locator('[data-list-order-enabled]');
  const first = grid.locator(`[data-list-order-id="${a.id}"]`);
  const second = grid.locator(`[data-list-order-id="${b.id}"]`);
  if (browserName === 'chromium') {
    await grid.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    const from = await button(first, 'Reorder First list').boundingBox(),
      to = await second.boundingBox();
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: from.x + from.width / 2, y: from.y + from.height / 2 }],
    });
    const saved = page.waitForResponse((response) =>
      response.url().endsWith('/reorder-visible'),
    );
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: to.x + 30, y: to.y + to.height - 10 }],
    });
    await expect(second).toHaveAttribute('data-drop-edge', 'bottom');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect((await saved).status()).toBe(200);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  } else {
    await first.locator('a').focus();
    const saved = page.waitForResponse((response) =>
      response.url().endsWith('/reorder-visible'),
    );
    await page.keyboard.press('Alt+ArrowDown');
    expect((await saved).status()).toBe(200);
  }
  await expect(grid.locator('[data-list-order-id]').first()).toHaveAttribute(
    'data-list-order-id',
    b.id,
  );
  await page.reload();
  await expect(grid.locator('[data-list-order-id]').first()).toHaveAttribute(
    'data-list-order-id',
    b.id,
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  const desktopSaved = page.waitForResponse((response) =>
    response.url().endsWith('/reorder-visible'),
  );
  await second.scrollIntoViewIfNeeded();
  const source = await second.boundingBox();
  const target = await first.boundingBox();
  const x = target.x + target.width * 0.75;
  const y = target.y + target.height / 2;
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 10 });
  await page.mouse.move(x + 1, y);
  await expect(first).toHaveAttribute('data-drop-edge', 'end');
  await page.mouse.up();
  expect((await desktopSaved).status()).toBe(200);
  await expect(grid.locator('[data-list-order-id]').first()).toHaveAttribute(
    'data-list-order-id',
    a.id,
  );
  const add = grid.getByRole('button', { name: 'Add list' });
  await add.click();
  const dialog = page.getByRole('dialog', { name: 'Add a new list' });
  await expect(dialog).toBeVisible();
  await button(dialog, 'Cancel').click();
  await page.route('**/lists/reorder-visible', (route) =>
    route.fulfill({ status: 409, json: { error: { message: 'Stale order' } } }),
  );
  await first.locator('a').focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(page.getByText('Stale order', { exact: false })).toBeVisible();
  await expect(add).toBeVisible();
  await expect(grid.locator('[data-list-order-id]').first()).toHaveAttribute(
    'data-list-order-id',
    a.id,
  );
});
