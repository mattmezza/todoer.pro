import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('list capture opens a same-document task with editable sub-tasks and discussion', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/signin');
  await page.getByRole('button', { name: 'Enter development workspace' }).click();
  await page.goto('/lists/groceries');
  await page.evaluate(() => {
    window.todoerTaskTestDocument = document;
  });

  const tasks = page.locator('#task-list');
  const title = `SPA task ${randomUUID()}`;
  await tasks.getByRole('button', { name: 'Add task', exact: true }).first().click();
  const capture = tasks.locator('#capture-form');
  await capture.getByLabel('Task name').fill(`${title} +spa-test !! :30m`);
  await capture.getByRole('button', { name: 'Add task', exact: true }).click();

  const task = tasks.getByRole('link', { name: title, exact: true });
  await expect(task).toBeVisible();
  const row = task.locator('xpath=ancestor::article');
  await row.getByLabel(`Actions for ${title}`).click();
  await row.getByRole('button', { name: 'Open details' }).click();

  const panel = page.getByRole('complementary', { name: 'Task details' });
  await expect(panel.getByRole('heading', { name: title })).toBeVisible();
  await expect(panel.getByText('+spa-test', { exact: true })).toBeVisible();
  expect(
    await panel.evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
  await panel.getByRole('button', { name: 'Task actions' }).click();
  await panel.getByRole('link', { name: 'Open full task' }).click();
  await expect(page).toHaveURL(/\/tasks\//);
  expect(await page.evaluate(() => window.todoerTaskTestDocument === document)).toBe(
    true,
  );

  await page.getByRole('button', { name: 'Add sub-task', exact: true }).click();
  await page.getByLabel('Sub-task title').fill('Check the result');
  await page.getByRole('button', { name: 'Add sub-task', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Check the result' })).toBeVisible();

  await page.getByText('Add comment', { exact: true }).click();
  await page.getByLabel('Add a comment').fill('Checked the result.');
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  const comment = page.getByText('Checked the result.', { exact: true });
  await expect(comment).toBeVisible();
  await comment.click({ button: 'right' });
  await expect(page.getByRole('button', { name: 'Edit comment' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /Actions for comment/ })).toBeFocused();

  await page.getByRole('button', { name: 'Complete task', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Complete sub-tasks?' })
    .getByRole('button', { name: 'Complete all' })
    .click();
  await expect(
    page.getByRole('button', { name: 'Reopen task', exact: true }),
  ).toBeVisible();
});
