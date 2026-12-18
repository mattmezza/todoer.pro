// Execute the actual worker handlers with browser API fixtures. This checks
// payload/privacy boundaries; it does not simulate device push delivery.
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const build = 'a'.repeat(64);
const workerSource = (await readFile('app/assets/sw.js', 'utf8')).replaceAll('__TODOER_BUILD__', build)
  .replaceAll('__TODOER_STYLE__', '/assets/bundles/app-0123456789abcdef.css')
  .replaceAll('__TODOER_NUMERIC__', '/assets/bundles/numeric-mono-0123456789abcdef.woff2');
const assetBase = `/static/${build}/`;
const handlers = new Map();
const notices = [], opened = [];
let scope = 'synthetic-user';
const context = vm.createContext({
  URL, Promise, Map, Response,
  caches: { open: async () => ({ match: async () => scope ? new Response(scope) : undefined }) },
  self: {
    location: { origin: 'https://tasks.example.invalid' },
    addEventListener: (name, fn) => handlers.set(name, fn),
    registration: { showNotification: async (title, options) => notices.push({ title, ...options }) },
    clients: { matchAll: async () => [], openWindow: async (url) => opened.push(url) },
  },
});
vm.runInContext(workerSource, context);
// Installation has a small fixed budget; unused feature JavaScript is cached
// by its first real request instead of competing with a cold page load.
const precached = [...vm.runInContext('STATIC', context)];
assert.ok(precached.length <= 5, 'install must not preload the whole application');
assert.ok(precached.every((path) => !path.endsWith('.js')), 'feature JavaScript is demand-cached');
console.log(`Service-worker installation budget: ${precached.length} core assets, no speculative JavaScript`);
async function push(payload) {
  let work;
  handlers.get('push')({ data: { json: () => payload }, waitUntil: value => { work = value; } });
  await work;
}
async function click(data, action = '') {
  let work;
  handlers.get('notificationclick')({ action, notification: { close() {}, data }, waitUntil: value => { work = value; } });
  await work;
}
const account = scope;
await push({ scope, url: '/review', title: 'Private title must not display', body: 'Private body', intent_id: 'digest-intent' });
assert.equal(notices.length, 1);
assert.equal(notices[0].title, 'Todoer summary');
assert.equal(notices[0].body, 'Open Todoer for your review.');
assert.equal(notices[0].tag, 'digest-intent');
await push({ scope, url: '/tasks/jv28xwj', intent_id: 'reminder-intent' });
assert.equal(notices[1].title, 'Todoer reminder');
for (const url of ['https://evil.invalid/review', '//evil.invalid', '/review?secret=yes', '/tasks/../settings', '/tasks/jv28xwj\n', '/settings', null]) {
  await push({ scope, url });
  await click({ scope, url });
}
assert.equal(notices.length, 2);
assert.equal(opened.length, 0);
const task = { scope, url: '/tasks/jv28xwj', details: { title: 'Pay invoice', body: 'Due 2026-12-19' } };
await push(task);
assert.equal(notices[2].title, task.details.title);
assert.equal(notices[2].body, task.details.body);
await click(notices[2].data);
assert.equal(opened[0], 'https://tasks.example.invalid/tasks/jv28xwj');
await push({ scope, url: '/review', details: {
  title: 'Daily task summary', body: 'Buy milk · Planned 2026-12-18',
  actions: [{ title: 'Buy milk', url: '/tasks/ab234cd' }, { title: 'Bad path', url: '//evil.invalid' }],
} });
assert.equal(notices[3].actions.length, 1);
assert.equal(notices[3].actions[0].title, 'Buy milk');
await click(notices[3].data, 'task-0');
await click(notices[3].data, 'invalid');
await click(notices[3].data);
assert.deepEqual(opened.slice(1), ['https://tasks.example.invalid/tasks/ab234cd', 'https://tasks.example.invalid/review']);

scope = 'another-account';
await push(task);
await click(notices[2].data);
scope = null;
await push(task);
await click(notices[2].data);
scope = account;
await push({ url: '/review' });
await click({ url: '/review' });
assert.equal(notices.length, 4);
assert.equal(opened.length, 3);
console.log('Actual service-worker handlers: push previews, task actions, strict routes and account boundaries passed');

// Browser documents and authorized JSON snapshots share an account boundary.
const pageHandlers = new Map();
const stores = new Map();
let pageScope = 'synthetic-page-user';
let offline = false;
let redirectedURL;
let automaticActivations = 0;
let claims = 0;
const requests = [];
const messages = [];
let replyBuild = build;
let status = 200;
let hold;
const metadata = 'todoer-offline-meta-v1';
const keyOf = (request) => typeof request === 'string' ? request : request.url;
const cacheStore = (name) => {
  if (!stores.has(name)) stores.set(name, new Map());
  const entries = stores.get(name);
  return {
    match: async (request) => {
      if (name === 'todoer-offline-meta-v1') return pageScope ? new Response(pageScope) : undefined;
      return entries.get(keyOf(request))?.clone();
    },
    put: async (request, response) => {
      if (name === metadata) pageScope = await response.clone().text();
      entries.set(keyOf(request), response);
    },
    delete: async (request) => entries.delete(keyOf(request)),
    keys: async () => [...entries.keys()],
  };
};
const pageContext = vm.createContext({
  URL, Promise, Map, Response,
  caches: {
    open: async (name) => cacheStore(name),
    delete: async (name) => {
      if (name === metadata) pageScope = null;
      return stores.delete(name);
    },
    keys: async () => [...stores.keys()],
    match: async (request) => {
      for (const entries of stores.values()) {
        const response = entries.get(keyOf(request));
        if (response) return response.clone();
      }
    },
  },
  fetch: async (req) => {
    requests.push(keyOf(req));
    if (offline) throw Error('Offline fixture');
    if (hold) {
      const wait = hold;
      hold = null;
      await wait;
    }
    if (/\/(assets|static)\//.test(keyOf(req))) return new Response('public asset', {
      status, headers: { 'X-Todoer-Build': replyBuild, 'Cache-Control': 'public, max-age=31536000, immutable' },
    });
    const data = req.url?.includes('/api/');
    const response = new Response(data ? '{"tasks":[]}' : '<main id="main">Synthetic offline page</main>', {
      status, headers: { 'Content-Type': data ? 'application/json' : 'text/html', 'X-Todoer-Account': pageScope, 'X-Todoer-Build': replyBuild },
    });
    if (redirectedURL) Object.defineProperties(response, {
      redirected: { value: true }, url: { value: redirectedURL },
    });
    return response;
  },
  self: {
    location: { origin: 'https://tasks.example.invalid' },
    addEventListener: (name, fn) => pageHandlers.set(name, fn),
    registration: { active: {}, getNotifications: async () => [] },
    skipWaiting: async () => { automaticActivations++; },
    clients: {
      claim: async () => { claims++; },
      matchAll: async () => [{ id: 'other-tab', postMessage: (data) => messages.push(data) }],
    },
  },
});
vm.runInContext(workerSource, pageContext);
async function lifecycle(name) {
  let work;
  pageHandlers.get(name)({ waitUntil: (value) => { work = value; } });
  await work;
}
await lifecycle('install');
assert.equal(automaticActivations, 1, 'an older worker is replaced without closing tabs');
await lifecycle('activate');
assert.equal(claims, 1);
await lifecycle('install');
assert.equal(automaticActivations, 1, 'later updates still wait for the UI');
console.log('Service-worker migration: replaces the legacy worker once and preserves manual activation for future updates');

async function pageFetch(path, headers = {}, mode = 'same-origin', destination = '') {
  let response;
  const work = [];
  pageHandlers.get('fetch')({
    request: { url: `https://tasks.example.invalid${path}`, method: 'GET', mode, destination, headers: new Headers(headers) },
    clientId: 'synthetic-client',
    respondWith: (value) => { response = value; },
    waitUntil: (value) => work.push(value),
  });
  const result = await response;
  await Promise.all(work);
  return result;
}
const listPage = () => pageFetch('/lists/example', {}, 'navigate');
const board = '/api/v1/lists/example/board';
assert.equal(await pageFetch('/api/extension/panel', {}, 'navigate'), undefined);
assert.equal(await pageFetch('/lists/example', {}, 'navigate', 'iframe'), undefined);
assert.equal((await listPage()).status, 200);
assert.equal((await pageFetch(board)).status, 200);
offline = true;
assert.match(await (await listPage()).text(), /Synthetic offline page/);
assert.deepEqual(await (await pageFetch(board)).json(), {tasks:[]});
assert.equal(await pageFetch('/api/v1/account/settings'), undefined);
assert.equal(await pageFetch(board, {Authorization:'Bearer token'}), undefined);
pageScope = 'another-synthetic-user';
assert.equal((await listPage()).status, 503);
await assert.rejects(pageFetch(board));
pageScope = null;
assert.equal((await listPage()).status, 503);
pageScope = 'redirect-synthetic-user';
offline = false;
redirectedURL = 'https://tasks.example.invalid/lists/canonical';
await listPage();
offline = true;
assert.equal((await listPage()).status, 503);
console.log('Service worker verified list snapshots, redirects and account isolation');

async function message(type, scope, path = '/inbox') {
  let work;
  pageHandlers.get('message')({
    source: { id: 'synthetic-client', url: 'https://tasks.example.invalid' + path },
    data: { type, scope }, waitUntil: (value) => { work = value; },
  });
  await work;
}
offline = false;
redirectedURL = undefined;
// A page can finish navigating just after the worker claimed the outgoing page.
await message('CLAIM_CLIENTS');
assert.equal(claims, 2, 'an uncontrolled page can request a fresh claim without a reload');
assert.equal(pageScope, 'redirect-synthetic-user', 'claiming does not switch accounts');
const previous = 'b'.repeat(64);
const chunk = '/assets/bundles/Planning-ABCDEF12.js';
const entry = assetBase + 'bundles/site.js';
replyBuild = previous;
await pageFetch(entry);
await pageFetch(chunk);
offline = true;
const count = requests.length;
assert.equal((await pageFetch(chunk)).status, 200, 'an unchanged content hash survives a release');
assert.equal(requests.length, count, 'no fetch on a warm hit');
assert.equal((await pageFetch(entry)).status, 503, 'mismatched release never fills a versioned entry');
assert.equal((await pageFetch(chunk.replace('12', '13'))).status, 503, 'a changed hash misses');
assert.equal(await pageFetch('/assets/bundles/site.js'), undefined);
assert.equal(await pageFetch(chunk + '?x=1'), undefined);
offline = false;
replyBuild = build;
await pageFetch(entry);
await listPage();
const beforeScope = requests.length;
await message('SET_SCOPE', pageScope, '/lists/example');
assert.equal(requests.length, beforeScope, 'a controlled list load does not refetch the document');
await pageFetch(board);
await message('SET_SCOPE', 'second-user');
assert.ok(![...stores.keys()].some((k) => k.startsWith('todoer-page-')));
assert.equal(messages.at(-1).scope, 'redirect-synthetic-user');
await pageFetch(board);
offline = true;
await assert.rejects(pageFetch(board, { 'X-Todoer-Account': 'redirect-synthetic-user' }));
assert.deepEqual(await (await pageFetch(board, { 'X-Todoer-Account': 'second-user' })).json(), { tasks: [] });
offline = false;
for (const denied of [401, 403, 404, 'signin']) {
  await listPage();
  await pageFetch('/api/v1/session');
  await pageFetch(board);
  if (denied === 'signin') redirectedURL = 'https://tasks.example.invalid/signin?next=/lists/example';
  else status = denied;
  await pageFetch('/api/v1/organization/lists/example');
  redirectedURL = undefined;
  status = 200;
  offline = true;
  await assert.rejects(pageFetch(board));
  await assert.rejects(pageFetch('/api/v1/session'));
  assert.equal((await listPage()).status, 503);
  offline = false;
}
let release;
hold = new Promise((resolve) => { release = resolve; });
const delayed = pageFetch(board);
await message('CLEAR_SCOPE', 'second-user');
assert.equal(pageScope, null);
assert.equal(messages.at(-1).type, 'ACCOUNT_CLEARED');
await message('SET_SCOPE', 'second-user');
release();
await delayed;
offline = true;
await assert.rejects(pageFetch(board), 'an older in-flight read cannot refill a cleared account');
assert.equal((await pageFetch(entry)).status, 200, 'public assets survive logout');
offline = false;
await pageFetch(board);
await cacheStore('todoer-static-' + 'c'.repeat(64)).put('old', new Response('old'));
await cacheStore('todoer-static-' + previous).put('previous', new Response('previous'));
await cacheStore('todoer-page-' + previous + '-user').put('old', new Response('private'));
await lifecycle('activate');
assert.deepEqual([...stores.keys()].filter((name) => name.startsWith('todoer-static-')),
  ['todoer-static-' + build, 'todoer-static-' + previous]);
assert.ok(!stores.has('todoer-page-' + previous + '-user'));
console.log('Verified warm reads, release changes, account switches, revocation and delayed logout responses');
