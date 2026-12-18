// Audio is local to the device. Prepare it during the initiating user gesture,
// but only sound the two short notes after the server accepts the completion.
const key = 'todoer.completion-sound';
let context;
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

export function prepareSound() {
  if (muted || !window.AudioContext) return;
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') context.resume().catch(() => {});
  } catch {
    // Sound is optional even when the platform exposes the API.
  }
}

export function playCompletion() {
  if (muted || context?.state !== 'running') return;
  try {
    const now = context.currentTime;
    for (const [frequency, delay, peak, decay] of [
      [740, 0, 0.095, 0.115],
      [1109, 0.06, 0.072, 0.21],
    ]) {
      const start = now + delay;
      const note = context.createOscillator();
      const envelope = context.createGain();
      note.frequency.setValueAtTime(frequency * 0.965, start);
      note.frequency.exponentialRampToValueAtTime(frequency, start + 0.014);
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(peak, start + 0.005);
      envelope.gain.exponentialRampToValueAtTime(0.0001, start + decay);
      note.connect(envelope).connect(context.destination);
      note.start(start);
      note.stop(start + decay);
    }
  } catch {
    // Audio output can disappear after the task has already been saved.
  }
}
