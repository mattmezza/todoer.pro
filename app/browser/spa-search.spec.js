import { expect, test } from '@playwright/test';
import { button, listWithTask } from './spa-support.js';

test('quick search carries text into filters and clearing an empty result preserves it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const task = await listWithTask(page);
  await page.keyboard.press('/');
  const dialog = page.getByRole('dialog', { name: 'Quick search' });
  await dialog.getByRole('searchbox').fill(task.title);
  await dialog.getByRole('link', { name: /View all results/ }).click();
  const main = page.getByRole('main');
  const query = main.getByRole('searchbox');
  const results = main.getByRole('region', { name: 'Search results' });
  await expect(dialog).toHaveCount(0);
  await expect(query).toHaveValue(task.title);
  await expect(results).toContainText(task.title);
  await main.locator('summary').filter({ hasText: 'Filters' }).click();
  const selected = main.locator('.search-filters option:checked');
  const defaults = [
    'Everything',
    'All spaces',
    'All lists',
    'Open and completed',
    'Any priority',
    'All tasks',
    'Relevance',
  ];
  await expect(selected).toHaveText(defaults);
  await main.getByRole('combobox', { name: 'Status' }).selectOption('completed');
  await expect(results).toContainText('No matching items.');
  await button(results, 'Clear filters').click();
  await expect(query).toHaveValue(task.title);
  await expect(results).toContainText(task.title);
  await expect(selected).toHaveText(defaults);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await button(main, 'Clear search').click();
  await expect(query).toBeFocused();
  await expect(query).toHaveValue('');

  await page.setViewportSize({ width: 1728, height: 980 });
  await expect
    .poll(() =>
      results.evaluate((screen) => {
        const mainBox = screen.closest('main').getBoundingClientRect();
        const box = screen.getBoundingClientRect();
        return Math.abs(box.x + box.width / 2 - (mainBox.x + mainBox.width / 2));
      }),
    )
    .toBeLessThan(2);
});
