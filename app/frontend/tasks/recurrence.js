const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const recurrenceDates = {
  due: 'Due date',
  planned: 'Planned date',
  both: 'Planned and due dates',
};

export const recurrenceStates = {
  active: 'Active',
  paused: 'Paused',
  stopped: 'Stopped',
};

export function recurrenceCadence(rule) {
  if (rule.kind === 'daily')
    return rule.interval_days === 1
      ? 'Every day'
      : 'Every ' + rule.interval_days + ' days';
  if (rule.kind === 'completion_relative')
    return rule.days === 1
      ? 'One day after completion'
      : rule.days + ' days after completion';
  return rule.days.map((day) => weekdays[day - 1]).join(', ');
}
