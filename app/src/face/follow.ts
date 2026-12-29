// The kettlebell under a search that finds nothing. It plays no film: it has a goal and glides there from wherever it is.
// So no letter, correction or pause can make it jump, and somebody who types on never sees it at all. While somebody types it only
// looks up at the field; when they stop, it reads the word.
import type { Look } from './draw';
import { at, UP } from './places';

/** Milliseconds. On a phone a letter takes about 316 (38 words a minute), so it comes only once somebody stops. */
const COMES = 500;
/** After this pause it reads the word once more: back to the start, along the letters, and then it doubts. */
const READS = 850;
const BACK = 200;
const LETTER = 55;
const HOLDS = 140;
const APPEARS = 180;
/** How quickly it reaches its goal, per second. The eyes are faster than the head and the lids. */
const EYES = 26;
const HEAD = 14;

export interface Typed {
  text: string;
  /** Where the first and the last letter are: -1 is the left end of the field, 1 the right end. */
  from: number;
  to: number;
}
type Goal = Pick<Look, 'dx' | 'dy' | 'pupil' | 'brow' | 'turn' | 'y' | 'lids' | 'tilt'>;
const doubt: Goal = at('search').look;
const towards = (x: number): Goal => {
  const side = Math.max(-1, Math.min(1, x));
  return { ...UP, dx: side * 0.36, dy: -0.34, turn: 8 * Math.max(0, side) };
};
const numbers = (g: Goal) => [g.dx, g.dy, g.pupil, g.brow, g.turn, g.y, ...g.lids, ...g.tilt];
const goalOf = ([dx, dy, pupil, brow, turn, y, l0, l1, t0, t1]: number[]): Goal =>
  ({ dx, dy, pupil, brow, turn, y, lids: [l0, l1], tilt: [t0, t1] }) as Goal;
/** Turn, height and leaning count in degrees and units, the rest in parts of a lens. */
const COARSE = [1, 1, 1, 1, 20, 20, 1, 1, 20, 20];
const AT_REST = 0.004;

export function follower() {
  let now: number[] | null = null;
  let speed: number[] = [];
  let typed: Typed = { text: '', from: 0, to: 0 };
  let last = Number.POSITIVE_INFINITY;
  let came = 0;
  /** The word it has read already. */
  let read: string | null = null;
  let resting = false;

  function goal(t: number): Goal {
    const { text, from, to } = typed;
    const pause = t - last - READS;
    if (text === read) return doubt;
    if (pause < 0) return towards(0);
    if (pause < BACK) return towards(from);
    const sweep = Math.max(260, Math.min(900, text.length * LETTER));
    const along = (pause - BACK) / sweep;
    if (along < 1) return towards(from + (to - from) * along);
    if (pause < BACK + sweep + HOLDS) return towards(to);
    read = text;
    return doubt;
  }
  return {
    /** After every letter and every correction. */
    type(to: Typed, t: number) {
      if (to.text !== typed.text) read = null;
      typed = to;
      last = t;
      resting = false;
    },
    /** The next picture, `passed` milliseconds after the one before. null: nothing to see yet. */
    next(t: number, passed: number): { look: Look; seen: number; rest: boolean } | null {
      if (!now && !(t - last >= COMES)) return null;
      const g = goal(t);
      const aim = numbers(g);
      if (!now) {
        came = t;
        now = numbers({ ...g, y: 9 });
        speed = aim.map(() => 0);
      }
      const s = Math.min(passed, 50) / 1000;
      let moves = 0;
      now = now.map((value, k) => {
        // A spring without a bounce: exact for any time between two pictures, so a slow phone does not shake.
        const w = k < 2 ? EYES : HEAD;
        const off = value - aim[k]!;
        const step = (speed[k]! + w * off) * s;
        const fades = Math.exp(-w * s);
        speed[k] = (speed[k]! - w * step) * fades;
        const left = (off + step) * fades;
        moves = Math.max(moves, Math.abs(left) / COARSE[k]!, Math.abs(speed[k]!) / COARSE[k]!);
        return aim[k]! + left;
      });
      resting = g === doubt && moves < AT_REST && t - came > APPEARS;
      if (resting) now = aim;
      return {
        look: { ...UP, ...goalOf(now) },
        seen: Math.min(1, (t - came) / APPEARS),
        rest: resting,
      };
    },
  };
}
