import { test, expect } from '@playwright/test';
import {
  button,
  createTask,
  link,
  login,
  panel,
  pauseRequest,
  unique,
  write,
} from './spa-support.js';

test.use({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });

async function listAction(page, action) {
  await button(page, 'List actions').click();
  await button(page, action).click();
}

test('columns create and open cards and move a task subtree between sections', async ({
  page,
}) => {
  await login(page);
  const space = await write(page, 'workspaces', { title: unique() });
  const list = await write(page, 'lists', { workspace_id: space.id, title: 'Release' });
  const ready = await write(page, `lists/${list.id}/sections`, { title: 'Ready' });
  await write(page, `lists/${list.id}/sections`, { title: 'Doing' });
  await page.goto('/lists/' + list.id);
  await page.locator('.list-header h1').click({ button: 'right' });
  await button(page, 'Switch to columns').click();

  const unsectioned = page.getByRole('region', { name: 'No section', exact: true });
  const source = page.getByRole('region', { name: 'Ready', exact: true });
  const destination = page.getByRole('region', { name: 'Doing', exact: true });
  const title = 'Check the release';
  const cardIn = (column, name = title) =>
    column.locator('article.task').filter({ has: link(page, name) });
  await expect(source).toHaveCSS('margin-top', '0px');
  await button(source, 'Ready').press('Shift+F10');
  await expect(button(source, 'Copy section reference')).toBeVisible();
  await page.keyboard.press('Escape');
  const existing = await write(page, 'capture', {
    list_id: list.id,
    section_id: ready.id,
    tasks: [{ title: 'Review the checklist' }],
  });
  await expect(link(source, existing[0].title)).toBeVisible();
  await button(source, 'Add task to Ready').click();
  await source.getByLabel('Task name').fill(title);
  const capture = await pauseRequest(page, '**/api/v1/capture');
  await button(source, 'Add task').click();
  await capture.started;
  const pending = source
    .locator('.task-branch > article.task.pending-task')
    .filter({ hasText: title });
  let node;
  let bounds;
  try {
    await expect(pending).toContainText('Saving');
    await expect(source.locator('.list-section-empty')).toHaveCount(0);
    await expect(page.locator('.pending-task').filter({ hasText: title })).toHaveCount(1);
    node = await pending.elementHandle();
    // Measure the save transition after the ordinary 3px card entrance has settled.
    await node.evaluate(async (card) => {
      await Promise.all(card.getAnimations().map((animation) => animation.finished));
    });
    bounds = await pending.boundingBox();
  } finally {
    capture.release();
  }
  await expect(cardIn(source)).toBeVisible();
  expect(
    await cardIn(source).evaluate((element, before) => element === before, node),
  ).toBe(true);
  const savedBounds = await cardIn(source).boundingBox();
  for (const dimension of ['x', 'y', 'width', 'height'])
    expect(Math.abs(savedBounds[dimension] - bounds[dimension])).toBeLessThan(1);
  await expect(pending).toHaveCount(0);
  const notesTitle = 'Prepare release notes';
  await button(unsectioned, 'Add task to No section').click();
  await unsectioned.getByLabel('Task name').fill(notesTitle);
  await button(unsectioned, 'Add task').click();
  await expect(cardIn(unsectioned, notesTitle)).toBeVisible();
  const board = await (await page.request.get(`/api/v1/lists/${list.id}/board`)).json();
  const task = board.tasks.find((item) => item.title === title);
  expect(task.section_id).toBe(ready.id);
  expect(board.tasks.find((item) => item.title === notesTitle).section_id).toBeNull();
  const child = await createTask(page, { list_id: list.id, parent_id: task.id });
  await page.reload();
  await expect(page.locator('#task-list')).not.toHaveClass(/list-columns/);

  await listAction(page, 'Switch to columns');
  await listAction(page, 'Make columns the default');
  await page.reload();
  const card = cardIn(source);
  await card.getByRole('link', { name: title }).click();
  await expect(panel(page).getByRole('heading', { name: title })).toBeVisible();
  await button(panel(page), 'Close task details').click();
  await expect(panel(page)).toHaveCount(0);

  await card.dragTo(destination);
  await expect(cardIn(destination)).toBeVisible();
  await expect(card).toHaveCount(0);
  await button(destination, 'Toggle sub-tasks for ' + title).click();
  await expect(cardIn(destination, child.title)).toBeVisible();

  await cardIn(destination).dragTo(unsectioned);
  await expect(cardIn(unsectioned)).toBeVisible();
  const updated = await (await page.request.get(`/api/v1/lists/${list.id}/board`)).json();
  for (const id of [task.id, child.id])
    expect(updated.tasks.find((item) => item.id === id).section_id).toBeNull();

  const otherList = await write(page, 'lists', {
    workspace_id: space.id,
    title: 'Notes',
  });
  await page.goto('/lists/' + otherList.id);
  await expect(page.locator('#task-list')).not.toHaveClass(/list-columns/);

  await page.goto('/lists/' + list.id);
  await expect(cardIn(unsectioned)).toBeVisible();
  const { revision } = await (await page.request.get('/api/v1/lists/' + list.id)).json();
  await write(page, 'lists/' + list.id, { revision, archived: true }, 'PATCH');
  await page.reload();
  await expect(cardIn(unsectioned)).toHaveAttribute('draggable', 'false');
  await expect(page.getByRole('button', { name: /^Add task/ })).toHaveCount(0);
  await listAction(page, 'Switch to list');
  await listAction(page, 'Make list the default');
  await page.reload();
  await expect(page.locator('#task-list')).not.toHaveClass(/list-columns/);
});

test('column edges fade where the board can scroll on desktop and mobile', async ({
  page,
}) => {
  await login(page);
  const space = await write(page, 'workspaces', { title: unique() });
  const list = await write(page, 'lists', {
    workspace_id: space.id,
    title: 'Release board',
  });
  await write(page, `lists/${list.id}/sections`, { title: 'Ready' });
  await page.goto('/lists/' + list.id);
  await listAction(page, 'Switch to columns');
  const viewport = page.locator('.list-columns .list-section-viewport');
  const scrollport = viewport.locator('.list-sections');
  const opacity = () =>
    viewport.evaluate((element) =>
      ['::before', '::after'].map((side) =>
        Number(getComputedStyle(element, side).opacity),
      ),
    );
  await expect.poll(opacity).toEqual([0, 0]);
  await page.setViewportSize({ width: 390, height: 900 });
  await expect.poll(opacity).toEqual([0, 1]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(opacity).toEqual([0, 0]);

  for (const title of ['Doing', 'Review', 'Done']) {
    await button(page, 'Add section').click();
    const editor = page.locator('.list-section-editor');
    await editor.getByLabel('Section name').fill(title);
    await button(editor, 'Add section').click();
    await expect(page.getByRole('region', { name: title, exact: true })).toBeVisible();
  }

  await expect.poll(opacity).toEqual([0, 1]);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await scrollport.evaluate((element) => {
      element.scrollLeft = 0;
    });
    await expect.poll(opacity).toEqual([0, 1]);
    await scrollport.evaluate((element) => {
      element.scrollLeft = (element.scrollWidth - element.clientWidth) / 2;
    });
    await expect.poll(opacity).toEqual([1, 1]);
    await scrollport.evaluate((element) => {
      element.scrollLeft = element.scrollWidth;
    });
    await expect.poll(opacity).toEqual([1, 0]);
  }
});
