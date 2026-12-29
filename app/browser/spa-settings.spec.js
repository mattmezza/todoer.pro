import { expect, test } from '@playwright/test';
import { button, createTask, login, row, unique, write } from './spa-support.js';

test('settings navigation keeps the document and saves calendar preferences', async ({
  page,
}) => {
  await login(page, '/settings');
  const main = page.getByRole('main');
  const timezone = main.getByLabel('Timezone', { exact: true });
  await expect(timezone).toBeVisible();
  await expect(main.locator('#account-timezones option[value=UTC]')).toHaveCount(1);
  const original = await timezone.inputValue();
  const changed = original === 'UTC' ? 'Europe/Zurich' : 'UTC';
  await page.evaluate(() => {
    window.spaSettingsMarker = true;
  });
  await timezone.fill(changed);
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/notification-preferences') &&
      response.request().method() === 'PATCH',
  );
  await main.getByRole('button', { name: 'Save preferences', exact: true }).click();
  expect((await saved).ok()).toBeTruthy();
  await expect(main.getByRole('status')).toContainText('Calendar preferences saved.');
  const navigation = page.getByRole('navigation', { name: 'Settings', exact: true });
  await navigation.getByRole('link', { name: 'Appearance', exact: true }).click();
  await expect(
    main.getByRole('heading', { name: 'Appearance', exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(timezone).toHaveValue(changed);
  expect(await page.evaluate(() => window.spaSettingsMarker)).toBe(true);
  await timezone.fill(original);
  await main.getByRole('button', { name: 'Save preferences', exact: true }).click();
  await expect(main.getByRole('status')).toContainText('Calendar preferences saved.');
});

test.describe('Capture preferences', () => {
  // Ensure the intercepted write reaches Playwright even on service-worker-controlled pages.
  test.use({ serviceWorkers: 'block' });

  test('AI settings preserve a capture draft after a failed save on mobile', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, '/settings/ai');
    const main = page.getByRole('main');
    const instructions = main.getByLabel('Instructions', { exact: true });
    const details = instructions.locator('xpath=ancestor::details');
    await expect(details).toBeAttached();
    if (!(await details.evaluate((element) => element.open)))
      await details.locator('summary').click();
    await instructions.fill('Keep task titles concise.');
    await page.route('**/api/v1/capture/preferences', (route) =>
      route.request().method() === 'PUT'
        ? route.fulfill({
            status: 503,
            json: { error: { message: 'Try again shortly.' } },
          })
        : route.continue(),
    );
    await main.getByRole('button', { name: 'Save preferences', exact: true }).click();
    await expect(main.getByRole('alert')).toHaveText('Try again shortly.');
    await expect(instructions).toHaveValue('Keep task titles concise.');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
  });
});

test('mobile preference switches keep the handle inside the track', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await login(page, '/settings/general');
  for (const path of ['general', 'notifications', 'appearance']) {
    if (path !== 'general') await page.goto('/settings/' + path);
    const controls = page.locator('main input.toggle');
    await expect(controls.first()).toBeVisible();
    for (const control of await controls.all()) {
      const dimensions = await control.evaluate((input) => {
        const knob = getComputedStyle(input, '::before');
        const style = getComputedStyle(input);
        return {
          track:
            input.clientWidth -
            parseFloat(style.paddingLeft) -
            parseFloat(style.paddingRight),
          knob: parseFloat(knob.width),
        };
      });
      expect(dimensions.track).toBeGreaterThanOrEqual(dimensions.knob * 2);
    }
  }
});

test('appearance radius changes avatars and controls while list row highlights stay square', async ({
  page,
}) => {
  await login(page, '/settings/appearance');
  const { corner_radius } = await (
    await page.request.get('/api/v1/notification-preferences')
  ).json();
  const space = await write(page, 'workspaces', { title: unique() });
  const list = await write(page, 'lists', {
    workspace_id: space.id,
    title: unique(),
    color: '#9364ee',
    emoji: '🧩',
  });
  const task = await createTask(page, { list_id: list.id });
  const bell = page.locator('.notification-bell-toggle');
  try {
    for (const [label, buttonRadius, avatarRadius, bellRadius] of [
      ['None', '0px', '0%', '0px'],
      ['Large', '14.4px', '40%', '17.6px'],
    ]) {
      await page.getByRole('radio', { name: label, exact: true }).check();
      await button(page, 'Save appearance').click();
      await expect(page.locator('main')).toHaveAttribute(
        'data-corners',
        label.toLowerCase(),
      );
      await page.goto('/lists/' + task.list_id + '?task=' + task.id);
      const item = row(page, task.title);
      await expect(item).toHaveClass(/is-selected/);
      await expect(item).toHaveCSS('border-radius', '0px');
      await expect(button(page, 'Add task').first()).toHaveCSS(
        'border-radius',
        buttonRadius,
      );
      await expect(bell).toHaveCSS('border-radius', bellRadius);
      for (const avatar of [
        page.locator('.list-header-color'),
        page.locator('#navigation .profile-avatar'),
      ]) {
        await expect(avatar).toHaveCSS('border-radius', avatarRadius);
      }
      await page.goto('/space/' + space.id);
      const listDot = page
        .getByRole('navigation', { name: 'Lists', exact: true })
        .getByTitle(list.title)
        .locator('.list-dot');
      await expect(listDot).toHaveText('🧩');
      await expect(listDot).toHaveCSS('border-radius', avatarRadius);
      await expect(page.locator('.space-monogram')).toHaveCSS(
        'border-radius',
        avatarRadius,
      );
      await expect(page.locator('.space-list-card .space-list-mark')).toHaveCSS(
        'border-radius',
        avatarRadius,
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(bell).toBeVisible();
      await expect(bell).toHaveCSS('border-radius', bellRadius);
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.goto('/settings/appearance');
    }
  } finally {
    await write(page, 'notification-preferences', { corner_radius }, 'PATCH');
  }
});

test('Inbox settlement follows task completion, Undo and the account preference', async ({
  page,
}) => {
  await login(page);
  const prefs = await (await page.request.get('/api/v1/notification-preferences')).json();
  const task = await createTask(page);
  const taskRow = row(page, task.title);
  try {
    expect(prefs.auto_settle_completed).toBe(true);
    await page.reload();
    await button(taskRow, 'Complete task').click();
    await expect(taskRow).toHaveCount(0);
    await button(page, 'Undo').click();
    await expect(taskRow).toBeVisible();

    await page.goto('/settings');
    await page.getByLabel('Automatically settle completed tasks').uncheck();
    await button(page, 'Save Inbox preference').click();
    await expect(page.getByRole('main').getByRole('status')).toContainText(
      'Inbox preference saved.',
    );
    await page.goto('/inbox');
    await button(taskRow, 'Complete task').click();
    await expect(taskRow).toHaveAttribute('data-complete', 'true');
    await page.reload();
    await expect(taskRow).toHaveAttribute('data-complete', 'true');
  } finally {
    await write(
      page,
      'notification-preferences',
      { auto_settle_completed: prefs.auto_settle_completed },
      'PATCH',
    );
  }
});
