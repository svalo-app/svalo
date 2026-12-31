import { heat, SCALES, STRONGER as SHADES, stopsOf } from '../../../body-viewer/src/colors.js';
import { S } from '../shared/store';
import { workoutColour } from '../workout/effort.js';

/** A colour of the theme, as the body and a canvas need it. */
export const themeColour = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const dark = () => {
  const { theme } = S.settings;
  return theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
};
/** One that this app does not have can stand in a file. */
const scaleId = () => (Object.hasOwn(SCALES, S.settings.scale) ? S.settings.scale : 'heat');
/** Scales that can run the other way: more work is brighter then, not redder. */
export const TURNS = ['heat', 'red'];
/** Whether the scale runs the other way now. */
const turnedNow = (scale = scaleId()) => {
  const { more } = S.settings;
  return TURNS.includes(scale) && (more === 'brighter' || (more === 'theme' && dark()));
};
/** The shades of a scale from little work to most, the way the person has them. */
export const stopsNow = (scale = scaleId()) => stopsOf(scale, turnedNow(scale));
/** The colour of a muscle for 0 to 1. */
export const heatNow = (v: number) => heat(scaleId(), v, false, turnedNow());
/** What the drawing of the body needs to know. */
export const scaleNow = () => ({ scale: scaleId(), turned: turnedNow() });

const STRONGER = 'stronger';
/** Where each verdict stands on the scale of what got stronger. */
export const VERDICTS = { down: 0.25, same: 0.5, up: 1 } as const;
export const UPS = Object.keys(SHADES.up);
export const upShade = (id = S.settings.up) => (Object.hasOwn(SHADES.up, id) ? SHADES.up[id] : SHADES.up.mint)![1];
export const verdictShade = (v: keyof typeof VERDICTS) => (v === 'up' ? upShade() : v === 'same' ? SHADES.steady : SHADES.lower);
/** Flat colours for what got stronger, stayed or went lower. Not listed, so the settings do not offer it as a scale. */
export function strongerScale() {
  const [down, same, up] = (['down', 'same', 'up'] as const).map(verdictShade) as [string, string, string];
  Object.defineProperty(SCALES, STRONGER, {
    configurable: true,
    value: { name: '', hint: '', stops: [down, down, same, up, up] },
  });
  return { scale: STRONGER, turned: false };
}
const PICKED = 'picked';
/** One flat colour for muscles that somebody taps on. It says nothing about work, so it is on none of the scales. */
export function pickedScale() {
  const pick = themeColour('--pick');
  Object.defineProperty(SCALES, PICKED, { configurable: true, value: { name: '', hint: '', stops: [pick, pick] } });
  return { scale: PICKED, turned: false };
}
const LEVELS = 'levels';
/** Two shades of one colour that is on no scale, so that nobody takes them for work that was done. */
export function levelShades() {
  const [usual, more] = [themeColour('--pick-usual'), themeColour('--pick')];
  return { usual, more };
}
export const LEVEL = { normal: 0.5, more: 1 };
export function levelScale() {
  const { usual, more } = levelShades();
  Object.defineProperty(SCALES, LEVELS, { configurable: true, value: { name: '', hint: '', stops: [usual, usual, more] } });
  return { scale: LEVELS, turned: false };
}
const MISSING = 'missing';
/** What is missing for the goals, in the colour of the goals: brighter means more is missing. On none of the effort scales either. */
export function missingScale() {
  const { usual, more } = levelShades();
  Object.defineProperty(SCALES, MISSING, { configurable: true, value: { name: '', hint: '', stops: [usual, more] } });
  return { scale: MISSING, turned: false };
}
export function missingNow(v: number) {
  const { scale, turned } = missingScale();
  return heat(scale, v, false, turned);
}
/** One verdict for a muscle with several lifts. Risen counts most. What went lower is told only to those who asked. */
export function verdictOf(says: string[], lower: boolean): keyof typeof VERDICTS | null {
  if (says.includes('up')) return 'up';
  if (lower && says.includes('down')) return 'down';
  return says.includes('same') ? 'same' : null;
}

/** Colour 0..1 per muscle for one workout. */
export const workoutColours = (sets: Record<string, number>) =>
  Object.fromEntries(Object.entries(sets).map(([m, v]) => [m, workoutColour(v)]));
