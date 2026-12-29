// Hevy, both ways. This file only compares and converts; HevyScreen.tsx shows it and does nothing without a tap.
// Shapes as people who use the interface describe them (December 2026), not checked against Hevy's own page.

import { exercise } from '../exercises/exercises';
import { baseId } from '../exercises/versions';
import type { Item, Workout, WorkSet } from '../workout/types';
import { type Links, plan } from './load';
import { match } from './match';
import type { Other, OtherSet, OtherWorkout } from './other';
import { printHere, printThere } from './prints';

export { printHere, printThere };

export interface HevySet {
  type: 'normal' | 'warmup' | 'dropset' | 'failure';
  weight_kg: number | null;
  reps: number | null;
  distance_meters?: number | null;
  duration_seconds: number | null;
  rpe: number | null;
}
export interface HevyWorkout {
  id: string;
  title: string;
  start_time: string;
  end_time: string;
  updated_at?: string;
  exercises: { title: string; exercise_template_id: string; superset_id?: number | null; sets: HevySet[] }[];
}
/** What is sent. Hevy gives the id. */
type HevyBody = Omit<HevyWorkout, 'id' | 'updated_at' | 'exercises'> & {
  is_private: boolean;
  exercises: { exercise_template_id: string; superset_id: number | null; sets: HevySet[] }[];
};
export interface HevyExercise {
  id: string;
  title: string;
}
export type HevyEvent = { type: 'updated'; workout: HevyWorkout } | { type: 'deleted'; id: string };
/** Kept with a workout that is in both apps. */
export interface HevyLink {
  id: string;
  /** What Hevy had when both were last the same, and what was here. */
  seen: string;
  mine: string;
  /** Made there by this app. Only those are ever changed there: one made in Hevy may hold notes and warm-ups Svalo does not keep. */
  sent?: true;
}

/** 5 stands for four or more. */
const leftOf = (s: HevySet) => {
  if (s.type === 'failure') return { rir: 0 };
  if (s.rpe == null) return {};
  const n = Math.round(10 - s.rpe);
  return { rir: n > 3 ? 5 : Math.max(0, n) };
};
export function fromHevy(list: HevyWorkout[]): Other {
  let warm = 0;
  let unread = 0;
  const workouts: OtherWorkout[] = [];
  for (const w of list) {
    const start = Date.parse(w.start_time);
    if (!Number.isFinite(start)) {
      unread++;
      continue;
    }
    const end = Date.parse(w.end_time);
    workouts.push({
      name: w.title,
      start,
      ...(end > start ? { end } : {}),
      hevy: { id: w.id, seen: printThere(w) },
      items: w.exercises.map(e => {
        const own = e.sets.filter(s => s.type !== 'warmup');
        warm += e.sets.length - own.length;
        return {
          name: e.title,
          ...(e.superset_id == null ? {} : { ss: String(e.superset_id) }),
          sets: own.map(
            (s): OtherSet => ({
              weight: s.weight_kg || null,
              reps: s.reps || null,
              seconds: s.duration_seconds || null,
              ...leftOf(s),
              ...(s.type === 'dropset' ? { drop: true as const } : {}),
            }),
          ),
        };
      }),
    });
  }
  return { app: 'hevy', unit: 'kg', workouts, warm, unread };
}

/** Hevy's name of each of our exercises. A version goes by its own name, or else by the exercise it is a version of. */
export function namesThere(list: HevyExercise[]): Map<string, HevyExercise> {
  const out = new Map<string, HevyExercise>();
  for (const e of list) {
    const ex = match(e.title);
    if (ex && !out.has(ex)) out.set(ex, e);
  }
  return out;
}
export const there = (ex: string, names: Map<string, HevyExercise>, picked: Record<string, string>): string | null =>
  picked[ex] ?? names.get(ex)?.id ?? (easier(ex) ? null : names.get(baseId(ex))?.id) ?? null;
/** There 20 kg of help would become 20 kg extra under the plain name, so the person picks one. */
const easier = (ex: string) => !!(exercise(ex).helped || exercise(ex).aided);

function setThere(ex: string, s: WorkSet): HevySet {
  const timed = !!exercise(ex).timed;
  return {
    type: s.drop ? 'dropset' : 'normal',
    weight_kg: s.kg && exercise(ex).load !== 'band' && !exercise(ex).aided ? s.kg : null,
    reps: timed ? null : s.n,
    duration_seconds: timed ? s.n : null,
    distance_meters: null,
    rpe: s.rir == null ? null : s.rir > 3 ? 6 : 10 - s.rir,
  };
}
/** What Hevy would get, without the exercises that have no name there. Null when nothing is left. */
export function toHevy(w: Workout, idOf: (ex: string) => string | null, open = false): HevyBody | null {
  const groups = [...new Set(w.items.flatMap(i => (i.ss ? [i.ss] : [])))];
  const exercises = w.items.flatMap((i: Item) => {
    const id = idOf(i.ex);
    // There a negative would become a full rep, so it stays here.
    const sets = i.sets.filter(s => s.done && !s.down);
    if (!id || !sets.length) return [];
    return [
      { exercise_template_id: id, superset_id: i.ss ? groups.indexOf(i.ss) : null, sets: sets.map(s => setThere(i.ex, s)) },
    ];
  });
  if (!exercises.length) return null;
  const at = (n: number) => new Date(n).toISOString();
  // Private unless the person switched it on.
  return { title: w.name, start_time: at(w.start), end_time: at(w.end ?? w.start + 6e4), is_private: !open, exercises };
}

export interface Compared {
  /** Only in Hevy. */
  fresh: HevyWorkout[];
  /** Changed in Hevy, not here. */
  changed: { mine: Workout; theirs: HevyWorkout }[];
  /** Changed in both: stays as it is here. */
  both: { mine: Workout; theirs: HevyWorkout }[];
  /** The same training was logged in both by hand; only the connection is new. */
  pairs: { mine: Workout; theirs: HevyWorkout }[];
  /** Deleted in Hevy. They stay here. */
  gone: Workout[];
}
const overlap = (w: Workout, h: HevyWorkout) => {
  const [a, b] = [Date.parse(h.start_time), Date.parse(h.end_time)];
  return Math.abs(w.start - a) < 6e4 || (w.start < b && (w.end ?? w.start) > a);
};
/** away: ids in Hevy of workouts the person deleted here, which must not come back. */
export function compare(theirs: HevyWorkout[], deleted: string[], mine: Workout[], away: ReadonlySet<string>): Compared {
  const out: Compared = { fresh: [], changed: [], both: [], pairs: [], gone: [] };
  const linked = new Map(mine.flatMap(w => (w.hevy ? [[w.hevy.id, w] as const] : [])));
  const free = new Set(mine.filter(w => !w.hevy));
  const once = new Map(theirs.map(h => [h.id, h]));
  for (const h of once.values()) {
    const w = linked.get(h.id);
    if (w) {
      if (printThere(h) === w.hevy!.seen) continue;
      out[printHere(w) === w.hevy!.mine ? 'changed' : 'both'].push({ mine: w, theirs: h });
      continue;
    }
    const same = [...free].find(o => overlap(o, h));
    if (same) {
      free.delete(same);
      out.pairs.push({ mine: same, theirs: h });
    } else if (!away.has(h.id)) out.fresh.push(h);
  }
  for (const id of deleted) {
    const w = linked.get(id);
    if (w && !once.has(id)) out.gone.push(w);
  }
  return out;
}
export const linkTo = (w: Workout, h: HevyWorkout): Workout => ({
  ...w,
  hevy: { ...w.hevy, id: h.id, seen: printThere(h), mine: printHere(w) },
});
/** Sets as Hevy would show them, to see whether somebody changed them there. */
const seenThere = (ex: string, sets: WorkSet[]) => JSON.stringify(sets.map(s => setThere(ex, s)));
/** What Hevy has now, with everything that was never sent there: negatives, bands, and exercises without a name in Hevy. */
function withOurs(mine: Item[], theirs: Item[], idOf: (ex: string) => string | null): Item[] {
  const left = [...theirs];
  const out: Item[] = [];
  for (const i of mine) {
    const sent = i.sets.filter(s => !s.down);
    if (!sent.length || !idOf(i.ex)) {
      out.push(i);
      continue;
    }
    const down = i.sets.filter(s => s.down);
    const k = left.findIndex(o => o.ex === i.ex);
    if (k < 0) {
      if (down.length) out.push({ ...i, sets: down });
      continue;
    }
    const [now] = left.splice(k, 1);
    out.push(seenThere(i.ex, now!.sets) === seenThere(i.ex, sent) ? i : { ...now!, sets: [...now!.sets, ...down] });
  }
  return [...out, ...left];
}
/**
 * Our workout as Hevy has it now. What only Svalo knows, such as the gym, stays. Null when nothing in it is known here.
 * idOf: Hevy's exercise for ours. Without it only what Hevy has now counts as known there.
 */
export function updated(
  w: Workout,
  h: HevyWorkout,
  links: Links,
  idOf = (ex: string): string | null => (Object.values(links).includes(ex) ? ex : null),
): Workout | null {
  const now = plan(fromHevy([h]), links, 'kg', w.gym ?? '', []).workouts[0];
  if (!now) return null;
  const items = w.hevy?.sent ? withOurs(w.items, now.items, idOf) : now.items;
  return linkTo({ ...w, name: now.name, start: now.start, end: now.end ?? now.start, items }, h);
}
/** What Hevy does not have yet, or has in an older form that this app sent. Oldest first. */
export function toSend(mine: Workout[]): Workout[] {
  return mine
    .filter(w => !w.sample && w.end && (!w.hevy || (w.hevy.sent && printHere(w) !== w.hevy.mine)))
    .sort((a, b) => a.start - b.start);
}
/** The answer to a sent workout has been seen in several wrappings. */
export function idIn(answer: unknown): string | null {
  if (Array.isArray(answer)) return idIn(answer[0]);
  if (!answer || typeof answer !== 'object') return null;
  const o = answer as Record<string, unknown>;
  return typeof o.id === 'string' ? o.id : idIn(o.workout);
}
