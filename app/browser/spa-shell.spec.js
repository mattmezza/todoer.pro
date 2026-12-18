import { test, expect } from '@playwright/test';
import {
  login,
  button,
  write,
  listWithTask,
  link,
  navigate,
  pauseRequest,
  unique,
} from './spa-support.js';

test.use({ serviceWorkers: 'block' });

test('about can close during loading and open after navigation under CSP', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.violations = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      if (/^(script|style)-src/.test(e.effectiveDirective))
        window.violations.push(e.effectiveDirective);
    });
  });
  await login(page);
  const about = async () => {
    await page.getByLabel('Open account and workspace menu').click();
    await button(page, 'About').click();
  };
  const pending = await pauseRequest(page, '**/api/v1/capabilities');
  await about();
  await pending.started;
  await page.keyboard.press('Escape');
  pending.release();
  await navigate(page, '/plan');
  await about();
  await expect(page.getByRole('dialog')).toContainText('Todoer Pro ·');
  expect(await page.evaluate(() => window.violations)).toEqual([]);
});
test('completed filter persists on reload and syncs across tabs', async ({
  page,
  context,
}) => {
  const task = await listWithTask(page);
  const second = await context.newPage();
  await second.goto(page.url());
  await expect(link(second, task.title)).toBeVisible();
  await button(page, 'Complete ' + task.title).click();
  await expect(link(page, task.title)).toHaveCount(0);
  await expect(link(second, task.title)).toHaveCount(0);
  await page.getByLabel('List actions').click();
  await button(page, 'Show completed').click();
  await expect(link(second, task.title)).toBeVisible();
  await page.reload();
  await expect(link(page, task.title)).toBeVisible();
});
test('download an authorized CSV list report', async ({ page }) => {
  await listWithTask(page);
  await page.getByLabel('List actions').click();
  await button(page, 'Export…').click();
  const download = page.waitForEvent('download');
  await link(page.getByRole('dialog'), 'CSV').click();
  const report = await download;
  expect(report.suggestedFilename()).toMatch(/\.csv$/);
  expect(await report.failure()).toBeNull();
});
test('archived space deletion requires the exact title', async ({ page }) => {
  await login(page);
  const name = '0000 ' + unique();
  const space = await write(page, 'workspaces', { title: name });
  await write(page, 'lists', { title: 'Roadmap', workspace_id: space.id });
  await page.goto('/spaces');
  const item = page.locator('[data-workspace="' + space.id + '"]');
  await expect(item.getByRole('link', { name: 'Roadmap', exact: true })).toBeVisible();
  await item.getByRole('link', { name, exact: true }).focus();
  await page.keyboard.press('Shift+F10');
  await expect(button(item, 'Edit space…')).toBeFocused();
  await button(item, 'Archive').click();
  const dialog = page.getByRole('dialog');
  await button(dialog, 'Archive').click();
  await expect(item).toHaveCount(0);
  await page.getByLabel('Show archived', { exact: true }).check();
  await item.getByRole('link', { name, exact: true }).click({ button: 'right' });
  await button(item, 'Delete…').click();
  await dialog.getByRole('textbox').fill(name + ' typo');
  await expect(button(dialog, 'Delete')).toBeDisabled();
  await dialog.getByRole('textbox').fill(name);
  await button(dialog, 'Delete').click();
  await expect(item).toHaveCount(0);
});
