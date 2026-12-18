import { expect, test } from '@playwright/test';

async function openSettings(page, path) {
  await page.goto('/signin');
  await page.getByRole('button', { name: 'Enter development workspace' }).click();
  await page.goto(path);
}

test('settings navigation keeps the document and saves calendar preferences', async ({
  page,
}) => {
  await openSettings(page, '/settings');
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

test('AI settings preserve a capture draft after a failed save on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSettings(page, '/settings/ai');
  const main = page.getByRole('main');
  const instructions = main.getByLabel('Instructions', { exact: true });
  const details = instructions.locator('xpath=ancestor::details');
  await expect(details).toBeAttached();
  if (!(await details.evaluate((element) => element.open)))
    await details.locator('summary').click();
  await instructions.fill('Keep task titles concise.');
  await page.route('**/api/v1/capture/preferences', (route) =>
    route.request().method() === 'PUT'
      ? route.fulfill({ status: 503, json: { error: { message: 'Try again shortly.' } } })
      : route.continue(),
  );
  await main.getByRole('button', { name: 'Save preferences', exact: true }).click();
  await expect(main.getByRole('alert')).toHaveText('Try again shortly.');
  await expect(instructions).toHaveValue('Keep task titles concise.');
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test('mobile preference switches keep the handle inside the track', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await openSettings(page, '/settings/general');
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
