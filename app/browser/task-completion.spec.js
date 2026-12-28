import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

async function setup(page) {
  await page.goto('/signin');
  await page.getByRole('button', { name: 'Enter development workspace' }).click();
  const csrf = await page.locator('meta[name=csrf-token]').getAttribute('content');
  const api = async (path, method = 'GET', data) => {
    const response = await page.request.fetch(`/api/v1${path}`, {
      method,
      data,
      headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': randomUUID() },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    return response.json();
  };
  const workspace = await api('/workspaces', 'POST', {
    title: `Completion ${randomUUID()}`,
  });
  const list = await api('/lists', 'POST', {
    workspace_id: workspace.id,
    title: `Completion ${randomUUID()}`,
  });
  const capture = async (title, parent_id = null) =>
    (
      await api('/capture', 'POST', {
        list_id: list.id,
        tasks: [{ title, parent_id }],
      })
    )[0];
  const current = (id) => api(`/tasks/${id}`);
  return { api, list, capture, current };
}

test('list completion confirms hidden unfinished descendants; cancel and Escape save nothing', async ({
  page,
}) => {
  const { list, capture, current } = await setup(page);
  const parent = await capture('Parent');
  const child = await capture('Child', parent.id);
  const grandchild = await capture('Grandchild', child.id);
  await page.goto(`/lists/${list.id}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  const row = page.locator(`.task[data-id="${parent.id}"]`);
  const modal = page.getByRole('dialog', { name: 'Complete sub-tasks?' });
  const writes = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH') writes.push(request.url());
  });
  await row.locator('.completion').click();
  await expect(modal).toBeVisible();
  await expect(row).not.toHaveClass(/is-complete/);
  expect(writes).toHaveLength(0);
  await modal.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect((await current(parent.id)).complete).toBe(false);
  await row.locator('.task-title').dblclick();
  await expect(modal).toBeVisible();
  await modal.press('Escape');
  expect(writes).toHaveLength(0);
  await row.locator('.completion').click();
  await modal.getByRole('button', { name: 'Complete all', exact: true }).click();
  for (const task of [parent, child, grandchild])
    await expect.poll(async () => (await current(task.id)).complete).toBe(true);
  expect(writes).toHaveLength(1);
  const toast = page.locator('.spa-toast');
  await expect(toast).toContainText('Completed · Parent');
  await toast.getByRole('button', { name: 'Undo' }).click();
  for (const task of [parent, child, grandchild])
    await expect.poll(async () => (await current(task.id)).complete).toBe(false);
});

test('task detail confirms nested completion and skips confirmation when children are complete', async ({
  page,
}) => {
  const { capture, current } = await setup(page);
  const parent = await capture('Parent');
  const child = await capture('Child', parent.id);
  const grandchild = await capture('Grandchild', child.id);
  await page.goto(`/tasks/${parent.id}`);
  await expect(page.locator('body')).toHaveAttribute('data-connected', 'true');
  const modal = page.getByRole('dialog', { name: 'Complete sub-tasks?' });
  await page.getByRole('button', { name: 'Complete Child', exact: true }).click();
  await expect(modal).toBeVisible();
  await modal.getByRole('button', { name: 'Complete all', exact: true }).click();
  await expect.poll(async () => (await current(grandchild.id)).complete).toBe(true);
  await expect(page.locator('[data-root-complete]')).toBeEnabled();
  await page.locator('[data-root-complete]').click();
  await expect.poll(async () => (await current(parent.id)).complete).toBe(true);
  await expect(modal).not.toBeVisible();
  await page.locator('[data-root-complete]').click();
  await expect.poll(async () => (await current(parent.id)).complete).toBe(false);
  await expect(modal).not.toBeVisible();
});

test('panel completion updates the list row and section progress without closing the panel', async ({
  page,
}) => {
  const { api, capture, list } = await setup(page);
  const section = await api(`/lists/${list.id}/sections`, 'POST', {
    title: 'Panel completion',
  });
  const [parent] = await api('/capture', 'POST', {
    list_id: list.id,
    section_id: section.id,
    tasks: [{ title: 'Panel parent' }],
  });
  const child = await capture('Panel child', parent.id);
  await page.route('**/api/v1/events?*', (route) => route.abort());
  await page.goto(`/lists/${list.id}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  const panel = page.getByRole('complementary', { name: 'Task details' });
  const row = page.locator(`.task[data-id="${parent.id}"]`);
  const filter = page.getByRole('group', { name: 'Task filter' });
  const button = row.locator('.completion');
  const progress = page.locator(`[data-section-id="${section.id}"] .section-progress`);
  const openPanel = async () => {
    await row.locator('.task-menu').click();
    await row.getByRole('button', { name: 'Open details' }).click();
  };
  await expect(progress).toHaveText('0%');
  await filter.getByRole('button', { name: 'All', exact: true }).click();
  await openPanel();
  await expect(row).toHaveClass(/is-selected/);

  await panel.getByRole('button', { name: 'Complete Panel child' }).click();
  await expect(progress).toHaveText('100%');
  await expect(button).toHaveAttribute('aria-pressed', 'false');

  const rootComplete = panel.locator('[data-root-complete]');
  await rootComplete.click();
  await expect(button).toHaveAccessibleName('Reopen Panel parent');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(row).toHaveClass(/is-complete/);
  await expect(row).toHaveClass(/is-selected/);

  await panel.getByRole('button', { name: 'Reopen Panel child' }).click();
  await expect(progress).toHaveText('0%');
  await expect(button).toHaveAccessibleName('Complete Panel parent');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(row).not.toHaveClass(/is-complete/);
  await expect(panel.locator(`[data-child-id="${child.id}"]`)).toBeVisible();
  const toast = page.locator('.spa-toast');
  await expect(toast).toContainText('Reopened · Panel child');
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(progress).toHaveText('100%');
  await expect(button).toHaveAccessibleName('Reopen Panel parent');
  await panel.getByRole('button', { name: 'Reopen Panel child' }).click();
  await expect(progress).toHaveText('0%');

  const modal = page.getByRole('dialog', { name: 'Complete sub-tasks?' });
  await expect(rootComplete).toHaveAccessibleName('Complete task');
  await rootComplete.click();
  await modal.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await rootComplete.click();
  await modal.getByRole('button', { name: 'Complete all', exact: true }).click();
  await expect(progress).toHaveText('100%');
  await expect(button).toHaveAttribute('aria-pressed', 'true');

  await rootComplete.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(progress).toHaveText('100%');
  await page.getByRole('button', { name: 'Close task details' }).click();
  await expect(panel).toHaveCount(0);

  await filter.getByRole('button', { name: 'Open', exact: true }).click();
  await openPanel();
  await rootComplete.click();
  await expect(row).toHaveCount(0);
  await expect(rootComplete).toHaveAccessibleName('Reopen task');
  await rootComplete.click();
  await expect(row).toHaveClass(/is-selected/);
  await expect(button).toHaveAccessibleName('Complete Panel parent');
});

test('completing and reopening a subtask preview updates its nested list row', async ({
  page,
}) => {
  const { api, list, capture } = await setup(page);
  const parent = await capture('Parent');
  const [child] = await api('/capture', 'POST', {
    list_id: parent.list_id,
    tasks: [{ title: 'Subtask', description: 'Subtask brief', parent_id: parent.id }],
  });
  await page.route('**/api/v1/events?*', (route) => route.abort());
  await page.goto(`/lists/${list.id}`);
  await page
    .getByRole('group', { name: 'Task filter' })
    .getByRole('button', { name: 'All', exact: true })
    .click();
  await page.getByRole('button', { name: 'Toggle sub-tasks for Parent' }).click();
  const row = page.locator(`main .task[data-id="${child.id}"]`);
  await row.getByRole('link', { name: 'Subtask', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Task details' });
  const control = panel.locator('[data-root-complete]');
  await control.click();
  await expect(row).toHaveAttribute('data-complete', 'true');
  await expect(row.locator('.task-child-complete')).toHaveAccessibleName(
    'Reopen Subtask',
  );
  await control.click();
  await expect(row).toHaveAttribute('data-complete', 'false');
  await expect(row.locator('.task-child-complete')).toHaveAccessibleName(
    'Complete Subtask',
  );
  await expect(panel).toBeVisible();
});

test('completion checks additional subtree pages before changing a task', async ({
  page,
}) => {
  const { capture, list, current } = await setup(page);
  const parent = await capture('Paged parent');
  const child = await capture('Unfinished descendant', parent.id);
  const cursors = [];
  await page.route(`**/api/v1/tasks/${parent.id}/subtree/query`, async (route) => {
    const body = route.request().postDataJSON();
    if (body.fields.length !== 1 || body.fields[0] !== 'complete')
      return route.continue();
    cursors.push(body.cursor);
    await route.fulfill({
      json: body.cursor
        ? {
            items: [{ id: child.id, complete: false }],
            next_cursor: null,
          }
        : {
            items: [{ id: parent.id, complete: false }],
            next_cursor: 'synthetic-next-page',
          },
    });
  });
  await page.goto(`/lists/${list.id}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  await page.locator(`.task[data-id="${parent.id}"] .completion`).click();
  const modal = page.getByRole('dialog', { name: 'Complete sub-tasks?' });
  await expect(modal).toBeVisible();
  expect(cursors).toEqual([null, 'synthetic-next-page']);
  await modal.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect((await current(child.id)).complete).toBe(false);
});

test('planning card completion asks before completing unfinished subtasks', async ({
  page,
}) => {
  const { api, current } = await setup(page);
  const inbox = await api('/inbox');
  const [parent] = await api('/capture', 'POST', {
    list_id: inbox.list_id,
    tasks: [{ title: `Planning parent ${randomUUID()}` }],
  });
  const [child] = await api('/capture', 'POST', {
    list_id: inbox.list_id,
    tasks: [{ title: 'Planning child', parent_id: parent.id }],
  });
  await page.goto('/inbox');
  await page
    .locator(`.workbench-task[data-task-id="${parent.id}"] .workbench-check`)
    .click();
  const modal = page.getByRole('dialog', { name: 'Complete sub-tasks?' });
  await expect(modal).toBeVisible();
  await modal.getByRole('button', { name: 'Complete all', exact: true }).click();
  await expect.poll(async () => (await current(child.id)).complete).toBe(true);
  const toast = page.locator('.spa-toast');
  await expect(toast).toContainText('Completed · Planning parent');
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await current(child.id)).complete).toBe(false);
});

test('Today shows completion and reopening from the task panel', async ({ page }) => {
  const { api, capture } = await setup(page);
  const task = await capture('Planned task');
  await page.route('**/api/v1/events*', (route) => route.abort());
  await page.goto('/today');
  const { timezone } = (await api('/session')).prefs;
  const { from: date } = await api(
    '/timeline?range=today&tz=' + encodeURIComponent(timezone),
  );
  const { schedule, task_revision } = await api(`/tasks/${task.id}/schedule`);
  await api(`/tasks/${task.id}/schedule`, 'PUT', {
    revision: task_revision,
    schedule: { ...schedule, planned: { kind: 'date', date } },
  });
  await page.reload();
  const row = page.locator(`[data-planning-task="${task.id}"]`);
  await row.getByRole('link', { name: 'Planned task' }).click();
  const panel = page.getByRole('complementary', { name: 'Task details' });
  const control = panel.locator('[data-root-complete]');
  await control.click();
  await expect(row).toHaveClass(/is-complete/);
  await control.click();
  await expect(row).not.toHaveClass(/is-complete/);
  await expect(row).toHaveClass(/is-selected/);
  await expect(panel).toBeVisible();
});

test('swiping a parent task asks before completing its subtree', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Uses Chromium touch input protocol');
  await page.setViewportSize({ width: 390, height: 844 });
  const { capture, list, current } = await setup(page);
  const parent = await capture('Swipe parent');
  const child = await capture('Swipe child', parent.id);
  await page.goto(`/lists/${list.id}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('body')).toHaveAttribute('data-connected', 'true');
  const row = page.locator(`.task[data-id="${parent.id}"]`);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  async function swipe() {
    await row.scrollIntoViewIfNeeded();
    const bounds = await row.boundingBox();
    const x = bounds.x + 100,
      y = bounds.y + bounds.height / 2;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y }],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x + 120, y }],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  const modal = page.getByRole('dialog', { name: 'Complete sub-tasks?' });
  await swipe();
  await expect(modal).toBeVisible();
  await modal.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect((await current(parent.id)).complete).toBe(false);
  expect((await current(child.id)).complete).toBe(false);
  await swipe();
  await modal.getByRole('button', { name: 'Complete all', exact: true }).click();
  await expect.poll(async () => (await current(child.id)).complete).toBe(true);
  const undo = page.locator('.spa-toast').getByRole('button', { name: 'Undo' });
  await expect(undo).toBeInViewport();
  const { x, y, width, height } = await undo.boundingBox();
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: x + width / 2, y: y + height / 2 }],
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => (await current(child.id)).complete).toBe(false);
});

test('completion and reopening animate once each and respect reduced motion', async ({
  page,
}) => {
  const { capture, list } = await setup(page);
  const task = await capture('Motion feedback');
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    window.completionAnimations = [];
    Element.prototype.animate = function (...args) {
      if (this.matches('.completion'))
        window.completionAnimations.push(this.getAttribute('aria-pressed'));
      return animate.apply(this, args);
    };
  });
  await page.goto(`/lists/${list.id}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
  await page
    .getByRole('group', { name: 'Task filter' })
    .getByRole('button', { name: 'All', exact: true })
    .click();
  const button = page.locator(`[data-id="${task.id}"] .completion`);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => window.completionAnimations)).toEqual([
    'true',
    'false',
  ]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.completionAnimations)).toEqual([
    'true',
    'false',
  ]);
});

test('a filtered list animates task removal and return when completing from its preview', async ({
  page,
}) => {
  const { capture, list } = await setup(page);
  const task = await capture('Filtered motion');
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    window.feedback = [];
    Element.prototype.animate = function (...args) {
      if (this.matches('[data-completion-control]')) {
        window.feedback.push(
          this.closest('[data-completion-exit]')
            ? 'leaving list'
            : this.matches('[data-root-complete]')
              ? 'preview'
              : 'returning to list',
        );
      }
      return animate.apply(this, args);
    };
  });
  await page.goto(`/lists/${list.id}`);
  const row = page.locator(`[data-id="${task.id}"]`);
  await row.getByRole('link', { name: task.title }).click();
  const root = page.locator('[data-root-complete]');
  await root.click();
  await expect(root).toHaveAttribute('aria-pressed', 'true');
  await expect(row).toHaveCount(0);
  await root.click();
  await expect(root).toHaveAttribute('aria-pressed', 'false');
  await expect(row).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.feedback.sort()))
    .toEqual(['leaving list', 'preview', 'preview', 'returning to list']);
});

test('checklist undo preserves already completed tasks and refuses to overwrite a newer edit', async ({
  page,
}) => {
  const { api, capture, current } = await setup(page);
  const parent = await capture('Checklist');
  const finished = await capture('Already finished', parent.id);
  const child = await capture('Still open', parent.id);
  await api(`/tasks/${finished.id}`, 'PATCH', {
    revision: finished.revision,
    complete: true,
  });
  await page.goto(`/tasks/${parent.id}`);
  const control = page.locator('[data-root-complete]');
  const dialog = page.getByRole('dialog', { name: 'Complete sub-tasks?' });
  const toast = page.locator('.spa-toast');
  async function complete() {
    await control.click();
    await dialog.getByRole('button', { name: 'Complete all', exact: true }).click();
    await expect(control).toHaveAttribute('aria-pressed', 'true');
  }
  await complete();
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(control).toHaveAttribute('aria-pressed', 'false');
  expect((await current(finished.id)).complete).toBe(true);
  expect((await current(child.id)).complete).toBe(false);

  await complete();
  const changed = await current(child.id);
  await api(`/tasks/${child.id}`, 'PATCH', {
    revision: changed.revision,
    title: 'Edited afterward',
  });
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(toast).toContainText('Undo would overwrite newer work');
  expect((await current(parent.id)).complete).toBe(true);
  expect((await current(child.id)).title).toBe('Edited afterward');
});
