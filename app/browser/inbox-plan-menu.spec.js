import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test.use({ viewport: { width: 320, height: 568 }, hasTouch: true });

for (const side of ['below', 'above']) {
  test(`mobile Inbox Plan menu fits ${side} its trigger`, async ({ page }) => {
    await page.goto('/signin');
    await page.getByRole('button', { name: 'Enter development workspace' }).click();
    await page.goto('/inbox');
    const csrf = await page.locator('meta[name="csrf-token"]').getAttribute('content');
    const intake = await (await page.request.get('/api/v1/inbox')).json();
    const title = `Plan menu ${randomUUID()}`;
    const response = await page.request.post('/api/v1/capture', {
      headers: { 'x-csrf-token': csrf, 'Idempotency-Key': randomUUID() },
      data: {
        list_id: intake.list_id,
        tasks: Array.from({ length: 9 }, (_, i) => ({ title: `${title} ${i}` })),
      },
    });
    expect(response.ok()).toBeTruthy();
    await page.reload();
    const row = page.locator('.spa-entry').filter({ hasText: title }).nth(4);
    const plan = row.getByText('Plan…', { exact: true });
    await plan.scrollIntoViewIfNeeded();
    await plan.evaluate((trigger, side) => {
      const bounds = trigger.getBoundingClientRect();
      const toolbar = document.querySelector('[data-workbench-toolbar]');
      const nav = document.querySelector('.reference-mobile-bar');
      const top = Math.max(0, toolbar.getBoundingClientRect().bottom);
      const bottom = nav.getBoundingClientRect().top;
      const target = side === 'below' ? top + 24 : bottom - bounds.height - 16;
      window.scrollBy({ top: bounds.top - target, behavior: 'instant' });
    }, side);
    await plan.tap();

    const choices = row.locator('.inbox-plan-choices');
    await expect(choices).toBeVisible();
    await expect
      .poll(() =>
        choices.evaluate((menu, side) => {
          const bounds = menu.getBoundingClientRect();
          const trigger = menu.parentElement
            .querySelector('summary')
            .getBoundingClientRect();
          const toolbar = document
            .querySelector('[data-workbench-toolbar]')
            .getBoundingClientRect();
          const nav = document
            .querySelector('.reference-mobile-bar')
            .getBoundingClientRect();
          const overflow = {
            left: -bounds.left,
            right: bounds.right - document.documentElement.clientWidth,
            top: Math.max(0, toolbar.bottom) - bounds.top,
            bottom: bounds.bottom - nav.top,
          };
          return {
            clipped: Object.entries(overflow).filter(([, pixels]) => pixels > 1),
            anchored:
              side === 'below'
                ? bounds.top >= trigger.bottom - 1
                : bounds.bottom <= trigger.top + 1,
            fullHeight: menu.scrollHeight <= menu.clientHeight,
          };
        }, side),
      )
      .toEqual({ clipped: [], anchored: true, fullHeight: true });
  });
}
