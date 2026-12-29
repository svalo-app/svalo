// Finished sets for intervals.icu: what is sent, which activity they belong to, and the addresses of the sign-in.
// This file only converts and compares. intervals-link.ts talks to intervals.icu, IntervalsScreen.tsx shows it.
import { exercise } from '../exercises/exercises';
import { nameOf } from '../i18n/names';
import { isoDay, isoTime } from '../shared/days';
import { challenge, random } from '../shared/secret';
import type { Item, Workout, WorkSet } from '../workout/types';
import { NEGATIVES } from './save';

export const THERE = 'https://intervals.icu';
/** The narrowest right that lets sets be added: read and change activities. */
const RIGHT = 'ACTIVITY:WRITE';

// ---- what is sent

type Measure = 'weight_reps' | 'weighted_reps' | 'assisted_reps' | 'reps' | 'time' | 'weight_time';
interface SetThere {
  type?: 'drop';
  reps?: number;
  seconds?: number;
  /** One dumbbell when there are two (implements), else all of it. */
  kg?: number;
  rpe?: number;
}
interface ExerciseThere {
  id: string;
  name: string;
  measure: Measure;
  muscles: string[];
  secondary: string[];
  implements?: 2;
  per_side?: true;
  superset?: string;
  sets: SetThere[];
}
export interface Strength {
  exercises: ExerciseThere[];
}
/** Our muscles in their 22 names. The small ones along the shin have none there. */
const MUSCLES: Record<string, string> = {
  chest: 'chest',
  shoulders_front: 'shoulders',
  shoulders_side: 'shoulders',
  shoulders_rear: 'shoulders',
  rotator_cuff: 'shoulders',
  traps: 'traps',
  upper_back: 'traps',
  lats: 'lats',
  lower_back: 'lower-back',
  serratus: 'serratus',
  biceps: 'biceps',
  triceps: 'triceps',
  forearm_flexors: 'forearms',
  forearm_extensors: 'forearms',
  abs: 'abs',
  deep_core: 'abs',
  obliques: 'obliques',
  hip_flexors: 'hip-flexors',
  glutes: 'glutes',
  hip_abductors: 'abductors',
  adductors: 'adductors',
  quads: 'quads',
  quads_hip: 'quads',
  hamstrings: 'hamstrings',
  calves: 'calves',
  calves_upper: 'calves',
  calves_deep: 'soleus',
  shins: 'tibialis',
  neck: 'neck',
};
/** A main muscle from here on, as in the effort model, and a helping one. */
const MAIN = 0.7;
const HELPS = 0.3;
function musclesOf(ex: string): Pick<ExerciseThere, 'muscles' | 'secondary'> {
  const all = Object.entries(exercise(ex).muscles)
    .filter(([m, v]) => MUSCLES[m] && v >= HELPS)
    .sort((a, b) => b[1] - a[1]);
  const least = Math.min(MAIN, all[0]?.[1] ?? MAIN); // the strongest one is a main muscle whatever its value
  const named = (l: typeof all) => [...new Set(l.map(([m]) => MUSCLES[m]!))];
  const muscles = named(all.filter(([, v]) => v >= least));
  return { muscles, secondary: named(all).filter(m => !muscles.includes(m)) };
}
const round = (n: number) => Math.round(n * 100) / 100;
/** What the set weighs there, 0 for a weight that is not known or does not count. */
export function kgOf(ex: string, s: WorkSet): number {
  const e = exercise(ex);
  if (!s.kg || e.load === 'band' || e.aided) return 0;
  return round(s.kg + (e.load === 'plates' ? (s.bar ?? 0) : 0));
}
function measureOf(ex: string, weighted: boolean): Measure {
  const e = exercise(ex);
  if (e.timed) return weighted ? 'weight_time' : 'time';
  if (!weighted) return 'reps';
  if (e.helped) return 'assisted_reps';
  return e.load === 'body' ? 'weighted_reps' : 'weight_reps';
}
function there(i: Item, sets: WorkSet[], down: boolean, superset: string): ExerciseThere {
  const e = exercise(i.ex);
  const weighted = sets.some(s => kgOf(i.ex, s) > 0);
  return {
    // With our name in front: a bare "back-squat" could be another exercise in their own list.
    id: `svalo-${i.ex}${down ? '-negatives' : ''}`,
    name: nameOf(i.ex) + (down ? NEGATIVES : ''),
    measure: measureOf(i.ex, weighted),
    ...musclesOf(i.ex),
    ...(e.load === 'pair' && weighted ? { implements: 2 as const } : {}),
    ...(e.sides ? { per_side: true as const } : {}),
    ...(superset ? { superset } : {}),
    sets: sets.map(s => {
      const kg = kgOf(i.ex, s);
      return {
        ...(s.drop ? { type: 'drop' as const } : {}),
        ...(e.timed ? { seconds: Math.round(s.n) } : { reps: Math.round(s.n) }),
        ...(kg ? { kg } : {}),
        // 5 stands for "4 or more", which is no number.
        ...(s.rir != null && s.rir < 5 ? { rpe: 10 - s.rir } : {}),
      };
    }),
  };
}
/** The done sets of a workout. Negatives are an exercise of their own, or they would count as full reps. */
export function strengthOf(w: Workout): Strength {
  const groups = [...new Set(w.items.flatMap(i => (i.ss ? [i.ss] : [])))];
  return {
    exercises: w.items.flatMap(i => {
      const done = i.sets.filter(s => s.done);
      const ss = i.ss ? String(groups.indexOf(i.ss) + 1) : '';
      return [false, true].flatMap(down => {
        const sets = done.filter(s => !!s.down === down);
        return sets.length ? [there(i, sets, down, ss)] : [];
      });
    }),
  };
}
type Loose = Record<string, unknown> | null | undefined;
const list = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter(o => o && typeof o === 'object') : []);
const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
export const countSets = (s: unknown) => list((s as Loose)?.exercises).reduce((n, e) => n + list(e?.sets).length, 0);
/** The sets as one text, without names: another language is no change, and intervals.icu may add fields of its own. */
export const printOf = (s: unknown) =>
  JSON.stringify(
    list((s as Loose)?.exercises).map(e => [
      text(e?.id),
      list(e?.sets).map(o => [
        text(o?.type) || 'normal',
        number(o?.reps),
        number(o?.seconds),
        round(number(o?.kg)),
        number(o?.rpe),
      ]),
    ]),
  );
/** Local time without a zone, as intervals.icu takes it. */
export function local(at: number): string {
  const d = new Date(at);
  return `${isoDay(d)}T${isoTime(d)}`;
}
/** A new activity. With the same external_id it is changed there, never doubled. */
export function newActivity(w: Workout) {
  const seconds = Math.max(60, Math.round(((w.end ?? w.start) - w.start) / 1000));
  return {
    type: 'WeightTraining',
    name: w.name,
    start_date_local: local(w.start),
    elapsed_time: seconds,
    moving_time: seconds,
    external_id: `svalo-${w.id}`,
    strength: strengthOf(w),
  };
}

// ---- which activity it is

/** What is read of an activity. Heart rate, notes and everything else in the answer is not looked at. */
export const FIELDS = 'id,name,type,start_date,start_date_local,elapsed_time,source,device_name,strength,_note';
export interface Activity {
  id: string;
  name: string;
  strength: boolean;
  start: number;
  seconds: number;
  /** Where intervals.icu has it from. Their terms ask to keep it beside Garmin's data. */
  device: string;
  /** It came through Strava, and no app may change it. */
  locked: boolean;
  sets: number;
  print: string;
  /** The program that wrote the sets, when intervals.icu says it. */
  by: string;
}
const DEVICES: Record<string, string> = {
  GARMIN_CONNECT: 'Garmin',
  POLAR: 'Polar',
  SUUNTO: 'Suunto',
  COROS: 'COROS',
  WAHOO: 'Wahoo',
};
export function readActivity(raw: unknown): Activity | null {
  const a = raw as Loose;
  const id = typeof a?.id === 'number' ? String(a.id) : text(a?.id);
  const utc = text(a?.start_date);
  const start = Date.parse(utc ? (/(?:Z|[+-]\d\d:?\d\d)$/.test(utc) ? utc : `${utc}Z`) : text(a?.start_date_local));
  // The id becomes part of an address.
  if (!/^[\w-]{1,64}$/.test(id) || !Number.isFinite(start)) return null;
  const s = a?.strength as Loose;
  return {
    id,
    name: text(a?.name).slice(0, 80),
    strength: a?.type === 'WeightTraining',
    start,
    seconds: number(a?.elapsed_time),
    device: text(a?.device_name).slice(0, 60) || (DEVICES[text(a?.source)] ?? ''),
    locked: a?.source === 'STRAVA' || (!a?.type && !!a?._note),
    sets: countSets(s),
    print: printOf(s),
    by: s?.oauth_client_id == null ? '' : String(s.oauth_client_id),
  };
}
/** The same limits as intervals.icu uses for Hevy: 5 minutes apart, and a length within a fifth. */
const APART = 5 * 6e4;
const LONGER = 0.2;
export interface Fitting {
  /** Start and length fit. */
  sure: Activity[];
  /** They run at the same time for the most part, but something differs. */
  maybe: Activity[];
  /** One at that time came through Strava. */
  strava: boolean;
}
export function fitting(w: Workout, all: Activity[], taken: ReadonlySet<string> = new Set()): Fitting {
  const end = w.end ?? w.start;
  const near = (a: Activity) => Math.abs(a.start - w.start);
  const length = (a: Activity) => a.seconds * 1000;
  const free = all.filter(a => !taken.has(a.id)).sort((a, b) => near(a) - near(b));
  const open = free.filter(a => !a.locked);
  const sure = open.filter(
    a => a.strength && near(a) <= APART && Math.abs(length(a) - (end - w.start)) <= LONGER * Math.max(length(a), end - w.start),
  );
  const shared = (a: Activity) => Math.min(end, a.start + length(a)) - Math.max(w.start, a.start);
  const maybe = open.filter(a => !sure.includes(a) && shared(a) > 0 && shared(a) >= Math.min(end - w.start, length(a)) / 2);
  return { sure, maybe, strava: free.some(a => a.locked && near(a) <= 4 * APART) };
}

// ---- signing in

/** What waits for the browser to come back. It never leaves the phone; without the verifier the code in the address is worth nothing. */
export interface Try {
  state: string;
  verifier: string;
  at: number;
}
export const TRY_LASTS = 10 * 6e4;
export const newTry = (at: number): Try => ({ state: random(32), verifier: random(48), at });
const backAddress = (host: string) => `${host}/intervals`;
export async function signInAddress(client: string, host: string, t: Try): Promise<string> {
  const q = new URLSearchParams({
    client_id: client,
    redirect_uri: backAddress(host),
    response_type: 'code',
    scope: RIGHT,
    state: t.state,
    code_challenge: await challenge(t.verifier),
    code_challenge_method: 'S256',
  });
  return `${THERE}/oauth/authorize?${q}`;
}
export interface Back {
  state: string;
  code: string;
}
/** What came back, or null for any other address. An empty code: the person said no there. */
export function backIn(url: string, host: string): Back | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (`${u.origin}${u.pathname}` !== backAddress(host) || u.username || u.password) return null;
  const code = u.searchParams.get('code') ?? '';
  return { state: u.searchParams.get('state') ?? '', code: u.searchParams.has('error') ? '' : code };
}
interface Token {
  token: string;
  /** Without the right to change activities the connection is useless. */
  right: boolean;
  athlete: string;
  name: string;
}
export function readToken(raw: unknown): Token | null {
  const a = raw as Loose;
  const token = text(a?.access_token);
  // It becomes part of a header.
  if (!/^[\x21-\x7e]{8,2000}$/.test(token) || !/^bearer$/i.test(text(a?.token_type) || 'bearer')) return null;
  const who = a?.athlete as Loose;
  return {
    token,
    right: text(a?.scope)
      .split(/[\s,]+/)
      .includes(RIGHT),
    athlete: String(who?.id ?? ''),
    name: text(who?.name).slice(0, 80),
  };
}
