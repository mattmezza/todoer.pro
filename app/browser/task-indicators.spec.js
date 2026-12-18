import { test, expect } from '@playwright/test';
import { login, write, createTask, row } from './spa-support.js';

for (const width of [390, 1280])
  test(
    'comment and subtask counts arrive in list, Inbox and calendar snapshots at ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 810 });
      await login(page);
      const list_id = (await (await page.request.get('/api/v1/inbox')).json()).list_id;
      const task = await createTask(page, { list_id });
      await createTask(page, { list_id, parent_id: task.id });
      await write(page, 'tasks/' + task.id + '/comments', { body: 'Review' });
      const reads = [];
      page.on('request', (r) => {
        if (/\/(comments|discussion)(\?|$)/.test(r.url())) reads.push(r.url());
      });
      const check = async (parent = row(page, task.title)) => {
        await expect(parent.getByLabel('1 subtask', { exact: true })).toBeVisible();
        await expect(parent.getByLabel('1 comment', { exact: true })).toBeVisible();
      };
      await page.reload();
      await check();
      const current = await (await page.request.get('/api/v1/tasks/' + task.id)).json();
      await write(
        page,
        'tasks/' + task.id + '/placement',
        { date: '2026-10-28', revision: current.revision, timezone: 'UTC' },
        'PUT',
      );
      await page.goto('/plan?view=day&date=2026-10-28');
      await check(page.locator('.calendar-event[data-task-id="' + task.id + '"]'));
      await page.goto('/lists/' + list_id);
      await check();
      expect(reads).toEqual([]);
    },
  );
