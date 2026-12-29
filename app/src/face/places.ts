// How the kettlebell looks in each place, and the short movement that ends there.
import type { Glasses, Look } from './draw';

/** Looks straight ahead, eyes open, no mouth. */
const PLAIN: Look = {
  dx: 0,
  dy: 0,
  lids: [0, 0],
  tilt: [0, 0],
  pupil: 0.4,
  brow: 0,
  smile: 0,
  slip: 0,
  turn: 0,
  x: 0,
  y: 0,
  squash: 0,
};
const look = (o: Partial<Look>): Look => ({ ...PLAIN, ...o });
export const UP = look({ dx: 0.04, dy: -0.36 });
/** One brow up, that lid half down on the other side. */
const DOUBT = look({ dx: 0.3, dy: 0.1, lids: [0.42, 0.04], tilt: [6, -4], brow: 1 });
const reading = (dx: number, dy: number) => look({ turn: 10, dx, dy });

type Ease = 'both' | 'in' | 'out' | 'even';
const EASE: Record<Ease, (x: number) => number> = {
  both: x => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2),
  in: x => x * x,
  out: x => 1 - (1 - x) ** 3,
  even: x => x,
};
/** The paper plane: where, which way, how large. */
type Plane = readonly [x: number, y: number, lean: number, size: number];
/** What it looks like so many milliseconds after the start, and how it gets there from the one before. */
interface Moment {
  ms: number;
  look: Look;
  ease?: Ease;
  plane?: Plane;
}
interface Scene {
  moments: [Moment, ...Moment[]];
  glasses?: Glasses;
  blink?: number;
}
const still = (l: Look): Scene => ({ moments: [{ ms: 0, look: l }] });

export const PLACES = {
  /** Before a gym is chosen. */
  first: still({ ...DOUBT, turn: 14 }),
  /** A month without a workout: it looks up at the empty calendar. */
  empty: still(UP),
  /** Somebody sent something. */
  friend: still(look({ dx: 0.28, dy: -0.1, smile: 1, turn: 14 })),
  /** A search without a result, where it moves on its own (follow.ts) or not at all. */
  search: still({ ...DOUBT, dx: 0.04, dy: 0.02 }),
  /** Reads what is new, line by line. */
  news: {
    glasses: 'reading',
    moments: [
      { ms: 0, look: reading(0.05, 0.86) },
      { ms: 330, look: reading(0.4, 0.86), ease: 'even' },
      { ms: 420, look: reading(0.05, 0.92) },
      { ms: 720, look: reading(0.4, 0.92), ease: 'even' },
      { ms: 810, look: reading(0.05, 0.98) },
      { ms: 1100, look: reading(0.4, 0.98), ease: 'even' },
      { ms: 1190, look: reading(0.05, 1.04) },
      { ms: 1400, look: reading(0.26, 1.04), ease: 'even' },
    ],
  },
  /** A report was sent: it looks after its paper plane. */
  report: {
    moments: [
      { ms: 0, look: look({ turn: 4, dx: 0.16, dy: 0.24 }), plane: [74, 70, -8, 1] },
      { ms: 200, look: look({ turn: 4, dx: 0.1, dy: 0.24 }), plane: [68, 72, -14, 1] },
      { ms: 620, look: look({ turn: 14, dx: 0.32, dy: -0.1, smile: 1 }), plane: [92, 48, -30, 1], ease: 'in' },
      { ms: 1050, look: look({ turn: 18, dx: 0.32, dy: -0.36, smile: 1 }), plane: [99, 26, -34, 0.8], ease: 'out' },
    ],
  },
  /** Where everything comes from: it looks at you over its glasses. */
  sources: {
    blink: 1050,
    moments: [
      { ms: 0, look: look({ turn: 14, dx: 0.26, dy: 0.42 }) },
      { ms: 350, look: look({ turn: 14, dx: 0.26, dy: 0.42 }) },
      { ms: 800, look: look({ turn: 14, dx: 0.2, dy: -0.1, slip: 1 }) },
      { ms: 1150, look: look({ turn: 14, dx: 0.2, dy: -0.1, slip: 1 }) },
    ],
  },
} satisfies Record<string, Scene>;
export type Place = keyof typeof PLACES;

const between = (a: number, b: number, x: number) => a + (b - a) * x;
const pair = (a: readonly [number, number], b: readonly [number, number], x: number) =>
  [between(a[0], b[0], x), between(a[1], b[1], x)] as const;
/** x of the way from one look to another. */
export function mix(a: Look, b: Look, x: number): Look {
  const out = { ...b, lids: pair(a.lids, b.lids, x), tilt: pair(a.tilt, b.tilt, x) };
  for (const k of ['dx', 'dy', 'pupil', 'brow', 'smile', 'slip', 'turn', 'x', 'y', 'squash'] as const)
    out[k] = between(a[k], b[k], x);
  return out;
}
/** Half of a blink, in milliseconds. */
const BLINK = 85;
/** The lids of a look, some milliseconds before or after the middle of a blink. */
export function blinking(l: Look, away: number): Look {
  const down = Math.min(1, (1 - Math.abs(away) / BLINK) * 1.5);
  return down > 0 ? { ...l, lids: [Math.max(l.lids[0], down), Math.max(l.lids[1], down)] } : l;
}
export const lengthOf = (p: Place) => (PLACES[p] as Scene).moments.at(-1)!.ms;
/** A place so many milliseconds after it opened. Without a time: how it ends, and how it stays. */
export function at(p: Place, ms = Number.POSITIVE_INFINITY): { look: Look; plane?: Plane } {
  const { moments, blink } = PLACES[p] as Scene;
  const next = moments.findIndex(m => m.ms > ms);
  const a = moments[next < 0 ? moments.length - 1 : Math.max(0, next - 1)]!;
  const b = next < 0 ? a : moments[next]!;
  const x = a === b ? 0 : EASE[b.ease ?? 'both']((ms - a.ms) / (b.ms - a.ms));
  const now = blink === undefined ? mix(a.look, b.look, x) : blinking(mix(a.look, b.look, x), ms - blink);
  if (!a.plane || !b.plane) return { look: now };
  const [p0, p1] = [a.plane, b.plane];
  return {
    look: now,
    plane: [between(p0[0], p1[0], x), between(p0[1], p1[1], x), between(p0[2], p1[2], x), between(p0[3], p1[3], x)],
  };
}
