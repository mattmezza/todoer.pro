const effects = {
  chime: {
    label: 'Chime',
    description: 'Two clear tones',
    wave: 'sine',
    notes: [740, 1109],
    gap: 0.06,
    length: 0.21,
    volume: 0.095,
    bend: 0.035,
  },
  bubble: {
    label: 'Bubble',
    description: 'A quick, airy pop',
    wave: 'sine',
    notes: [380, 660],
    gap: 0.032,
    length: 0.085,
    volume: 0.12,
    bend: 0.34,
  },
  wood: {
    label: 'Wood',
    description: 'Two dry taps',
    wave: 'triangle',
    notes: [300, 505],
    gap: 0.045,
    length: 0.065,
    volume: 0.095,
    bend: 0.13,
  },
  glass: {
    label: 'Glass',
    description: 'A light, ringing shimmer',
    wave: 'sine',
    notes: [1047, 1568, 2093],
    gap: 0.034,
    length: 0.26,
    volume: 0.055,
    bend: 0.01,
  },
};

export const soundGallery = Object.entries(effects).map(
  ([id, { label, description }]) => ({ id, label, description }),
);

export function playEffect(context, id, complete) {
  const { wave, notes, gap, length, volume, bend } = effects[id] || effects.chime;
  const now = context.currentTime;
  const frequencies = complete ? notes : [...notes].reverse();
  for (const [index, frequency] of frequencies.entries()) {
    const start = now + index * gap;
    const decay = index === 0 && notes.length === 2 ? length * 0.55 : length;
    const note = context.createOscillator();
    const envelope = context.createGain();
    note.type = wave;
    note.frequency.setValueAtTime(frequency * (complete ? 1 - bend : 1 + bend), start);
    note.frequency.exponentialRampToValueAtTime(frequency, start + 0.014);
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(volume * (index ? 0.76 : 1), start + 0.005);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + decay);
    note.connect(envelope).connect(context.destination);
    note.start(start);
    note.stop(start + decay);
  }
}
