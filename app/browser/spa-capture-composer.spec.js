import { expect, test } from '@playwright/test';
import { button, login, unique } from './spa-support.js';

test('capture keeps explicit dates and priority in a draft and submits with the keyboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await login(page);
  const dialog = page.getByRole('dialog');
  const open = () => button(page, 'Capture a task…').click();
  const title = unique();
  await open();
  const taskTitle = dialog.getByLabel('Task', { exact: true });
  await expect(taskTitle).toHaveAttribute('autocorrect', 'on');
  await taskTitle.fill(title);
  await dialog.getByLabel('Priority', { exact: true }).selectOption('1');
  await button(dialog, 'Dates').click();
  await dialog.getByLabel('Due date').fill('2027-01-15');
  const description = dialog.getByLabel('Task description');
  await expect(description).toHaveAttribute('autocorrect', 'on');
  await description.fill('First line\nSecond line\nThird line\nFourth line');
  await description.press('Escape');
  await expect(dialog).toHaveCount(0);

  await open();
  await expect(dialog.getByLabel('Priority', { exact: true })).toHaveValue('1');
  await button(dialog, 'Dates set').click();
  await expect(dialog.getByLabel('Due date')).toHaveValue('2027-01-15');
  const posted = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/api/v1/capture'),
  );
  await description.press('Control+Enter');
  expect((await posted).postDataJSON()).toMatchObject({
    tasks: [{ title, description: 'First line\nSecond line\nThird line\nFourth line' }],
    metadata: { priority: 1, due_date: '2027-01-15' },
  });
});

test('the mobile capture dialog stays above the keyboard and scrolls inside the visible viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const viewport = Object.assign(new EventTarget(), { height: 844, offsetTop: 0 });
    Object.defineProperty(window, 'visualViewport', { value: viewport });
  });
  await login(page);
  await button(page, 'Capture a task…').click();
  const dialog = page.getByRole('dialog', { name: 'Add a task' });
  await expect(dialog.getByLabel('Task', { exact: true })).toBeFocused();
  expect((await dialog.boundingBox()).y).toBeLessThan(80);
  await dialog.getByLabel('Task', { exact: true }).fill(unique());
  await dialog.getByLabel('Task description').fill('Notes\n'.repeat(30));
  await page.evaluate(() => {
    Object.assign(visualViewport, { height: 380, offsetTop: 40 });
    visualViewport.dispatchEvent(new Event('resize'));
  });
  await expect
    .poll(async () => {
      const box = await dialog.boundingBox();
      return box.y + box.height;
    })
    .toBeLessThanOrEqual(420);
  await button(dialog, 'Add task').scrollIntoViewIfNeeded();
  await expect(button(dialog, 'Add task')).toBeInViewport();
});
