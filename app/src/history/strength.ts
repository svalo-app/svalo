// What can be said about strength: one exercise against itself, and all exercises together.
// The rules were tried on made-up logs first: a new best alone says little.
import { exercise, record } from '../exercises/exercises';
import { NO_GYM } from '../gym/gym';
import { role } from '../workout/effort.js';
import { inLight } from '../workout/light';
import { anyBand, bandOf, oneRepMaxOf, perGym, weighed } from '../workout/score';
import type { Item, Workout, WorkSet } from '../workout/types';
import { bodyIn, bodyKnown } from '../workout/weight';

const DAY = 864e5;
const QUARTER = 91 * DAY;
const YEAR = 365 * DAY;
/** With fewer times in three months it looks back up to a year. */
const USUAL = 8;
/** Fewer times than this allow no verdict on one exercise. */
const NEEDED = 6;
/** Workouts needed in each of two months before they are compared. */
export const MONTH_NEEDS = 3;
/** Simulated people whose strength stood still were called stronger too often without it. */
const SAFETY = 1.25;
/** Student's t, one-sided 95%, for 1, 2, 3 ... degrees of freedom. The last one is used for all above. */
const T95 = [
  6.31, 2.92, 2.35, 2.13, 2.02, 1.94, 1.89, 1.86, 1.83, 1.81, 1.8, 1.78, 1.77, 1.76, 1.75, 1.75, 1.74, 1.73, 1.73, 1.72, 1.72,
  1.72, 1.71, 1.71, 1.71, 1.71, 1.7, 1.7, 1.7, 1.7,
];
const t95 = (free: number) => T95[Math.min(T95.length, free) - 1]!;

export type Verdict = 'up' | 'same' | 'down';
export type Unit = 'kg' | 'reps' | 'seconds';
export interface Point {
  at: number;
  v: number;
}
export interface Lift {
  ex: string;
  /** Only with this band, and on machines only in this gym. */
  band?: string;
  gym?: string;
  /** Held with this weight: seconds are compared only between equal ones. */
  held?: number;
  unit: Unit;
  /** 'few': 2 to 5 times. 'once': a single time. 'same' means no clear change, not that nothing happened. */
  says: Verdict | 'few' | 'once';
  /** Change along the line from the first to the last point, in percent. For a lifted body the body weight is part of it. */
  percent: number | null;
  /** The best sets early and late, or the first and the latest one where there are few. */
  early: { set: WorkSet; at: number };
  late: { set: WorkSet; at: number };
  /** Best single rep in kg that a set points to, or reps or seconds. One per workout, oldest first. */
  points: Point[];
}
export interface Change {
  percent: number;
  /** Half of the range, one-sided 95%, in percentage points. */
  give: number;
  says: Verdict;
}
export interface Together {
  /** Exercises done at least twice, the only ones that count. */
  exercises: number;
  from: number;
  year: boolean;
  /** Percent above or below the start of the line, one per workout. */
  points: Point[];
  long: Change;
  /** The month against the one before. Null when one of them has too few workouts. */
  month: Change | null;
}

interface Time {
  at: number;
  ex: string;
  /** The best set by its reps in reserve, null when none was rated. */
  rated: { set: WorkSet; v: number } | null;
  /** The best set as if nothing had been left in any. */
  plain: { set: WorkSet; v: number };
}
interface Series {
  ex: string;
  band: string;
  gym: string;
  held: number;
  unit: Unit;
  times: Time[];
}
const unitOf = (ex: string): Unit => {
  const e = exercise(ex);
  return e.timed ? 'seconds' : e.load === 'band' || e.aided || (e.load === 'body' && !(e.lifts && bodyKnown)) ? 'reps' : 'kg';
};
const best = (a: { set: WorkSet; v: number } | null, b: { set: WorkSet; v: number }) => (a && a.v >= b.v ? a : b);

/** Every exercise as a row of times that can be compared with each other, oldest first. */
function series(list: Workout[]): Series[] {
  const all = new Map<string, Series>();
  // Lighter on purpose would look like getting weaker.
  for (const w of list.filter(o => !inLight(o.start)).sort((a, b) => a.start - b.start))
    for (const i of w.items) {
      if (exercise(i.ex).light) continue;
      for (const s of i.sets) add(all, w, i, s);
    }
  return [...all.values()];
}
function add(all: Map<string, Series>, w: Workout, i: Item, s: WorkSet) {
  const unit = unitOf(i.ex);
  if (!s.done || s.down || s.drop || anyBand(i.ex, s) || (unit === 'kg' && !weighed(i.ex, s))) return;
  const v = (set: WorkSet) => (unit === 'kg' ? oneRepMaxOf(i.ex, set, bodyIn(w)) : set.n);
  const { rir: _, ...bare } = s;
  const plain = { set: s, v: v(bare) };
  if (!Number.isFinite(plain.v) || plain.v <= 0) return;
  const band = bandOf(i.ex, s);
  const gym = perGym(i.ex) ? (w.gym ?? NO_GYM.id) : '';
  // Seconds with one weight say nothing about seconds with another.
  const held = unit === 'seconds' && exercise(i.ex).load !== 'band' && s.kg ? s.kg : 0;
  const key = [record(i.ex), gym, band, held].join('|');
  const row = all.get(key) ?? { ex: i.ex, band, gym, held, unit, times: [] };
  all.set(key, row);
  row.ex = i.ex;
  let time = row.times.at(-1);
  if (time?.at !== w.start) {
    time = { at: w.start, ex: i.ex, rated: null, plain };
    row.times.push(time);
  }
  time.plain = best(time.plain, plain);
  // Where only reps or seconds count, the most in one set counts, rated or not.
  if (s.rir != null && unit === 'kg') time.rated = best(time.rated, { set: s, v: v(s) });
}
/** Reps in reserve count only when every time has them. Starting to rate sets halfway would look like getting stronger. */
const tops = (times: Time[]) => {
  const rated = times.every(q => q.rated);
  return times.map(q => ({ at: q.at, ...(rated ? q.rated! : q.plain) }));
};
/** One time of an exercise and the one before it that it can be compared with. */
export interface Step {
  ex: string;
  at: number;
  from: number;
  /** By the best set of each time, as if nothing had been left in any: what was lifted counts, not how it felt. */
  percent: number;
}
export function steps(list: Workout[]): Step[] {
  const body = new Map(list.map(w => [w.start, bodyIn(w)]));
  return series(list).flatMap(({ ex, unit, times }) =>
    times.slice(1).map((now, k) => {
      const was = times[k]!;
      // With the body weight of today for both, or a kilo less on the scale would look like a weaker pull-up.
      const v = ({ rir: _, ...set }: WorkSet) => (unit === 'kg' ? oneRepMaxOf(ex, set, body.get(now.at)) : set.n);
      return { ex: now.ex, at: now.at, from: was.at, percent: 100 * (v(now.plain.set) / v(was.plain.set) - 1) };
    }),
  );
}
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

/** A straight line through the points, and whether it clearly rises or falls. */
function line(p: Point[]): { says: Verdict; percent: number } {
  const x = p.map(q => q.at / DAY);
  const mx = mean(x);
  const my = mean(p.map(q => q.v));
  const xx = x.reduce((a, q) => a + (q - mx) ** 2, 0);
  const slope = x.reduce((a, q, k) => a + (q - mx) * (p[k]!.v - my), 0) / xx;
  const off = x.reduce((a, q, k) => a + (p[k]!.v - my - slope * (q - mx)) ** 2, 0);
  const sure = t95(p.length - 2) * Math.sqrt(off / (p.length - 2) / xx);
  const start = my + slope * (x[0]! - mx);
  return {
    says: slope > sure ? 'up' : slope < -sure ? 'down' : 'same',
    percent: (100 * slope * (x.at(-1)! - x[0]!)) / start,
  };
}
/** Every exercise of the last three months, or of its last 8 times within a year, the most frequent first. */
export function lifts(list: Workout[], now: number): Lift[] {
  const out: Lift[] = [];
  for (const { ex, band, gym, held, unit, times } of series(list.filter(w => w.start <= now && w.start > now - YEAR))) {
    const recent = times.filter(q => q.at > now - QUARTER);
    const p = tops(recent.length >= USUAL ? recent : times.slice(-USUAL));
    const n = p.length;
    const judged = n >= NEEDED ? line(p) : null;
    const third = Math.max(1, Math.floor(n / 3));
    const top = (a: typeof p) => a.reduce((m, q) => (q.v > m.v ? q : m));
    const early = judged ? top(p.slice(0, third)) : p[0]!;
    const late = judged ? top(p.slice(-third)) : p.at(-1)!;
    out.push({
      ex,
      ...(band ? { band } : {}),
      ...(gym ? { gym } : {}),
      ...(held ? { held } : {}),
      unit,
      says: judged?.says ?? (n === 1 ? 'once' : 'few'),
      percent: judged?.percent ?? null,
      early: { set: early.set, at: early.at },
      late: { set: late.set, at: late.at },
      points: p.map(q => ({ at: q.at, v: q.v })),
    });
  }
  return out.sort((a, b) => b.points.length - a.points.length || b.late.at - a.late.at);
}

/** x: how far along, y: 100 × the natural logarithm of the best single, so that every exercise counts in percent. */
interface Row {
  key: number;
  at: number;
  x: number;
  y: number;
}
/** One slope for all exercises, each measured from its own average. A bad day pulls all its lifts down, so days are counted, not lifts. */
function common(rows: Row[]): { slope: number; give: number } | null {
  const own = new Map<number, Row[]>();
  for (const q of rows) own.set(q.key, [...(own.get(q.key) ?? []), q]);
  const use: Row[] = [];
  for (const a of own.values()) {
    if (a.length < 2) continue;
    const mx = mean(a.map(q => q.x));
    const my = mean(a.map(q => q.y));
    use.push(...a.map(q => ({ ...q, x: q.x - mx, y: q.y - my })));
  }
  const xx = use.reduce((a, q) => a + q.x * q.x, 0);
  if (!xx) return null;
  const slope = use.reduce((a, q) => a + q.x * q.y, 0) / xx;
  const days = new Map<number, number>();
  for (const q of use) days.set(q.at, (days.get(q.at) ?? 0) + q.x * (q.y - slope * q.x));
  const n = days.size;
  if (n < 5) return null;
  const spread = [...days.values()].reduce((a, v) => a + v * v, 0);
  return { slope, give: (SAFETY * t95(n - 2) * Math.sqrt((spread * n) / (n - 2))) / xx };
}
const change = (c: { slope: number; give: number }, times: number): Change => ({
  percent: 100 * (Math.exp((c.slope * times) / 100) - 1),
  give: c.give * times,
  says: c.slope > c.give ? 'up' : c.slope < -c.give ? 'down' : 'same',
});
/**
 * All lifted weights read together, or only the exercises that train one muscle.
 * month: any moment in the month that is compared with the one before.
 */
export function together(list: Workout[], now: number, muscle?: string, month = now): Together | null {
  const past = list.filter(w => w.start <= now && w.start > now - YEAR);
  const year = past.filter(w => w.start > now - QUARTER).length < USUAL;
  const from = year ? Math.min(now, ...past.map(w => w.start)) : now - QUARTER;
  const rows = (start: number, end: number, x: (at: number) => number): Row[] =>
    series(past.filter(w => w.start >= start && w.start < end))
      .filter(s => s.unit === 'kg' && (!muscle || role(exercise(s.ex).muscles[muscle] ?? 0)))
      .flatMap((s, key) => tops(s.times).map(q => ({ key, at: q.at, x: x(q.at), y: 100 * Math.log(q.v) })));
  const all = rows(from, now + 1, at => (at - from) / DAY);
  const long = common(all);
  if (!long) return null;

  const d = new Date(month);
  const [before, start, end] = [-1, 0, 1].map(k => new Date(d.getFullYear(), d.getMonth() + k, 1).getTime()) as [
    number,
    number,
    number,
  ];
  const two = rows(before, end, at => (at >= start ? 1 : 0));
  const both = two.filter(q => two.some(o => o.key === q.key && o.x !== q.x));
  const enough = [0, 1].every(x => new Set(both.filter(q => q.x === x).map(q => q.at)).size >= MONTH_NEEDS);
  const step = enough ? common(both) : null;

  const own = new Map<number, Row[]>();
  for (const q of all) own.set(q.key, [...(own.get(q.key) ?? []), q]);
  const days = new Map<number, number[]>();
  for (const a of own.values()) {
    if (a.length < 2) continue;
    const zero = mean(a.map(q => q.y)) - long.slope * mean(a.map(q => q.x));
    for (const q of a) days.set(q.at, [...(days.get(q.at) ?? []), q.y - zero]);
  }
  return {
    exercises: [...own.values()].filter(a => a.length > 1).length,
    from,
    year,
    points: [...days].sort((a, b) => a[0] - b[0]).map(([at, v]) => ({ at, v: mean(v) })),
    long: change(long, (now - from) / DAY),
    month: step && change(step, 1),
  };
}
