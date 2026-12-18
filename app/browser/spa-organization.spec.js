import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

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
  await expect(page).toHaveURL(/\/lists\/l_[a-z0-9]+$/);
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
