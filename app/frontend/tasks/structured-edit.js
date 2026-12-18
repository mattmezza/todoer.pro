import { api } from '../api.js';
import { taskPath } from './task-actions.js';
import { captureToday } from '../../assets/capture-dates.mjs';
import { parseCapture } from '../../assets/smart-capture-parser.mjs';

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
