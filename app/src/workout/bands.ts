// The person's own bands. Their kg is always rough: it puts them in order and never makes a record.
import type { Item, OwnBand, WorkSet } from './types';

export const DOTS = ['yellow', 'orange', 'red', 'green', 'blue', 'purple', 'black', 'grey'] as const;
/** A colour of one's own, instead of a key of DOTS. Nothing else gets into a style. An app that doesn't know it shows no dot and keeps it. */
export const isHex = (dot: unknown): dot is string => typeof dot === 'string' && /^#[0-9a-f]{6}$/.test(dot);
interface Sliders {
  /** 0 to 359, around the circle of colours. */
  hue: number;
  /** 0 black, 50 the full colour, 100 white. */
  light: number;
}
/** How strong the colours of the sliders are, as those of DOTS. */
const STRONG = 0.75;
export function hexOf({ hue, light }: Sliders): string {
  const l = light / 100;
  const a = STRONG * Math.min(l, 1 - l);
  const part = (n: number) => {
    const k = (n + hue / 30) % 12;
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * v)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${part(0)}${part(8)}${part(4)}`;
}
export function slidersOf(hex: string): Sliders {
  const [r, g, b] = [1, 3, 5].map(k => Number.parseInt(hex.slice(k, k + 2), 16) / 255) as [number, number, number];
  const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)];
  const d = most - least;
  const turn = !d ? 0 : most === r ? (g - b) / d : most === g ? 2 + (b - r) / d : 4 + (r - g) / d;
  return { hue: Math.round(turn * 60 + 360) % 360, light: Math.round(50 * (most + least)) };
}
/** The server lets a coach and an AI see no more of a name. */
export const NAME_MOST = 60;
/** Only what is a band. A damaged file or another program could have put anything into the settings. */
export const whole = (list: unknown): OwnBand[] =>
  (Array.isArray(list) ? list : []).flatMap((b: Partial<OwnBand> | null) => {
    if (typeof b?.id !== 'string' || typeof b.name !== 'string') return [];
    const { kg, ...rest } = b;
    return [{ ...rest, ...(Number.isFinite(kg) ? { kg } : {}) } as OwnBand];
  });
export const inUse = (list: OwnBand[]) => list.filter(b => !b.old);
/** What a set keeps of a band. */
export const onSet = ({ id, name, kg }: OwnBand): NonNullable<WorkSet['band']> => ({ id, name, ...(kg == null ? {} : { kg }) });
/** The one with less help: the next in the person's own order. */
export function thinner(list: OwnBand[], id: string): OwnBand | undefined {
  const all = inUse(list);
  const k = all.findIndex(b => b.id === id);
  return k < 0 ? undefined : all[k + 1];
}
/** Bands with a known help stand in its order, the most help first. The others keep their places. */
export function arranged(list: OwnBand[]): OwnBand[] {
  const known = list.filter(b => b.kg != null).sort((a, b) => b.kg! - a.kg!);
  return list.map(b => (b.kg == null ? b : known.shift()!));
}
export function keepBand(list: OwnBand[], band: OwnBand): OwnBand[] {
  const k = list.findIndex(b => b.id === band.id);
  const next = k < 0 ? [...list, band] : list.map(b => (b.id === band.id ? band : b));
  return k >= 0 && list[k]!.kg === band.kg ? next : arranged(next);
}
/** Middle of the test, to half a kilogram: the help at the bottom and at the top. */
export const middle = (low: number, high: number) => Math.round(low + high) / 2;
/** Two phones changed the settings: no band gets lost, and a removed one stays removed. */
export function joined(mine: OwnBand[], from: unknown): OwnBand[] {
  const theirs = whole(from);
  const other = new Map(theirs.map(b => [b.id, b]));
  const own = new Set(mine.map(b => b.id));
  const here = mine.map(b => (other.get(b.id)?.old && !b.old ? { ...b, old: true as const } : b));
  const added = theirs.filter(b => !own.has(b.id));
  // The same one made on both, for example the ready "Thick": one stays, the same on every phone.
  const twin = (b: OwnBand, list: OwnBand[]) =>
    list.some(o => !o.old && o.id < b.id && sameName(o, b) && o.kg === b.kg && o.dot === b.dot);
  const once = (list: OwnBand[], beside: OwnBand[]) =>
    list.map(b => (!b.old && twin(b, beside) ? { ...b, old: true as const } : b));
  return [...once(here, added), ...once(added, here)];
}
const sameName = (a: { name: string }, b: { name: string }) => a.name.toLocaleLowerCase() === b.name.toLocaleLowerCase();
/** Sets that are not done yet take the band as it is now, or another of the same name when it is gone. Finished ones keep it as it was. */
export function refresh(i: Item, list: OwnBand[]) {
  for (const s of i.sets) {
    if (!s.band || s.done) continue;
    const now = inUse(list).find(b => b.id === s.band!.id) ?? inUse(list).find(b => sameName(b, s.band!));
    if (now) s.band = onSet(now);
    else delete s.band;
  }
}
