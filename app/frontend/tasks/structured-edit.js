import { api } from '../api.js';
import { taskPath, priorityNames } from './task-actions.js';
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

export function structuredEdit(task, change, timezone, literal = false) {
  // Changing the description must not reinterpret an existing title as a date or tag.
  if (literal || change.title === undefined || change.title === task.title)
    return api(taskPath(task.id), 'PATCH', change);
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

export function spanLabel(span) {
  switch (span.kind) {
    case 'tag':
      return `+${span.value}`;
    case 'priority':
      return `P${span.value} · ${priorityNames[span.value]}`;
    case 'planned':
      return `Planned ${span.value}`;
    case 'due':
      return `Due ${span.value}`;
    case 'duration':
      return `${span.value} min`;
    case 'space':
      return `@${span.value}`;
    case 'section':
      return `$${span.value}`;
    default:
      return `#${span.value}`;
  }
}
