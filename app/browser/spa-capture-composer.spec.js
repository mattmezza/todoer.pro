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
  await dialog.getByLabel('Task', { exact: true }).fill(title);
  await dialog.getByLabel('Priority', { exact: true }).selectOption('1');
  await button(dialog, 'Dates').click();
  await dialog.getByLabel('Due date').fill('2027-01-15');
  const description = dialog.getByLabel('Task description');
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
