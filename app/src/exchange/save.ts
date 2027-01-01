// The person's workouts as a table, for a spreadsheet or another app. The columns are those of Strong, which most apps can load.
import { giveFile } from '../data/phone';
import { exercise } from '../exercises/exercises';
import { isoDay, isoTime } from '../shared/days';
import { S } from '../shared/store';
import type { Workout } from '../workout/types';
import { writeTable } from './table';

const HEAD = [
  'Date',
  'Workout Name',
  'Duration',
  'Exercise Name',
  'Set Order',
  'Weight',
  'Weight Unit',
  'Reps',
  'Seconds',
  'RPE',
  'Metres',
  'Calories',
];
/** The columns have no place for it, so the name says it. Reading a file understands it again. */
export const NEGATIVES = ', negatives';
const stamp = (at: number) => {
  const d = new Date(at);
  return `${isoDay(d)} ${isoTime(d)}`;
};
/** English names, so that the file means the same whatever language the app speaks. Weight is what is read off the equipment. */
export function table(list: Workout[]): string {
  const rows: (string | number)[][] = [HEAD];
  for (const w of [...list].sort((a, b) => a.start - b.start)) {
    const minutes = `${Math.max(1, Math.round(((w.end ?? w.start) - w.start) / 6e4))}m`;
    for (const i of w.items) {
      const e = exercise(i.ex);
      let n = 0;
      for (const s of i.sets.filter(o => o.done)) {
        const kg = e.load === 'band' ? '' : (s.kg ?? '');
        rows.push([
          stamp(w.start),
          w.name,
          minutes,
          e.name + (s.down ? NEGATIVES : ''),
          s.drop ? 'D' : ++n,
          kg,
          kg === '' ? '' : 'kg',
          e.timed ? '' : s.n,
          e.timed ? s.n : '',
          s.rir == null ? '' : 10 - Math.min(4, s.rir),
          s.m ?? '',
          s.kcal ?? '',
        ]);
      }
    }
  }
  return writeTable(rows);
}
export const saveTable = () => giveFile(`svalo-${stamp(Date.now()).slice(0, 10)}.csv`, table(S.mine), 'text/csv');
