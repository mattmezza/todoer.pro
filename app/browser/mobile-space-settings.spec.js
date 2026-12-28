import { test, expect } from '@playwright/test';
import { button, login, unique, write } from './spa-support.js';

test('space settings keep member names and controls usable at desktop and phone widths', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 812 });
  await login(page);
  const space = await write(page, 'workspaces', { title: unique() });
  await page.goto(`/space/${space.id}`);
  await button(page, 'Space actions').click();
  const menu = page.getByRole('group', { name: 'Space actions' });
  await expect(menu.locator('a, button').last()).toHaveAccessibleName('Archive space…');
  await menu.getByRole('link', { name: 'Space settings…' }).click();
  await expect(page.getByRole('heading', { name: 'Space settings' })).toBeVisible();
  const permissions = page.getByRole('region', { name: 'Members and access' });
  await expect(permissions.getByRole('link', { name: 'Invite by email…' })).toBeVisible();
  await expect(permissions.getByRole('heading', { name: 'Public access' })).toBeVisible();
  const member = permissions.locator('.member-row').first();
  const name = member.locator('strong');
  const role = member.getByRole('combobox');
  await expect(role).toHaveValue('owner');
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 812 });
    const memberBox = await member.boundingBox();
    const nameBox = await name.boundingBox();
    const roleBox = await role.boundingBox();
    expect(nameBox.height).toBeLessThan(30);
    expect(roleBox.x + roleBox.width).toBeLessThanOrEqual(memberBox.x + memberBox.width);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await permissions.getByLabel('Find an existing account').fill('alice');
  await expect(permissions.getByLabel('Member role')).toHaveValue('viewer');
});
