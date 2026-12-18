import { addDays } from '../tasks/placement.js';

export const views = [
  ['day', 'Day'],
  ['week', 'Week'],
  ['month', 'Month'],
  ['agenda', 'Agenda'],
  ['workweek', 'Workweek'],
  ['weekend', 'Weekend'],
  ['custom', 'Custom range'],
];

const dayMs = 86400000;
const atNoon = (date) => new Date(`${date}T12:00:00Z`);
const iso = (date) => date.toISOString().slice(0, 10);
const weekday = (date) => atNoon(date).getUTCDay() || 7;
export const dateLabel = (date, options) =>
  atNoon(date).toLocaleDateString(undefined, { ...options, timeZone: 'UTC' });
export const dayLabel = (date) =>
  dateLabel(date, { weekday: 'short', month: 'short', day: 'numeric' });
export const dayNumber = (date) => atNoon(date).getUTCDate();
export const daySpan = (from, to) => (+atNoon(to) - +atNoon(from)) / dayMs;
export const dateList = (from, to) =>
  Array.from({ length: daySpan(from, to) + 1 }, (_, i) => addDays(from, i));
export const validDate = (date) =>
  /^\d{4}-\d{2}-\d{2}$/.test(date || '') &&
  Number.isFinite(+atNoon(date)) &&
  iso(atNoon(date)) === date;

export function shiftMonth(date, direction) {
  const next = atNoon(date);
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + direction);
  return iso(next);
}

export function dateRange(view, anchor, weekStart, query) {
  if (view === 'day') return { from: anchor, to: anchor };
  if (view === 'month')
    return { from: shiftMonth(anchor, 0), to: addDays(shiftMonth(anchor, 1), -1) };
  if (view === 'custom') {
    const start = query.get('from');
    const end = query.get('to');
    const from = validDate(start) ? start : anchor;
    const span = validDate(end) ? daySpan(from, end) : NaN;
    return { from, to: span >= 0 && span <= 366 ? end : addDays(from, 6) };
  }
  if (view === 'weekend' || view === 'workweek') {
    const monday = addDays(anchor, 1 - weekday(anchor));
    return view === 'weekend'
      ? { from: addDays(monday, 5), to: addDays(monday, 6) }
      : { from: monday, to: addDays(monday, 4) };
  }
  const from = addDays(anchor, -((weekday(anchor) - weekStart + 7) % 7));
  return { from, to: addDays(from, 6) };
}

export function calendarDates(view, { from, to }, weekStart) {
  if (view !== 'month') return dateList(from, to);
  const first = addDays(from, -((weekday(from) - weekStart + 7) % 7));
  const last = addDays(to, (weekStart + 6 - weekday(to) + 7) % 7);
  return dateList(first, last);
}
