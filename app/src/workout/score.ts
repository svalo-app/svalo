// Hard-set score per set and muscle. The formula itself is effort.js, the same file the 3D viewer uses.

import { exercise, record } from '../exercises/exercises';
import { halvesOf } from '../exercises/halves';
import { baseId } from '../exercises/versions';
import { NO_GYM } from '../gym/gym';
import { fillRir, LEG_PRESS, oneRepMax, P, role, setScore } from './effort.js';
import type { Item, Workout, WorkSet } from './types';
import { bodyIn, bodyKg } from './weight';

const DAY = 864e5,
  MEMORY_DAYS = 90,
  SECONDS_PER_REP = 4;
export type Best = Record<string, { at: number; max: number }[]>;
/** Reps, or a hold counted as one rep per 4 seconds (an assumption). */
const reps = (ex: string, s: WorkSet) => (exercise(ex).timed ? s.n / SECONDS_PER_REP : s.n);
/** The leg press allows more reps at the same share of the maximum. */
export const numbers = (ex: string) => (baseId(ex) === 'leg-press' ? LEG_PRESS : P);
/** A band has no known weight, also when it helps, so only the reps count. */
const moved = (ex: string, s: WorkSet, body = bodyKg) => {
  const e = exercise(ex);
  if (e.load === 'band' || e.aided) return 1;
  if (e.load === 'body') return Math.max(1, body + (e.helped ? -1 : 1) * (s.kg ?? 0));
  return s.kg || 1;
};

/** False when a weight was moved but nobody wrote it down. */
export const weighed = (ex: string, s: WorkSet) => s.kg != null || ['body', 'band'].includes(exercise(ex).load);

/** Helped by some band, and nobody said which. A thicker one would look like getting stronger. */
export const anyBand = (ex: string, s: WorkSet) => !!exercise(ex).banded && !s.band;
/** Says something about strength. More can be lowered than lifted, so a negative does not, and neither does a set with any band. */
export const tells = (ex: string, s: WorkSet) => weighed(ex, s) && !s.down && !anyBand(ex, s);
/** Reps are compared only with the same band. '' without one, or when nobody said which. */
export const bandOf = (ex: string, s: WorkSet) => (exercise(ex).banded ? (s.band?.id ?? '') : '');
/** With a band whose help is roughly known, for a rough point in a chart. It never makes a record. */
export const roughMaxOf = (ex: string, s: WorkSet, body = bodyKg): number | null =>
  exercise(ex).lifts && exercise(ex).banded && s.band?.kg != null
    ? oneRepMax(Math.max(1, body - s.band.kg), reps(ex, s) + (s.rir ?? 0), numbers(ex))
    : null;
/** Best single rep a rated set points to, body weight included where it is lifted. */
export const oneRepMaxOf = (ex: string, s: WorkSet, body?: number) =>
  oneRepMax(moved(ex, s, body), reps(ex, s) + (s.rir ?? 0), numbers(ex));
/** 50 kg on one machine is not 50 kg on another, so machines are compared only within one gym. */
export const perGym = (ex: string) => ['stack', 'plates'].includes(exercise(ex).load);
const key = (ex: string, gym = NO_GYM.id, band = '') => (perGym(ex) ? `${record(ex)}@${gym}` : record(ex)) + (band && `#${band}`);
export const bestFor = (best: Best, ex: string, at: number, gym?: string, band?: string): number | null => {
  // Oldest first, so what counts is near the end.
  const all = best[key(ex, gym, band)] ?? [];
  let most: number | null = null;
  for (let k = all.length - 1; k >= 0; k--) {
    const b = all[k]!;
    if (at - b.at >= MEMORY_DAYS * DAY) break;
    if (b.at < at) most = Math.max(most ?? 0, b.max);
  }
  return most;
};
/** Reps in reserve and score of each set given. best: the best single rep so far, for each band apart. */
export function judge(
  ex: string,
  sets: WorkSet[],
  best: ((band: string) => number | null) | null,
  body?: number,
): { rir: number; score: number }[] {
  const out: { rir: number; score: number }[] = [];
  const alike = new Map<string, number[]>();
  sets.forEach((q, k) => {
    if (tells(ex, q)) {
      const band = bandOf(ex, q);
      alike.set(band, [...(alike.get(band) ?? []), k]);
      return;
    }
    // Sets without a weight, as from a watch, and negatives say nothing about the others and are not judged by them.
    const rir = q.rir ?? (q.drop ? 0 : P.defaultRir);
    out[k] = { rir, score: setScore(reps(ex, q), rir) };
  });
  for (const [band, at] of alike) {
    const s = at.map(k => {
      const q = sets[k]!;
      return { weight: moved(ex, q, body), reps: reps(ex, q), rir: q.rir ?? (q.drop ? 0 : undefined) };
    });
    const left: number[] = fillRir(s, best?.(band) ?? null, numbers(ex));
    at.forEach((k, n) => {
      out[k] = { rir: left[n]!, score: setScore(s[n]!.reps, left[n]!) };
    });
  }
  return out;
}
/** What one exercise did: its hard sets, each counted once, and hard sets per muscle and per part of a muscle (exercises/halves.ts). */
export interface Work {
  ex: string;
  hard: number;
  muscles: Record<string, number>;
}
const addTo = (all: Record<string, number>, more: Record<string, number>) => {
  for (const [m, v] of Object.entries(more)) all[m] = (all[m] ?? 0) + v;
  return all;
};
export const totalOf = (work: Work[]) => work.reduce((a, w) => addTo(a, w.muscles), {} as Record<string, number>);
/** For sorting muscles by their sets, the most first. Every helper counts half a set, so many are equal: then the one with the bigger share in the exercises stands first, the biceps before the rear shoulder after pull-ups. */
export function mostFirst(work: Pick<Work, 'ex' | 'hard'>[]) {
  const by: Record<string, number> = {};
  for (const w of work) for (const [m, v] of Object.entries(exercise(w.ex).muscles)) by[m] = (by[m] ?? 0) + w.hard * v;
  return ([a, m]: [string, number], [b, n]: [string, number]) =>
    Math.round((n - m) * 1000) || Math.round(((by[b] ?? 0) - (by[a] ?? 0)) * 1000);
}
export const musclesOf = (items: Item[], best: Best, at: number, gym?: string, body?: number) =>
  totalOf(workOf(items, best, at, gym, body));
function workOf(items: Item[], best: Best, at: number, gym?: string, body?: number): Work[] {
  const all: Work[] = [];
  for (const i of items) {
    if (exercise(i.ex).light) continue;
    const out: Record<string, number> = {};
    const sum = judge(
      i.ex,
      i.sets.filter(s => s.done),
      band => bestFor(best, i.ex, at, gym, band),
      body,
    ).reduce((a, q) => a + q.score, 0);
    for (const [m, v] of Object.entries(exercise(i.ex).muscles)) if (role(v)) out[m] = (out[m] ?? 0) + sum * role(v);
    // A part that was left out is there with 0, so that the body can show it as not trained.
    for (const [m, v] of Object.entries(halvesOf(i.ex))) out[m] = (out[m] ?? 0) + sum * role(v);
    all.push({ ex: i.ex, hard: sum, muscles: out });
  }
  return all;
}
/** Goes through the history from oldest to newest, so earlier workouts help to judge later ones. */
export function scoreHistory(list: Workout[]): {
  best: Best;
  muscles: Map<string, Record<string, number>>;
  work: Map<string, Work[]>;
} {
  // Without a prototype: an exercise may be called "constructor".
  const best: Best = Object.create(null) as Best,
    muscles = new Map<string, Record<string, number>>(),
    work = new Map<string, Work[]>();
  for (const w of [...list].sort((a, b) => a.start - b.start)) {
    const did = workOf(w.items, best, w.start, w.gym, bodyIn(w));
    work.set(w.id, did);
    muscles.set(w.id, totalOf(did));
    for (const i of w.items) {
      const most = new Map<string, number>();
      for (const s of i.sets) {
        if (!s.done || s.rir == null || !tells(i.ex, s)) continue;
        const k = key(i.ex, w.gym, bandOf(i.ex, s));
        most.set(k, Math.max(most.get(k) ?? 0, oneRepMaxOf(i.ex, s, bodyIn(w))));
      }
      for (const [k, max] of most) {
        best[k] ??= [];
        best[k].push({ at: w.start, max });
      }
    }
  }
  return { best, muscles, work };
}
