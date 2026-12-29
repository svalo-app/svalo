// Where a gym is, on a map. The pieces of map come from OpenFreeMap, which so learns which area somebody looks at: asked once before the first one, and nothing is fetched before.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { themeColour } from '../body/colours';
import { languageNow, t } from '../i18n/i18n';
import { gymName } from '../i18n/names';
import type { Look, Said, Spot, TheMap, Town } from '../map/start';
import type { Colours } from '../map/style';
import { darkNow } from '../shared/accent';
import { go } from '../shared/nav';
import { S, say, update } from '../shared/store';
import { Bar, Icon, IconButton } from '../shared/ui';
import { confirm, edit } from './edits';
import type { Address, Doubt, Gym } from './gym';
import { mapLink, whereIs } from './places';
import { doubtAt } from './shared';

/** Packed by tools/build.mjs, which puts a fingerprint in the names. */
declare const __MAP__: { script: string; worker: string };
type Script = {
  start(box: HTMLElement, look: Look, say: Said): TheMap;
  townsLike(text: string, country: string, most?: number): Town[];
  find(text: string, country: string, middle?: [number, number]): Promise<Spot[]>;
};
export const script = (): Promise<Script> => import(new URL(__MAP__.script, document.baseURI).href);

/** Where a pin on the entrance and one on the wrong street look different. */
export const CLOSE = 16;
const PAGES = [
  ['OpenFreeMap', 'https://openfreemap.org'],
  ['© OpenMapTiles', 'https://openmaptiles.org'],
  ['© OpenStreetMap', 'https://www.openstreetmap.org/copyright'],
] as const;

/** Every colour of the map from theme.css, by its name there. */
const colours = (): Colours => {
  const c = (name: keyof Colours) => themeColour(`--map-${name}`);
  return {
    land: c('land'),
    green: c('green'),
    water: c('water'),
    built: c('built'),
    house: c('house'),
    edge: c('edge'),
    road: c('road'),
    main: c('main'),
    path: c('path'),
    rail: c('rail'),
    text: c('text'),
    halo: c('halo'),
  };
};
/** Another gym in the same town whose place is known is a better start than the whole country. */
export const neighbour = (a: Address | undefined) => {
  const all = S.gyms.filter(o => o.at);
  if (a) return all.find(o => o.address?.town === a.town && o.address.country === a.country)?.at;
  // Without an address, most people's gyms are in one town.
  return (all.find(o => o.id === S.gymId) ?? all[0])?.at;
};

const allow = () =>
  update(s => {
    s.settings.maps = true;
  });
/** Before the first map of all. */
export function AskMap() {
  return (
    <section class="question">
      <p>{t('gym.map_ask')}</p>
      <button type="button" class="btn main" onClick={allow}>
        {t('gym.map_show')}
      </button>
    </section>
  );
}
export type MapState = 'loading' | 'ready' | 'failed';
type Start = Pick<Look, 'at' | 'zoom' | 'country' | 'town' | 'gyms' | 'sports'>;
/** The streets, with whatever a screen lays on them. Only drawn after the yes. */
export function Streets({
  start,
  map,
  still,
  moved,
  picked,
  failed,
  corner,
  children,
}: {
  /** Where it begins. Read once. */
  start: () => Start;
  map: { current: TheMap | null };
  still?: () => void;
  moved?: () => void;
  picked?: (id: string) => void;
  /** Whether there is no map after all. */
  failed?: (yes: boolean) => void;
  /** One more button beside those for closer and further. */
  corner?: ComponentChildren;
  children?: (state: MapState) => ComponentChildren;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<MapState>('loading');
  const [round, again] = useState(0);
  const dark = darkNow();
  // The map lives longer than one drawing of the screen, so it calls the newest of these.
  const told = useRef({ still, moved, picked, failed });
  told.current = { still, moved, picked, failed };
  useEffect(() => {
    let gone = false;
    setState('loading');
    // A connection that hangs says nothing by itself.
    const late = setTimeout(() => setState(s => (s === 'loading' ? 'failed' : s)), 20_000);
    script()
      .then(({ start: begin }) => {
        if (gone || !box.current) return;
        map.current = begin(
          box.current,
          { ...start(), language: languageNow(), colours: colours(), worker: __MAP__.worker, label: t('gym.map') },
          {
            moved: () => told.current.moved?.(),
            ready: () => setState('ready'),
            failed: () => setState('failed'),
            still: () => told.current.still?.(),
            picked: id => told.current.picked?.(id),
          },
        );
        told.current.moved?.();
      })
      .catch(() => !gone && setState('failed'));
    return () => {
      gone = true;
      clearTimeout(late);
      map.current?.end();
      map.current = null;
    };
  }, [round]);
  useEffect(() => told.current.failed?.(state === 'failed'), [state]);
  useEffect(() => map.current?.recolour(colours()), [dark]);
  return (
    <div class="map" aria-busy={state === 'loading'}>
      <div class="map-box" ref={box} />
      {children?.(state)}
      {state === 'failed' && (
        <div class="map-says">
          <p>{t('gym.map_failed')}</p>
          <button type="button" class="btn" onClick={() => again(round + 1)}>
            {t('invite.again')}
          </button>
        </div>
      )}
      {state !== 'failed' && (
        <div class="map-zoom">
          <IconButton icon="plus" label={t('gym.map_closer')} onClick={() => map.current?.closer(1)} />
          <IconButton icon="minus" label={t('gym.map_wider')} onClick={() => map.current?.closer(-1)} />
          {corner}
        </div>
      )}
      <p class="map-by">
        {PAGES.map(([name, url]) => (
          <a key={name} href={url} target="_blank" rel="noreferrer">
            {name}
          </a>
        ))}
      </p>
    </div>
  );
}
/** Where a shared gym is, for everyone who wants to get there. Changing it is a screen of its own: Place.tsx. */
export function GymMapScreen({ id }: { id: string }) {
  const g = S.gyms.find(o => o.id === id);
  if (!g) return null;
  const doubt = doubtAt(g, { field: 'at' });
  const pinned = !!(g.at || doubt?.to);
  return (
    <div class="screen">
      <Bar title={gymName(g)} sub={whereIs(g)} />
      {S.settings.maps && pinned ? (
        <OnMap key={String(g.at)} g={g} doubt={doubt} />
      ) : (
        <main class="scroll pad">
          {pinned && <AskMap />}
          <Ways g={g} />
        </main>
      )}
    </div>
  );
}
function Ways({ g }: { g: Gym }) {
  return (
    <>
      <MapApp g={g} />
      <button type="button" class="btn wide" onClick={() => go({ at: 'gymPlace', id: g.id })}>
        {t('gym.where_edit')}
      </button>
    </>
  );
}
function OnMap({ g, doubt }: { g: Gym; doubt: Doubt | undefined }) {
  const there = useRef<HTMLSpanElement>(null);
  const other = useRef<HTMLSpanElement>(null);
  const map = useRef<TheMap | null>(null);
  const said = doubt?.to as Gym['at'] | null | undefined;
  const put = () => {
    if (there.current && g.at) map.current?.pin(there.current, g.at);
    if (other.current && said) map.current?.pin(other.current, said);
  };
  // The map moves the pins by itself; it only has to know where they belong.
  useEffect(put);
  return (
    <>
      <Streets start={() => ({ at: g.at ?? said ?? undefined, zoom: CLOSE })} map={map} still={put}>
        {state =>
          state === 'ready' && (
            <>
              {g.at && (
                <span class="map-at" ref={there}>
                  <Pin />
                </span>
              )}
              {said && (
                <span class="map-at said" ref={other}>
                  <Pin />
                </span>
              )}
            </>
          )
        }
      </Streets>
      <footer class="map-foot">
        {doubt && (
          <section class="question">
            <p>{t(said ? 'gym.pin_other' : 'gym.pin_none')}</p>
            <div class="pair">
              <button type="button" class="btn" onClick={() => edit(g.id, 'at', '', said ?? null)}>
                {t('gym.right')}
              </button>
              <button type="button" class="btn" onClick={() => confirm(g.id, doubt)}>
                {t('gym.wrong')}
              </button>
            </div>
          </section>
        )}
        <Ways g={g} />
      </footer>
    </>
  );
}
/** Its point is the bottom middle. */
export const Pin = () => (
  <svg viewBox="0 0 32 42" aria-hidden="true">
    <path d="M16 41C7 28 2 22 2 15a14 14 0 0 1 28 0c0 7-5 13-14 26Z" />
    <circle cx="16" cy="15" r="5" />
  </svg>
);
/** Android doesn't tell a page that no app takes a "geo:" link. When this page is still in front a moment later, none did. A slow one only finds an offer nobody needs. */
function orOnTheWeb(g: Gym) {
  let away = false;
  const left = () => {
    away = true;
  };
  addEventListener('blur', left);
  document.addEventListener('visibilitychange', left);
  setTimeout(() => {
    removeEventListener('blur', left);
    document.removeEventListener('visibilitychange', left);
    if (!away) say(t('gym.no_map'), () => void open(mapLink(g, false), '_blank'), t('gym.map_web'));
  }, 1500);
}
/** The map app of the phone, or a page of OpenStreetMap. */
function MapApp({ g }: { g: Gym }) {
  const map = mapLink(g);
  return map ? (
    <a class="line" href={map} target="_blank" rel="noreferrer" onClick={() => map.startsWith('geo:') && orOnTheWeb(g)}>
      <span>{t('gym.map_app')}</span>
      <Icon name="next" />
    </a>
  ) : null;
}
