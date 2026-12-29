// Turns goals, days, minutes and a gym into a week of workouts. Only a proposal: nothing is saved or started here.
import { exercise } from '../exercises/exercises';
import { type Answers, missing } from '../gym/gym';
import { restFor } from '../workout/defaults';
import { newId } from '../workout/plan';
import { musclesOf } from '../workout/score';
import type { Planned, Template } from '../workout/types';
import { chosen, repsFor, USUAL } from './fit';
import { type Entry, FILL, GOALS, type Kind, LEG_SPORTS, marksOf, type Range, SLOTS, type Slot, type SlotId } from './goals';

interface Want {
  days: number;
  minutes: number;
  kit: Answers;
}
/** An exercise of the plan. The reps are always there, unlike in a template. */
export interface Move extends Planned {
  target: { n: Range };
  /** The exercise that would be here if the gym had what it needs. */
  instead?: string;
}
export type Week = Move[][];
interface Placed extends Move {
  slot: SlotId;
}
type Sets = Record<string, number>;

const LIMIT = { exercises: 8, sets: 4, least: 2, days: 4, minutes: 90 };
/** Filling up stops here: more hard sets for one muscle in one workout bring little. */
const ENOUGH = 11;
const HOLD: Range = [20, 40];
/** A muscle counts as trained by an exercise from this value on. */
const MAIN = 0.7;
/** Seconds, all of them our estimate. The rest between sets is the app's own. */
const WARM_UP = 8 * 60;
const REP = 4;
const CHANGE = 20;

const slotOf = (id: SlotId): Slot => SLOTS[id];
const family = (id: SlotId) => slotOf(id).as ?? id;
const middle = ([a, b]: Range) => Math.round((a + b) / 2);

/** An exercise with the sets and reps asked for. One that is held instead of moved gets seconds. */
export function moveOf(ex: string, sets: number, n: Range, timedAlready = false): Move {
  return { ex, sets, target: { n: exercise(ex).timed && !timedAlready ? HOLD : n } };
}
function seconds({ ex, sets, target }: Move) {
  const e = exercise(ex);
  const n = middle(target.n);
  return sets * (n * (e.timed ? 1 : REP) * (e.sides ? 2 : 1) + restFor(ex, n)) + CHANGE;
}
const timeOf = (day: Move[]) => WARM_UP + day.reduce((a, i) => a + seconds(i), 0);
export const minutesOf = (day: Move[]) => Math.round(timeOf(day) / 60);
/** Hard sets per muscle by the app's own scoring, with 2 reps left in each set. */
const setsOf = (day: Move[]): Sets =>
  musclesOf(
    day.map((i, k) => ({
      id: String(k),
      ex: i.ex,
      sets: Array.from({ length: i.sets }, () => ({ kg: null, n: middle(i.target.n), done: 1, rir: 2 })),
    })),
    {},
    0,
  );
export function weekSets(week: Week): Sets {
  const out: Sets = {};
  for (const day of week) for (const [m, v] of Object.entries(setsOf(day))) out[m] = (out[m] ?? 0) + v;
  return out;
}
const under = (sets: Sets, marks: Sets, m: string) => (sets[m] ?? 0) < marks[m]! - 0.05;
/** The muscles a week leaves below the mark of these goals. */
export function belowMark(week: Week, kinds: Kind[]): string[] {
  const marks = marksOf(kinds);
  const sets = weekSets(week);
  return Object.keys(marks).filter(m => under(sets, marks, m));
}

interface Merged extends Omit<Entry, 'n'> {
  /** Two goals with different reps: one day heavy, another with more reps. */
  ranges: Range[];
}
/** The lists of all goals as one. A movement they share comes once, with the most sets and times. */
export function merge(kinds: Kind[]): Merged[] {
  const out: Merged[] = [];
  const lists = kinds.map(k => GOALS[k].week);
  for (let k = 0; k < Math.max(...lists.map(l => l.length)); k++)
    for (const { n, ...e } of lists.flatMap(l => l[k] ?? [])) {
      const same = out.find(o => family(o.slot) === family(e.slot));
      if (!same) {
        out.push({ ...e, ranges: [n] });
        continue;
      }
      same.sets = Math.max(same.sets, e.sets);
      same.times = Math.max(same.times, e.times);
      if (!same.ranges.some(r => String(r) === String(n))) same.ranges.push(n);
    }
  // The day of the deadlift is one of the days for the hips.
  const dead = out.find(o => o.slot === 'deadlift');
  const hinge = out.find(o => o.slot === 'hinge');
  if (dead && hinge) hinge.times = Math.max(1, 2 - dead.times);
  for (const o of out) o.ranges.sort((a, b) => a[1] - b[1]);
  return out;
}
/** What each day may hold. */
function halves(days: number, kinds: Kind[], legs: boolean): Slot['part'][][] {
  const all: Slot['part'][] = ['upper', 'lower', 'core'];
  const upper: Slot['part'][] = ['upper', 'core'];
  if (legs && days === 4) return [upper, ['lower', 'core'], upper, ['lower', 'core']];
  if (legs && days === 3 && kinds.some(k => LEG_SPORTS.includes(k))) return [all, upper, all];
  return Array.from({ length: days }, () => all);
}
/** More days than this bring nothing for these goals. */
export const mostDays = (kinds: Kind[]) => Math.min(LIMIT.days, Math.max(...kinds.map(k => GOALS[k].days)));

/** The first goal matters most. A day that would stay empty is left out. */
export function planFor(kinds: Kind[], want: Want): Week {
  const marks = marksOf(kinds);
  const days = Math.min(want.days, mostDays(kinds));
  const list = merge(kinds);
  const legs = list.some(e => slotOf(e.slot).part === 'lower');
  const week = halves(days, kinds, legs).map(parts => ({ parts, items: [] as Placed[] }));
  type Day = (typeof week)[number];
  const fits = (d: Day) => timeOf(d.items) <= want.minutes * 60 && d.items.length <= LIMIT.exercises;
  const put = (id: SlotId, most: number, n: Range): boolean => {
    const { part, from } = slotOf(id);
    const open = week
      .filter(d => d.parts.includes(part) && !d.items.some(i => family(i.slot) === family(id)))
      .sort((a, b) => timeOf(a.items) - timeOf(b.items));
    for (const d of open) {
      const ex = chosen(
        id,
        want.kit,
        d.items.map(i => i.ex),
      );
      if (!ex) continue;
      const instead = missing(exercise(from[0]!), want.kit).length ? { instead: from[0]! } : {};
      for (let sets = most; sets >= LIMIT.least; sets--) {
        d.items.push({ slot: id, ...moveOf(ex, sets, repsFor(ex, from[0]!, n), !!exercise(from[0]!).timed), ...instead });
        if (fits(d)) return true;
        d.items.pop();
      }
    }
    return false;
  };
  // Everything once before anything twice, so that a short week still holds each part.
  for (let k = 0; k < days; k++) for (const e of list) if (k < e.times) put(e.slot, e.sets, e.ranges[k % e.ranges.length]!);

  // Then up to the marks, always the muscle furthest from its own.
  const stuck = new Set<string>();
  for (;;) {
    const now = weekSets(week.map(d => d.items));
    const share = (m: string) => (now[m] ?? 0) / marks[m]!;
    const m = Object.keys(marks)
      .filter(q => !stuck.has(q) && under(now, marks, q))
      .sort((a, b) => share(a) - share(b))[0];
    if (!m) break;
    const inDay = (d: Day) => setsOf(d.items)[m] ?? 0;
    // Twice a week before more at once.
    if (week.filter(d => inDay(d) >= 1).length < Math.min(2, days) && put(FILL[m]!, LIMIT.least, USUAL)) continue;
    const grown = week
      .flatMap(d => d.items.map(i => ({ d, i })))
      .filter(
        ({ d, i }) =>
          (exercise(i.ex).muscles[m] ?? 0) >= MAIN &&
          i.sets < LIMIT.sets &&
          slotOf(i.slot).order > 0 && // jumps stay few and fresh
          inDay(d) < ENOUGH,
      )
      .sort((a, b) => a.i.sets - b.i.sets || timeOf(a.d.items) - timeOf(b.d.items))
      .some(({ d, i }) => {
        i.sets++;
        if (fits(d)) return true;
        i.sets--;
        return false;
      });
    if (!grown && !put(FILL[m]!, LIMIT.least, USUAL)) stuck.add(m);
  }
  // At the same place the goals' own order decides, so that two equal days are equal in every row.
  const rank = (i: Placed) => slotOf(i.slot).order * 100 + (list.findIndex(e => e.slot === i.slot) + 1 || 99);
  return week.filter(d => d.items.length).map(d => d.items.sort((a, b) => rank(a) - rank(b)).map(({ slot: _, ...i }) => i));
}
/** What these goals ask for and this gym has nothing for: the usual exercise of each place. */
export const nothingFor = (kinds: Kind[], kit: Answers): string[] =>
  merge(kinds)
    .filter(e => !chosen(e.slot, kit))
    .map(e => slotOf(e.slot).from[0]!);
/** What would leave fewer muscles below their mark: a day more, or 15 minutes more. */
export function helps(kinds: Kind[], want: Want): { what: 'day' | 'time'; left: number }[] {
  const now = belowMark(planFor(kinds, want), kinds).length;
  if (!now) return [];
  const tries: ['day' | 'time', Want][] = [
    ['day', { ...want, days: want.days + 1 }],
    ['time', { ...want, minutes: want.minutes + 15 }],
  ];
  return tries
    .filter(([, w]) => w.days <= mostDays(kinds) && w.minutes <= LIMIT.minutes)
    .map(([what, w]) => ({ what, left: belowMark(planFor(kinds, w), kinds).length }))
    .filter(o => o.left < now);
}

export const letter = (k: number) => String.fromCharCode(65 + k);
/** Ordinary templates, one for each workout. Days that are the same become one template. */
export function templatesOf(week: Week, name: string, now = Date.now()): Template[] {
  const plain = week.map(d => d.map(({ instead: _, ...i }) => i));
  const texts = plain.map(d => JSON.stringify(d));
  const days = plain.filter((_, k) => texts.indexOf(texts[k]!) === k);
  return days.map((items, k) => ({
    id: newId(),
    name: days.length > 1 ? `${name} ${letter(k)}` : name,
    items: structuredClone(items),
    made: now + k, // keeps their order
  }));
}
