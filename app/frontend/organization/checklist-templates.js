import { api } from '../api.js';
import { appState } from '../state.svelte.js';

const collection = '/organization/checklists';
const path = (checklist) => collection + '/' + encodeURIComponent(checklist.id);
const accountScope = () => `todoer:${appState.session?.account_id}:checklists`;
const createScope = () => accountScope() + ':create';
const attempts = new Map();

function readAttempt(scope) {
  if (attempts.has(scope)) return attempts.get(scope);
  try {
    return JSON.parse(sessionStorage.getItem(scope));
  } catch {
    return null;
  }
}

function writeAttempt(scope, attempt) {
  try {
    if (attempt) sessionStorage.setItem(scope, JSON.stringify(attempt));
    else sessionStorage.removeItem(scope);
    attempts.delete(scope);
  } catch {
    if (attempt) attempts.set(scope, attempt);
    else attempts.delete(scope);
  }
}

export function taskCount(items) {
  return items.reduce(
    (sum, item) => sum + 1 + (item.subtasks ? taskCount(item.subtasks) : 0),
    0,
  );
}

export function checklistSummary(items) {
  const count = items.length;
  const children = taskCount(items) - count;
  return (
    `${count} ${count === 1 ? 'task' : 'tasks'}` +
    (children ? ` · ${children} ${children === 1 ? 'subtask' : 'subtasks'}` : '')
  );
}

export function pendingChecklist() {
  return readAttempt(createScope())?.fields;
}

export function fetchChecklists(signal) {
  return api(collection, 'GET', undefined, {}, signal);
}

export async function saveChecklist(original, fields) {
  if (original)
    return api(path(original), 'PUT', { revision: original.revision, checklist: fields });

  const scope = createScope();
  const previous = readAttempt(scope);
  const key =
    JSON.stringify(previous?.fields) === JSON.stringify(fields)
      ? previous.key
      : crypto.randomUUID();
  writeAttempt(scope, { key, fields });
  const saved = await api(collection, 'POST', fields, { 'Idempotency-Key': key });
  writeAttempt(scope, null);
  return saved;
}

export function deleteChecklist(checklist) {
  return api(path(checklist), 'DELETE', { revision: checklist.revision });
}

export async function applyChecklist(checklist, listId, section) {
  const target = section?.id
    ? { section_id: section.id }
    : section
      ? { new_section: section.title.trim() }
      : {};
  // Keep the original key for pending unsectioned additions across upgrades.
  const scope =
    `${accountScope()}:${listId}:${checklist.id}` +
    (section ? ':' + JSON.stringify(target) : '');
  const { key, revision } = readAttempt(scope) ?? {
    key: crypto.randomUUID(),
    revision: checklist.revision,
  };
  writeAttempt(scope, { key, revision });
  try {
    const tasks = await api(
      path(checklist) + '/apply',
      'POST',
      { list_id: listId, revision, ...target },
      { 'Idempotency-Key': key },
    );
    writeAttempt(scope, null);
    return tasks;
  } catch (problem) {
    if (problem.status === 409 && revision !== checklist.revision)
      writeAttempt(scope, null);
    throw problem;
  }
}

export function withSavedChecklist(checklists, saved) {
  return [...checklists.filter((item) => item.id !== saved.id), saved].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
}
