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
  snap: {
    label: 'Snap',
    description: 'A crisp, tactile click',
    wave: 'triangle',
    notes: [470, 890],
    gap: 0.027,
    length: 0.063,
    volume: 0.115,
    bend: 0.37,
    reopening: { notes: [660, 350], gap: 0.019, length: 0.055 },
  },
  droplet: {
    label: 'Droplet',
    description: 'A round, liquid plunk',
    wave: 'sine',
    notes: [450, 700],
    gap: 0.046,
    length: 0.11,
    volume: 0.13,
    bend: 0.58,
    glide: 0.022,
    reopening: { notes: [540, 285], gap: 0.036, bend: 0.46 },
  },
  felt: {
    label: 'Felt',
    description: 'A soft, cushioned knock',
    wave: 'sine',
    notes: [185, 295],
    gap: 0.057,
    length: 0.145,
    volume: 0.14,
    bend: 0.16,
    overtone: [2, 0.25],
    reopening: { notes: [245, 160], gap: 0.038, length: 0.105 },
  },
  ceramic: {
    label: 'Ceramic',
    description: 'A light clink with a resonant tail',
    wave: 'sine',
    notes: [770, 1150],
    gap: 0.051,
    length: 0.19,
    volume: 0.075,
    bend: 0.025,
    overtone: [2.67, 0.2],
    reopening: { notes: [980, 605], length: 0.13, gap: 0.033 },
  },
  spark: {
    label: 'Spark',
    description: 'A quick flicker of bright ticks',
    wave: 'triangle',
    notes: [610, 955, 1435],
    gap: 0.024,
    length: 0.073,
    volume: 0.09,
    bend: 0.19,
    reopening: { notes: [1060, 660], length: 0.06, gap: 0.03 },
  },
  pulse: {
    label: 'Pulse',
    description: 'A warm, rounded swell',
    wave: 'sine',
    notes: [260, 385],
    gap: 0.069,
    length: 0.18,
    volume: 0.1,
    bend: 0.19,
    glide: 0.033,
    overtone: [3, 0.31],
    reopening: { notes: [335, 195], gap: 0.029, glide: 0.023, length: 0.13 },
  },
};

export const soundGallery = Object.entries(effects).map(
  ([id, { label, description }]) => ({ id, label, description }),
);

export function playEffect(context, id, complete) {
  const effect = effects[id] || effects.chime;
  const {
    wave,
    notes,
    gap,
    length,
    volume,
    bend,
    glide = 0.014,
    overtone,
  } = complete
    ? effect
    : { ...effect, notes: [...effect.notes].reverse(), ...effect.reopening };
  const now = context.currentTime;
  const partials = [[1, 1, wave]];
  if (overtone) partials.push([...overtone, 'sine']);
  for (const [index, frequency] of notes.entries()) {
    const start = now + index * gap;
    const decay = index === 0 && notes.length === 2 ? length * 0.55 : length;
    for (const [ratio, level, type] of partials) {
      const pitch = frequency * ratio;
      const stop = start + decay / Math.sqrt(ratio);
      const note = context.createOscillator();
      const envelope = context.createGain();
      note.type = type;
      note.frequency.setValueAtTime(pitch * (complete ? 1 - bend : 1 + bend), start);
      note.frequency.exponentialRampToValueAtTime(pitch, start + glide);
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(
        volume * level * (index ? 0.76 : 1),
        start + 0.005,
      );
      envelope.gain.exponentialRampToValueAtTime(0.0001, stop);
      note.connect(envelope).connect(context.destination);
      note.start(start);
      note.stop(stop);
    }
  }
}
