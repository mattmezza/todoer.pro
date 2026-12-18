import { api } from '../api.js';
import { refresh, toast } from '../state.svelte.js';
import { taskPath } from './task-actions.js';

export function addDays(date, days) {
  const instant = new Date(date + 'T12:00:00Z');
  instant.setUTCDate(instant.getUTCDate() + days);
  return instant.toISOString().slice(0, 10);
}

export function localParts(timezone, instant = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(instant)
      .map(({ type, value }) => [type, value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    hour: Number(parts.hour),
  };
}

export function momentDate(moment) {
  return moment?.date || moment?.local?.slice(0, 10) || '';
}

export async function savePlacement(entry, changes, timezone) {
  const path = taskPath(entry.task.id) + '/placement';
  const { date, time, ...fields } = changes;
  const planned = entry.schedule.planned;
  const previous = {
    date: momentDate(planned) || null,
    time: entry.local_time || planned?.local?.slice(11, 16) || null,
    timezone: entry.timezone || planned?.timezone || timezone,
    ...(fields.priority === undefined
      ? {}
      : entry.schedule.priority == null
        ? { clear_priority: true }
        : { priority: entry.schedule.priority }),
    ...(fields.duration_minutes !== undefined
      ? { duration_minutes: entry.duration_minutes ?? null }
      : {}),
  };
  const result = await api(path, 'PUT', {
    ...fields,
    revision: entry.task.revision,
    date: date || null,
    time: date ? time || null : null,
    timezone,
  });
  const today = localParts(timezone).date;
  const label = date === today ? 'Today' : date === addDays(today, 1) ? 'Tomorrow' : date;
  toast(date ? 'Planned for ' + label : 'Removed from plan', async () => {
    await api(path, 'PUT', { ...previous, revision: result.task_revision });
    refresh();
  });
  refresh();
  return result;
}
