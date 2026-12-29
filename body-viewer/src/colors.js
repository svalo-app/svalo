// Colour scales for effort, from little to most. Muscles at rest are a neutral grey that is on no scale.
// Each scale runs one way in lightness, so it still reads in greyscale; tools/check.mjs measures that.
// turned: the same scale the other way round, more work is brighter instead of redder. Only where the plain one gets darker with more work, and with shades of its own, because the reversed ones would start too dark or end too pale.
export const SCALES = {
  heat: {
    name: 'Heat',
    hint: 'Sand is light work, bright red is the most',
    stops: ['#f3e3b4', '#f8c062', '#fb913f', '#f95a38', '#ea1f36'],
    turnedHint: 'Dark red is light work, pale gold is the most',
    turned: ['#8f1a3e', '#cf3630', '#ee7a30', '#f5b244', '#fdeca8'],
  },
  pump: {
    name: 'Pump',
    hint: 'Plum is light work, glowing orange is the most',
    stops: ['#6b4a5a', '#a03c50', '#d83c42', '#ff5f3c', '#ffa066'],
  },
  red: {
    name: 'Red only',
    hint: 'One color, stronger with more work',
    stops: ['#f3d6cf', '#f4a99f', '#f47a70', '#ec4748', '#cc1630'],
    turnedHint: 'Dark red is light work, pale rose is the most',
    turned: ['#80122c', '#c01c38', '#ea5050', '#f79488', '#fde2da'],
  },
  safe: {
    name: 'Color-blind safe',
    hint: 'Blue is light work, yellow is the most',
    stops: ['#35507f', '#3f7d96', '#59a98a', '#a6cf63', '#fbec7c'],
  },
};
/** Which way the scales with a turned side run. theme: brighter on a dark page, redder on a light one. */
export const WAYS = [
  ['red', 'Redder'],
  ['bright', 'Brighter'],
  ['theme', 'Changes with the theme'],
];
/** Is the scale to be turned? way: one of WAYS; dark: is the page dark. */
export const isTurned = (way, dark) => way === 'bright' || (way === 'theme' && dark);
export const hintOf = (scale, turned) => (turned && SCALES[scale].turnedHint) || SCALES[scale].hint;
export const stopsOf = (scale, turned) => (turned && SCALES[scale].turned) || SCALES[scale].stops;
/** The Stronger side: one flat color for what got stronger (the first is the usual one), a pale one for no clear change, and one for what went lower, shown only on request. */
export const STRONGER = {
  up: { mint: ['Mint', '#5fd3a8'], green: ['Green', '#3ddc6e'], lime: ['Lime', '#c8f03c'] },
  steady: '#c3cbc7',
  lower: '#7a6bd0',
};
export const REST = '#80858f';
export const BONE = '#dcdad2';
export const TENDON = '#b9bec7';
export const SHELL = '#6f747e';
export const LEVELS = ['Very light', 'Light', 'Moderate', 'High', 'Highest'];
export const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
export const css = c =>
  '#' +
  c
    .map(x =>
      Math.round(x * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
/** Colour for v from 0 to 1. steps: five flat colours instead of a smooth run. */
export function heat(scale, v, steps, turned) {
  const s = stopsOf(scale, turned).map(hex);
  v = Math.max(0, Math.min(1, v));
  if (steps) return s[Math.min(4, Math.floor(v * 5 - 1e-9 < 0 ? 0 : v * 5 - 1e-9))];
  const x = v * (s.length - 1),
    i = Math.min(s.length - 2, Math.floor(x));
  return s[i].map((a, k) => a + (s[i + 1][k] - a) * (x - i));
}
