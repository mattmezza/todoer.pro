import { api } from '../api.js';
import { appState, refresh } from '../state.svelte.js';
import {
  discardCapture,
  enqueueCapture,
  listPending,
  replayCaptures,
} from './offline.js';

const replaying = new Map();
const captureViews = new Set();
let latestRead = 0;

export function trackCaptureView(revisionFor) {
  captureViews.add(revisionFor);
  return () => {
    captureViews.delete(revisionFor);
    releaseCapturePayloads();
  };
}

export function releaseCapturePayloads() {
  for (const [id, { record, revision }] of Object.entries(appState.captureReceipts)) {
    if (![...captureViews].some((loadedRevision) => loadedRevision(record) < revision))
      delete appState.captureReceipts[id];
  }
}

export async function loadCaptureQueue(account) {
  const request = ++latestRead;
  const records = await listPending(account);
  if (request === latestRead && account === appState.session?.account_id)
    appState.pendingCaptures = records;
  return records.length;
}

export const loadPendingCaptureView = () => import('./PendingCaptures.svelte');

export function syncCaptures(account) {
  if (replaying.has(account)) return replaying.get(account);
  if (account === appState.session?.account_id) appState.captureSyncing = true;
  let sent = false;
  const promise = replayCaptures(account, async (record) => {
    const [task] = await api('/capture', 'POST', record.payload, {
      'Idempotency-Key': record.key,
    });
    if (task && account === appState.session?.account_id) {
      appState.captureKeys[task.id] = record.key;
      appState.captureReceipts[task.id] = { record, revision: appState.revision + 1 };
    }
  })
    .then((result) => {
      sent = result.sent > 0;
      return result;
    })
    .finally(async () => {
      await loadCaptureQueue(account).catch(() => {});
      replaying.delete(account);
      if (account === appState.session?.account_id) {
        releaseCapturePayloads();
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
