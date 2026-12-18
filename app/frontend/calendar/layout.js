export const hourHeight = 56;
export const hours = Array.from({ length: 24 }, (_, hour) => hour * 60);

export function timeLabel(minutes) {
  const hour = Math.floor(minutes / 60);
  return `${String(hour).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

export function minutesOf(time) {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

export const pixelsAt = (minutes) => (minutes / 60) * hourHeight;

export function eventLanes(entries) {
  const result = [];
  let lanes = [];
  let group = [];
  function finishGroup() {
    for (const event of group) result.push({ ...event, columns: lanes.length });
    lanes = [];
    group = [];
  }
  for (const entry of entries) {
    const start = minutesOf(entry.local_time);
    const end = start + Math.max(entry.duration_minutes ?? 30, 30);
    if (lanes.every((until) => until <= start)) finishGroup();
    const available = lanes.findIndex((until) => until <= start);
    const column = available === -1 ? lanes.length : available;
    lanes[column] = end;
    group.push({ entry, start, end, column });
  }
  finishGroup();
  return result;
}
