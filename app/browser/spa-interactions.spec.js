import { test, expect } from '@playwright/test';
import {
  button,
  link,
  login,
  listWithTask,
  row,
  panel,
  pauseRequest,
} from './spa-support.js';

test.use({ serviceWorkers: 'block' });

test('task menus fit the viewport, support keyboard navigation and restore focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 525 });
  const task = await listWithTask(page);
  const item = row(page, task.title);
  const title = link(item, task.title);
  // Exercise focus-induced scrolling even with an otherwise empty list.
  await item.evaluate((node) => (node.style.marginTop = '110vh'));
  await expect(title).not.toBeInViewport();
  await title.focus();
  await page.keyboard.press('Shift+F10');
  const menu = item.getByRole('group', { name: 'Actions for ' + task.title });
  await expect(menu).toBeVisible();
  await expect(button(menu, 'Open details')).toBeFocused();
  await page.keyboard.press('End');
  await expect(button(menu, 'Move to trash…')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(button(menu, 'Open details')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(title).toBeFocused();
  await expect(menu).toHaveCount(0);
  await item.dispatchEvent('contextmenu', { button: 2, clientX: 370, clientY: 515 });
  await expect(menu).toBeVisible();
  await expect
    .poll(async () => {
      const bounds = await menu.boundingBox();
      return (
        !!bounds &&
        bounds.x >= 0 &&
        bounds.y >= 0 &&
        bounds.x + bounds.width <= 375 &&
        bounds.y + bounds.height <= 525
      );
    })
    .toBe(true);
  await button(menu, 'Export…').click();
  const dialog = page.getByRole('dialog', { name: 'Export task' });
  await expect(link(dialog, 'CSV')).toHaveAttribute('href', /kind=task.*format=csv/);
  await expect(menu).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
});

test('Escape dismisses the task menu before the panel, and detail tabs work on the full page', async ({
  page,
}) => {
  const task = await listWithTask(page);
  await link(page, task.title).click();
  await button(panel(page), 'Task actions').click();
  await expect(button(panel(page), 'Edit task…')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button(panel(page), 'Task actions')).toBeFocused();
  await link(panel(page), 'Open full task').click();
  await button(page, 'Task details').click();
  const details = panel(page);
  await expect(details.getByRole('tab', { name: 'Planning' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await details.getByRole('tab', { name: 'Tags' }).click();
  await expect(details.getByRole('tabpanel')).toContainText('No tags');
  await page.keyboard.press('ArrowRight');
  await expect(details.getByRole('tab', { name: 'Activity' })).toBeFocused();
  await button(details, 'Close task details').click();
  await expect(details).toHaveCount(0);
});

test('the bell and notification center show real empty state icons, including after a slow load', async ({
  page,
}) => {
  await page.route('**/api/v1/notifications?*', (route) =>
    route.fulfill({ json: { items: [], unread: 0, latest_id: 0 } }),
  );
  await login(page);
  const paused = await pauseRequest(page, '**/api/v1/notifications?unread=false&limit=5');
  await page.locator('[data-notification-toggle]').click();
  await paused.started;
  const popover = page.locator('.notification-popover');
  await expect(popover.locator('.skeleton-row')).toHaveCount(2);
  paused.release();
  await expect(popover).toContainText('No notifications yet.');
  await expect(popover.locator('.notification-empty use')).toHaveAttribute(
    'href',
    /#bell$/,
  );
  await popover.getByRole('link', { name: /View all notifications/ }).click();
  const empty = page.locator('main .planning-empty');
  await expect(empty).toContainText('No notifications yet.');
  await expect
    .poll(() => empty.locator('svg').evaluate((el) => el.getBBox().width))
    .toBeGreaterThan(0);
  await expect(button(page, 'Mark all as read')).toBeDisabled();
});

test('quick search focuses the input, opens the highlighted result and returns to the original view', async ({
  page,
}) => {
  const task = await listWithTask(page);
  await page.keyboard.press('/');
  const search = page.getByRole('dialog', { name: 'Quick search' });
  const field = search.getByRole('searchbox');
  await expect(field).toBeFocused();
  await field.fill(task.title);
  await expect(search.locator('[aria-selected=true]')).toContainText(task.title);
  await field.press('Enter');
  await expect(search).toHaveCount(0);
  await expect(page.getByRole('heading', { name: task.title })).toBeVisible();
  await page.goBack();
  await expect(link(page, task.title)).toBeVisible();
});

test('completion only sounds after a successful save and can be muted on the device', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.notes = [];
    window.AudioContext = class {
      state = 'running';
      currentTime = 0;
      createGain() {
        return {
          gain: {
            setValueAtTime() {},
            linearRampToValueAtTime() {},
            exponentialRampToValueAtTime() {},
          },
          connect() {},
        };
      }
      createOscillator() {
        return {
          frequency: {
            setValueAtTime() {},
            exponentialRampToValueAtTime(hz) {
              window.notes.push(hz);
            },
          },
          start() {},
          stop() {},
          connect(gain) {
            return gain;
          },
        };
      }
    };
  });
  const task = await listWithTask(page);
  const check = button(page, 'Complete ' + task.title);
  const pause = await pauseRequest(page, '**/api/v1/tasks/' + task.id);
  await check.click();
  await pause.started;
  await expect(check).toBeDisabled();
  expect(await page.evaluate(() => window.notes)).toHaveLength(0);
  pause.release();
  await expect(check).toHaveCount(0);
  expect(await page.evaluate(() => window.notes)).toHaveLength(2);
  await page.goto('/settings');
  await page.getByLabel(/Play a sound when completing/).uncheck();
  const second = await listWithTask(page);
  await button(page, 'Complete ' + second.title).click();
  await expect(link(page, second.title)).toHaveCount(0);
  expect(await page.evaluate(() => window.notes)).toHaveLength(0);
});

test('space, list and section menus keep separate actions on a narrow screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 570 });
  await login(page, '/spaces');
  const main = page.getByRole('main');
  await button(main, 'Add space').click();
  const dialog = page.getByRole('dialog', { name: 'Add a new space' });
  const name = 'Studio ' + crypto.randomUUID().slice(0, 8);
  await dialog.getByLabel('Space name').fill(name);
  await button(dialog, 'Create space').click();
  await main.getByRole('heading', { name: '@' + name }).click({ button: 'right' });
  const spaceMenu = main.getByRole('group', { name: 'Space actions' });
  await expect(button(spaceMenu, 'Archive space…')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button(main, 'Space actions')).toBeFocused();
  await button(main, 'Add list').click();
  const list = page.getByRole('dialog', { name: 'Add a new list' });
  await list.getByLabel('List name').fill('Sketches');
  await button(list, 'Create list').click();
  const heading = button(main, '#sketches');
  await heading.press('Shift+F10');
  const listMenu = main.getByRole('group', { name: 'List actions' });
  await expect(link(listMenu, 'List settings…')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(heading).toBeFocused();
  await button(main, 'Add section').click();
  await main.getByLabel('Section name').fill('Drafts');
  await button(main, 'Add section').click();
  const title = button(main, '$drafts');
  await title.click({ button: 'right' });
  const section = main.getByRole('group', { name: /Actions for section/i });
  await expect(button(section, 'Move all tasks to…')).toBeVisible();
  await expect(button(section, 'Archive section…')).toBeVisible();
  await button(section, 'Edit').click();
  await expect(main.getByLabel('Section name')).toHaveValue('Drafts');
  await expect(section).toHaveCount(0);
});
