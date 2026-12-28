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
  // A late scroll adjustment must keep a keyboard menu attached to its visible row.
  const before = (await title.boundingBox()).y;
  await page.evaluate(() => window.scrollBy(0, -12));
  await expect.poll(async () => (await title.boundingBox()).y).toBeGreaterThan(before);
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
  await expect(button(panel(page), 'Rename task…')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button(panel(page), 'Task actions')).toBeFocused();
  await button(panel(page), 'Open task details').click();
  const inspector = page.getByRole('dialog', { name: 'Task details' });
  await expect(inspector.getByRole('tab', { name: 'Planning' })).toBeVisible();
  await page.keyboard.press('Escape');
  await button(panel(page), 'Task actions').click();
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
  await page.setViewportSize({ width: 390, height: 720 });
  await expect(page.locator('[data-notification-toggle]')).toBeHidden();
  await button(details, 'Close task details').click();
  await expect(page.locator('[data-notification-toggle]')).toBeVisible();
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
  await expect(section.locator('a, button').last()).toHaveAccessibleName(
    'Archive section…',
  );
  await button(section, 'Edit').click();
  await expect(main.getByLabel('Section name')).toHaveValue('Drafts');
  await expect(section).toHaveCount(0);
});

test('notification type composes with the unread filter and centers the empty state', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1728, height: 980 });
  await page.route('**/api/v1/notifications?*', (route) =>
    route.fulfill({ json: { items: [], unread: 0, latest_id: 0 } }),
  );
  await login(page, '/notifications');
  const inbox = page.getByRole('region', { name: 'Notification inbox' });
  const filter = inbox.getByRole('combobox', { name: 'Type' });
  await button(inbox, 'Unread').click();
  const loaded = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return (
      url.pathname === '/api/v1/notifications' &&
      url.searchParams.get('kind') === 'reminder'
    );
  });
  await filter.selectOption('reminder');
  expect(new URL((await loaded).url()).searchParams.get('unread')).toBe('true');
  const heading = inbox.getByRole('heading', { name: 'No matching notifications.' });
  const box = await inbox.boundingBox();
  const empty = await heading.boundingBox();
  expect(Math.abs(empty.x + empty.width / 2 - (box.x + box.width / 2))).toBeLessThan(2);
  await button(inbox, 'Clear type filter').click();
  await expect(filter).toHaveValue('');
  await expect(
    inbox.getByRole('heading', { name: 'You’re all caught up.' }),
  ).toBeVisible();
});

test('the last unread alert keeps its dates, public link and keyboard return point', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 680 });
  let unread = true;
  await page.route('**/api/v1/notifications**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.endsWith('/read')) {
      expect(req.postDataJSON()).toEqual({ id: 42, through: 42 });
      unread = false;
      return route.fulfill({ status: 204 });
    }
    const item = {
      id: 42,
      title: 'Pick up the keys',
      list_title: 'Errands',
      kind: 'reminder',
      created_at: Math.floor(Date.now() / 1000),
      task_reference: 'jv28xwj',
      planned: { kind: 'date', date: '2027-03-16' },
      due: { kind: 'timed', local: '2027-03-18T09:45:00', timezone: 'Europe/Zurich' },
      unread,
    };
    return route.fulfill({
      json: {
        items: !unread && url.searchParams.get('unread') === 'true' ? [] : [item],
        latest_id: 42,
        unread: Number(unread),
      },
    });
  });
  await login(page);
  const toggle = page.locator('[data-notification-toggle]');
  await toggle.click();
  const recent = page.getByRole('region', { name: 'Recent notifications' });
  const linkToTask = recent.getByRole('link', { name: /Pick up the keys/ });
  await expect(linkToTask).toHaveAttribute('href', '/tasks/jv28xwj');
  await expect(linkToTask).toContainText(/Planned .*16.*Due .*18.*09:45 Europe\/Zurich/);
  await recent.getByRole('link', { name: /View all notifications/ }).click();
  const filter = button(page, 'Unread');
  await filter.click();
  const mark = button(page, 'Mark as read: Pick up the keys');
  await mark.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-notification-items]')).toContainText(
    'You’re all caught up.',
  );
  await expect(filter).toBeFocused();
  await expect(toggle).toHaveAccessibleName('Notifications');
});
