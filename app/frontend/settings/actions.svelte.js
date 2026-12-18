import { api } from '../api.js';
import { refreshSession, toast } from '../state.svelte.js';

export function settingsAction() {
  const status = $state({ busy: false, error: '', message: '', signIn: false });
  async function run(action, message = '') {
    if (status.busy) return;
    Object.assign(status, { busy: true, error: '', message: '', signIn: false });
    try {
      await action();
      if (message) {
        status.message = message;
        toast(message);
      }
    } catch (error) {
      status.error = error.message;
      status.signIn = ['reauthentication_required', 'unauthorized'].includes(error.code);
    } finally {
      status.busy = false;
    }
  }
  return { status, run };
}

export async function savePreferences(value) {
  const result = await api('/notification-preferences', 'PATCH', value);
  await refreshSession();
  return result;
}

export const weekdays = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];
export const dateTime = (epoch) =>
  epoch ? new Date(epoch * 1000).toLocaleString() : '—';
export const values = (form) => Object.fromEntries(new FormData(form));
