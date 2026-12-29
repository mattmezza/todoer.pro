import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { login, write } from './spa-support.js';

test.use({ serviceWorkers: 'block' });

async function openChecklists(page) {
  await page.getByRole('button', { name: 'List actions' }).click();
  await page.getByRole('button', { name: 'Checklists…' }).click();
  return page.getByRole('dialog', { name: 'Checklists', exact: true });
}

test('checklists can be edited and reused in existing lists', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/signin');
  await page.getByRole('button', { name: 'Enter development workspace' }).click();
  await page.waitForURL((url) => url.pathname !== '/signin', { waitUntil: 'commit' });
  const marker = randomUUID().slice(0, 8);
  const space = await write(page, 'workspaces', { title: `Travel ${marker}` });
  const list = await write(page, 'lists', { workspace_id: space.id, title: 'Packing' });
  await write(page, `lists/${list.id}/sections`, { title: 'Ready to pack' });
  await write(page, `lists/${list.id}/sections`, { title: 'Packed' });
  await page.goto(`/lists/${list.id}`);
  const name = `Trip ${marker}`;
  const edited = `Packing ${marker}`;
  const renamed = `Packing list ${marker}`;
  const bag = `Pack bag ${marker}`;
  const passport = `Check passport ${marker}`;

  const checklists = await openChecklists(page);
  await checklists.getByRole('button', { name: 'New checklist' }).click();
  const create = page.getByRole('dialog', { name: 'New checklist' });
  await create.getByLabel('Checklist name').fill(name);
  await create.getByLabel('Tasks', { exact: true }).fill(bag);
  await page.route(
    '**/api/v1/organization/checklists',
    async (route) => {
      await route.fetch();
      await route.abort('failed');
    },
    { times: 1 },
  );
  await create.getByRole('button', { name: 'Save checklist' }).click();
  await expect(create.getByRole('alert')).toContainText('could not be confirmed');
  await page.reload();
  await openChecklists(page);
  await checklists.getByRole('button', { name: 'New checklist' }).click();
  await expect(create.getByLabel('Checklist name')).toHaveValue(name);
  await expect(create.getByLabel('Tasks', { exact: true })).toHaveValue(bag);
  await create.getByRole('button', { name: 'Save checklist' }).click();
  await expect(checklists.getByRole('button', { name: `Edit ${name}` })).toHaveCount(1);
  await checklists.getByRole('button', { name: `Edit ${name}` }).click();
  const edit = page.getByRole('dialog', { name: 'Edit checklist' });
  await expect(edit.getByLabel('Task 1 title')).toHaveValue(bag);
  await edit.getByLabel('Checklist name').fill(edited);
  const firstTitle = edit.getByLabel('Task 1 title');
  await firstTitle.fill('Pack spare clothes and warm layers for the long weekend');
  await expect
    .poll(() => firstTitle.evaluate((field) => field.clientHeight))
    .toBeGreaterThan(50);
  await firstTitle.fill(bag);
  await firstTitle.press('Enter');
  await expect(edit.getByLabel('Task 2 title')).toBeFocused();
  await edit.getByLabel('Task 2 title').fill(passport);
  await edit.getByRole('button', { name: `Move ${passport} up` }).press('Enter');
  await expect(edit.getByLabel('Task 1 title')).toHaveValue(passport);
  await edit.getByRole('button', { name: 'Save checklist' }).click();

  await page.route(
    '**/api/v1/organization/checklists/*/apply',
    async (route) => {
      await route.fetch();
      await route.abort('failed');
    },
    { times: 1 },
  );
  await checklists.getByRole('button', { name: `Add ${edited} to this list` }).click();
  await expect(checklists.getByRole('alert')).toContainText('could not be confirmed');
  await page.reload();
  await page.getByRole('button', { name: 'List actions' }).click();
  await page.getByRole('button', { name: 'Switch to columns' }).click();
  const columns = page.locator('.list-columns .list-sections');
  await columns.getByRole('region', { name: 'Packed', exact: true }).waitFor();
  const offset = await columns.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
    return element.scrollLeft;
  });
  expect(offset).toBeGreaterThan(0);
  await openChecklists(page);
  await checklists.getByRole('button', { name: `Edit ${edited}` }).click();
  await page.setViewportSize({ width: 390, height: 355 });
  const save = edit.getByRole('button', { name: 'Save checklist' });
  await expect(save).toBeInViewport();
  expect(
    await edit.evaluate((element) => {
      const fields = element.querySelector('.checklist-fields');
      const footer = element.querySelector('.form-actions');
      return (
        fields.scrollHeight > fields.clientHeight &&
        fields.getBoundingClientRect().bottom <= footer.getBoundingClientRect().top
      );
    }),
  ).toBe(true);
  await edit.getByLabel('Checklist name').fill(renamed);
  await save.click();
  await page.setViewportSize({ width: 390, height: 844 });
  const add = checklists.getByRole('button', { name: `Add ${renamed} to this list` });
  await add.click();
  await expect(checklists).toBeHidden();
  await expect.poll(() => columns.evaluate((element) => element.scrollLeft)).toBe(0);
  const tasks = page.locator('#task-list');
  await expect(tasks.getByRole('link', { name: passport, exact: true })).toHaveCount(1);
  await expect(tasks.getByRole('link', { name: bag, exact: true })).toHaveCount(1);

  await page.goto('/lists/inbox');
  await openChecklists(page);
  await add.click();
  await expect(checklists).toBeHidden();
  await expect(tasks.getByRole('link', { name: passport, exact: true })).toHaveCount(1);
  await expect(tasks.getByRole('link', { name: bag, exact: true })).toHaveCount(1);

  await openChecklists(page);
  await checklists.getByRole('button', { name: `Edit ${renamed}` }).click();
  await edit.getByRole('button', { name: 'Delete checklist…' }).click();
  await page
    .getByRole('dialog', { name: 'Delete checklist?' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  await expect(add).toHaveCount(0);
  await checklists.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(tasks.getByRole('link', { name: bag, exact: true })).toBeVisible();
});

test('the checklist library creates, previews, applies and deletes reusable tasks', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1380, height: 900 });
  await login(page);
  const links = page.locator('.primary-navigation a');
  const primary = (await links.allTextContents()).map((name) => name.trim());
  expect(primary.indexOf('Checklists')).toBe(primary.indexOf('Recurring') + 1);
  const libraryLink = page
    .locator('.primary-navigation')
    .getByRole('link', { name: 'Checklists', exact: true });
  await libraryLink.click();
  await expect(page).toHaveURL(/\/checklists$/);
  await expect(libraryLink).toHaveAttribute('aria-current', 'page');

  const marker = randomUUID().slice(0, 8);
  const space = await write(page, 'workspaces', { title: `Events ${marker}` });
  const list = await write(page, 'lists', {
    workspace_id: space.id,
    title: `Workshop ${marker}`,
  });
  const name = `Room setup ${marker}`;
  const items = ['Set out chairs', 'Test projector', 'Print agenda', 'Put signs up'];
  // Reopen the deep link after creating a destination to load its session metadata.
  await page.goto('/checklists');
  await expect(
    page.getByRole('heading', { name: 'Checklists', exact: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'New checklist' }).click();
  const create = page.getByRole('dialog', { name: 'New checklist' });
  await expect(create.getByLabel('Checklist name')).toBeFocused();
  await create.getByLabel('Checklist name').fill(name);
  await create.getByLabel('Tasks', { exact: true }).fill(items.join('\n'));
  await create.getByRole('button', { name: 'Save checklist' }).click();
  const card = page
    .getByRole('list', { name: 'Saved checklists' })
    .locator(':scope > li')
    .filter({ has: page.getByRole('heading', { name }) });
  await expect(card).toContainText('4 tasks');
  await expect(card.getByText(items[3])).toBeHidden();
  await card.getByText('Show 1 more').click();
  await expect(card.getByText(items[3])).toBeVisible();

  await card.getByRole('button', { name, exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Edit checklist' });
  const extra = `Set out water ${marker}`;
  const description = 'Fill both pitchers before participants arrive.';
  const tag = 'guest, supplies';
  const subtask = 'Find the pitchers';
  const addTask = edit.getByRole('button', { name: 'Add task', exact: true });
  await edit.getByLabel('Task 1 title').fill('Arrange the chairs');
  await addTask.click();
  await edit.getByLabel('Task 5 title').fill(extra);
  await addTask.click();
  await edit.getByLabel('Task 6 title').fill('Temporary task');
  await edit.getByRole('button', { name: 'Remove Temporary task' }).click();
  await expect(edit.getByLabel('Task 5 title')).toBeFocused();
  const moveUp = edit.getByRole('button', { name: `Move ${extra} up` });
  await moveUp.click();
  await moveUp.click();
  await expect(edit.getByLabel('Task 3 title')).toHaveValue(extra);
  await edit.getByRole('button', { name: `Details for ${extra}` }).click();
  await edit.getByLabel('Description', { exact: true }).fill(description);
  const tags = edit.getByLabel('Tags', { exact: true });
  await tags.fill(tag);
  await tags.press('Enter');
  await tags.fill('temporary');
  await edit.getByRole('button', { name: 'Add tag' }).click();
  await edit.getByRole('button', { name: 'Remove tag temporary' }).click();
  await edit.getByRole('button', { name: 'Add subtask' }).click();
  const child = edit.getByLabel('Subtask 1 title');
  await expect(child).toBeFocused();
  await child.fill(subtask);
  await edit.getByRole('button', { name: 'Save checklist' }).click();
  await expect(card).toContainText('5 tasks · 1 subtask');
  await page.reload();
  await expect(card.getByText(description)).toBeVisible();
  await expect(card.getByText(tag, { exact: true })).toBeVisible();
  await expect(card.getByText('Arrange the chairs')).toBeVisible();
  await expect(card.getByText(subtask)).toBeHidden();
  await card.getByText('1 subtask', { exact: true }).click();
  await expect(card.getByText(subtask)).toBeVisible();

  await card.getByRole('button', { name: `Add ${name} to a list` }).click();
  const apply = page.getByRole('dialog', { name: 'Add checklist to list' });
  const submit = apply.getByRole('button', { name: 'Add tasks' });
  await expect(apply).toContainText('5 tasks · 1 subtask');
  await expect(submit).toBeDisabled();
  await apply.getByRole('button', { name: 'Destination list', exact: true }).click();
  await apply.getByRole('button', { name: list.title, exact: true }).click();
  await submit.click();
  const receipt = page
    .getByRole('status')
    .filter({ hasText: `Added 6 tasks to ${list.title}` });
  await receipt.getByRole('link', { name: 'View list' }).click();
  await expect(
    page.locator('#task-list').getByRole('link', { name: extra, exact: true }),
  ).toBeVisible();

  await libraryLink.click();
  await card.getByRole('button', { name: `Edit ${name}` }).click();
  await edit.getByRole('button', { name: 'Delete checklist…' }).click();
  await page
    .getByRole('dialog', { name: 'Delete checklist?' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  await expect(card).toHaveCount(0);
  await page.goBack();
  await expect(
    page.locator('#task-list').getByRole('link', { name: extra, exact: true }),
  ).toBeVisible();
});

test('the mobile drawer opens the checklist library and its empty state', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page.route('**/api/v1/organization/checklists', (route) =>
    route.fulfill({ json: [] }),
  );
  const drawer = page.getByRole('button', { name: 'Toggle navigation' });
  await drawer.click();
  const libraryLink = page.getByRole('link', { name: 'Checklists', exact: true });
  await libraryLink.click();
  await expect(drawer).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('heading', { name: 'No checklists yet' })).toBeVisible();
  const create = page.getByRole('button', { name: 'New checklist' });
  await create.click();
  const dialog = page.getByRole('dialog', { name: 'New checklist' });
  await expect(dialog.getByRole('button', { name: 'Save checklist' })).toBeInViewport();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(create).toBeFocused();
  await drawer.click();
  await expect(libraryLink).toHaveAttribute('aria-current', 'page');
});
