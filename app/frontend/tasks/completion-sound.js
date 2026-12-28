import { appState } from '../state.svelte.js';

// Unlock audio during a user gesture and play it after the save succeeds.
const key = 'todoer.completion-sound';
let context;
let ready;
let muted = false;
try {
  muted = localStorage.getItem(key) === 'off';
} catch {
  // Private windows may disable storage.
}
export const soundEnabled = () => !muted;
export function setSoundEnabled(enabled) {
  muted = !enabled;
  try {
    localStorage.setItem(key, enabled ? 'on' : 'off');
  } catch {
    // Still works for the lifetime of this tab.
  }
}

function unlock() {
  if (!window.AudioContext) return;
  try {
    if (!context || context.state === 'closed') context = new AudioContext();
    ready = context.state === 'running' ? undefined : context.resume().catch(() => {});
  } catch {
    // Sound is optional even when the platform exposes the API.
  }
}

export function prepareSound() {
  if (!muted) unlock();
}

export async function playCompletion(complete, preview) {
  if (preview) unlock();
  if (!context || (!preview && muted)) return;
  const prefs = appState.session?.prefs;
  const effect = preview || (complete ? prefs?.completion_sound : prefs?.reopening_sound);
  try {
    const { playEffect } = await import('./completion-effects.js');
    await ready;
    if (context.state === 'running' && (preview || !muted))
      playEffect(context, effect, complete);
  } catch {
    // Audio output can disappear after the task has already been saved.
  }
}
