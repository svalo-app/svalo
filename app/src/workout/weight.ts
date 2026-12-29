// Showing and typing weight in the way the person chose. Stored weight is always what is read off the equipment.
import { BAR_KG, BODY_KG } from '../config';
import type { Load } from '../exercises/exercises';
/** Bands are logged by colour, weakest first. The colours and their order differ between makers. */
export const BANDS = ['yellow', 'red', 'black', 'purple', 'green', 'blue'] as const;
/** Body weight in kg, from the settings. */
export let bodyKg = BODY_KG;
/** False until somebody typed it: then BODY_KG only stands in, and nothing is said about the strength of a lifted body. */
export let bodyKnown = true;
/** For workouts without a weight of their own, so that they keep theirs when the person's changes. */
let restKg = 0;
/** Workouts before this moment with exactly BODY_KG had it without anybody typing it. */
let guessed = 0;
/** A weight saved without its day comes from an early version. 80 kg was in there from the start. */
export const knows = (s: BodySettings) => s.bodyAt > 0 || s.bodyKg !== BODY_KG;
export interface BodySettings {
  bodyKg: number;
  bodyAt: number;
  restKg: number;
  guessedKg: number;
}
export const setBody = (s: BodySettings) => {
  bodyKg = s.bodyKg;
  bodyKnown = knows(s);
  restKg = s.restKg;
  guessed = s.guessedKg;
};
/** What somebody weighed in a finished workout, as far as anybody knows. */
export const bodyIn = (w: { bodyKg?: number; start: number }) =>
  w.bodyKg == null || (w.bodyKg === BODY_KG && w.start < guessed) ? restKg || bodyKg : w.bodyKg;
/** On a bar or a plate machine: all of it, or the plates of one side. Dumbbells are always one of them. */
export const WEIGHT_MODES = ['read', 'side'] as const;
export type WeightMode = (typeof WEIGHT_MODES)[number];
export const round = (v: number) => Math.round(v * 1000) / 1000;
/** bar: weight of the bar. */
export function toShown(kg: number, load: Load, mode: WeightMode, bar?: number): number {
  if (mode === 'side' && load === 'barbell') return round((kg - (bar ?? BAR_KG)) / 2);
  if (mode === 'side' && load === 'plates') return round(kg / 2);
  return round(kg);
}
export function fromShown(v: number, load: Load, mode: WeightMode, bar?: number): number {
  if (mode === 'side' && load === 'barbell') return round(v * 2 + (bar ?? BAR_KG));
  if (mode === 'side' && load === 'plates') return round(v * 2);
  return round(v);
}
/** Smallest usual jump, in the stored weight. */
export const step = (load: Load) => ({ barbell: 2.5, pair: 2, single: 2, plates: 5, stack: 5, body: 2.5, band: 1 })[load];
/** More than this share at once is no small step any more. */
const BIG_STEP = 0.15;
/** One plate of a machine that helps. */
export const HELP_STEP = 5;
/** One tap on plus or minus. dumbbell: the next one in the gym's rack, for exercises that use it. */
export function nextWeight(
  e: { load: Load; helped?: boolean },
  kg: number | null,
  up: boolean,
  bar?: number,
  dumbbell?: (kg: number, up: boolean) => number,
): number {
  if (dumbbell) return dumbbell(kg ?? 0, up);
  if (e.load === 'band') return Math.max(0, Math.min(BANDS.length - 1, (kg ?? 0) + (up ? 1 : -1)));
  const by = e.helped ? HELP_STEP : step(e.load);
  const low = least(e.load, bar);
  return Math.max(low, kg == null ? low + (up && e.load !== 'barbell' ? by : 0) : kg + (up ? by : -by));
}
export const least = (load: Load, bar?: number) => (load === 'barbell' ? (bar ?? BAR_KG) : 0);
/** Above this almost nobody lifts, in the stored weight. Our own numbers, only for asking once. A band is a step on a list. */
const RARELY: Record<Load, number> = { barbell: 300, pair: 70, single: 70, plates: 500, stack: 200, body: 120, band: Infinity };
/** So far above everything before that a wrong key is likelier: more than double, and at least 10 kg more. */
export const looksWrong = (load: Load, kg: number, most: number | null) =>
  most ? kg > most * 2 && kg >= most + 10 : kg > RARELY[load];
/** The nearest weight that can be loaded: on a bar the plates count, not the sum. rack: the dumbbells there are. */
export const loadable = (kg: number, load: Load, bar?: number, rack?: number[]): number => {
  if (rack?.length) return rack.reduce((a, b) => (Math.abs(b - kg) < Math.abs(a - kg) ? b : a));
  const low = least(load, bar);
  const by = step(load);
  return Math.max(low, round(low + Math.round((kg - low) / by) * by));
};
/** Lighter by this share. The next step down when rounding would leave the weight as it was, unless that step is a big one for it. */
export function lighterBy(kg: number, share: number, load: Load, bar?: number, rack?: number[]): number {
  const to = loadable(kg * (1 - share), load, bar, rack);
  if (to < kg) return to;
  const below = rack?.findLast(w => w < kg) ?? kg - step(load);
  return below >= least(load, bar) && below >= kg * (1 - BIG_STEP) ? below : kg;
}
/** For a drop set: about 20% less, and never the same again. */
export function lighter(kg: number, load: Load, bar?: number, rack?: number[]): number {
  const to = loadable(kg * 0.8, load, bar, rack);
  if (to > 0 && to < kg) return to;
  const below = rack?.findLast(w => w < kg);
  if (below) return below;
  const less = kg - step(load);
  return Math.max(least(load, bar), less > 0 ? less : Math.round(kg * 0.8 * 2) / 2);
}
