// Reads the tables that Strong and Hevy save. Strong has had several layouts, so columns are found by name, never by place.
// Layouts as described by people who read real exports (December 2026); neither app documents them.
import type { Other, OtherItem, OtherSet, OtherWorkout } from './other';
import { number, type Row, readTable } from './table';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "2026-07-27 06:52:00", "28 Mar 2025, 17:29" or "Mar 28, 2025, 5:29 PM", in the time zone of this phone. */
export function when(text: string): number | null {
  const clock = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]m)?/i.exec(text);
  let h = Number(clock?.[1] ?? 12);
  if (clock?.[4]) h = (h % 12) + (clock[4].toLowerCase() === 'pm' ? 12 : 0);
  const at = (y: string, m: number, d: string) => {
    const date = new Date(Number(y), m, Number(d), h, Number(clock?.[2] ?? 0), Number(clock?.[3] ?? 0));
    return m >= 0 && m < 12 && date.getMonth() === m ? date.getTime() : null;
  };
  const iso = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (iso) return at(iso[1]!, Number(iso[2]) - 1, iso[3]!);
  const month = (s: string) => MONTHS.indexOf(s.slice(0, 3).toLowerCase());
  const dayFirst = /(\d{1,2})\.?\s+([a-z]{3,})\.?,?\s+(\d{4})/i.exec(text);
  if (dayFirst) return at(dayFirst[3]!, month(dayFirst[2]!), dayFirst[1]!);
  const monthFirst = /([a-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})/i.exec(text);
  return monthFirst ? at(monthFirst[3]!, month(monthFirst[1]!), monthFirst[2]!) : null;
}
/** "1h 8m", "42m" or a number of seconds, in milliseconds. */
export function lasting(text: string | undefined): number {
  if (!text) return 0;
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  const part = (l: string) => Number(new RegExp(`(\\d+)\\s*${l}`, 'i').exec(text)?.[1] ?? 0);
  return (part('h') * 3600 + part('m') * 60 + part('s')) * 1000;
}
/** Reps left. 5 stands for four or more. */
const left = (rpe: number | null) => {
  if (rpe == null || rpe < 1 || rpe > 10) return {};
  const n = Math.round(10 - rpe);
  return { rir: n > 3 ? 5 : n };
};
type Kind = 'warm' | 'drop' | 'failure' | 'normal' | 'none';
const STRONG: Record<string, Kind> = { w: 'warm', d: 'drop', f: 'failure', 'rest timer': 'none', note: 'none' };
const HEVY: Record<string, Kind> = { warmup: 'warm', dropset: 'drop', failure: 'failure' };

/** Null when the table is from neither of them. */
export function readCsv(text: string): Other | null {
  const { columns, rows } = readTable(text);
  const has = (...c: string[]) => c.every(o => columns.includes(o));
  const hevy = has('exercise_title', 'start_time');
  if (!hevy && !has('exercise name', 'date', 'set order')) return null;
  const out: Other = { app: hevy ? 'hevy' : 'strong', unit: null, workouts: [], warm: 0, unread: 0 };
  const find = (r: RegExp) => columns.find(c => r.test(c)) ?? '';
  const weight = find(hevy ? /^weight_/ : /^weight( \(|$)/);
  const minutes = find(/^(workout )?duration/);
  const unitOf = (s: string) => (/lb/i.test(s) ? 'lb' : /kg/i.test(s) ? 'kg' : null);
  out.unit = unitOf(weight) ?? unitOf(rows.find(r => r['weight unit'])?.['weight unit'] ?? '');

  const made = new Map<string, OtherWorkout>();
  let before: OtherWorkout | undefined;
  let item: OtherItem | undefined;
  for (const r of rows) {
    const [name, date, exercise] = hevy
      ? [r.title, r.start_time, r.exercise_title]
      : [r['workout name'], r.date, r['exercise name']];
    if (!exercise) continue;
    const start = when(date!);
    if (start == null) {
      out.unread++;
      continue;
    }
    const kind = (hevy ? HEVY[r.set_type!.toLowerCase()] : STRONG[r['set order']!.toLowerCase()]) ?? 'normal';
    if (kind === 'none') continue;
    const key = `${start} ${name}`;
    let workout = made.get(key);
    if (!workout) {
      const end = hevy ? when(r.end_time ?? '') : start + lasting(r[minutes]);
      workout = { name: name ?? '', start, ...(end && end > start ? { end } : {}), items: [] };
      made.set(key, workout);
      out.workouts.push(workout);
    }
    if (kind === 'warm') {
      out.warm++;
      continue;
    }
    const ss = (hevy && r.superset_id) || '';
    if (!item || before !== workout || item.name !== exercise || (item.ss ?? '') !== ss) {
      item = { name: exercise, sets: [], ...(ss ? { ss } : {}) };
      workout.items.push(item);
      before = workout;
    }
    item.sets.push(setOf(r, r[weight], r[hevy ? 'duration_seconds' : 'seconds'], kind));
  }
  return out;
}
const setOf = (r: Row, weight: string | undefined, seconds: string | undefined, kind: Kind): OtherSet => ({
  weight: number(weight) || null,
  reps: number(r.reps) || null,
  seconds: number(seconds) || null,
  ...(kind === 'failure' ? { rir: 0 } : left(number(r.rpe))),
  ...(kind === 'drop' ? { drop: true as const } : {}),
  ...(number(r.metres) ? { m: number(r.metres)! } : {}),
  ...(number(r.calories) ? { kcal: number(r.calories)! } : {}),
});
