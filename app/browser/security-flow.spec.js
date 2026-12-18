import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { button, listWithTask, login, openPanel } from './spa-support.js';

test.use({ serviceWorkers: 'block' });

test('sign-out follows the successful redirect without an error', async ({ page }) => {
  await login(page);
  await page.locator('.account-menu summary').click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/\/signin$/);
  await expect(
    page.getByRole('button', { name: 'Enter development workspace' }),
  ).toBeVisible();
  await page.goto('/settings?tab=general');
  await expect(page).toHaveURL(/\/signin\?next=/);
  expect(new URL(page.url()).searchParams.get('next')).toBe('/settings?tab=general');
  const api = await page.request.get('/api/v1/account/security');
  expect(api.status()).toBe(401);
  expect((await api.json()).error.code).toBe('unauthorized');
});

async function securityPage(page) {
  await page.route('**/api/v1/account/settings', (route) =>
    route.fulfill({ json: { account_security: true } }),
  );
  await page.route('**/api/v1/account/security', (route) =>
    route.fulfill({
      json: {
        email: 'test@example.invalid',
        has_password: true,
        recovery_codes_remaining: 0,
        totp_enabled: false,
        passkeys: [],
      },
    }),
  );
  await login(page, '/settings/security');
}

test('expired security proof opens sign-in and resumes the original action', async ({
  page,
}) => {
  let attempts = 0;
  await page.route('**/api/v1/account/totp/start', (route) => {
    attempts++;
    if (attempts === 2)
      return route.fulfill({ json: { setup_id: 'test-setup', secret: 'TEST', qr: '' } });
    return route.fulfill({
      status: 403,
      json: {
        error: {
          code: 'reauthentication_required',
          message: 'Sign in again to change account security',
        },
      },
    });
  });
  await securityPage(page);
  await button(page, 'Set up authenticator').click();
  const modal = page.getByRole('dialog', { name: 'Confirm it’s you' });
  const opened = page.waitForEvent('popup');
  await modal.getByRole('button', { name: 'Sign in', exact: true }).click();
  const popup = await opened;
  await expect(popup).toHaveURL(/\/signin\?next=/);
  const next = new URL(popup.url()).searchParams.get('next');
  expect(next).toBe('/today?reauth=complete');
  await expect(page).toHaveURL(/\/settings\/security$/);
  await popup.goto(next, { waitUntil: 'commit' });
  await expect(modal).toBeHidden();
  await expect(page.getByLabel('Verification code')).toBeVisible();
  expect(attempts).toBe(2);
  expect(popup.isClosed()).toBe(true);
});

test('displayed recovery codes download as a text file', async ({ page }) => {
  const codes = ['first-test-code', 'second-test-code'];
  await page.route('**/api/v1/account/recovery-codes', (route) =>
    route.fulfill({ json: { recovery_codes: codes } }),
  );
  await securityPage(page);
  await button(page, 'Generate recovery codes').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Confirm', exact: true })
    .click();
  await expect(page.locator('main pre')).toContainText(codes[0]);
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download recovery codes' }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe('todoer-recovery-codes.txt');
  const text = await readFile(await download.path(), 'utf8');
  for (const code of codes) expect(text).toContain(code);
});

test('password modal validates confirmation and releases controls after failure', async ({
  page,
}) => {
  let requests = 0;
  await page.route('**/api/v1/account/password', (route) => {
    requests++;
    return route.fulfill({
      status: 400,
      json: { error: { code: 'account', message: 'Current password did not match' } },
    });
  });
  await securityPage(page);
  await button(page, 'Change password').click();
  const modal = page.getByRole('dialog', { name: 'Change password' });
  await expect(modal).toBeVisible();
  await modal.getByLabel('Current password', { exact: true }).fill('wrong password');
  await modal
    .getByLabel('New password', { exact: true })
    .fill('a sufficiently long new password');
  await modal
    .getByLabel('Confirm new password', { exact: true })
    .fill('another sufficiently long password');
  await modal.getByRole('button', { name: 'Save password', exact: true }).click();
  await expect(modal.getByRole('alert')).toContainText('New passwords do not match');
  expect(requests).toBe(0);
  await modal
    .getByLabel('Confirm new password', { exact: true })
    .fill('a sufficiently long new password');
  await modal.getByRole('button', { name: 'Save password', exact: true }).click();
  await expect(modal.getByRole('alert')).toContainText('Current password did not match');
  await expect(
    modal.getByRole('button', { name: 'Save password', exact: true }),
  ).toBeEnabled();
  await modal.getByRole('button', { name: 'Close' }).click();
  await expect(modal).not.toBeVisible();
  await expect(button(page, 'Set up authenticator')).toBeEnabled();
});

test('cancelling a sign-in challenge leaves the original form and draft intact', async ({
  page,
}) => {
  let attempts = 0;
  await page.route('**/api/v1/account/password', (route) => {
    attempts++;
    return route.fulfill({
      status: 403,
      json: { error: { code: 'reauthentication_required' } },
    });
  });
  await securityPage(page);
  await button(page, 'Change password').click();
  const form = page.getByRole('dialog', { name: 'Change password' });
  await form.getByLabel('Current password').fill('synthetic draft');
  for (const name of ['New password', 'Confirm new password']) {
    await form.getByLabel(name, { exact: true }).fill('a sufficiently long new password');
  }
  await button(form, 'Save password').click();
  const challenge = page.getByRole('dialog', { name: 'Confirm it’s you' });
  await expect(challenge).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(challenge).toHaveCount(0);
  await expect(form.getByRole('alert')).toContainText('Sign-in cancelled');
  await expect(form.getByLabel('Current password')).toHaveValue('synthetic draft');
  await expect(button(form, 'Save password')).toBeEnabled();
  expect(attempts).toBe(1);
});

test('notification bell follows the edge of a right dock', async ({ page }) => {
  const task = await listWithTask(page);
  const bell = page.locator('[data-notification-bell]');
  const before = await bell.boundingBox();
  const panel = await openPanel(page, task.title);
  await expect(panel).toBeVisible();
  await expect
    .poll(async () => (await bell.boundingBox()).x)
    .toBeLessThan(before.x - 300);
  const shifted = await bell.boundingBox();
  expect(shifted.x + shifted.width).toBeLessThan((await panel.boundingBox()).x);
  await button(panel, 'Close task details').click();
  await expect
    .poll(async () => Math.abs((await bell.boundingBox()).x - before.x))
    .toBeLessThan(2);
});
