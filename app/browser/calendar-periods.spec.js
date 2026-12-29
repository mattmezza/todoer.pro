import { test, expect } from '@playwright/test';
import {
  button,
  createTask,
  limitPlanEntries,
  login,
  pauseRequest,
} from './spa-support.js';

test.use({ serviceWorkers: 'block' });

const datePicker = (page) => page.getByLabel('Go to date');
const timeGrid = (page) => page.getByRole('region', { name: 'Calendar time grid' });
const periods = (board) => board.locator('[data-calendar-period]');

test('the time grid scrolls hours and dates independently and loads the next day on demand', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await login(page, '/spaces');
  const task = await createTask(page, { metadata: { planned_date: '2027-02-19' } });
  await limitPlanEntries(page, task.id);
  await page.route('**/api/v1/events?*', (route) => route.abort());
  const loaded = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/api/v1/plan') loaded.push(url.searchParams.get('from'));
  });
  await page.goto('/plan?view=day&date=2027-02-17');
  const grid = timeGrid(page);
  await expect(periods(grid)).toHaveCount(3);
  await expect.poll(() => loaded.length).toBe(3);
  const historyLength = await page.evaluate(() => history.length);
  const top = await grid.evaluate((node) => node.scrollTop);
  await grid.hover({ position: { x: 150, y: 240 } });
  await page.mouse.wheel(0, 240);
  await expect
    .poll(() => grid.evaluate((node) => node.scrollTop))
    .toBeGreaterThan(top + 150);
  await expect(datePicker(page)).toHaveValue('2027-02-17');

  const dayWidth = await grid
    .locator('.calendar-day-heading')
    .first()
    .evaluate((node) => node.offsetWidth);
  await page.mouse.wheel(dayWidth, 0);
  await expect(datePicker(page)).toHaveValue('2027-02-18');
  await expect.poll(() => loaded.length).toBe(4);
  expect(loaded.at(-1)).toBe('2027-02-19');
  const planned = page.getByRole('link', { name: task.title });
  await expect(planned).toBeAttached();
  const laterTop = await grid.evaluate((node) => node.scrollTop);

  await grid.hover({ position: { x: 150, y: 25 } });
  await page.mouse.wheel(0, 120);
  await expect(datePicker(page)).toHaveValue('2027-02-19');
  await expect(planned).toBeInViewport();
  await expect(periods(grid)).toHaveCount(3);
  expect(await grid.evaluate((node) => node.scrollTop)).toBe(laterTop);
  expect(await page.evaluate(() => history.length)).toBe(historyLength);

  await grid.press('ArrowLeft');
  await expect(datePicker(page)).toHaveValue('2027-02-18');
  await expect(planned).not.toBeInViewport();
  expect(loaded.filter((date) => date === '2027-02-17')).toHaveLength(1);
  await page.goBack();
  await expect(datePicker(page)).toHaveValue('2027-02-19');
  await page.unrouteAll({ behavior: 'wait' });
});

test('months scroll through their full content and snap in both directions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 830 });
  await login(page, '/spaces');
  await page.goto('/plan?view=month&date=2027-03-15');
  const board = page.getByRole('region', { name: 'Date periods' });
  const current = board.locator('[data-calendar-period="2027-03-01"]');
  const next = board.locator('[data-calendar-period="2027-04-01"]');
  const distanceTo = async (target) => {
    const [bounds, section] = await Promise.all([
      board.boundingBox(),
      target.boundingBox(),
    ]);
    return Math.round(section.y - bounds.y - 1);
  };
  await expect(current.getByRole('heading', { name: 'March 2027' })).toBeInViewport();
  await board.hover({ position: { x: 150, y: 210 } });
  const top = await board.evaluate((node) => node.scrollTop);
  const [wholeMonth, viewport] = await Promise.all([
    current.evaluate((node) => node.offsetHeight),
    board.evaluate((node) => node.clientHeight),
  ]);
  await page.mouse.wheel(0, wholeMonth - viewport - 24);
  await expect
    .poll(() => board.evaluate((node) => node.scrollTop))
    .toBeGreaterThan(top + 120);
  await expect(datePicker(page)).toHaveValue('2027-03-15');
  await expect(
    current.getByRole('button', { name: 'Wed, Mar 31', exact: true }),
  ).toBeInViewport();

  await board.evaluate(
    (node, delta) => node.scrollBy(0, delta),
    (await distanceTo(next)) + 12,
  );
  await expect(datePicker(page)).toHaveValue('2027-04-01');
  await expect.poll(async () => Math.abs(await distanceTo(next))).toBeLessThan(2);
  await expect(periods(board)).toHaveCount(3);
  await board.evaluate(
    (node, delta) => node.scrollBy(0, delta),
    (await distanceTo(current)) - 12,
  );
  await expect(datePicker(page)).toHaveValue('2027-03-01');
  await expect.poll(async () => Math.abs(await distanceTo(current))).toBeLessThan(2);
});

test('loading an earlier agenda keeps the current week in place', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, '/spaces');
  const task = await createTask(page, { metadata: { planned_date: '2027-10-04' } });
  await page.route('**/api/v1/events?*', (route) => route.abort());
  const earlier = await pauseRequest(page, '**/api/v1/plan?from=2027-10-04*');
  await page.goto('/plan?view=agenda&date=2027-10-13');
  await earlier.started;
  const board = page.getByRole('region', { name: 'Date periods' });
  const current = board.locator('[data-calendar-period="2027-10-11"]');
  const previous = board.locator('[data-calendar-period="2027-10-04"]');
  const heading = current.getByRole('heading');
  await expect(heading).toBeInViewport();
  const { y } = await current.boundingBox();
  earlier.release();
  await expect(previous.getByRole('link', { name: task.title })).toBeAttached();
  await expect
    .poll(async () => Math.abs((await current.boundingBox()).y - y))
    .toBeLessThan(2);
  await expect(datePicker(page)).toHaveValue('2027-10-13');
});

test('touch swipes snap to dates without widening the mobile page', async ({
  browser,
  browserName,
  baseURL,
}) => {
  test.skip(
    browserName !== 'chromium',
    'Native touch input uses the Chrome DevTools Protocol.',
  );
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  });
  try {
    const page = await context.newPage();
    await login(page, '/plan?view=day&date=2027-05-04');
    const grid = timeGrid(page);
    await expect(grid).toBeVisible();
    const bounds = await grid.boundingBox();
    const cdp = await context.newCDPSession(page);
    const contact = { x: bounds.x + bounds.width - 30, y: bounds.y + 170 };
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [contact],
    });
    for (let step = 0; step < 8; step++) {
      contact.x -= 28;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [contact],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(datePicker(page)).toHaveValue('2027-05-05');
    await expect(
      grid.getByRole('button', { name: 'Wed, May 5', exact: true }),
    ).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await grid.evaluate((node) => (node.scrollTop = node.scrollHeight));
    const lastHour = grid.getByRole('button', {
      name: 'Add task on Wed, May 5 at 23:00',
    });
    await expect(lastHour).toBeInViewport({ ratio: 0.99 });
    const [calendar, navigation] = await Promise.all([
      grid.boundingBox(),
      page.locator('.reference-mobile-bar').boundingBox(),
    ]);
    expect(calendar.y + calendar.height).toBeLessThanOrEqual(navigation.y);
    await button(page, 'Previous').tap();
    await expect(datePicker(page)).toHaveValue('2027-05-04');
  } finally {
    await context.close();
  }
});

test('custom dates validate and apply after opening the range form', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, '/plan?view=custom&date=2027-01-05&from=2027-01-05&to=2027-01-08');
  const start = page.getByLabel('Start date');
  const end = page.getByLabel('End date');
  await expect(start).toHaveValue('2027-01-05');
  await end.fill('2027-01-01');
  await button(page, 'Apply').click();
  await expect(page.getByRole('alert')).toContainText('Choose an end date');
  await end.fill('2027-01-12');
  await button(page, 'Apply').click();
  await expect(page).toHaveURL(/to=2027-01-12/);
  await expect(end).toHaveValue('2027-01-12');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await button(page, 'Next').click();
  await expect(start).toHaveValue('2027-01-13');
  await expect(end).toHaveValue('2027-01-20');
});
