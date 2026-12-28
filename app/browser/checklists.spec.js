import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';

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
  await page.goto('/lists/groceries');
  const marker = randomUUID().slice(0, 8);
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
  await expect(edit.getByLabel('Tasks', { exact: true })).toHaveValue(bag);
  await edit.getByLabel('Checklist name').fill(edited);
  await edit.getByLabel('Tasks', { exact: true }).fill(`${passport}\n\n${bag}`);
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
  await openChecklists(page);
  await checklists.getByRole('button', { name: `Edit ${edited}` }).click();
  await edit.getByLabel('Checklist name').fill(renamed);
  await edit.getByRole('button', { name: 'Save checklist' }).click();
  const add = checklists.getByRole('button', { name: `Add ${renamed} to this list` });
  await add.click();
  await expect(checklists).toBeHidden();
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
