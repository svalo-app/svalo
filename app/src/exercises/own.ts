// Exercises people add themselves. They have no movement, no steps and no versions, and their muscles are the person's own estimate.
import MUSCLES from '../../../body-viewer/data/muscles.json';
import type { Exercise, Load } from './exercises';

/** A movement file. What may stand in it is the table in src/workshop/file.js. */
export interface Movement {
  svalo: 'movement';
  v: 1;
  name: string;
  like: string;
  [entry: string]: unknown;
}
export interface OwnExercise {
  /** "own-" and a random part, so that it can never be one of ours. */
  id: string;
  name: string;
  /** What the weight means. Fixed once a set is logged: old numbers would say something else. */
  load: Load;
  timed?: boolean;
  sides?: boolean;
  lifts?: boolean;
  /** The similar exercise of ours it was made from. */
  like?: string;
  /** As in our list. Empty: every gym allows it. */
  needs: string[][];
  /** Equipment our list does not have, and in which of the person's gyms it stands. */
  other?: { name: string; gyms: string[] };
  /** The exercise of ours it was joined to. Its sets count as sets of that one. */
  now?: string;
  /** 0 to 1, as in our list. */
  muscles: Record<string, number>;
  /** How it is done, in the person's words. */
  note?: string;
  /** Came along with somebody's template. */
  from?: 'link';
  /** The message that asked for the movement. */
  asked?: string;
  /** Its movement, as the workshop page wrote it. Only shown after moves.ts has checked it on this device. */
  move?: Movement;
  /** Removed: not offered any more, but shown in workouts. */
  old?: true;
}
/** The server refuses more. */
export const MOST_OWN = { name: 60, note: 500, other: 60, groups: 6, parts: 12, muscles: 30 } as const;
export const OWN_ID = /^own-[a-z0-9]{6,40}$/;
export const LOADS: Load[] = ['barbell', 'pair', 'single', 'plates', 'stack', 'body', 'band'];
/** What a tap in the form says. Values copied from an exercise of ours stay finer than that. */
export const [MAIN, HELPS] = [1, 0.5];
export const newOwnId = () => `own-${crypto.randomUUID().replaceAll('-', '')}`;
export const isOwn = (ex: string) => ex.startsWith('own-');

const PART = /^[a-z0-9-]{1,40}$/;
/** Its place among the equipment of a gym. No part of ours starts like this. */
export const otherPart = (o: Pick<OwnExercise, 'id'>) => `x-${o.id}`;
const soundOther = (o: unknown) => {
  const { name, gyms } = (o ?? {}) as { name?: unknown; gyms?: unknown };
  return typeof name === 'string' && Array.isArray(gyms) && gyms.every(g => typeof g === 'string');
};
/** Without these a screen could not be drawn. Fields of a newer app stay. */
export function soundOwn(b: Record<string, unknown> | null | undefined): boolean {
  const m = b?.muscles as Record<string, unknown> | null | undefined;
  return (
    !!b &&
    typeof b.id === 'string' &&
    OWN_ID.test(b.id) &&
    typeof b.name === 'string' &&
    b.name.trim() !== '' &&
    LOADS.includes(b.load as Load) &&
    Array.isArray(b.needs) &&
    b.needs.every(g => Array.isArray(g) && g.length > 0 && g.every(p => typeof p === 'string' && PART.test(p))) &&
    (b.other === undefined || soundOther(b.other)) &&
    [b.now, b.like, b.note, b.from, b.asked].every(v => v === undefined || typeof v === 'string') &&
    !!m &&
    typeof m === 'object' &&
    !Array.isArray(m) &&
    Object.values(m).every(v => typeof v === 'number' && v > 0 && v <= 1)
  );
}
export const realMuscle = (id: string) => Object.hasOwn(MUSCLES.groups, id);
/** The exercise as the rest of the app knows it. */
export function asExercise(o: OwnExercise): Exercise {
  const muscles = Object.fromEntries(Object.entries(o.muscles).filter(([m]) => realMuscle(m)));
  return {
    id: o.id,
    name: o.name,
    load: o.load,
    needs: o.other ? [...o.needs, [otherPart(o)]] : o.needs,
    muscles,
    own: o,
    ...(o.timed ? { timed: true } : {}),
    ...(o.sides ? { sides: true } : {}),
    ...(o.lifts && o.load === 'body' ? { lifts: true } : {}),
    ...(o.old ? { retired: true } : {}),
    // Without muscles there is nothing to count.
    ...(Object.keys(muscles).length ? {} : { light: true }),
  };
}
