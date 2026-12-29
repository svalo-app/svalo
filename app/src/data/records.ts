// What is saved. Everything is a record with a kind, an id and the version of its shape.
// Kinds and bodies that travel to the server are described in docs/api.md.
import { soundOwn } from '../exercises/own';
import { soundRun } from '../running/rule';

/** Kinds that follow the person to the server. */
export const SYNCED = ['workout', 'template', 'note', 'favourite', 'settings', 'gym', 'own', 'run'] as const;
/** Kinds that never leave the phone. A kind keeps its name and meaning for good (G5). */
const LOCAL = ['live', 'draft', 'device', 'shared_gym', 'gym_edit', 'account', 'trash', 'aside', 'buddy'] as const;
export type SyncedKind = (typeof SYNCED)[number];
export type Kind = SyncedKind | (typeof LOCAL)[number];

export interface Rec {
  kind: Kind;
  id: string;
  /** Version of the body's shape. */
  v: number;
  /** null = deleted, kept until the server knows. */
  body: object | null;
  /** The server's number for the last version seen from it. None = never sent. */
  rev?: number;
  /** Changed here since then. */
  unsent?: true;
  /** What this phone and the server last agreed on, kept while a kind of MERGED has unsent changes. Then only the fields changed here go over the other side's. */
  agreed?: object;
  /** Brought by a copy of this phone and not touched since: what the account has is newer. */
  copied?: true;
  /** The server refused it as invalid. It is sent again after another edit, or once after the app starts. */
  refused?: string;
}

/** Many separate things in one record: two phones may each change another one, and nobody is asked. */
export const MERGED: readonly Kind[] = ['settings', 'own'];

/** The shape each kind is written in today. Raise it together with a step in UPGRADES. */
export const VERSION: Record<Kind, number> = {
  workout: 1,
  template: 1,
  note: 1,
  favourite: 1,
  settings: 1,
  gym: 1,
  own: 1,
  run: 1,
  live: 1,
  draft: 1,
  device: 1,
  shared_gym: 1,
  gym_edit: 1,
  account: 1,
  trash: 1,
  aside: 1,
  buddy: 1,
};
/** Steps from version n to n + 1, by kind: UPGRADES.workout[1] turns a version 1 body into version 2. */
const UPGRADES: Partial<Record<Kind, Record<number, (body: object) => object>>> = {};

export const keyOf = (r: { kind: string; id: string }) => `${r.kind}/${r.id}`;
export const isSynced = (kind: string): kind is SyncedKind => (SYNCED as readonly string[]).includes(kind);
const KNOWN = new Set<string>([...SYNCED, ...LOCAL]);

type Loose = Record<string, unknown> | null | undefined;
const list = (v: unknown, each: (o: Loose) => boolean) => Array.isArray(v) && v.every(each);
const workout = (w: Loose) =>
  typeof w?.start === 'number' &&
  list(w.items, i => typeof i?.ex === 'string' && list(i.sets, s => typeof s === 'object' && !!s));
const planned = (p: Loose) => list(p?.items, i => typeof i?.ex === 'string');
/** Without these a screen could not even be drawn. */
const WHOLE: Partial<Record<Kind, (b: Loose) => boolean>> = {
  workout,
  live: b => workout(b?.workout as Loose),
  trash: b => workout(b?.workout as Loose),
  template: planned,
  aside: b => (b?.kind === 'workout' ? workout : planned)(b?.other as Loose),
  draft: planned,
  buddy: b => typeof b?.name === 'string' && typeof b.at === 'number' && list(b.past, w => workout(w)),
  note: b => typeof b?.text === 'string',
  own: soundOwn,
  run: soundRun,
};
/** False for a damaged body. One bad record must never keep the app from opening. */
export const sound = (kind: Kind, body: object) => WHOLE[kind]?.(body as Loose) ?? true;

/** The record in today's shape, or null when it is damaged or was written by a newer app. Such a record stays on disk untouched. */
export function readable(r: Rec, now = VERSION, steps = UPGRADES): Rec | null {
  if (!KNOWN.has(r.kind) || r.v > now[r.kind]) return null;
  let { body, v } = r;
  for (; body && v < now[r.kind]; v++) body = steps[r.kind]?.[v]?.(body) ?? body;
  return body && !sound(r.kind, body) ? null : { ...r, body, v: now[r.kind] };
}
/** The same content gives the same text whatever the order of its fields. Otherwise two devices would correct each other for ever. */
const sorted = (_: string, v: unknown) =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
    : v;
export const text = (body: object | null) => JSON.stringify(body, sorted);
