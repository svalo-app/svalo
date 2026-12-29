// The gyms of a country, for finding one. Without an account the question says nothing about who asks.
// The whole country comes at once and is searched here, so it does not learn for which gym either.
import { S, settled, update } from '../shared/store';
import { signedIn } from '../sync/account';
import { ApiError, call, callAsNobody, part } from '../sync/api';
import { fetchGym, takeGym } from '../sync/engine';
import type { ListedGym, SharedGym } from '../sync/types';
import type { Gym } from './gym';
import { soundAddress } from './places';
import type { OnWall } from './wall';

export interface Countries {
  countries: Record<string, { n: number; at: number }>;
}
interface Listed {
  country: string;
  at: number;
  gyms: ListedGym[];
}
/** The only place that knows where the list is. */
const LIST = '/gym-list';
/** Gyms without an address stand in no country. The server names them only to whoever has an account, and they belong to every search. */
export const NOWHERE = 'zz';
const WEEK = 7 * 864e5;
const isObject = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object' && !Array.isArray(o);

// Their server knows them already, and shows them more: gyms without an address too.
const ask = <T>(path: string): Promise<T> => (signedIn() ? call<T>('GET', path) : callAsNobody<T>(path));
/** Whether people without an account get the list. Undefined when nobody can say: no connection, or a server that does not tell. */
export const listOpen = (): Promise<boolean | undefined> =>
  ask<{ open?: unknown }>(LIST).then(
    a => (typeof a.open === 'boolean' ? a.open : undefined),
    () => undefined,
  );
export async function countries(): Promise<Countries['countries']> {
  const a = await ask<Countries>(LIST);
  if (!isObject(a.countries)) throw new ApiError('server');
  return a.countries;
}
const ids = (l: unknown) => (Array.isArray(l) ? l.filter((o): o is string => typeof o === 'string') : []);
/** A gym as every screen needs it. Null for one that cannot be read. */
function whole(g: ListedGym): SharedGym | null {
  if (!isObject(g) || typeof g.id !== 'string' || typeof g.name !== 'string') return null;
  const answers = Object.fromEntries([
    ...ids(g.here).map(p => [p, 'here'] as const),
    ...ids(g.gone).map(p => [p, 'gone'] as const),
  ]);
  return {
    id: g.id,
    rev: g.rev,
    name: g.name,
    removed: false,
    ...(soundAddress(g.address) ? { address: g.address } : {}),
    ...(g.home ? { home: true as const } : {}),
    ...(g.at ? { at: g.at } : {}),
    answers,
    bars: Array.isArray(g.bars) ? g.bars : [],
    empty: g.empty ?? {},
    ratio: g.ratio ?? {},
  };
}
export async function gymsIn(country: string): Promise<SharedGym[]> {
  const a = await ask<Listed>(`${LIST}/${part(country)}`);
  if (!Array.isArray(a.gyms)) throw new ApiError('server');
  return a.gyms.map(whole).filter(g => g !== null);
}

/** What somebody looks at before they train there: from the list or from a code. */
export interface Seen {
  gym: Gym;
  /** From the list of this country. */
  country?: string;
  /** From a code, and when it was made. */
  day?: number;
}
let now: Seen | null = null;
export const seen = () => now;
export const see = (o: Seen | null) => {
  now = o;
};
export const fromList = ({ removed: _, ...g }: SharedGym, country: string): Seen => ({
  gym: { ...g, private: false, ratio: g.ratio ?? {} },
  country,
});
export const fromWall = ({ gym, day }: OnWall): Seen => ({ gym, day });

/** The same gym, if it is on this phone. */
export const mineLike = ({ gym }: Seen) => (gym.id ? S.gyms.find(g => g.id === gym.id) : undefined);
/** Puts it among the gyms. The one from a code may be old, so the server is asked for it when somebody is signed in. */
export function addSeen({ gym, country }: Seen, id: string) {
  const { rev: _, ...rest } = gym;
  // From the list it is new enough. When signed in, the sync goes on from the server's own number.
  const g: Gym = {
    ...rest,
    id,
    ...(country ? { listed: { country, at: Date.now() } } : {}),
    ...(country && !signedIn() && gym.rev !== undefined ? { rev: gym.rev } : {}),
  };
  update(s => {
    s.gyms = [...s.gyms, g];
  });
  if (!g.private && signedIn()) void fetchGym(id).catch(() => {});
}
/** Without an account: gyms somebody chose from the list are compared with it once a week. Nothing else asks the server for anything. */
export async function freshen(at = Date.now()) {
  if (signedIn()) return;
  const due = S.gyms.filter(g => !g.private && g.listed && g.listed.country !== NOWHERE && at - g.listed.at > WEEK);
  for (const country of new Set(due.map(g => g.listed!.country))) {
    const all = await gymsIn(country);
    if (signedIn()) return;
    const ids = new Set(due.filter(g => g.listed!.country === country).map(g => g.id));
    for (const g of all) if (ids.has(g.id)) takeGym(g, true);
    update(s => {
      s.gyms = s.gyms.map(g => (ids.has(g.id) ? { ...g, listed: { country, at } } : g));
    });
  }
  settled();
}
