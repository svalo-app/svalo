// The copy at the server somebody moved away from: locked, so that two copies don't drift apart, and deleted later only if they confirm that. docs/api.md, "Moving".
import { HOME } from '../config';
import { book } from '../shared/store';
import { confirmed, me, oldSignIn, refreshMe } from './account';
import { ApiError, atLeast, call, health } from './api';
import { sync } from './engine';
import type { Me, ServerRec, SyncAnswer } from './types';

/** Before it, the address stayed in the list of news after a move was taken back, and the lock ended with the sign-ins. */
const LOCKS = [0, 3, 5] as const;
export interface OldPlace {
  /** It can be locked from this phone. Not on an older server, and never for its owner, who has to look after it. */
  can: boolean;
  /** Another phone did it already. */
  locked: boolean;
  /** Another device changed something there since this phone moved, or it has something that never got here. */
  since: boolean;
}
type SignIn = NonNullable<ReturnType<typeof oldSignIn>>['as'];
const PAGES = 100;
/** The old copy has something that is neither on this phone nor was deleted since. Read one by one only where the numbers don't fit. */
async function hasMore(as: SignIn): Promise<boolean> {
  const count = (o: { as?: SignIn }) => call<Record<string, number>>('GET', '/records/count', undefined, o);
  const [old, now] = await Promise.all([count({ as }), count({})]);
  if (Object.entries(old).every(([kind, n]) => n <= (now[kind] ?? 0))) return false;
  const missing = new Set<string>();
  let cursor: string | null = null;
  for (let k = 0; k < PAGES; k++) {
    const a: SyncAnswer = await call('POST', '/sync', { v: 1, cursor, changes: [], gyms: [] }, { as });
    for (const r of a.records) if (r.body && !book.get(r.kind, r.id)) missing.add(`${r.kind}/${r.id}`);
    cursor = a.cursor;
    if (!a.more) break;
  }
  let before: number | null = null;
  for (let k = 0; k < PAGES && missing.size; k++) {
    const q: string = before ? `?before=${before}` : '';
    const a: { deleted: ServerRec[]; more: boolean } = await call('GET', `/records/deleted${q}`);
    for (const r of a.deleted) missing.delete(`${r.kind}/${r.id}`);
    before = a.deleted.at(-1)?.rev ?? null;
    if (!a.more || !before) break;
  }
  return missing.size > 0;
}
/** What the old server says about the copy there. Nothing is changed by asking. */
export async function oldPlace(): Promise<OldPlace> {
  const o = oldSignIn();
  const no = { can: false, locked: false, since: false };
  if (!o || !atLeast((await health(o.as.at)).version, ...LOCKS)) return no;
  const { as, cursor } = o;
  const mine = await call<Me>('GET', '/me', undefined, { as });
  const locked = !!mine.moved;
  if (locked || mine.owner || mine.moved === undefined) return { ...no, locked };
  if (!cursor) return { ...no, can: true, since: await hasMore(as) };
  const { records } = await call<SyncAnswer>('POST', '/sync', { v: 1, cursor, changes: [], gyms: [] }, { as });
  return { can: true, locked, since: records.length > 0 || (await hasMore(as)) };
}
/** It takes nothing new from then on. Any device that is signed in there can open it again. */
export async function lockOld() {
  const o = oldSignIn();
  if (!o) throw new ApiError('invalid');
  await call('POST', '/me/moved', { to: HOME }, { as: o.as });
}
/** On a device that is still signed in at the server somebody left. */
export const away = () => me()?.moved ?? null;
export async function comeBack() {
  const m = away();
  if (m) await call('POST', `/later/${encodeURIComponent(m.id)}/stop`, {});
  await refreshMe();
  void sync(true);
}
/** In 30 days. The server asks for a passkey, the spare key or the password first. */
export async function deleteLater() {
  await confirmed(async () => {
    const to = away()?.to;
    if (to) await call('POST', '/me/moved', { to, delete: true });
  });
  await refreshMe();
}
