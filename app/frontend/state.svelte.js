import { api } from './api.js';

export const appState = $state({
  session: null,
  url: new URL(location.href),
  revision: 0,
  capture: null,
  notice: null,
  drawer: false,
  taskDocked: false,
  unread: 0,
  notificationsRevision: 0,
  search: false,
  online: navigator.onLine,
});
let lastRequest = 0;
export async function refreshSession() {
  const request = ++lastRequest;
  const session = await api('/session');
  if (request !== lastRequest) return;
  if (session.account_id !== document.querySelector('meta[name="account-id"]').content) {
    location.reload();
    return;
  }
  appState.session = session;
}
export function refresh() {
  appState.revision++;
}
export function toast(message, undo) {
  appState.notice = { message, undo };
  const notice = appState.notice;
  setTimeout(
    () => {
      if (notice === appState.notice) appState.notice = null;
    },
    undo ? 9000 : 4500,
  );
}
export function capture(options = {}) {
  appState.drawer = false;
  appState.search = false;
  appState.capture = options;
}
export function syncUrl() {
  appState.url = new URL(location.href);
  appState.drawer = appState.search = false;
  appState.capture = null;
}
export function navigate(href, replace = false) {
  const url = new URL(href, location.href);
  if (url.origin !== location.origin) return;
  const changed = appState.url.pathname !== url.pathname;
  if (url.href !== location.href)
    history[replace ? 'replaceState' : 'pushState']({}, '', url);
  syncUrl();
  if (changed) {
    scrollTo(0, 0);
    document.getElementById('main')?.focus({ preventScroll: true });
  }
}
export function openTask(id) {
  const url = new URL(location.href);
  if (url.pathname.startsWith('/tasks/'))
    return navigate('/tasks/' + encodeURIComponent(id));
  url.searchParams.set('task', id);
  history[history.state?.panel ? 'replaceState' : 'pushState']({ panel: true }, '', url);
  syncUrl();
}
export function closeTask() {
  if (history.state?.panel) return history.back();
  const url = new URL(location.href);
  url.searchParams.delete('task');
  navigate(url, true);
}
