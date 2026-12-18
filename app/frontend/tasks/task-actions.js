import { prepareSound, playCompletion } from './completion-sound.js';
import { api } from '../api.js';
import { refresh, toast } from '../state.svelte.js';
import { captureToday } from '../../assets/capture-dates.mjs';
import { parseCapture } from '../../assets/smart-capture-parser.mjs';

export const taskPath = (id) => `/tasks/${encodeURIComponent(id)}`;
export const taskHref = (task) => taskPath(task.public_reference || task.id);
export const priorityNames = ['Highest', 'High', 'Medium', 'Low', 'None'];
export const taskReference = (task) =>
  `${task.parent_id ? '^' : '%'}${task.public_reference || task.reference || task.id}`;

export function writableList(session, id) {
  if (!session || !id) return false;
  return (
    session.inbox_id === id ||
    Boolean(session.lists?.find((list) => list.id === id)?.writable)
  );
}

export function captureMetadata(parsed) {
  return {
    priority: parsed.priority,
    due_date: parsed.due,
    planned_date: parsed.planned,
    duration_minutes: parsed.duration,
    tags: parsed.tags,
  };
}

export function structuredEdit(task, change, timezone) {
  const parsed = parseCapture(change.title, { now: captureToday(timezone) });
  if (/(^|\s)[@#$]/u.test(change.title))
    throw Error('Use Move to change a task’s destination.');
  if (parsed.warnings.length) throw Error(parsed.warnings.join('. '));
  if (!parsed.spans.length) return api(taskPath(task.id), 'PATCH', change);
  return api(`${taskPath(task.id)}/structured-edit`, 'POST', {
    ...change,
    title: parsed.title,
    metadata: captureMetadata(parsed),
  });
}

export async function completionChange(task, complete, forceSubtree, confirmAction) {
  if (!complete) return { revision: task.revision, complete: false };
  let cursor = null;
  let unfinished = false;
  let hasChildren = Boolean(task.subtask_count);
  if (task.subtask_count !== 0 && !forceSubtree) {
    do {
      const page = await api(`${taskPath(task.id)}/subtree/query`, 'POST', {
        limit: 100,
        fields: ['complete'],
        cursor,
      });
      for (const child of page.items) {
        if (child.id === task.id) continue;
        hasChildren = true;
        unfinished ||= !child.complete;
      }
      cursor = page.next_cursor;
    } while (cursor && !unfinished);
  }
  if (
    (unfinished || forceSubtree) &&
    !(await confirmAction('Complete this task and every unfinished sub-task?', {
      title: 'Complete sub-tasks?',
      acceptLabel: 'Complete all',
    }))
  )
    return null;
  return {
    revision: task.revision,
    complete: true,
    complete_subtree: hasChildren || forceSubtree,
  };
}

export async function changeCompletion(task, complete, forceSubtree, confirmAction) {
  if (complete) prepareSound();
  const change = await completionChange(task, complete, forceSubtree, confirmAction);
  if (!change) return;
  const updated = await api(taskPath(task.id), 'PATCH', change);
  if (complete) playCompletion();
  refresh();
  return updated;
}

export async function trashTask(task, confirmAction) {
  const confirmed = await confirmAction('This also moves its sub-tasks to Trash.', {
    title: 'Move task to trash?',
    acceptLabel: 'Move to trash',
  });
  if (!confirmed) return false;
  const path = taskPath(task.id);
  const trashed = await api(`${path}/trash`, 'POST', { revision: task.revision });
  toast(`Moved to trash · ${task.title}`, async () => {
    await api(`${path}/restore`, 'POST', { revision: trashed.revision });
    refresh();
  });
  refresh();
  return true;
}

export function archiveTask(task) {
  const kind = task.parent_id ? 'subtask' : 'task';
  const path = `/archive/${kind}/${encodeURIComponent(task.id)}`;
  return api(path, 'PUT', { archive: true }).then(() => {
    toast(`Archived · ${task.title}`, async () => {
      await api(path, 'PUT', { archive: false });
      refresh();
    });
    refresh();
  });
}

export function applyBulk(preview) {
  return api('/bulk/apply', 'POST', {
    preview_id: preview.preview_id,
    expected_hash: preview.expected_hash,
    idempotency_key: crypto.randomUUID(),
  });
}

export async function previewTaskMove(task, listId, sectionId, acknowledged) {
  const operations = [];
  if (listId !== task.list_id) {
    const move = {
      op: 'move',
      id: task.id,
      revision: task.revision,
      destination: listId,
      acknowledge_access_change: acknowledged,
    };
    operations.push(move);
    if (sectionId) {
      const initial = await api('/bulk/preview', 'POST', { operations });
      const root = initial.steps[0].after.find(({ id }) => id === task.id);
      if (!root) throw Error('Move preview did not return the task.');
      operations.push({
        op: 'section',
        id: task.id,
        revision: root.revision,
        section_id: sectionId,
      });
    }
  } else {
    operations.push({
      op: 'section',
      id: task.id,
      revision: task.revision,
      section_id: sectionId || null,
    });
  }
  return api('/bulk/preview', 'POST', { operations });
}

export function momentLabel(moment) {
  if (!moment) return '';
  return moment.kind === 'date'
    ? moment.date
    : `${moment.local.replace('T', ' ')} ${moment.timezone}`;
}
