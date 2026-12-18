import { api } from './api.js';

export const state = $state({
  session: null, url: new URL(location.href), revision: 0,
  capture: null, notice: null, drawer: false, search: false, online: navigator.onLine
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
  state.session = session;
}
export function refresh() { state.revision++; }
export function toast(message, undo) {
  state.notice = {message, undo};
  const notice = state.notice;
  setTimeout(() => { if (notice === state.notice) state.notice = null; }, undo ? 9000 : 4500);
}
export function capture(options = {}) {
  state.drawer = false;
  state.search = false;
  state.capture = options;
}
export function syncUrl() {
  state.url = new URL(location.href);
  state.drawer = state.search = false;
  state.capture = null;
}
export function navigate(href, replace = false) {
  const url = new URL(href, location.href);
  if (url.origin !== location.origin) return;
  const changed = state.url.pathname !== url.pathname;
  if (url.href !== location.href) history[replace ? 'replaceState' : 'pushState']({}, '', url);
  syncUrl();
  if (changed) {
    scrollTo(0, 0);
    document.getElementById('main')?.focus({preventScroll:true});
  }
}
export function openTask(id) {
  const url = new URL(location.href);
  if (url.pathname.startsWith('/tasks/')) return navigate('/tasks/' + encodeURIComponent(id));
  url.searchParams.set('task', id);
  history.pushState({panel: true}, '', url);
  syncUrl();
}
export function closeTask() {
  if (history.state?.panel) return history.back();
  const url = new URL(location.href);
  url.searchParams.delete('task');
  navigate(url, true);
}
