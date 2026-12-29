// What a finished workout did: each exercise beside the time before, and the kilograms moved.
import { exercise, record } from '../exercises/exercises';
import { NO_GYM } from '../gym/gym';
import { history } from '../shared/store';
import { inLight } from '../workout/light';
import { perGym } from '../workout/score';
import type { Item, Workout } from '../workout/types';
import { type Step, steps, type Verdict } from './strength';

export interface Against {
  /** The same exercise the time before, on machines only in the same gym. */
  item: Item;
  at: number;
  /** Null where the two say nothing about each other: another band, another weight held, an easier week. */
  says: Verdict | null;
  /** By the best set, 0 where only the reps differ. */
  percent: number;
  /** More or fewer reps, or seconds, with the same sets and weights. */
  more: number;
}
const done = (i: Item) => i.sets.filter(s => s.done);
/** Reps more than before, null when the sets themselves are not the same. */
function moreReps(now: Item, was: Item): number | null {
  const [a, b] = [done(now), done(was)];
  const alike =
    a.length === b.length &&
    a.every((s, k) => {
      const o = b[k]!;
      return s.kg === o.kg && !s.drop === !o.drop && !s.down === !o.down && s.band?.id === o.band?.id;
    });
  return alike ? a.reduce((sum, s, k) => sum + s.n - b[k]!.n, 0) : null;
}
function judge(now: Item, was: Item, step: Step | undefined): Pick<Against, 'says' | 'percent' | 'more'> {
  if (!step) return { says: null, percent: 0, more: 0 };
  const percent = Math.round(step.percent * 10) / 10;
  if (percent) return { says: percent > 0 ? 'up' : 'down', percent, more: 0 };
  const more = moreReps(now, was);
  return { says: more == null ? null : more > 0 ? 'up' : more < 0 ? 'down' : 'same', percent: 0, more: more ?? 0 };
}
type All = Map<string, (Against | null)[]>;
export function compare(list: Workout[]): All {
  const key = (at: number, ex: string) => `${at}|${record(ex)}`;
  const step = new Map<string, Step>();
  // Two bands in one workout are two rows of times: the better one counts.
  for (const s of steps(list)) {
    const had = step.get(key(s.at, s.ex));
    if (!had || s.percent > had.percent) step.set(key(s.at, s.ex), s);
  }
  const at = new Map<string, Item>();
  const last = new Map<string, { item: Item; at: number }>();
  const out: All = new Map();
  for (const w of [...list].sort((a, b) => a.start - b.start)) {
    const here = (ex: string) => (perGym(ex) ? `${record(ex)}@${w.gym ?? NO_GYM.id}` : record(ex));
    // Twice in one workout: the first one counts.
    const first = w.items.filter(
      (i, k) => done(i).length && w.items.findIndex(o => done(o).length && record(o.ex) === record(i.ex)) === k,
    );
    out.set(
      w.id,
      w.items.map(i => {
        if (!first.includes(i)) return null;
        const s = step.get(key(w.start, i.ex));
        const was = s ? { item: at.get(key(s.from, i.ex))!, at: s.from } : last.get(here(i.ex));
        return was ? { ...was, ...judge(i, was.item, s) } : null;
      }),
    );
    for (const i of first) {
      at.set(key(w.start, i.ex), i);
      // Lighter on purpose is nothing to compare with, unless there is nothing else.
      if (!inLight(w.start) || !last.has(here(i.ex))) last.set(here(i.ex), { item: i, at: w.start });
    }
  }
  return out;
}
let seen: { list: Workout[]; all: All } | null = null;
/** For each exercise of the workout, in its order. Worked out again only when the history changes. */
export function against(w: Workout): (Against | null)[] {
  const list = history();
  if (seen?.list !== list) seen = { list, all: compare(list) };
  return seen.all.get(w.id) ?? w.items.map(() => null);
}
/** How many exercises went better than the time before, of those that can be compared. */
export function better(w: Workout): { up: number; of: number } {
  const all = against(w).filter(a => a?.says);
  return { up: all.filter(a => a!.says === 'up').length, of: all.length };
}
/** Weight times reps. Two dumbbells count twice, and so does each side of the body. The body itself, help and bands are left out, and so are holds. */
export const moved = (w: Workout) =>
  w.items.reduce((all, i) => {
    const e = exercise(i.ex);
    if (e.timed || e.helped || e.aided || e.load === 'band') return all;
    const times = (e.load === 'pair' ? 2 : 1) * (e.sides ? 2 : 1);
    return all + done(i).reduce((sum, s) => sum + times * s.n * ((s.kg ?? 0) + (e.load === 'plates' ? (s.bar ?? 0) : 0)), 0);
  }, 0);
