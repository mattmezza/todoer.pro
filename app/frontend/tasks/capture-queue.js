import { api } from '../api.js';
import { refresh } from '../state.svelte.js';
import {
  discardCapture,
  enqueueCapture,
  listPending,
  replayCaptures,
} from './offline.js';

const replaying = new Map();
export const queueChanged = () => window.dispatchEvent(new Event('todoer:captures'));

export function syncCaptures(account) {
  if (replaying.has(account)) return replaying.get(account);
  const promise = replayCaptures(account, (record) =>
    api('/capture', 'POST', record.payload, { 'Idempotency-Key': record.key }),
  )
    .then((result) => {
      if (result.sent) refresh();
      return result;
    })
    .finally(() => {
      replaying.delete(account);
      queueChanged();
    });
  replaying.set(account, promise);
  return promise;
}

export async function queueCapture(
  account,
  list,
  title,
  description,
  section,
  metadata,
  parent,
) {
  const record = await enqueueCapture(
    account,
    list,
    title,
    description,
    section,
    metadata,
    parent,
  );
  queueChanged();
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
  queueChanged();
}
