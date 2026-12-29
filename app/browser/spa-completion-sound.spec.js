import { test, expect } from '@playwright/test';
import {
  button,
  createTask,
  failure,
  link,
  listWithTask,
  login,
  openPanel,
  pauseRequest,
  row,
  unique,
  write,
} from './spa-support.js';

const checkNotes = [740, 1109];
const reopenNotes = [1109, 740];
const notes = (page) => page.evaluate(() => window.completionNotes);
const expectNotes = (page, expected) => expect.poll(() => notes(page)).toEqual(expected);

test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.completionNotes = [];
    window.completionAudioStarts = 0;
    window.AudioContext = class {
      state = 'suspended';
      currentTime = 0;
      async resume() {
        window.completionAudioStarts++;
        this.state = 'running';
      }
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
              window.completionNotes.push(hz);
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
});

test('checkbox sounds follow the saved change and share the device preference', async ({
  page,
}) => {
  const task = await listWithTask(page);
  const check = row(page, task.title).locator('.completion');
  const all = button(page.getByRole('group', { name: 'Task filter' }), 'All');
  await all.click();

  const path = '**/api/v1/tasks/' + task.id;
  const paused = await pauseRequest(page, path);
  await check.click();
  await paused.started;
  await expect(check).toBeDisabled();
  expect(await notes(page)).toEqual([]);
  paused.release();
  await expect(check).toHaveAttribute('aria-pressed', 'true');
  await expectNotes(page, checkNotes);

  await page.route(path, failure, { times: 1 });
  await check.click();
  await expect(row(page, task.title).getByRole('alert')).toContainText(
    'Service unavailable',
  );
  await expect(check).toHaveAttribute('aria-pressed', 'true');
  expect(await notes(page)).toEqual(checkNotes);
  await check.click();
  await expect(check).toHaveAttribute('aria-pressed', 'false');
  await expectNotes(page, [...checkNotes, ...reopenNotes]);
  expect(await page.evaluate(() => window.completionAudioStarts)).toBe(1);

  await page.goto('/settings');
  await page
    .getByLabel('Play a sound when completing or reopening tasks on this device')
    .uncheck();
  await page.goto('/lists/' + task.list_id);
  await all.click();
  await check.click();
  await expect(check).toHaveAttribute('aria-pressed', 'true');
  await check.click();
  await expect(check).toHaveAttribute('aria-pressed', 'false');
  expect(await notes(page)).toEqual([]);
  expect(await page.evaluate(() => window.completionAudioStarts)).toBe(0);
});

test('the sound gallery previews and saves independent effects for both directions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, '/settings');
  const saved = await (await page.request.get('/api/v1/notification-preferences')).json();
  const task = await createTask(page);
  try {
    const done = [470, 890];
    const reopened = [1060, 660];
    await button(page, 'Preview Snap for done tasks').click();
    await expectNotes(page, done);
    await page.getByRole('radio', { name: /^Snap/ }).check();
    await expect(page.getByRole('main').getByRole('status')).toContainText(
      'Task sound saved.',
    );

    await button(page, 'Reopened').click();
    await button(page, 'Preview Spark for reopened tasks').click();
    await expectNotes(page, [...done, ...reopened]);
    const updated = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/v1/notification-preferences') &&
        response.request().method() === 'PATCH',
    );
    await page.getByRole('radio', { name: /^Spark/ }).check();
    expect(await (await updated).json()).toMatchObject({
      completion_sound: 'snap',
      reopening_sound: 'spark',
    });

    await page.goto('/tasks/' + task.id);
    await button(page, 'Complete task').click();
    await expectNotes(page, done);
    await button(page, 'Undo').click();
    await expectNotes(page, [...done, ...reopened]);
  } finally {
    await write(
      page,
      'notification-preferences',
      {
        completion_sound: saved.completion_sound,
        reopening_sound: saved.reopening_sound,
      },
      'PATCH',
    );
  }
});

test('Inbox Undo and Calendar context actions sound the saved direction', async ({
  page,
}) => {
  await login(page);
  const inbox = await (await page.request.get('/api/v1/inbox')).json();
  const task = await createTask(page, { list_id: inbox.list_id });
  await page.reload();
  const item = row(page, task.title);
  await link(item, task.title).press('Shift+F10');
  const menu = page.getByRole('group', { name: 'Actions for ' + task.title });
  await button(menu, 'Complete task').click();
  await expectNotes(page, checkNotes);
  await button(page, 'Undo').click();
  await expect(item).toHaveAttribute('data-complete', 'false');
  await expectNotes(page, [...checkNotes, ...reopenNotes]);

  await item.locator('.inbox-plan-menu summary').click();
  await button(item, 'Today').click();
  await expect(page.locator('.spa-toast')).toContainText('Planned for Today');
  await page.goto('/plan');
  await button(page, 'Day').click();
  const event = page.locator('.calendar-event').filter({ has: link(page, task.title) });
  const eventCheck = button(event, 'Complete ' + task.title);
  await eventCheck.click();
  await expectNotes(page, checkNotes);
  await link(event, task.title).click({ button: 'right' });
  await button(menu, 'Reopen').click();
  await expect(eventCheck).toHaveAttribute('aria-pressed', 'false');
  await expectNotes(page, [...checkNotes, ...reopenNotes]);
});

test('section and list bulk completion sound once per confirmed write', async ({
  page,
}) => {
  await login(page);
  const space = await write(page, 'workspaces', { title: unique() });
  const list = await write(page, 'lists', { workspace_id: space.id, title: unique() });
  const section = await write(page, 'lists/' + list.id + '/sections', {
    title: unique(),
  });
  const [parent] = await write(page, 'capture', {
    list_id: list.id,
    section_id: section.id,
    tasks: [{ title: unique() }],
  });
  const child = await createTask(page, { list_id: list.id, parent_id: parent.id });
  const independent = await createTask(page, { list_id: list.id });
  await page.goto('/lists/' + list.id);

  const review = async (menuLabel) => {
    await button(page, menuLabel).click();
    await button(page, 'Mark all tasks complete…').click();
  };
  const dialog = page.getByRole('dialog', { name: 'Mark all tasks complete?' });
  const sectionMenu = 'Actions for section ' + section.title;
  await review(sectionMenu);
  await expect(dialog).toContainText('2 unfinished tasks');
  await button(dialog, 'Cancel').click();
  expect(await notes(page)).toEqual([]);
  expect(await page.evaluate(() => window.completionAudioStarts)).toBe(0);
  await review(sectionMenu);
  await button(dialog, 'Mark all complete').click();
  await expect(row(page, parent.title)).toHaveCount(0);
  await expectNotes(page, checkNotes);
  const savedChild = await (await page.request.get('/api/v1/tasks/' + child.id)).json();
  expect(savedChild.complete).toBe(true);
  await expect(row(page, independent.title)).toBeVisible();

  await review('List actions');
  await expect(dialog).toContainText('1 unfinished task');
  await button(dialog, 'Mark all complete').click();
  await expect(row(page, independent.title)).toHaveCount(0);
  await expectNotes(page, [...checkNotes, ...checkNotes]);
  const toast = page.locator('.spa-toast');
  await expect(toast).toContainText('Completed 1 task');
  await button(toast, 'Undo').click();
  await expect(row(page, independent.title)).toBeVisible();
  await expect(row(page, parent.title)).toHaveCount(0);
  await expectNotes(page, [...checkNotes, ...checkNotes, ...reopenNotes]);
});

test.describe('touch task panel', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('subtask changes and activity Undo sound once per action', async ({ page }) => {
    const parent = await listWithTask(page);
    const child = await createTask(page, { parent_id: parent.id });
    const details = await openPanel(page, parent.title);
    const rootCheck = details.locator('[data-root-complete]');
    const childCheck = details.locator(`[data-child-id="${child.id}"] .completion`);
    await childCheck.tap();
    await expect(childCheck).toHaveAttribute('aria-pressed', 'true');
    await expectNotes(page, checkNotes);

    await rootCheck.tap();
    await expect(rootCheck).toHaveAttribute('aria-pressed', 'true');
    await expectNotes(page, [...checkNotes, ...checkNotes]);
    await childCheck.tap();
    await expect(rootCheck).toHaveAttribute('aria-pressed', 'false');
    await expectNotes(page, [...checkNotes, ...checkNotes, ...reopenNotes]);

    await button(details, 'Task actions').tap();
    await button(details, 'Complete all sub-tasks').tap();
    const confirm = page.getByRole('dialog', { name: 'Complete sub-tasks?' });
    await button(confirm, 'Complete all').tap();
    await expect(rootCheck).toHaveAttribute('aria-pressed', 'true');
    const beforeUndo = [...checkNotes, ...checkNotes, ...reopenNotes, ...checkNotes];
    await expectNotes(page, beforeUndo);
    await button(details, 'Completed · View activity').tap();
    const activity = page.getByRole('dialog', { name: 'Task details' });
    await button(activity, 'Undo').tap();
    await expectNotes(page, [...beforeUndo, ...reopenNotes]);
  });

  test('touch swipes play the matching sound in both directions', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Uses the Chromium touch input protocol');
    const task = await listWithTask(page);
    const target = row(page, task.title);
    await button(page.getByRole('group', { name: 'Task filter' }), 'All').tap();
    const cdp = await page.context().newCDPSession(page);
    const swipe = async () => {
      await target.scrollIntoViewIfNeeded();
      const bounds = await target.boundingBox();
      const x = bounds.x + bounds.width * 0.24;
      const y = bounds.y + bounds.height / 2;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y }],
      });
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: x + 105, y }],
      });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await swipe();
    await expect(target).toHaveAttribute('data-complete', 'true');
    await expectNotes(page, checkNotes);
    const notice = page.getByRole('status').filter({ hasText: task.title });
    await button(notice, 'Dismiss').click();
    await expect(notice).toHaveCount(0);
    await swipe();
    await expect(target).toHaveAttribute('data-complete', 'false');
    await expectNotes(page, [...checkNotes, ...reopenNotes]);
  });
});
