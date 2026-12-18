// The build hash includes every asset (including fonts) and the release version.
const BUILD = '__TODOER_BUILD__';
const STATIC_CACHE = `todoer-static-${BUILD}`;
const META_CACHE = 'todoer-offline-meta-v1';
const SCOPE_KEY = '/__todoer_offline_scope__';
const PANEL_NETWORK_KEY = '/__todoer_panel_network__';
// Serialize changes to the account and its snapshots. The network request
// never waits on cache storage. A purge also fences off outstanding reads.
let writes = Promise.resolve();
let generation = 0;
function enqueue(write) {
  writes = writes.then(write).catch(() => {});
  return writes;
}
async function persistedScope() {
  const cache = await caches.open(META_CACHE);
  const saved = await cache.match(SCOPE_KEY);
  return saved ? saved.text() : null;
}
async function currentScope(request) {
  await writes;
  const active = await persistedScope();
  const account = request.headers.get('X-Todoer-Account');
  return account && account !== active ? null : active;
}
async function clearPages() {
  generation++;
  for (const name of await caches.keys())
    if (name.startsWith('todoer-page-')) await caches.delete(name);
}
async function notifyOtherTabs(id, scope) {
  if (!scope) return;
  for (const client of await self.clients.matchAll({ type: 'window' }))
    if (client.id !== id) client.postMessage({ type: 'ACCOUNT_CLEARED', scope });
}
async function closeAccountNotifications(scope) {
  if (!scope) return;
  for (const notification of await self.registration.getNotifications()) {
    if (notification.data?.scope === scope) notification.close();
  }
}
// Cache features on demand. Installing must not download every settings/admin
// screen and compete with the page the user is currently opening.
const STATIC = ['__TODOER_STYLE__', '__TODOER_NUMERIC__', '/assets/manifest.webmanifest'];
// The same bytes may come from a previous release's immutable HTTP cache.
const fingerprinted = (path) =>
  /^\/assets\/bundles\/[\w-]+-(?:[A-Z0-9]{8}\.js|[a-f0-9]{16}\.(?:css|woff2))$/.test(
    path,
  ) || /^\/assets\/images\/(?:icons|icon192-v2)-[a-f0-9]{16}\.(?:svg|png)$/.test(path);
function validAsset(response, path, build) {
  return (
    response.status === 200 &&
    !response.redirected &&
    (fingerprinted(path)
      ? response.headers.get('Cache-Control')?.includes('immutable')
      : response.headers.get('X-Todoer-Build') === build)
  );
}
const pageCache = (scope) => `todoer-page-${BUILD}-${scope}`;
const listData = (path) =>
  /^\/api\/v1\/(?:session|organization\/lists\/[^/]+|lists\/[^/]+\/board)$/.test(path);
async function savePage(scope, request, response, started) {
  if (
    !scope ||
    request.signal?.aborted ||
    started !== generation ||
    (await persistedScope()) !== scope
  )
    return;
  // Aliases, board data and the session sidebar can all describe the same
  // list. Never serve a related cached copy after access has been revoked.
  if (
    [401, 403, 404].includes(response.status) ||
    response.type === 'opaqueredirect' ||
    (response.redirected && new URL(response.url).pathname === '/signin') ||
    (response.headers.has('X-Todoer-Account') &&
      response.headers.get('X-Todoer-Account') !== scope)
  ) {
    await clearPages();
    return;
  }
  const url = new URL(typeof request === 'string' ? request : request.url);
  if (
    url.origin !== self.location.origin ||
    !(url.pathname.startsWith('/lists/') || listData(url.pathname)) ||
    !response.ok ||
    response.redirected ||
    response.headers.get('X-Todoer-Account') !== scope ||
    response.headers.get('X-Todoer-Build') !== BUILD ||
    !response.headers
      .get('Content-Type')
      ?.includes(listData(url.pathname) ? 'application/json' : 'text/html')
  )
    return;
  const cache = await caches.open(pageCache(scope));
  await cache.delete(request);
  await cache.put(request, response);
  // Logout or switching accounts may have happened while writing the cache.
  if ((await persistedScope()) !== scope) {
    await caches.delete(pageCache(scope));
    return;
  }
  const keys = await cache.keys();
  for (const old of keys.slice(0, Math.max(0, keys.length - 32))) await cache.delete(old);
}
self.addEventListener('install', (event) => {
  // Limit warming so a slow mobile connection can serve the UI.
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      for (let offset = 0; offset < STATIC.length; offset += 3) {
        await Promise.all(
          STATIC.slice(offset, offset + 3).map(async (path) => {
            try {
              // Immutable URLs reuse the browser's HTTP cache after the first visit.
              const response = await fetch(path);
              if (validAsset(response, path, BUILD)) await cache.put(path, response);
            } catch {
              /* Next online fetch can fill it. */
            }
          }),
        );
      }
      // Retire legacy workers that intercepted extension frame navigations.
      // Once this migration is recorded, updates wait for the UI as usual.
      if (self.registration.active && !(await caches.match(PANEL_NETWORK_KEY))) {
        await self.skipWaiting();
      }
    })(),
  );
});
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      // Keep the preceding build for tabs still finishing work with old modules.
      const previous = names
        .filter((name) => name.startsWith('todoer-static-') && name !== STATIC_CACHE)
        .at(-1);
      for (const name of names) {
        if (
          name.startsWith('todoer-static-') &&
          name !== STATIC_CACHE &&
          name !== previous
        )
          await caches.delete(name);
        if (name.startsWith('todoer-page-') && !name.startsWith(`todoer-page-${BUILD}-`))
          await caches.delete(name);
      }
      const cache = await caches.open(STATIC_CACHE);
      await cache.put(PANEL_NETWORK_KEY, new Response('1'));
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener('message', (event) => {
  if (event.data?.type === 'APPLY_UPDATE') {
    self.skipWaiting();
    return;
  }
  const id = event.source?.id;
  if (!id) return;
  if (event.data?.type === 'CLAIM_CLIENTS') {
    event.waitUntil(self.clients.claim());
    return;
  }
  if (
    event.data?.type === 'SET_SCOPE' &&
    typeof event.data.scope === 'string' &&
    event.data.scope
  ) {
    const scope = event.data.scope;
    const ready = enqueue(async () => {
      const previous = await persistedScope();
      if (previous === scope) return;
      await clearPages();
      const cache = await caches.open(META_CACHE);
      await cache.put(SCOPE_KEY, new Response(scope));
      await notifyOtherTabs(id, previous);
      await closeAccountNotifications(previous);
    });
    event.waitUntil(
      ready
        .then(async () => {
          // Only the first, uncontrolled visit needs an extra document request.
          // A controlled navigation already saved the page in the fetch handler.
          const url = new URL(event.source.url);
          if (url.origin !== self.location.origin || !url.pathname.startsWith('/lists/'))
            return;
          const started = generation;
          const cache = await caches.open(pageCache(scope));
          if (await cache.match(url.href)) return;
          const response = await fetch(url.href, {
            credentials: 'same-origin',
            cache: 'no-store',
          });
          await enqueue(() => savePage(scope, url.href, response, started));
        })
        .catch(() => {}),
    );
  }
  if (event.data?.type === 'CLEAR_SCOPE') {
    event.waitUntil(
      enqueue(async () => {
        const previous = await persistedScope();
        if (previous && event.data.scope && previous !== event.data.scope) return;
        await caches.delete(META_CACHE);
        await clearPages();
        await notifyOtherTabs(id, previous || event.data.scope);
        await closeAccountNotifications(previous || event.data.scope);
      }),
    );
  }
});
const unavailable = () =>
  new Response(
    '<!doctype html><html lang="en"><meta charset="utf-8"><title>Offline</title><h1>You are offline</h1><p>This page has no saved offline copy. Reconnect and try again.</p></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.destination === 'iframe' || url.pathname === '/api/extension/panel') return;
  if (request.headers.has('Authorization')) return;
  const assetBuild =
    url.pathname.match(/^\/(?:static|palette)\/([a-f0-9]{64})\//)?.[1] ||
    (fingerprinted(url.pathname) ? BUILD : null);
  if (assetBuild && !url.search) {
    // Versioned assets never need a network round trip on a warm cache.
    event.respondWith(
      (async () => {
        const name = `todoer-static-${assetBuild}`;
        const cache = await caches.open(name).catch(() => null);
        const saved = await cache?.match(request).catch(() => null);
        if (saved) return saved;
        try {
          const response = await fetch(request);
          if (cache && validAsset(response, url.pathname, assetBuild))
            event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
          return response;
        } catch {
          // An older tab may still need a content hash saved by the last worker.
          return (await caches.match(request)) || unavailable();
        }
      })(),
    );
    return;
  }
  if (url.pathname === '/assets/manifest.webmanifest' && !url.search) {
    // Public, unversioned installation metadata must still revalidate on releases.
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE).catch(() => null);
        try {
          const response = await fetch(request);
          if (cache && validAsset(response, url.pathname, BUILD))
            event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
          return response;
        } catch {
          return (await cache?.match(request)) || unavailable();
        }
      })(),
    );
    return;
  }
  const dataRequest = listData(url.pathname) && !url.search;
  if (request.mode !== 'navigate' && !dataRequest) return;
  const eligible = dataRequest || url.pathname.startsWith('/lists/');
  const started = generation;
  const account = eligible ? currentScope(request).catch(() => null) : null;
  event.respondWith(
    (async () => {
      try {
        const response = await fetch(request);
        if (eligible) {
          const copy = response.ok && !response.redirected ? response.clone() : response;
          event.waitUntil(
            enqueue(async () => savePage(await account, request, copy, started)),
          );
        }
        return response;
      } catch {
        const scope = await account;
        if (scope && started === generation && (await currentScope(request)) === scope) {
          const cache = await caches.open(pageCache(scope));
          const saved = await cache.match(request);
          if (saved && started === generation) return saved;
        }
        if (dataRequest) throw new TypeError('Not available offline');
        return unavailable();
      }
    })(),
  );
});

self.addEventListener('push', (event) => {
  event.waitUntil(
    enqueue(async () => {
      let payload;
      try {
        payload = event.data?.json();
      } catch {
        return;
      }
      if (!payload?.scope || !(await notificationAccount(payload.scope))) return;
      if (!notificationPath(payload.url)) return;
      const summary = payload.title === 'Todoer summary' || payload.url === '/review';
      const inbox = payload.url === '/notifications';
      const details = payload.details;
      const rich =
        !inbox &&
        typeof details?.title === 'string' &&
        details.title &&
        typeof details.body === 'string';
      const tasks =
        rich && summary && Array.isArray(details.actions)
          ? details.actions
              .slice(0, 2)
              .filter(
                (item) =>
                  item &&
                  taskNotificationPath(item.url) &&
                  typeof item.title === 'string' &&
                  item.title,
              )
          : [];
      await self.registration.showNotification(
        rich
          ? details.title.slice(0, 202)
          : inbox
            ? 'Todoer notification'
            : summary
              ? 'Todoer summary'
              : 'Todoer reminder',
        {
          body: rich
            ? details.body.slice(0, 1600)
            : inbox
              ? 'Open Todoer for your notifications.'
              : summary
                ? 'Open Todoer for your review.'
                : 'Open Todoer to review your reminder.',
          icon: '/assets/icon192-v2.png',
          badge: '/assets/notification-badge-v2.png',
          tag:
            typeof payload.intent_id === 'string'
              ? payload.intent_id.slice(0, 150)
              : undefined,
          actions: tasks.map((item, index) => ({
            action: `task-${index}`,
            title: item.title.slice(0, 202),
          })),
          data: {
            url: payload.url,
            scope: payload.scope,
            tasks: tasks.map((item) => item.url),
          },
        },
      );
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      await writes;
      const data = event.notification.data;
      if (!data?.scope || !(await notificationAccount(data.scope))) return;
      if (event.action && !['task-0', 'task-1'].includes(event.action)) return;
      const path = event.action
        ? data.tasks?.[event.action === 'task-0' ? 0 : 1]
        : data.url;
      if (!notificationPath(path)) return;
      const url = new URL(path, self.location.origin).href;
      for (const client of await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      })) {
        if (new URL(client.url).origin !== self.location.origin) continue;
        await client.navigate(url);
        await client.focus();
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});

async function notificationAccount(scope) {
  return typeof scope === 'string' && scope === (await persistedScope());
}

function taskNotificationPath(path) {
  return (
    typeof path === 'string' &&
    path === path.trim() &&
    /^\/tasks\/[a-zA-Z0-9-]{1,64}$/.test(path)
  );
}

function notificationPath(path) {
  return path === '/notifications' || path === '/review' || taskNotificationPath(path);
}
