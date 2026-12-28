import { api } from '../api.js';
import { appState, refresh } from '../state.svelte.js';
import {
  discardCapture,
  enqueueCapture,
  listPending,
  replayCaptures,
} from './offline.js';

const replaying = new Map();
let latestRead = 0;

export async function loadCaptureQueue(account) {
  const request = ++latestRead;
  const records = await listPending(account);
  if (request === latestRead && account === appState.session?.account_id)
    appState.pendingCaptures = records;
  return records.length;
}

export const loadPendingCaptureView = () => import('./PendingCaptures.svelte');

export function capturesFor({ listId, sectionId = null, parentId = null }) {
  return appState.pendingCaptures.filter(
    ({ scope, payload, status }) =>
      scope === appState.session?.account_id &&
      status === 'pending' &&
      payload.list_id === listId &&
      (payload.tasks[0].parent_id || null) === parentId &&
      (payload.section_id || null) === sectionId,
  );
}

export function syncCaptures(account) {
  if (replaying.has(account)) return replaying.get(account);
  if (account === appState.session?.account_id) appState.captureSyncing = true;
  let sent = false;
  const promise = replayCaptures(account, (record) =>
    api('/capture', 'POST', record.payload, { 'Idempotency-Key': record.key }),
  )
    .then((result) => {
      sent = result.sent > 0;
      return result;
    })
    .finally(async () => {
      await loadCaptureQueue(account).catch(() => {});
      replaying.delete(account);
      if (account === appState.session?.account_id) {
        appState.captureSyncing = false;
        if (sent || appState.changesDuringCapture) refresh();
        appState.changesDuringCapture = false;
      }
    });
  replaying.set(account, promise);
  return promise;
}

export async function queueCapture(account, payload, replaces) {
  const record = await enqueueCapture(account, payload, replaces);
  if (account === appState.session?.account_id) {
    appState.pendingCaptures = [
      ...appState.pendingCaptures.filter(
        ({ key }) => key !== replaces && key !== record.key,
      ),
      record,
    ];
    void loadCaptureQueue(account).catch(() => {});
  }
  return record;
}

export async function syncCapture(account, key) {
  const active = replaying.has(account);
  await syncCaptures(account);
  const pending = async () =>
    (await listPending(account)).find((record) => record.key === key);
  let record = await pending();
  // A replay already in flight may have read the queue before this record was added.
  if (active && record?.status === 'pending') {
    await syncCaptures(account);
    record = await pending();
  }
  return record;
}

export async function removePendingCapture(account, key) {
  await discardCapture(account, key);
  await loadCaptureQueue(account);
}
