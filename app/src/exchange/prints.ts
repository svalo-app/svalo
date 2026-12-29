// Whether a workout is still what it was when Hevy and this app were last the same.
import type { Workout } from '../workout/types';
import type { HevySet, HevyWorkout } from './hevy';

/** Short and the same on every device. Not for secrets. */
function hash(text: string): string {
  let h = 0xcbf29ce484222325n;
  for (const c of new TextEncoder().encode(text)) h = ((h ^ BigInt(c)) * 0x100000001b3n) & 0xffffffffffffffffn;
  return h.toString(36);
}
const round = (n: number | null | undefined) => (n ? Math.round(n * 100) / 100 : 0);
const minute = (at: string | number) => Math.floor(new Date(at).getTime() / 6e4);
interface Printed extends Pick<HevyWorkout, 'title' | 'start_time' | 'end_time'> {
  exercises: { exercise_template_id: string; sets: HevySet[] }[];
}
export const printThere = (w: Printed) =>
  hash(
    JSON.stringify([
      w.title,
      minute(w.start_time),
      minute(w.end_time),
      w.exercises.map(e => [
        e.exercise_template_id,
        e.sets.map(s => [s.type, round(s.weight_kg), s.reps ?? 0, s.duration_seconds ?? 0, s.rpe ?? 0]),
      ]),
    ]),
  );
export const printHere = (w: Workout) =>
  hash(
    JSON.stringify([
      w.name,
      minute(w.start),
      minute(w.end ?? w.start),
      w.items.map(i => [i.ex, i.sets.map(s => [round(s.kg), s.n, s.rir ?? -1, !!s.drop, ...(s.down ? ['down'] : [])])]),
    ]),
  );
