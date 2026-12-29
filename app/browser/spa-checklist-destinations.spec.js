import { test, expect } from '@playwright/test';
import { button, link, login, unique, write } from './spa-support.js';

test.use({ serviceWorkers: 'block' });

async function scenario(page) {
  await login(page);
  const space = await write(page, 'workspaces', { title: unique() });
  const list = await write(page, 'lists', { workspace_id: space.id, title: unique() });
  const section = await write(page, `lists/${list.id}/sections`, { title: unique() });
  const template = await write(page, 'organization/checklists', {
    name: unique(),
    items: [unique(), unique()],
  });
  return { space, list, section, template };
}

test('the opening click never chooses a list and changing lists clears the section', async ({
  page,
}) => {
  const { space, list, section, template } = await scenario(page);
  const other = await write(page, 'lists', { workspace_id: space.id, title: unique() });
  const target = await write(page, `lists/${other.id}/sections`, { title: unique() });
  await page.goto('/checklists');
  await button(page, `Add ${template.name} to a list`).click();
  const dialog = page.getByRole('dialog', { name: 'Add checklist to list' });
  const chooseList = button(dialog, 'Destination list');
  const chooseSection = button(dialog, 'Destination section');
  const submit = button(dialog, 'Add tasks');
  await chooseList.click();
  await expect(chooseList).toHaveAttribute('aria-expanded', 'true');
  await expect(button(dialog, list.title)).toBeVisible();
  await expect(chooseList).toHaveText('Choose a list');
  await expect(submit).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(chooseList).toBeFocused();
  await expect(chooseList).toHaveAttribute('aria-expanded', 'false');
  await chooseList.press('ArrowDown');
  await button(dialog, list.title).click();
  await chooseSection.click();
  await button(dialog, section.title).click();
  await expect(chooseSection).toHaveText(section.title);
  await chooseList.click();
  await button(dialog, other.title).click();
  await expect(chooseSection).toHaveText('No section');
  await chooseSection.click();
  await expect(button(dialog, section.title)).toHaveCount(0);
  await button(dialog, target.title).click();
  await submit.click();
  await link(page, 'View list').click();
  await expect(page).toHaveURL(/\?section=/);
  const destination = page.locator(`[data-section-id="${target.id}"]`);
  for (const item of template.items) await expect(link(destination, item)).toBeVisible();
});

test('retrying a new section creates just one copy of the section and its tasks', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { list, template } = await scenario(page);
  await page.goto('/checklists');
  await button(page, `Add ${template.name} to a list`).click();
  const dialog = page.getByRole('dialog', { name: 'Add checklist to list' });
  await button(dialog, 'Destination list').click();
  await button(dialog, list.title).click();
  await button(dialog, 'Destination section').click();
  await button(dialog, 'New section…').click();
  const name = dialog.getByLabel('New section name');
  await expect(name).toBeFocused();
  const submit = button(dialog, 'Add tasks');
  await name.fill('   ');
  await expect(submit).toBeDisabled();
  const title = unique();
  await name.fill(title);
  await page.route(
    '**/organization/checklists/*/apply',
    async (route) => {
      const response = await route.fetch();
      expect(response.ok()).toBeTruthy();
      await route.abort('failed');
    },
    { times: 1 },
  );
  await submit.click();
  await expect(dialog.getByRole('alert')).toContainText('could not be confirmed');
  await submit.click();
  await link(page, 'View list').click();
  await expect(page).toHaveURL(/\?section=/);
  const destination = page.locator(`[data-section-title="${title}"]`);
  await expect(destination).toHaveCount(1);
  for (const item of template.items) await expect(link(destination, item)).toHaveCount(1);
});

test('section actions preselect the section and reveal the new tasks on list and board', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { list, section, template } = await scenario(page);
  await page.goto(`/lists/${list.id}`);
  const destination = page.locator(`[data-section-id="${section.id}"]`);
  await page.getByLabel(`Toggle section ${section.title}`).click();
  for (const count of [1, 2]) {
    if (count === 2) {
      await button(page, 'List actions').click();
      await button(page, 'Switch to columns').click();
    }
    await button(page, `Actions for section ${section.title}`).click();
    await button(page, 'Add from checklist…').click();
    const dialog = page.getByRole('dialog', { name: 'Checklists', exact: true });
    await expect(button(dialog, 'Destination section')).toHaveText(section.title);
    await button(dialog, `Add ${template.name} to this list`).click();
    await expect(dialog).toBeHidden();
    for (const item of template.items) {
      await expect(link(destination, item)).toHaveCount(count);
      await expect(link(destination, item).first()).toBeInViewport();
      await expect(link(page, item)).toHaveCount(count);
    }
  }
});
