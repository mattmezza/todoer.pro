import { appState } from '../state.svelte.js';

export function captureRowKey(task) {
  return task.pendingCapture?.key || appState.captureKeys[task.id] || task.id;
}

export function captureRows({ listId, parentId }, tasks, loadedRevision) {
  const account = appState.session?.account_id;
  const matches = ({ scope, payload, status }) =>
    scope === account &&
    status === 'pending' &&
    (listId === undefined || payload.list_id === listId) &&
    (parentId === undefined || (payload.tasks[0].parent_id || null) === parentId);
  const records = new Map(appState.pendingCaptures.map((record) => [record.key, record]));
  // Keep the row through the round trip of reloading the decorated task.
  const receipts = Object.entries(appState.captureReceipts);
  if (receipts.length) {
    const savedIds = new Set(tasks.map(({ id }) => id));
    for (const [id, { record, revision }] of receipts) {
      if (revision > loadedRevision && !savedIds.has(id)) records.set(record.key, record);
      else records.delete(record.key);
    }
  }
  return [...records.values()]
    .filter(matches)
    .sort((a, b) => a.createdAt - b.createdAt || a.key.localeCompare(b.key))
    .map(({ key, payload, error }) => {
      const { metadata = {} } = payload;
      return {
        ...payload.tasks[0],
        id: key,
        list_id: payload.list_id,
        section_id: payload.section_id,
        complete: false,
        schedule: {
          priority: metadata.priority ?? 3,
          planned: metadata.planned_date && { kind: 'date', date: metadata.planned_date },
          due: metadata.due_date && { kind: 'date', date: metadata.due_date },
        },
        tags: metadata.tags || [],
        duration_minutes: metadata.duration_minutes,
        pendingCapture: { key, error },
      };
    });
}

export function trackCaptureRow(node, key) {
  if (!key) return;
  let visible = false;
  function setVisible(next) {
    if (visible === next) return;
    visible = next;
    const count = (appState.visibleCaptureRows[key] || 0) + (visible ? 1 : -1);
    if (count) appState.visibleCaptureRows[key] = count;
    else delete appState.visibleCaptureRows[key];
  }
  const observer = new IntersectionObserver(([entry]) =>
    setVisible(entry.isIntersecting && !node.closest('[inert]')),
  );
  observer.observe(node);
  function disconnect() {
    observer.disconnect();
    setVisible(false);
  }
  return {
    update(next) {
      if (next !== key) disconnect();
    },
    destroy: disconnect,
  };
}
