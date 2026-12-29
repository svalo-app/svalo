// The gyms of a country as the server listed them, kept while the app is open, so that Back from a gym leads to the same list and the map can show them.
import { S } from '../shared/store';
import { onNewPerson } from '../sync/account';
import type { SharedGym } from '../sync/types';
import type { Countries } from './list';

export interface Had {
  all: Countries['countries'];
  country: string;
  gyms: SharedGym[];
  text: string;
  /** The gyms of the other countries, asked for once a search finds nothing in this one. */
  rest?: SharedGym[] | undefined;
  /** Where the map was left. */
  view?: { at: [number, number]; zoom: number } | undefined;
}
let had: Had | null = null;
onNewPerson(() => {
  had = null; // perhaps at another server, which does not know these
});
export const listed = () => had;
/** The list is asked for anew, for example because somebody was hidden. */
export const forgetListed = () => {
  had = null;
};
export const keepListed = (o: Partial<Had>) => {
  had = { ...(had ?? { all: {}, country: '', gyms: [], text: '' }), ...o };
};
/** Every shared gym this phone has heard of, each once. */
export function known(): SharedGym[] {
  const list = had?.gyms ?? [];
  const ids = new Set(list.map(g => g.id));
  return [...list, ...S.gyms.filter(g => !g.private && !ids.has(g.id)).map(g => ({ ...g, rev: g.rev ?? 0, removed: false }))];
}
