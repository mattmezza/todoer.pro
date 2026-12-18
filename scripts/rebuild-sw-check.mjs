// Execute the actual worker handlers with browser API fixtures. This checks
// payload/privacy boundaries; it does not simulate device push delivery.
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const build = 'a'.repeat(64);
const workerSource = (await readFile('app/assets/sw.js', 'utf8')).replaceAll('__TODOER_BUILD__', build);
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
async function click(url) {
  let work;
  handlers.get('notificationclick')({ notification: { close() {}, data: { url } }, waitUntil: value => { work = value; } });
  await work;
}
await push({ url: '/review', title: 'Private title must not display', body: 'Private body', intent_id: 'digest-intent' });
assert.equal(notices.length, 1);
assert.equal(notices[0].title, 'Todoer summary');
assert.equal(notices[0].body, 'Open Todoer for your review.');
assert.equal(notices[0].tag, 'digest-intent');
await push({ url: '/tasks/abcdef-1234', intent_id: 'reminder-intent' });
assert.equal(notices[1].title, 'Todoer reminder');
for (const url of ['https://evil.invalid/review', '//evil.invalid', '/review?secret=yes', '/tasks/../settings', '/settings', null]) {
  await push({ url });
  await click(url);
}
assert.equal(notices.length, 2);
assert.equal(opened.length, 0);
await click('/review');
assert.equal(opened[0], 'https://tasks.example.invalid/review');
scope = null;
await push({ url: '/review' });
await click('/review');
assert.equal(notices.length, 2);
assert.equal(opened.length, 1);
console.log('Actual service-worker handlers: generic summaries/reminders, strict routes and logged-out suppression passed');

// Browser documents and authorized JSON snapshots share an account boundary.
const pageHandlers = new Map();
const stores = new Map();
let pageScope = 'synthetic-page-user';
let offline = false;
let redirectedURL;
let automaticActivations = 0;
let claims = 0;
const keyOf = (request) => typeof request === 'string' ? request : request.url;
const cacheStore = (name) => {
  if (!stores.has(name)) stores.set(name, new Map());
  const entries = stores.get(name);
  return {
    match: async (request) => {
      if (name === 'todoer-offline-meta-v1') return pageScope ? new Response(pageScope) : undefined;
      return entries.get(keyOf(request))?.clone();
    },
    put: async (request, response) => entries.set(keyOf(request), response),
    delete: async (request) => entries.delete(keyOf(request)),
    keys: async () => [...entries.keys()],
  };
};
const pageContext = vm.createContext({
  URL, Promise, Map, Response,
  caches: {
    open: async (name) => cacheStore(name),
    delete: async (name) => stores.delete(name),
    keys: async () => [...stores.keys()],
    match: async (request) => {
      for (const entries of stores.values()) {
        const response = entries.get(keyOf(request));
        if (response) return response.clone();
      }
    },
  },
  fetch: async (req) => {
    if (offline) throw Error('Offline fixture');
    const data = req.url?.includes('/api/');
    const response = new Response(data ? '{"tasks":[]}' : '<main id="main">Synthetic offline page</main>', {
      headers: { 'Content-Type': data ? 'application/json' : 'text/html', 'X-Todoer-Account': pageScope, 'X-Todoer-Build': build },
    });
    if (redirectedURL) Object.defineProperties(response, {
      redirected: { value: true }, url: { value: redirectedURL },
    });
    return response;
  },
  self: {
    location: { origin: 'https://tasks.example.invalid' },
    addEventListener: (name, fn) => pageHandlers.set(name, fn),
    registration: { active: {} },
    skipWaiting: async () => { automaticActivations++; },
    clients: { claim: async () => { claims++; } },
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
