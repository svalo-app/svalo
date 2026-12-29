// The way to Hevy and back, through the server: reads what is there and sends what the person ticked. hevy.ts compares, HevyScreen.tsx shows.
import { S, settle, update } from '../shared/store';
import { note, signedIn } from '../sync/account';
import { ApiError, type Code, call, part } from '../sync/api';
import type { Workout } from '../workout/types';
import {
  type Compared,
  compare,
  type HevyEvent,
  type HevyExercise,
  type HevyWorkout,
  idIn,
  printHere,
  printThere,
  toHevy,
} from './hevy';

/** More pages than this is no training diary: 5,000 workouts. */
const MOST_PAGES = 500;
async function pages<T>(path: string, take: (a: T) => void) {
  for (let page = 1; page <= MOST_PAGES; page++) {
    const at = `/hevy/${path}${path.includes('?') ? '&' : '?'}page=${page}`;
    // Hevy answers so after the last page, also when there is nothing at all.
    const a = await call<T & { page_count?: number }>('GET', at).catch(e => {
      if (e instanceof ApiError && e.code === 'not_found') return null;
      throw e;
    });
    if (!a) return;
    take(a);
    if (page >= (a.page_count ?? 1)) return;
  }
}
export interface Found extends Compared {
  /** Up to when Hevy was read. */
  at: string;
  exercises: HevyExercise[];
}
export async function read(): Promise<Found> {
  const { since } = S.settings.hevy;
  // A minute earlier than now: the clocks of phone and Hevy differ a little.
  const at = new Date(Date.now() - 6e4).toISOString();
  const theirs: HevyWorkout[] = [];
  const deleted: string[] = [];
  if (since)
    await pages<{ events?: HevyEvent[] }>(`events?since=${encodeURIComponent(since)}`, a => {
      for (const e of a.events ?? []) e.type === 'deleted' ? deleted.push(e.id) : theirs.push(e.workout);
    });
  else await pages<{ workouts?: HevyWorkout[] }>('workouts', a => theirs.push(...(a.workouts ?? [])));
  const exercises: HevyExercise[] = [];
  if (S.settings.hevy.send)
    await pages<{ exercise_templates?: HevyExercise[] }>('exercises', a => exercises.push(...(a.exercise_templates ?? [])));
  const away = new Set(S.trash.flatMap(o => (o.workout.hevy ? [o.workout.hevy.id] : [])));
  return { ...compare(theirs, deleted, S.mine, away), at, exercises };
}
export const change = (f: (h: typeof S.settings.hevy) => typeof S.settings.hevy) =>
  update(s => {
    s.settings.hevy = f(s.settings.hevy);
  });
export const swap = (list: Workout[]) => {
  const by = new Map(list.map(w => [w.id, w]));
  update(s => {
    s.mine = s.mine.map(w => by.get(w.id) ?? w);
  });
};

/** What Hevy says about one workout only. The others can still go. */
const ONE: Code[] = ['hevy_refused', 'not_found', 'invalid'];
/** Sends one after the other and returns those Hevy did not take. */
export async function sendAll(list: Workout[], idOf: (ex: string) => string | null, at: (k: number) => void): Promise<Workout[]> {
  const left: Workout[] = [];
  for (const [k, w] of list.entries()) {
    at(k);
    const body = toHevy(w, idOf, S.settings.hevyOpen)!;
    const mine = printHere(w);
    let id = w.hevy?.id ?? null;
    try {
      if (id) await call('PUT', `/hevy/workouts/${part(id)}`, { workout: body });
      else id = await post(w, body, mine);
    } catch (e) {
      if (!(e instanceof ApiError) || !ONE.includes(e.code)) throw e;
      left.push(w);
      continue;
    }
    // Saved after each one, so that a cut connection cannot send it twice. Into the workout as it is by now: a sync may have changed it.
    const now = S.mine.find(o => o.id === w.id);
    if (id && now) swap([{ ...now, hevy: { id, seen: printThere(body), mine, sent: true } }]);
    await settle();
  }
  return left;
}
/** A new workout for Hevy, and its id there. When it is not certain that Hevy took it, Hevy is asked before it is sent again. */
async function post(w: Workout, workout: object, print: string): Promise<string | null> {
  const before = S.settings.hevy.unsure[w.id];
  const since = before ?? Date.now();
  const found = before ? await find(w.start, since) : null;
  const doubt = (at?: number) =>
    change(h => {
      const { [w.id]: _, ...unsure } = h.unsure;
      return { ...h, unsure: at ? { ...unsure, [w.id]: at } : unsure };
    });
  if (found) {
    doubt();
    return found;
  }
  try {
    const answer = await call(
      'POST',
      '/hevy/workouts',
      { workout },
      { once: `${w.id}-${print}-${before ?? 0}`.replace(/[^\w-]/g, '_').slice(-100) },
    );
    const id = idIn(answer) ?? (await find(w.start, since));
    doubt();
    return id;
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== 'hevy_unsure') throw e;
    const id = await find(w.start, since);
    doubt(id ? undefined : Date.now());
    if (!id) throw e;
    return id;
  }
}
/** A workout that begins at this time, among those Hevy got lately and that belong to none of ours. */
async function find(start: number, since: number): Promise<string | null> {
  let id: string | null = null;
  const taken = new Set(S.mine.map(w => w.hevy?.id));
  // An hour, because the clocks of phone and Hevy can differ.
  await pages<{ events?: HevyEvent[] }>(`events?since=${encodeURIComponent(new Date(since - 36e5).toISOString())}`, a => {
    for (const e of a.events ?? [])
      if (e.type !== 'deleted' && !taken.has(e.workout.id) && Math.abs(Date.parse(e.workout.start_time) - start) < 6e4)
        id = e.workout.id;
  });
  return id;
}
/** An older server cannot talk to Hevy: then nobody hears of it. */
export async function refreshHevy() {
  if (!signedIn()) return;
  try {
    note({ hevy: (await call<{ available?: boolean }>('GET', '/hevy')).available !== false });
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== 'not_found') throw e;
    note({ hevy: false });
  }
}
