import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { login, write } from './spa-support.js';

async function signIn(page) {
  await page.goto('/signin');
  await page.getByRole('button', { name: 'Enter development workspace' }).click();
  await page.goto('/spaces');
}

test('creates a space with an Inbox, then creates and edits a list on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  const main = page.getByRole('main');
  const space = 'Space ' + randomUUID().slice(0, 8);
  await main.getByRole('button', { name: 'Add space', exact: true }).click();
  const createSpace = page.getByRole('dialog', { name: 'Add a new space' });
  await createSpace.getByLabel('Space name').fill(space);
  await createSpace.getByLabel('Description').fill('With **Markdown**');
  await page.evaluate(() => {
    window.spaNavigationMarker = true;
  });
  await createSpace.getByRole('button', { name: 'Create space' }).click();
  await expect(page).toHaveURL(/\/space\/[a-z0-9]{7}$/);
  await expect(
    main.getByRole('heading', { name: '@' + space, exact: true }),
  ).toBeVisible();
  await expect(main.getByRole('link', { name: '#Inbox', exact: true })).toBeVisible();
  await expect(main.locator('strong', { hasText: 'Markdown' })).toBeVisible();

  await main.getByRole('button', { name: 'Add list', exact: true }).click();
  const createList = page.getByRole('dialog', { name: 'Add a new list' });
  await createList.getByLabel('List name').fill('Release notes');
  await createList.getByRole('button', { name: 'Create list' }).click();
  await expect(page).toHaveURL(/\/lists\/[a-z0-9]{7}$/);
  await expect(main.getByRole('heading', { name: '#release-notes' })).toBeVisible();
  expect(await page.evaluate(() => window.spaNavigationMarker)).toBe(true);

  await main.getByLabel('List actions').click();
  await main.getByRole('button', { name: 'Rename & description…' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit list' });
  await edit.getByLabel('List name').fill('Release checklist');
  await edit.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(main.getByRole('heading', { name: '#release-checklist' })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test('archives and restores a list through JSON mutations', async ({ page }) => {
  await signIn(page);
  const headers = {
    'X-CSRF-Token': await page.locator('meta[name=csrf-token]').getAttribute('content'),
  };
  const space = await page.request.post('/api/v1/workspaces', {
    headers,
    data: { title: 'Archive ' + randomUUID().slice(0, 8) },
  });
  expect(space.ok()).toBeTruthy();
  const list = await page.request.post('/api/v1/lists', {
    headers,
    data: { workspace_id: (await space.json()).id, title: 'Archive this list' },
  });
  expect(list.ok()).toBeTruthy();
  await page.goto('/lists/' + (await list.json()).id);
  await page.getByLabel('List actions').click();
  await page.getByRole('button', { name: 'Archive list…' }).click();
  await page
    .getByRole('dialog', { name: 'Archive list?' })
    .getByRole('button', { name: 'Archive', exact: true })
    .click();
  const banner = page.getByRole('region', { name: 'Archived list' });
  await expect(banner).toBeVisible();
  await banner.getByRole('button', { name: 'Restore list…' }).click();
  await page
    .getByRole('dialog', { name: 'Restore list?' })
    .getByRole('button', { name: 'Restore', exact: true })
    .click();
  await expect(banner).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '#archive-this-list' })).toBeVisible();
});

test('section dragging shows an insertion line and saves the new order', async ({
  page,
  browserName,
}) => {
  await login(page);
  const space = await write(page, 'workspaces', { title: 'Order ' + randomUUID() });
  const list = await write(page, 'lists', {
    workspace_id: space.id,
    title: 'Ordered sections',
  });
  const first = await write(page, `lists/${list.id}/sections`, {
    title: 'First section',
  });
  const second = await write(page, `lists/${list.id}/sections`, {
    title: 'Second section',
  });
  await page.goto('/lists/' + list.id);

  const grip = page.getByRole('button', {
    name: 'Drag to reorder section First section',
  });
  const from = page.locator(`[data-section-id="${first.id}"]`);
  const target = page.locator(`[data-section-id="${second.id}"]`);
  const order = () =>
    page
      .locator('.task-section[data-section-title]')
      .evaluateAll((sections) => sections.map((section) => section.dataset.sectionId));
  const positions = async () => {
    await expect(grip).toBeVisible();
    const source = await grip.boundingBox();
    const destination = await target.boundingBox();
    return {
      start: { x: source.x + source.width / 2, y: source.y + source.height / 2 },
      end: {
        x: destination.x + destination.width / 2,
        y: destination.y + destination.height * 0.8,
      },
    };
  };
  const { start, end } = await positions();
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 12 });
  await page.mouse.move(end.x, end.y + 1);
  await expect(from).toHaveAttribute('data-section-dragging', 'true');
  await expect(target).toHaveAttribute('data-section-drop', 'after');
  await expect(target).toHaveCSS('box-shadow', /3px/);
  await page.mouse.up();
  await expect.poll(order).toEqual([second.id, first.id]);
  await page.reload();
  await expect.poll(order).toEqual([second.id, first.id]);

  await grip.press('ArrowUp');
  await expect.poll(order).toEqual([first.id, second.id]);

  if (browserName === 'chromium') {
    await page.setViewportSize({ width: 390, height: 844 });
    const touch = await page.context().newCDPSession(page);
    await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    const { start, end } = await positions();
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [start],
    });
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [end],
    });
    await expect(target).toHaveAttribute('data-section-drop', 'after');
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(order).toEqual([second.id, first.id]);
    await expect(target).not.toHaveAttribute('data-section-drop');
  }
});
