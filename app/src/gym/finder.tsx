// Searching for a place on the map: towns from the list inside the app, then streets, houses and gyms from the pieces of map around a town.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Spot, TheMap, Town } from '../map/start';
import { S } from '../shared/store';
import { script } from './GymMap';

/** From here on the middle of the map is a place somebody chose, and not only a country. */
export const NEAR = 11;
/** A word is typed in less time than this between two letters. */
const PAUSE = 500;
export interface Found {
  towns: Town[];
  spots: Spot[];
  /** none: the map knows nothing by that name. */
  state: 'idle' | 'busy' | 'none' | 'offline';
}
const NOTHING: Found = { towns: [], spots: [], state: 'idle' };

/** What fits the typed words. Only where the map is allowed. */
export function usePlaces(text: string, map: { current: TheMap | null }, country: string, most = 3): Found {
  const [found, set] = useState(NOTHING);
  const turn = useRef(0);
  useEffect(() => {
    const mine = ++turn.current;
    const now = (o: Found) => mine === turn.current && set(o);
    if (!S.settings.maps || text.trim().length < 2) return void now(NOTHING);
    let towns: Town[] = [];
    script()
      .then(m => {
        towns = m.townsLike(text, country, most);
        now({ towns, spots: [], state: 'busy' });
      })
      .catch(() => now({ ...NOTHING, state: 'offline' }));
    const wait = setTimeout(async () => {
      try {
        const m = await script();
        const middle = map.current && map.current.zoom() >= NEAR ? map.current.middle() : undefined;
        const spots = await m.find(text, country, middle);
        now({ towns, spots, state: towns.length || spots.length ? 'idle' : 'none' });
      } catch {
        now({ towns, spots: [], state: towns.length ? 'idle' : 'offline' });
      }
    }, PAUSE);
    return () => {
      clearTimeout(wait);
      turn.current++;
    };
  }, [text, country]);
  return found;
}
export const Places = ({ found, town, spot }: { found: Found; town: (o: Town) => void; spot: (o: Spot) => void }) => (
  <ul class="rows">
    {found.towns.map(o => (
      <li key={`${o.name}${o.at}`}>
        <button type="button" class="row-main town" onClick={() => town(o)}>
          <b>{o.name}</b>
          <small>{o.country.toUpperCase()}</small>
        </button>
      </li>
    ))}
    {found.spots.map(o => (
      <li key={`${o.name}${o.at}`}>
        <button type="button" class="row-main town spot" onClick={() => spot(o)}>
          <b>{o.name}</b>
          <small>{o.town}</small>
        </button>
      </li>
    ))}
  </ul>
);
