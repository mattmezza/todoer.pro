import { test, expect } from '@playwright/test';
import { button, listWithTask, createTask, row, openPanel, link } from './spa-support.js';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
async function swipe(target, dx) {
  const init = { pointerId: 3, pointerType: 'touch', clientX: 160, clientY: 100 };
  await target.dispatchEvent('pointerdown', init);
  await target.dispatchEvent('pointerup', { ...init, clientX: init.clientX + dx });
}

for (const surface of ['list', 'panel', 'page'])
  test('swipes only change the targeted row on ' + surface, async ({ page }) => {
    const task = await listWithTask(page);
    const subject =
      surface === 'list' ? task : await createTask(page, { parent_id: task.id });
    if (surface === 'panel') await openPanel(page, task.title);
    if (surface === 'page') await link(page, task.title).click();
    const target = row(page, subject.title);
    await expect(target).toBeVisible();
    await swipe(target, 95);
    await expect(page.locator('.spa-toast')).toContainText('Completed');
    await button(page, 'Undo').click();
    await expect(target).toHaveAttribute('data-complete', 'false');
    await swipe(target, -95);
    await expect(page.locator('.spa-toast')).toContainText('Archived');
    await button(page, 'Undo').click();
    await expect(target).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
  });
