// The path to a first pull-up: where somebody stands is worked out from the log, only a step picked by hand is saved.
// The limits are our judgement. The exercise is an input, so that a dip can follow.
import { exercise } from '../exercises/exercises';
import { baseId, choiceOf, withHelp } from '../exercises/versions';
import { type Answers, missing } from '../gym/gym';
import { inUse, onSet } from './bands';
import { oneRepMax } from './effort.js';
import type { Item, OwnBand, Workout, WorkSet } from './types';

export type Step = 1 | 2 | 3;
export interface Path {
  ex: string;
  /** When it was switched on. A free rep since then ends it. */
  from: number;
  /** Picked by hand: then the log counts only after `at`. */
  step?: Step;
  at?: number;
  /** An easier grip to master first. Without it the path leads straight to `ex`. */
  via?: 'chin-up';
  off?: true;
}
/** Exercises that have a path. */
export const PATHS = ['pull-up'];
export const CHIN = 'chin-up';
export const PATH = {
  /** Best single as a share of body weight. People lower about 41% more than they lift: 1 / 1.41. */
  lower: 71,
  lift: 100,
  /** Reps on a band or box, and negatives, with this many left. */
  reps: 8,
  negatives: 5,
  left: 1,
  /** Free chin-ups with 1 left, before the first pull-up: 4 possible reps are worth 108% of body weight. */
  chins: 3,
  /** Two workouts in a row are at most this far apart. After `breakDays` more help comes first. */
  apart: 21,
  breakDays: 56,
};
const DAY = 864e5;
/** "4 or more" left is read as 4, the least it can mean. */
const possible = (s: WorkSet) => s.n + Math.min(s.rir ?? 0, 4);
const endOf = (w: Workout) => w.end ?? w.start;

/** Both arms, no help, moving. */
export function isFree(ex: string, of: string) {
  const c = choiceOf(ex);
  return baseId(ex) === of && !c.help && c.sides !== 'one side' && c.rep !== 'hold still';
}
const freeRep = (i: Item, of: string) => isFree(i.ex, of) && i.sets.some(s => s.done && !s.down && s.n > 0);
/** The first free rep in the log, or since a moment. */
export function firstFree(of: string, log: Workout[], since = 0): Workout | undefined {
  let first: Workout | undefined;
  for (const w of log) if (endOf(w) >= since && (!first || w.start < first.start) && w.items.some(i => freeRep(i, of))) first = w;
  return first;
}
export const isOn = (p: Path | null, log: Workout[]): p is Path => !!p && !p.off && !firstFree(p.ex, log, p.from);
/** The first free chin-up on a path that leads over it. */
export const chinDone = (p: Path, log: Workout[]) => (p.via ? firstFree(p.via, log, p.from) : undefined);
/** What the next first one is: the chin-up while it is on the way and not done, then the pull-up. */
export const goalOf = (p: Path, log: Workout[]): string => (p.via && !chinDone(p, log) ? p.via : p.ex);

type By = 'help' | 'negatives' | 'chins';
/** One way of working towards it in one workout: the same key is the same help. */
interface Go {
  at: number;
  by: By;
  key: string;
  /** The highest step this set says somebody is ready for, or 0. */
  ready: 0 | 2 | 3;
}
/** The overhand grip is the harder one: its work counts for a chin-up too, but not the other way round. Of chin-ups, only free ones say something about a pull-up. */
function goes(w: Workout, of: string, bodyKg: number): Go[] {
  const out: Go[] = [];
  for (const i of w.items) {
    const base = baseId(i.ex);
    if (base !== of && base !== CHIN && base !== PATHS[0]) continue;
    const { help } = choiceOf(i.ex);
    const sets = i.sets.filter(s => s.done && !s.drop);
    if (base === CHIN && of !== CHIN) {
      const s = isFree(i.ex, CHIN) ? sets.findLast(q => !q.down && q.n > 0) : undefined;
      if (s)
        out.push({
          at: w.start,
          by: 'chins',
          key: 'chins',
          ready: s.rir == null || s.rir < PATH.left ? 0 : s.n >= PATH.chins ? 3 : 2,
        });
      continue;
    }
    const s = help ? sets.at(-1) : isFree(i.ex, base) ? sets.findLast(q => q.down) : undefined;
    if (!s) continue;
    const rated = s.rir != null;
    const good = (n: number) => rated && s.n >= n && s.rir! >= PATH.left;
    if (!help) out.push({ at: w.start, by: 'negatives', key: 'negatives', ready: good(PATH.negatives) ? 3 : 0 });
    else if (help === 'machine') {
      const body = w.bodyKg ?? bodyKg;
      const share = rated && s.kg && body > 0 ? Math.round((100 * oneRepMax(body - s.kg, possible(s))) / body) : 0;
      out.push({ at: w.start, by: 'help', key: 'machine', ready: share >= PATH.lift ? 3 : share >= PATH.lower ? 2 : 0 });
    } else
      out.push({
        at: w.start,
        by: 'help',
        key: help === 'band' ? `band ${s.band?.id ?? ''}` : help,
        ready: good(PATH.reps) ? 2 : 0,
      });
  }
  return out;
}
export interface Stand {
  step: Step;
  /** What could be tried in the place of the usual tip, and what showed it. */
  offer?: { kind: 'negatives' | 'try'; by: By | 'you' };
  /** Weeks since the last time, after a long break. */
  weeks?: number;
}
/** log: real workouts, newest first. notToday: when a try was last put off on this phone. */
export function standing(p: Path, log: Workout[], bodyKg: number, now: number, notToday = 0): Stand {
  const all = log.flatMap(w => goes(w, goalOf(p, log), bodyKg)).sort((a, b) => b.at - a.at);
  const chin = chinDone(p, log);
  // A step picked on the way to the chin-up is over with it.
  const old = !!chin && (p.at ?? 0) <= chin.start;
  const picked = old ? undefined : p.step;
  const since = old ? 0 : (p.at ?? 0);
  /** The highest step two workouts in a row have shown, and which kind of work showed it. */
  const shown = (after: number) => {
    let best: Step = 1;
    let by: By = 'help';
    for (const kind of ['help', 'negatives', 'chins'] as const) {
      const l = all.filter(g => g.by === kind && g.at > after);
      for (const g of l) {
        // The workout before, where the same help may stand in two grips or beside another one.
        const time = l.find(o => o.at < g.at)?.at;
        const before = l.find(o => o.at === time && o.key === g.key);
        if (!before || g.at - before.at > PATH.apart * DAY) continue;
        const both = Math.min(g.ready, before.ready) as Go['ready'];
        if (both > best) {
          best = both as Step;
          by = kind;
        }
      }
    }
    return { best, by };
  };
  const sofar = shown(since);
  const lowered = all.some(g => g.by === 'negatives' && g.at > since);
  // After the first chin-up the pull-up is what is left, unless somebody goes back by hand.
  const step = Math.max(picked ?? (chin ? 3 : 1), sofar.best, lowered ? 2 : 1) as Step;
  const last = all[0]?.at;
  const days = last == null ? 0 : (now - last) / DAY;
  if (days > PATH.breakDays) return { step, weeks: Math.floor(days / 7) };
  // Put off: the try comes back after two more good workouts, whoever picked it.
  const fresh = notToday > since ? shown(notToday) : sofar;
  if (fresh.best === 3) return { step, offer: { kind: 'try', by: fresh.by } };
  if (picked === 3 && notToday <= since) return { step, offer: { kind: 'try', by: 'you' } };
  if (step === 2 && !lowered && sofar.best === 2) return { step, offer: { kind: 'negatives', by: sofar.by } };
  return { step };
}
/** The chin-up on the way or not. No step is lost when it goes: help and negatives with the easier grip count no more. */
export function withChin(p: Path, on: boolean, log: Workout[], bodyKg: number, now: number): Path {
  const { via: _, ...bare } = p;
  if (on) return { ...bare, via: CHIN };
  const lost = standing(p, log, bodyKg, now).step > 1 && standing(bare, log, bodyKg, now).step === 1;
  return lost ? { ...bare, step: 2, at: now } : bare;
}

/** One exercise of today's part: what goes into the sets that are new. */
export interface Part {
  ex: string;
  sets: number;
  n?: [number, number];
  kind: 'help' | 'negatives' | 'hang' | 'free' | 'other';
  /** A free rep before the negatives. */
  first?: true;
  band?: OwnBand;
}
/** The help to use here: the one used last, then the machine, own bands, a box, a row under a bar, the pulldown. */
function helpHere(of: string, last: string | undefined, here: Answers, bands: OwnBand[]): Pick<Part, 'ex' | 'band'> | null {
  const base = exercise(of);
  const own = inUse(bands);
  const fits = (ex: string) => missing(exercise(ex), here).every(p => p === 'band' && own.length > 0);
  const ways = ['machine', ...(own.length ? ['band'] : []), 'feet on a box'].map(h => withHelp(base, of, h));
  const ex = [last, ...ways, 'inverted-row', of === CHIN ? 'lat-pulldown~grip:underhand' : 'lat-pulldown'].find(
    v => v && fits(v),
  );
  if (!ex) return null;
  return { ex, ...(choiceOf(ex).help === 'band' && own[0] ? { band: own[0] } : {}) };
}
const REPS: [number, number] = [5, 8];
/** Today's part, as far as this gym has what it needs. noBar: the rest needs a bar. */
export function partOf(p: Path, s: Stand, log: Workout[], here: Answers, bands: OwnBand[]): { parts: Part[]; noBar: boolean } {
  const goal = goalOf(p, log);
  const helped = (i: Item) => [p.ex, p.via].includes(baseId(i.ex)) && choiceOf(i.ex).help;
  const last = log.flatMap(w => w.items).find(i => helped(i) && i.sets.some(q => q.done))?.ex;
  // The help stays the same when the grip changes.
  const mine = last && baseId(last) !== goal ? (withHelp(exercise(goal), goal, choiceOf(last).help!) ?? undefined) : last;
  const help = helpHere(goal, mine, here, bands);
  const noBar = missing(exercise(p.ex), here).length > 0;
  const chins = !noBar && s.step === 3 && !!chinDone(p, log);
  const low = s.step > 1;
  const parts: Part[] = [];
  if (low && !noBar)
    parts.push({
      ex: goal,
      sets: 3,
      n: [3, PATH.negatives],
      kind: 'negatives',
      ...(s.offer?.kind === 'try' ? { first: true as const } : {}),
    });
  // Free chin-ups while fresh, unless a first pull-up comes before them.
  if (chins) parts.splice(s.offer?.kind === 'try' ? 1 : 0, 0, { ex: CHIN, sets: 3, n: [1, PATH.chins], kind: 'free' });
  if (help) parts.push({ ...help, sets: low && !noBar ? 2 : 3, n: REPS, kind: 'help' });
  if (!low && !noBar) parts.push({ ex: 'dead-hang', sets: 2, kind: 'hang' });
  if (!noBar && !chins) parts.push({ ex: 'scapular-pull-up', sets: 2, n: REPS, kind: 'other' });
  return { parts, noBar };
}
/** Fills the new sets of a part. They hold what was done last time already, which stays within what the path suggests. */
export function fitTo(i: Item, part: Part) {
  const within = (n: number) => (part.n ? Math.min(part.n[1], Math.max(part.n[0], n)) : n);
  const e = exercise(i.ex);
  const before = i.sets
    .filter(s => (part.kind === 'negatives' ? s.down : !s.drop && !(part.kind === 'free' && s.down)))
    .map(s => ({ ...s }));
  const blank: WorkSet = {
    kg: part.kind === 'negatives' || part.kind === 'free' ? 0 : (i.sets[0]?.kg ?? null),
    n: part.n?.[0] ?? 30,
  };
  const set = (k: number): WorkSet => {
    const from = before[k] ?? before.at(-1) ?? blank;
    const s: WorkSet = { ...from, n: within(from.n) };
    if (part.kind === 'negatives') s.down = true;
    if (e.banded && part.band && !s.band) s.band = onSet(part.band);
    return s;
  };
  i.sets = Array.from({ length: part.sets }, (_, k) => set(k));
  if (part.first) i.sets.unshift({ kg: 0, n: 1 });
}
/** Exercises that do the same work, which today's part could replace. */
export const sameWork = (ex: string, of: string) => [of, 'lat-pulldown', 'pull-up', CHIN].includes(baseId(ex));
const whole = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
/** A path as it was saved, or null when it cannot be right. */
export const readPath = (v: unknown): Path | null => {
  const p = v as Path | null;
  if (!p || typeof p !== 'object' || !PATHS.includes(p.ex) || !whole(p.from)) return null;
  const { step, at, via, ...rest } = p;
  return { ...rest, ...([1, 2, 3].includes(step!) && whole(at) ? { step, at } : {}), ...(via === CHIN ? { via } : {}) };
};
