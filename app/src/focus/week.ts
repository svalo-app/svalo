// How far a week is from what matters to somebody: what was done, what a plan would add, and what is left. It only counts and never changes a plan. Why it counts like this: README, "Goals and what is missing".
import { exercise } from '../exercises/exercises';
import { num, t } from '../i18n/i18n';
import type { Plan } from '../workout/actions';
import { setsOf } from '../workout/begin';
import { PLENTY } from '../workout/defaults';
import { role } from '../workout/effort.js';
import { judge, type Work } from '../workout/score';
import type { Template, Workout } from '../workout/types';
import { type Focus, leastFirst, markFor } from './focus';

const DAY = 864e5;
const WEEK = 7 * DAY;
export type Sets = Record<string, number>;

export interface Part {
  muscle: string;
  /** Hard sets a week. */
  sets: number;
  mark: number;
}
/** Each muscle that has a mark, the one furthest below it first. */
export const parts = (sets: Sets, f: Focus | null | undefined, all: string[]): Part[] => {
  const mark = markFor(f, 0);
  return leastFirst(sets, f, all)
    .map(muscle => ({ muscle, sets: sets[muscle] ?? 0, mark: mark(muscle) }))
    .filter(p => p.mark);
};
/** What rounds to the mark on the screen has reached it. */
export const reached = (p: Part) => p.sets >= p.mark - 0.05;
/** So much that more adds little: in the week, or already in one workout. */
export const plenty = (p: Part, atOnce: Sets) => p.sets > PLENTY.week || (atOnce[p.muscle] ?? 0) > PLENTY.workout;
/** For easier goals: words instead of numbers. */
export const inWords = (sets: number, mark: number) =>
  t(sets < 0.05 ? 'goals.not_yet' : reached({ muscle: '', sets, mark }) ? 'goals.enough' : 'goals.some');
/** "5.5 / 10", kept in one line. */
export const ofMark = (sets: number, mark: number) => `${num(sets, 1)}\u00a0/\u00a0${num(mark)}`;
/** 0..1 for the drawing: how much of the mark is still missing. A muscle that has it, or has no mark, is not there. */
export const missing = (list: Part[]): Sets =>
  Object.fromEntries(list.filter(p => !reached(p)).map(p => [p.muscle, 1 - p.sets / p.mark]));

export function added(...all: Sets[]): Sets {
  const out: Sets = {};
  for (const one of all) for (const [m, v] of Object.entries(one)) out[m] = (out[m] ?? 0) + v;
  return out;
}
/** Hard sets per muscle if a plan is done as it stands, with as much left in reserve as is assumed where nobody rated. */
export function planned(d: Plan): Sets {
  const out: Sets = {};
  for (const w of plannedWork(d))
    for (const [m, v] of Object.entries(exercise(w.ex).muscles)) if (role(v)) out[m] = (out[m] ?? 0) + w.hard * role(v);
  return out;
}
/** The same, exercise by exercise. */
export function plannedWork(d: Plan): Pick<Work, 'ex' | 'hard'>[] {
  const out: Pick<Work, 'ex' | 'hard'>[] = [];
  for (const p of d.items) {
    const sets = setsOf(d, p);
    // An easier version for the last sets is judged by itself, as in a workout.
    for (const ex of new Set(sets.map(s => s.ex))) {
      if (exercise(ex).light) continue;
      const own = sets.filter(s => s.ex === ex).map(({ rir: _, ex: __, ...s }) => s);
      out.push({ ex, hard: judge(ex, own, null).reduce((a, s) => a + s.score, 0) });
    }
  }
  return out;
}

/** At most this often can be said. */
export const MOST_TIMES = 7;
/** Weeks that say how often a template is usually done. */
const LOOKS_BACK = 4;
/**
 * How often a week a template is done: what the person said, or else how often it was done in the last four weeks. One that is newer counts from its first time.
 * Made in these weeks and not done yet: once. Left alone for longer: not at all.
 */
export function timesOf(o: Pick<Template, 'id' | 'made' | 'times'>, done: Workout[], now = Date.now()): number {
  if (typeof o.times === 'number' && o.times >= 0) return Math.min(MOST_TIMES, Math.round(o.times));
  const since = now - LOOKS_BACK * WEEK;
  const mine = done.filter(w => w.template === o.id);
  const lately = mine.filter(w => w.start >= since);
  if (!lately.length) return !mine.length && (o.made ?? 0) >= since ? 1 : 0;
  const first = Math.min(...mine.map(w => w.start));
  const weeks = Math.min(LOOKS_BACK, Math.max(1, Math.ceil((now - first) / WEEK)));
  return Math.min(MOST_TIMES, Math.max(1, Math.round(lately.length / weeks)));
}
export const times = (sets: Sets, n: number): Sets => Object.fromEntries(Object.entries(sets).map(([m, v]) => [m, v * n]));
