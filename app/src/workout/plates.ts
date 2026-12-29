// Which plates go on each side (off until somebody switches it on).
import { BAR_KG } from '../config';
import { exercise, type Load } from '../exercises/exercises';
import { gymNow, S, update } from '../shared/store';
import { step } from './weight';

/** Plates that are common, in kg. */
export const SIZES = [25, 20, 15, 10, 5, 2.5, 2, 1.25, 1, 0.5];
/** What nearly every gym has, until the person says otherwise. */
const USUAL = [25, 20, 15, 10, 5, 2.5, 1.25];
/** Counted in quarters of a kilogram, so that 1.25 is a whole number. */
const QUARTERS = 4;
/** More never fits on a bar. */
const MOST = 500;

/** The fewest plates that come to this weight or just below it, the biggest first, and what is missing then. */
export function onEachSide(kg: number, sizes: number[]): { plates: number[]; missing: number } {
  const goal = Math.floor(Math.min(kg, MOST) * QUARTERS + 1e-6);
  const units = sizes.map(s => Math.round(s * QUARTERS)).sort((a, b) => b - a);
  /** For every weight up to the goal: how many plates it takes, and the biggest of them. */
  const count = [0];
  const first = [0];
  for (let w = 1; w <= goal; w++) {
    count[w] = Number.POSITIVE_INFINITY;
    for (const u of units)
      if (u <= w && count[w - u]! + 1 < count[w]!) {
        count[w] = count[w - u]! + 1;
        first[w] = u;
      }
  }
  let w = goal;
  while (!Number.isFinite(count[w])) w--;
  const missing = Math.round((kg - w / QUARTERS) * 100) / 100;
  const plates: number[] = [];
  for (; w > 0; w -= first[w]!) plates.push(first[w]! / QUARTERS);
  return { plates: plates.sort((a, b) => b - a), missing };
}
/** The plates of the gym in use. */
export const platesHere = (gym = gymNow().id): number[] => S.settings.plates.kinds[gym] ?? USUAL;
/** The smallest step that can be suggested here: a bar needs two of the smallest plate. */
export const stepHere = (load: Load) => (load === 'barbell' ? Math.max(step(load), 2 * Math.min(...platesHere())) : step(load));
export const switchPlate = (kg: number, gym = gymNow().id) =>
  update(s => {
    const now = platesHere(gym);
    const next = now.includes(kg) ? now.filter(p => p !== kg) : SIZES.filter(p => p === kg || now.includes(p));
    s.settings.plates = { ...s.settings.plates, kinds: { ...s.settings.plates.kinds, [gym]: next } };
  });
/** For the set on the screen. Nothing where no plates are loaded, or when it is switched off. */
export function platesFor(ex: string, kg: number | null, bar?: number) {
  const { load } = exercise(ex);
  if (!S.settings.plates.on || kg == null || (load !== 'barbell' && load !== 'plates')) return null;
  const side = (load === 'barbell' ? kg - (bar ?? BAR_KG) : kg) / 2;
  return side > 0 ? onEachSide(side, platesHere()) : null;
}
