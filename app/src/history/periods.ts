import { workoutColours } from '../body/colours';
import { exercise, mainMuscle, REGIONS, regionOf } from '../exercises/exercises';
import { t } from '../i18n/i18n';
import { LEG_MUSCLES } from '../running/legs';
import { tiredNow } from '../running/runs';
import { history, logged, musclesIn, workIn } from '../shared/store';
import { RECOVERY_HOURS } from '../workout/defaults';
import { P, periodColour } from '../workout/effort.js';
import { totalOf } from '../workout/score';
import type { Workout } from '../workout/types';
export type Period = 'workout' | 'week' | 'month' | 'year';
export const PERIODS: Record<Period, { weeks: number; full: number }> = {
  workout: { weeks: 0, full: P.sessionFull },
  week: { weeks: 1, full: P.weekFull },
  month: { weeks: 0, full: P.weekFull },
  year: { weeks: 52, full: P.weekFull },
};
export const unitOf = (p: Period) => t(p === 'year' || p === 'month' ? 'body.unit_week' : 'body.unit');
const sums = (weeks: number, from = history()) => {
  const out: Record<string, number>[] = Array.from({ length: weeks }, () => ({})),
    end = new Date().setHours(24, 0, 0, 0);
  for (const w of from) {
    const o = out[Math.floor((end - w.start) / (7 * 864e5))];
    if (o) for (const [m, v] of Object.entries(musclesIn(w))) o[m] = (o[m] ?? 0) + v;
  }
  return out;
};
/** Hard sets in one workout from which a muscle is given time to recover. Our own choice; a set or two leaves little to recover from. */
const ENOUGH = 2;
/** Muscles trained within the last two days, and the legs while they may be tired from a run. */
export function tired(): Set<string> {
  const since = Date.now() - RECOVERY_HOURS * 36e5;
  const out = new Set<string>(tiredNow() ? LEG_MUSCLES : []);
  for (const w of logged()) {
    if ((w.end ?? w.start) < since) break;
    for (const [m, v] of Object.entries(musclesIn(w))) if (v >= ENOUGH) out.add(m);
  }
  return out;
}
export const week = () => sums(1)[0]!;
/** What was really trained, for choosing what comes next. */
export const realWeek = () => sums(1, logged())[0]!;
/** The average week of the last four, or of as many as there are since the first workout. */
export function usualWeek(at = Date.now()): Record<string, number> {
  const first = history().at(-1)?.start ?? at;
  const weeks = Math.min(4, Math.max(1, Math.ceil((at - first) / (7 * 864e5))));
  const out: Record<string, number> = {};
  for (const o of sums(weeks)) for (const [m, v] of Object.entries(o)) out[m] = (out[m] ?? 0) + v / weeks;
  return out;
}
/** The most hard sets each muscle got in one workout of these days. */
export function mostAtOnce(days: number): Record<string, number> {
  const since = new Date().setHours(24, 0, 0, 0) - days * 864e5;
  const out: Record<string, number> = {};
  for (const w of history()) {
    if (w.start < since) break;
    for (const [m, v] of Object.entries(musclesIn(w))) out[m] = Math.max(out[m] ?? 0, v);
  }
  return out;
}
/** Hard sets and colour per muscle, and the workouts they come from. */
export interface Shown {
  sets: Record<string, number>;
  colours: Record<string, number>;
  workouts: Workout[];
}
/** Sets and colour per muscle. The year shows the average week. */
export function period(p: Exclude<Period, 'month'>): Shown & { last?: Workout | undefined } {
  if (p === 'workout') {
    const last = history()[0],
      sets = last ? musclesIn(last) : {};
    return { sets, colours: workoutColours(sets), workouts: last ? [last] : [], last };
  }
  const list = sums(PERIODS[p].weeks),
    sets: Record<string, number> = {},
    colours: Record<string, number> = {};
  for (const m of new Set(list.flatMap(o => Object.keys(o)))) {
    const v = list.map(o => o[m] ?? 0);
    sets[m] = v.reduce((a, b) => a + b, 0) / v.length;
    colours[m] = periodColour(v);
  }
  const since = new Date().setHours(24, 0, 0, 0) - 7 * 864e5 * PERIODS[p].weeks;
  return { sets, colours, workouts: history().filter(w => w.start >= since) };
}

/** Fewer workouts than this in four weeks, and a week's marks would only say that everything is too little. */
const RARE = 3;
/** Whether somebody trains now and then. Who began less than four weeks ago is new, not rare. */
export function rarely(at = Date.now()): boolean {
  const since = at - 28 * 864e5;
  const list = history();
  return (list.at(-1)?.start ?? at) < since && list.filter(w => w.start >= since).length < RARE;
}
/** When each area was last trained as the main thing of an exercise: by day, the newest first. Areas never trained are left out. */
export function lastTrained(): { at: number; regions: string[] }[] {
  const seen = new Set<string>();
  const out: { at: number; regions: string[] }[] = [];
  for (const w of history()) {
    const now = REGIONS.map(r => r.id).filter(
      id => !seen.has(id) && workIn(w).some(o => regionOf(mainMuscle(exercise(o.ex)))?.id === id),
    );
    for (const id of now) seen.add(id);
    const same = out.at(-1);
    if (same && new Date(same.at).toDateString() === new Date(w.start).toDateString()) same.regions.push(...now);
    else if (now.length) out.push({ at: w.start, regions: now });
    if (seen.size === REGIONS.length) break;
  }
  return out;
}

/** The first moment of the month that is this many months after the one of a day. */
export const monthStart = (at: number, more = 0) => {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth() + more, 1).getTime();
};
const weekStart = (at: number, more = 0) => {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7) + 7 * more).getTime();
};
/** What was done between two moments. */
export interface Slot {
  from: number;
  workouts: Workout[];
  /** Hard sets, each counted once. */
  hard: number;
  /** Hard sets per muscle. One set can count for several. */
  sets: Record<string, number>;
}
function slot(from: number, to: number): Slot {
  const workouts = history().filter(w => w.start >= from && w.start < to);
  const work = workouts.flatMap(workIn);
  return { from, workouts, hard: work.reduce((a, w) => a + w.hard, 0), sets: totalOf(work) };
}
/** A calendar month: its sums, and the colours of its average week. Weeks without training are left out, or one workout a month would stay grey. */
export function month(from: number): Slot & { colours: Record<string, number> } {
  const all = slot(from, monthStart(from, 1));
  const weeks = new Map<number, Record<string, number>[]>();
  for (const w of all.workouts) weeks.set(weekStart(w.start), [...(weeks.get(weekStart(w.start)) ?? []), musclesIn(w)]);
  const sums = [...weeks.values()].map(o => (m: string) => o.reduce((a, q) => a + (q[m] ?? 0), 0));
  return { ...all, colours: Object.fromEntries(Object.keys(all.sets).map(m => [m, periodColour(sums.map(f => f(m)))])) };
}
/** Which exercises trained a muscle, the most first. */
export function sources(workouts: Workout[], muscle: string): [ex: string, sets: number][] {
  const out = new Map<string, number>();
  for (const w of workouts.flatMap(workIn)) {
    const v = w.muscles[muscle] ?? 0;
    if (v >= 0.05) out.set(w.ex, (out.get(w.ex) ?? 0) + v);
  }
  return [...out].sort((a, b) => b[1] - a[1]);
}
/** With fewer workouts in three months, a bar for a week would mostly be empty. */
const FEW = 8;
/** The three months that end with this one, week by week, or a year month by month for who trains rarely. A week belongs to the month of its Thursday. */
export function strip(last: number): { of: 'week' | 'month'; slots: (Slot & { month: number })[] } {
  const first = monthStart(last, -2);
  const end = monthStart(last, 1);
  const n = history().filter(w => w.start >= first && w.start < end).length;
  if (n < FEW && history().some(w => w.start < first))
    return {
      of: 'month',
      slots: Array.from({ length: 12 }, (_, k) => monthStart(last, k - 11)).map(m => ({
        ...slot(m, monthStart(m, 1)),
        month: m,
      })),
    };
  const slots: (Slot & { month: number })[] = [];
  for (let at = weekStart(first); at < end; at = weekStart(at, 1)) {
    const thursday = new Date(at);
    thursday.setDate(thursday.getDate() + 3);
    const m = monthStart(thursday.getTime());
    if (m >= first && m < end) slots.push({ ...slot(at, weekStart(at, 1)), month: m });
  }
  return { of: 'week', slots };
}
