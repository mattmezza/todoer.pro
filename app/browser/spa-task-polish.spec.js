import { expect, test } from '@playwright/test';
import { button, createTask, login, unique, write } from './spa-support.js';

test.use({ serviceWorkers: 'block' });

test('task actions align on narrow and wide layouts when AI and storage are available', async ({
  page,
}) => {
  await login(page);
  const task = await createTask(page);
  await page.route('**/api/v1/assist/status', (route) =>
    route.fulfill({ json: { enabled: true } }),
  );
  await page.route('**/api/v1/tasks/*/discussion', (route) =>
    route.fulfill({
      json: { can_write: true, storage_enabled: true, files: [], comments: [] },
    }),
  );
  await page.goto('/tasks/' + task.id);
  const breakdown = button(page, 'AI breakdown…');
  const attach = button(page, 'Attach file');
  await expect(breakdown).toBeVisible();
  await expect(attach).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    // Measure one frame, including when the sidebar is transitioning between layouts.
    const [row, left, right, file, comment] = await page.evaluate(() =>
      [
        '.task-checklist-actions',
        '[data-child-composer]',
        '.panel-breakdown-action',
        '[data-file-choose]',
        '.discussion-composer > summary',
      ].map((selector) => {
        const element = document.querySelector(selector);
        const { x, y, right, height } = element.getBoundingClientRect();
        const { fontSize, fontWeight, padding, gap, color } = getComputedStyle(element);
        return {
          x,
          y,
          right,
          style: {
            height: Math.round(height),
            fontSize,
            fontWeight,
            padding,
            gap,
            color,
          },
        };
      }),
    );
    expect(left.y).toBeCloseTo(right.y, 0);
    expect(left.right).toBeLessThan(right.x);
    expect(right.right).toBeCloseTo(row.right, 0);
    for (const action of [file, comment]) {
      expect(action.x).toBeCloseTo(left.x, 0);
      expect(action.style).toEqual(left.style);
    }
  }
  const chooser = page.waitForEvent('filechooser');
  await attach.click();
  await chooser;
  await breakdown.click();
  await expect(page.getByRole('dialog', { name: 'Break down task' })).toBeVisible();
});

test('progress starts at the track edge and the periodic highlight respects reduced motion', async ({
  page,
}) => {
  await login(page);
  const space = await write(page, 'workspaces', { title: unique() });
  const list = await write(page, 'lists', { workspace_id: space.id, title: unique() });
  const section = await write(page, 'lists/' + list.id + '/sections', {
    title: 'Packing',
  });
  const [task] = await write(page, 'capture', {
    list_id: list.id,
    section_id: section.id,
    tasks: [{ title: 'Passport' }, { title: 'Charger' }],
  });
  const open = () => page.goto('/lists/' + list.id);
  await open();
  const heading = page.locator('[data-section-id="' + section.id + '"] .section-heading');
  const fill = heading.locator('.section-progress-line');
  await expect(heading).toHaveAttribute('data-progress', '0');
  await expect(fill).toHaveCSS('width', '0px');
  await expect(fill).toHaveCSS('animation-name', 'none');
  await write(
    page,
    'tasks/' + task.id,
    { revision: task.revision, complete: true },
    'PATCH',
  );
  await open();
  await expect(heading).toHaveAttribute('data-progress', '50');
  await expect(fill).toHaveCSS('animation-duration', '45s');
  // Sample both boxes in the same frame while the sidebar settles.
  const [track, filled] = await heading.evaluate((element) =>
    [element, element.querySelector('.section-progress-line')].map((node) =>
      node.getBoundingClientRect().toJSON(),
    ),
  );
  expect(filled.x).toBeCloseTo(track.x, 0);
  expect(filled.width).toBeCloseTo(track.width / 2, 0);
  await page.goto('/space/' + space.id);
  const bar = page.getByRole('progressbar', { name: 'Tasks completed in ' + list.title });
  await expect(bar).toHaveAttribute('value', '1');
  await expect(bar).toHaveAttribute('max', '2');
  await expect(bar).toHaveCSS('animation-duration', '45s');
  const sample = async (ms) => {
    await bar.evaluate((el, time) => {
      const animation = el
        .getAnimations()
        .find((a) => a.animationName === 'progress-sweep');
      animation.pause();
      animation.currentTime = time;
    }, ms);
    return bar.screenshot();
  };
  const still = await sample(1000);
  const sweep = await sample(44100);
  expect(sweep.equals(still)).toBe(false);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(bar).toHaveCSS('animation-name', 'none');
});

test('mobile progress uses the saved interval on list and space pages', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, '/settings/appearance');
  const { progress_animation } = await (
    await page.request.get('/api/v1/notification-preferences')
  ).json();
  const space = await write(page, 'workspaces', { title: unique() });
  const list = await write(page, 'lists', { workspace_id: space.id, title: unique() });
  const section = await write(page, 'lists/' + list.id + '/sections', {
    title: 'Packing',
  });
  const [task] = await write(page, 'capture', {
    list_id: list.id,
    section_id: section.id,
    tasks: [{ title: 'Passport' }, { title: 'Charger' }],
  });
  await write(
    page,
    'tasks/' + task.id,
    { revision: task.revision, complete: true },
    'PATCH',
  );
  const interval = page.getByLabel('Progress bar animation');
  try {
    for (const [value, duration] of [
      ['5s', '5s'],
      ['continuous', '1.8s'],
      ['never', '0s'],
    ]) {
      await interval.selectOption(value);
      await button(page, 'Save appearance').click();
      await expect(page.locator('main')).toHaveAttribute(
        'data-progress-animation',
        value,
      );
      const animation = value === 'never' ? 'none' : 'progress-sweep';
      await page.goto('/lists/' + list.id);
      const fill = page.locator(
        '[data-section-id="' + section.id + '"] .section-progress-line',
      );
      await expect(fill).toHaveCSS('animation-name', animation);
      await expect(fill).toHaveCSS('animation-duration', duration);
      await page.goto('/space/' + space.id);
      const bar = page.getByRole('progressbar', {
        name: 'Tasks completed in ' + list.title,
      });
      await expect(bar).toHaveCSS('animation-name', animation);
      await expect(bar).toHaveCSS('animation-duration', duration);
      await page.goto('/settings/appearance');
      await expect(interval).toHaveValue(value);
    }
  } finally {
    await write(page, 'notification-preferences', { progress_animation }, 'PATCH');
  }
});
