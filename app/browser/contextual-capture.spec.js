import { test, expect } from '@playwright/test';
import { button, createTask, link, login, unique, write } from './spa-support.js';

for (const kind of ['list', 'section', 'subtask']) {
  test(`${kind} capture preserves its destination and interprets metadata`, async ({
    page,
  }) => {
    await login(page);
    const section = await write(page, 'lists/groceries/sections', { title: unique() });
    const parent = kind === 'subtask' ? await createTask(page) : null;
    await page.goto(parent ? `/tasks/${parent.id}` : '/lists/groceries');
    let form;
    if (parent) {
      await button(page, 'Add sub-task').click();
      form = page.getByRole('form', { name: 'Add sub-task' });
    } else if (kind === 'section') {
      const group = page.locator(`[data-section-id="${section.id}"]`);
      await button(group, 'Add task').click();
      form = group.getByRole('form', { name: 'Add task' });
    } else {
      await page.locator('#capture-open').click();
      form = page.locator('#capture-form');
    }
    const name = form.getByLabel(parent ? 'Sub-task title' : 'Task name');
    const title = `${unique()} tomorrow @other #Inbox`;
    const sectionMarker = kind === 'list' ? ` $"${section.title}"` : '';
    await name.fill(`${title}${sectionMarker} p1 +home :30m .today -in3d`);
    await expect(form.locator('[data-kind=priority]')).toContainText('P1');
    await expect(form.locator('[data-kind=tag]')).toContainText('+home');
    await expect(form.locator('[data-kind=duration]')).toContainText('30 min');
    await expect(form.locator('[data-kind=planned]')).toBeVisible();
    await expect(form.locator('[data-kind=due]')).toBeVisible();
    await expect(form.getByLabel('Destination')).toHaveCount(0);
    await button(form, 'Use literal text').click();
    await expect(form.locator('[data-kind=priority]')).toHaveCount(0);
    await button(form, 'Interpret notation').click();
    const posted = page.waitForRequest(
      (request) =>
        request.method() === 'POST' && request.url().endsWith('/api/v1/capture'),
    );
    await button(form, parent ? 'Add sub-task' : 'Add task').click();
    const payload = (await posted).postDataJSON();
    expect(payload).toMatchObject({
      list_id: 'groceries',
      tasks: [{ title, parent_id: parent?.id ?? null }],
      metadata: { priority: 1, duration_minutes: 30, tags: ['home'] },
    });
    expect(payload.section_id).toBe(parent ? undefined : section.id);
    expect(payload.metadata.planned_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(payload.metadata.due_date).not.toBe(payload.metadata.planned_date);
    const area = parent
      ? page.getByRole('region', { name: 'Sub-tasks' })
      : page.locator(`[data-section-id="${section.id}"]`);
    await expect(link(area, title)).toBeVisible();
  });
}

test('a narrow contextual editor reveals shortcut help and wraps a long title', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, '/lists/groceries');
  await page.locator('#capture-open').click();
  const form = page.locator('#capture-form');
  const name = form.getByLabel('Task name');
  await name.fill(
    'A long task title with enough words to wrap across multiple lines '.repeat(5),
  );
  await expect.poll(() => name.evaluate((node) => node.offsetHeight)).toBeGreaterThan(45);
  expect(await name.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(
    true,
  );
  await button(form, 'Shortcuts').click();
  await expect(form.getByText('Duration', { exact: false })).toBeVisible();
});
