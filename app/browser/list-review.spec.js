import { test, expect } from '@playwright/test';
import { button, createTask, login, row, unique, write } from './spa-support.js';

test('remembers the list task filter and lets mobile users manage sections', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  const space = await write(page, 'workspaces', { title: unique() });
  const list = await write(page, 'lists', {
    workspace_id: space.id,
    title: 'Review source',
  });
  const destination = await write(page, 'lists', {
    workspace_id: space.id,
    title: unique(),
  });
  const first = await write(page, `lists/${list.id}/sections`, {
    title: 'First section',
  });
  const second = await write(page, `lists/${list.id}/sections`, {
    title: 'Second section',
  });
  const finished = await createTask(page, { list_id: list.id });
  const open = await createTask(page, { list_id: list.id });
  await write(
    page,
    `tasks/${finished.id}`,
    { revision: finished.revision, complete: true },
    'PATCH',
  );
  await page.goto(`/lists/${list.reference}`);
  const main = page.getByRole('main');
  const filter = main.getByRole('group', { name: 'Task filter' });
  await expect(row(page, open.title)).toBeVisible();
  await expect(row(page, finished.title)).toHaveCount(0);
  await button(filter, 'All').click();
  await expect(row(page, finished.title)).toBeVisible();
  await page.reload();
  await expect(button(filter, 'All')).toHaveAttribute('aria-pressed', 'true');
  await expect(row(page, finished.title)).toBeVisible();
  await button(filter, 'Open').click();
  await expect(row(page, finished.title)).toHaveCount(0);

  await button(main, 'Actions for section First section').click();
  await button(main, 'Move to list…').click();
  const dialog = page.getByRole('dialog', { name: 'Move section to list' });
  const listSelect = dialog.getByLabel('Destination list');
  await listSelect.selectOption({ label: destination.title });
  await expect(listSelect).toHaveValue(destination.id);
  await button(dialog, 'Cancel').click();
  await expect(dialog).toHaveCount(0);

  await button(main, 'Actions for section Second section').click();
  await button(main, 'Move section up').click();
  const ids = () =>
    main
      .locator('.task-section[data-section-title]')
      .evaluateAll((nodes) => nodes.map((node) => node.dataset.sectionId));
  await expect.poll(ids).toEqual([second.id, first.id]);

  await button(main, 'Add section').click();
  const editor = main.locator('.list-section-editor');
  await editor.getByLabel('Section name').fill('New section');
  await editor.getByLabel('Section description').fill('Section context');
  await button(editor, 'Add section').click();
  await expect(main.getByRole('heading', { name: '$new-section' })).toBeVisible();
  await page.reload();
  await expect(main.getByText('Section context', { exact: true })).toBeVisible();
});
