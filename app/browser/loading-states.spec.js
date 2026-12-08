import { test, expect } from '@playwright/test';
async function login(page) {
  await page.goto('/signin');
  await page.getByRole('button', { name: 'Enter development workspace' }).click();
}
function gate() {
  let release;
  const wait = new Promise((resolve) => {
    release = resolve;
  });
  return { wait, release };
}
test('settings use fresh page preferences without waiting for another mobile round trip', async ({
  page,
}) => {
  await login(page);
  const confirmed = await (
    await page.request.get('/api/v1/notification-preferences')
  ).json();
  let requests = 0;
  await page.route('**/api/v1/notification-preferences', async (route) => {
    requests++;
    await route.abort();
  });
  await page.goto('/settings');
  const form = page.locator('[data-calendar-preferences]');
  await expect(form).not.toHaveAttribute('data-loading-pending');
  await expect(form.locator('[name=timezone]')).toHaveValue(confirmed.timezone);
  await expect(form.locator('button[type=submit]')).toBeEnabled();
  expect(requests).toBe(0);
});
test('failed initial loads stop shimmering, offer retry, and never expose editable defaults', async ({
  page,
}) => {
  await login(page);
  let fail = true;
  await page.route('**/api/v1/capture/preferences', (route) =>
    fail
      ? route.fulfill({ status: 503, contentType: 'application/json', body: '{}' })
      : route.continue(),
  );
  await page.goto('/settings/ai');
  const form = page.locator('[data-capture-preferences]');
  await expect(form.locator('.loading-error')).toBeVisible();
  await expect(form).not.toHaveAttribute('data-loading-pending');
  await expect(form.locator('[name=smart_enabled]')).toBeHidden();
  fail = false;
  await form.locator('.loading-error button').click();
  await expect(form.locator('.loading-error')).toHaveCount(0);
  await expect(form.locator('[name=smart_enabled]')).toBeVisible();
  await expect(form.locator('button[type=submit]')).toBeEnabled();
});
test('inbox uses a spinner initially and retains loaded content and actions during refresh', async ({
  page,
}) => {
  await login(page);
  let delayed = gate();
  await page.route(/\/api\/v1\/inbox(?:\?.*)?$/, async (route) => {
    await delayed.wait;
    await route.continue();
  });
  await page.goto('/inbox');
  const content = page.locator('[data-workbench-content]');
  await expect(content).toHaveAttribute('data-loading-pending', 'spinner');
  delayed.release();
  await expect(content).toHaveAttribute('data-loaded', 'true');
  // The scroll effect updates row scale in animation frames without changing content.
  const markup = () =>
    content.evaluate((element) => {
      const snapshot = element.cloneNode(true);
      for (const row of snapshot.querySelectorAll('.inbox-task[style]')) {
        if (!row.style.getPropertyValue('--inbox-roll-scale')) continue;
        row.style.removeProperty('--inbox-roll-scale');
        if (!row.style.length) row.removeAttribute('style');
      }
      return snapshot.innerHTML;
    });
  const html = await markup();
  delayed = gate();
  await page.evaluate(() =>
    document.dispatchEvent(new Event('todoer:workbench-refresh')),
  );
  await expect(content).toHaveAttribute('aria-busy', 'true');
  await expect(content).not.toHaveAttribute('data-loading-pending');
  expect(await content.evaluate((el) => el.inert)).toBe(false);
  expect(await markup()).toBe(html);
  delayed.release();
  await expect(content).not.toHaveAttribute('aria-busy');
});
test('loading ownership, retry and reduced motion work across viewport sizes', async ({
  page,
}) => {
  await page.goto('/signin');
  await page.evaluate(async () => {
    const { beginLoading } = await import(
      (document.querySelector('meta[name="asset-base"]')?.content || '/assets/') +
        'loading.js'
    );
    const target = document.createElement('section');
    target.id = 'loading-test';
    target.innerHTML = '<input aria-label="Real field"><button>Real action</button>';
    document.querySelector('main').append(target);
    const old = beginLoading(target);
    const current = beginLoading(target, { variant: 'form' });
    old.finish();
    window.finishLoadingTest = current.finish;
  });
  const target = page.locator('#loading-test');
  await expect(target).toHaveAttribute('data-loading-pending', 'form');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(
    await target.evaluate(
      (el) => getComputedStyle(el.querySelector('.skeleton-line')).animationName,
    ),
  ).toBe('none');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
  await page.evaluate(() => window.finishLoadingTest());
  await expect(target.getByRole('button')).toBeVisible();
  expect(await target.evaluate((el) => el.inert)).toBe(false);
});

test('notifications show a spinner until a confirmed empty response arrives', async ({
  page,
}) => {
  await login(page);
  const delayed = gate();
  await page.route('**/api/v1/notifications?*', async (route) => {
    await delayed.wait;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ items: [], unread: 0, latest_id: 0, next_cursor: null }),
    });
  });
  await page.goto('/notifications');
  const items = page.locator('[data-notification-items]');
  await expect(items).toHaveAttribute('data-loading-pending', 'spinner');
  await expect(items.getByText('No notifications yet.')).toHaveCount(0);
  await page.screenshot({ path: '.local/rebuild/notifications-skeleton.png' });
  delayed.release();
  await expect(items).not.toHaveAttribute('data-loading-pending');
  await expect(items.getByText('No notifications yet.')).toBeVisible();
});

test('quick capture can be dismissed during a slow load without reopening later', async ({
  page,
}) => {
  await login(page);
  const delayed = gate();
  await page.route(/\/capture(?:\?.*)?$/, async (route) => {
    await delayed.wait;
    await route.continue();
  });
  await page.evaluate(() => {
    import(
      (document.querySelector('meta[name="asset-base"]')?.content || '/assets/') +
        'quick-capture.js'
    ).then((module) => module.openCapture());
  });
  const pending = page.getByRole('dialog', { name: 'Loading quick capture' });
  await expect(pending).toBeVisible();
  await expect(pending.locator('[data-loading-pending]')).toBeVisible();
  await pending.getByRole('button', { name: 'Close', exact: true }).click();
  delayed.release();
  await expect(page.locator('.capture-omnibar')).toHaveCount(0);
  await page.evaluate(() => {
    import(
      (document.querySelector('meta[name="asset-base"]')?.content || '/assets/') +
        'quick-capture.js'
    ).then((module) => module.openCapture());
  });
  await expect(page.locator('.capture-omnibar [name=title]')).toBeVisible();
});

test('search displays a visible spinner for an empty results container and ignores stale responses', async ({
  page,
}) => {
  await login(page);
  const delayed = gate();
  await page.route('**/api/v1/query?*', async (route) => {
    await delayed.wait;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ hits: [], total: 0 }),
    });
  });
  await page.evaluate(async () =>
    (
      await import(
        (document.querySelector('meta[name="asset-base"]')?.content || '/assets/') +
          'search-omnibar.js'
      )
    ).openSearch(),
  );
  const input = page.getByRole('combobox', { name: 'Search everything' });
  await input.fill('test');
  const results = page.locator('#omnibar-results');
  await expect(results).toHaveAttribute('data-loading-pending', 'spinner');
  await expect(results).toBeVisible();
  await input.fill('');
  await expect(results).not.toHaveAttribute('data-loading-pending');
  delayed.release();
  await expect(page.locator('.omnibar-status')).toContainText('Search tasks, spaces');
});

test('planning reuses the initial snapshot and activity spins while its content is unknown', async ({
  page,
}) => {
  await login(page);
  await page.goto('/lists/inbox');
  const csrf = await page.locator('meta[name=csrf-token]').getAttribute('content');
  const response = await page.request.post('/api/v1/capture', {
    headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': crypto.randomUUID() },
    data: {
      list_id: 'inbox',
      tasks: [{ title: 'Skeleton panel test', description: '' }],
    },
  });
  expect(response.ok()).toBe(true);
  const [task] = await response.json();
  const delayed = gate();
  await page.route('**/api/v1/tasks/*/schedule', async (route) => {
    await delayed.wait;
    await route.continue();
  });
  await page.goto(`/tasks/${task.id}`);
  // Wait for the controller to bind the server-rendered page before calling
  // its settings API directly; a user opens it through that bound handler.
  await expect(page.locator('[data-task-page] [data-schedule-form]')).toBeAttached();
  await page.evaluate(async () => {
    const root = document.querySelector('[data-task-page]');
    (
      await import(
        (document.querySelector('meta[name="asset-base"]')?.content || '/assets/') +
          'list-settings.js'
      )
    ).openTaskSettings(root);
  });
  const panel = page.locator('.list-settings-panel');
  const scheduling = panel.locator('.checklist[data-scheduling]');
  await expect(scheduling).not.toHaveAttribute('data-loading-pending');
  await expect(scheduling.getByText('Set planned date', { exact: true })).toBeVisible();
  delayed.release();
  await expect(scheduling).not.toHaveAttribute('data-loading-pending');
  await expect(scheduling.getByText('Set planned date', { exact: true })).toBeVisible();
  const history = gate();
  await page.route('**/api/v1/tasks/*/activity*', async (route) => {
    await history.wait;
    await route.continue();
  });
  await panel.getByRole('tab', { name: 'Activity' }).click();
  await expect(panel.locator('.activity-timeline')).toHaveAttribute(
    'data-loading-pending',
    'spinner',
  );
  history.release();
  await expect(panel.locator('.activity-timeline')).not.toHaveAttribute(
    'data-loading-pending',
  );
});

test('a background response cannot replace the row under an active pointer interaction', async ({
  page,
}) => {
  await login(page);
  await page.goto('/lists/inbox');
  const csrf = await page.locator('meta[name=csrf-token]').getAttribute('content');
  const intake = await (await page.request.get('/api/v1/inbox')).json();
  const captured = await page.request.post('/api/v1/capture', {
    headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': crypto.randomUUID() },
    data: {
      list_id: intake.list_id,
      tasks: [{ title: 'Pointer-safe task', description: '' }],
    },
  });
  expect(captured.ok()).toBe(true);
  const [task] = await captured.json();
  const initial = await (await page.request.get('/api/v1/inbox')).json();
  let changed = false;
  const delayed = gate();
  await page.route(/\/api\/v1\/inbox(?:\?.*)?$/, async (route) => {
    if (changed) await delayed.wait;
    const data = structuredClone(initial);
    if (changed)
      data.entries.find((entry) => entry.task.id === task.id).task.title =
        'Updated after the interaction';
    await route.fulfill({ json: data });
  });
  await page.goto('/inbox');
  const content = page.locator('[data-workbench-content]');
  const row = content.locator(`[data-task-id="${task.id}"]`);
  await expect(row).toContainText('Pointer-safe task');
  await row.evaluate((el) => {
    window.pointerOriginalRow = el;
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  });
  changed = true;
  await page.evaluate(() =>
    document.dispatchEvent(new Event('todoer:workbench-refresh')),
  );
  await expect(content).toHaveAttribute('aria-busy', 'true');
  delayed.release();
  await expect(content).not.toHaveAttribute('aria-busy');
  expect(await page.evaluate(() => window.pointerOriginalRow.isConnected)).toBe(true);
  await expect(row).toContainText('Pointer-safe task');
  await page.evaluate(() =>
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })),
  );
  await expect(row).toContainText('Updated after the interaction');
});

test('server HTML conceals initial settings before their JavaScript finishes downloading', async ({
  page,
}) => {
  await login(page);
  const delayed = gate();
  await page.route('**/general-settings.js', async (route) => {
    await delayed.wait;
    await route.continue();
  });
  await page.goto('/settings', { waitUntil: 'commit' });
  const form = page.locator('[data-calendar-preferences]');
  await expect(form).toHaveAttribute('data-loading-pending', 'form');
  await expect(form.locator('[name=timezone]')).toBeHidden();
  await expect(page.getByRole('heading', { name: 'General settings' })).toBeVisible();
  delayed.release();
  await expect(form).not.toHaveAttribute('data-loading-pending');
  await expect(form.locator('[name=timezone]')).toBeVisible();
});
