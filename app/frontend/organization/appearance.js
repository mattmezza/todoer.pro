const legacyColors = {
  blue: '#4e89f7',
  green: '#78b500',
  amber: '#fbd919',
  red: '#ff1818',
  violet: '#8b67f7',
  pink: '#ec4899',
  gray: '#e2e8f0',
};

export function listColor(color) {
  return /^#[\da-f]{6}$/i.test(color) ? color : legacyColors[color] || legacyColors.blue;
}
