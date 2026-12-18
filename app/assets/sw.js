// The build hash includes every asset (including fonts) and the release version.
const BUILD = '__TODOER_BUILD__';
const ASSET_BASE = `/static/${BUILD}/`;
const STATIC_CACHE = `todoer-static-${BUILD}`;
const META_CACHE = 'todoer-offline-meta-v1';
const SCOPE_KEY = '/__todoer_offline_scope__';
const PANEL_NETWORK_KEY = '/__todoer_panel_network__';
let scopeWrites = Promise.resolve();
async function persistedScope() {
  const cache = await caches.open(META_CACHE);
  const saved = await cache.match(SCOPE_KEY);
  return saved ? saved.text() : null;
}
async function currentScope(clientId) {
  await scopeWrites;
  return scopes.get(clientId) || (await persistedScope());
}
// Cache features on demand. Installing must not download every settings/admin
// screen and compete with the page the user is currently opening.
const STATIC = [
  `${ASSET_BASE}app.css`,
  `${ASSET_BASE}numeric-mono.woff2`,
  '/assets/manifest.webmanifest',
];
const scopes = new Map();
const pageCache = (scope) => `todoer-page-${BUILD}-${scope}`;
const listData = (path) =>
  /^\/api\/v1\/(?:session|organization\/lists\/[^/]+|lists\/[^/]+\/board)$/.test(path);
async function savePage(scope, request, response) {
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
      ?.includes(listData(url.pathname) ? 'application/json' : 'text/html') ||
    (await persistedScope()) !== scope
  )
    return;
  const cache = await caches.open(pageCache(scope));
  await cache.delete(request);
  await cache.put(request, response.clone());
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
              if (response.ok && response.headers.get('X-Todoer-Build') === BUILD)
                await cache.put(path, response);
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
  if (
    event.data?.type === 'SET_SCOPE' &&
    typeof event.data.scope === 'string' &&
    event.data.scope
  ) {
    const scope = event.data.scope;
    scopeWrites = scopeWrites
      .catch(() => {})
      .then(async () => {
        const previous = await persistedScope();
        if (previous !== scope) {
          scopes.clear();
          // There is one active local account; switching removes older page copies.
          for (const name of await caches.keys())
            if (name.startsWith('todoer-page-')) await caches.delete(name);
        }
        scopes.set(id, scope);
        const cache = await caches.open(META_CACHE);
        await cache.put(
          SCOPE_KEY,
          new Response(scope, { headers: { 'Content-Type': 'text/plain' } }),
        );
      });
    event.waitUntil(
      scopeWrites.then(async () => {
        try {
          const url = new URL(event.source.url);
          if (url.origin === self.location.origin && url.pathname.startsWith('/lists/')) {
            const response = await fetch(url.href, {
              credentials: 'same-origin',
              cache: 'no-store',
            });
            await savePage(scope, url.href, response);
          }
        } catch {
          /* Keep existing recent pages when offline. */
        }
      }),
    );
  }
  if (event.data?.type === 'CLEAR_SCOPE') {
    scopeWrites = scopeWrites
      .catch(() => {})
      .then(async () => {
        scopes.clear();
        await caches.delete(META_CACHE);
        for (const name of await caches.keys())
          if (name.startsWith('todoer-page-')) await caches.delete(name);
      });
    event.waitUntil(scopeWrites);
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
  const assetBuild =
    url.pathname.match(/^\/(?:static|palette)\/([a-f0-9]{64}|__TODOER_BUILD__)\//)?.[1] ||
    (/^\/assets\/images\/(?:icons|icon192-v2)-[a-f0-9]{16}\.(?:svg|png)$/.test(
      url.pathname,
    )
      ? BUILD
      : null);
  if (assetBuild) {
    // Versioned assets never need a network round trip on a warm cache.
    event.respondWith(
      (async () => {
        const name = `todoer-static-${assetBuild}`;
        const cache = await caches.open(name);
        const saved = await cache.match(request);
        if (saved) return saved;
        try {
          const response = await fetch(request);
          if (response.ok && response.headers.get('X-Todoer-Build') === assetBuild)
            event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
          return response;
        } catch {
          return unavailable();
        }
      })(),
    );
    return;
  }
  if (STATIC.includes(url.pathname) || STATIC.includes(url.pathname + url.search)) {
    // Public, unversioned installation metadata must still revalidate on releases.
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE);
        try {
          const response = await fetch(request);
          if (response.ok)
            event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
          return response;
        } catch {
          return (await cache.match(request)) || unavailable();
        }
      })(),
    );
    return;
  }
  const dataRequest =
    listData(url.pathname) && !url.search && !request.headers.has('Authorization');
  if (request.mode !== 'navigate' && !dataRequest) return;
  event.respondWith(
    (async () => {
      const scope = await currentScope(event.clientId);
      const eligible = scope && (dataRequest || url.pathname.startsWith('/lists/'));
      if (scope && event.resultingClientId) scopes.set(event.resultingClientId, scope);
      try {
        const response = await fetch(request);
        // Redirects can be sign-in screens and must never enter an account cache.
        if (
          eligible &&
          !response.redirected &&
          (await currentScope(event.clientId)) === scope
        )
          event.waitUntil(savePage(scope, request, response.clone()).catch(() => {}));
        if (eligible && [401, 403, 404].includes(response.status)) {
          const cache = await caches.open(pageCache(scope));
          await cache.delete(request);
        }
        return response;
      } catch {
        if (eligible && (await currentScope(event.clientId)) === scope) {
          const cache = await caches.open(pageCache(scope));
          const saved = await cache.match(request);
          if (saved) return saved;
        }
        if (dataRequest) throw new TypeError('Not available offline');
        return unavailable();
      }
    })(),
  );
});

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      // Payloads deliberately contain no task title or brief. A session-scoped
      // subscription is disabled server-side at logout; stale local accounts
      // must not display notifications received after an account switch.
      if (!(await persistedScope())) return;
      let payload;
      try {
        payload = event.data?.json();
      } catch {
        return;
      }
      if (!payload || !notificationPath(payload.url)) return;
      const summary = payload.url === '/review';
      const inbox = payload.url === '/notifications';
      await self.registration.showNotification(
        inbox ? 'Todoer notification' : summary ? 'Todoer summary' : 'Todoer reminder',
        {
          body: inbox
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
          data: { url: payload.url },
        },
      );
    })(),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const path = event.notification.data?.url;
      if (!notificationPath(path) || !(await persistedScope())) return;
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

function notificationPath(path) {
  return (
    path === '/notifications' ||
    path === '/review' ||
    (typeof path === 'string' && /^\/tasks\/[a-zA-Z0-9-]+$/.test(path))
  );
}
