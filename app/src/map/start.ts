// The map program, a script of its own that is fetched when the first map opens. MapLibre draws; the streets come from OpenFreeMap, and nothing else may.
import '../shared/older';
import { Map as Drawn, type GeoJSONSource, LngLatBounds, setWorkerUrl } from 'maplibre-gl';
import { type Around, addressAt, type Reading } from './address';
import COUNTRIES from './countries.json';
import { type Fetched, find as findIn, type Spot } from './find';
import { bare } from './names';
import { type Colours, type Dot, dots, GYMS, SPORT, styleOf, TOWNS } from './style';
import { type Town, townsLike } from './towns';

export type { Dot, Reading, Spot, Town };
export { townsLike };
export type Place = [lat: number, lon: number];
export interface Look {
  /** The middle, when it is known. */
  at?: Place | undefined;
  zoom?: number | undefined;
  /** Otherwise the map begins with this country and looks for this town by its name. */
  country?: string | undefined;
  town?: string | undefined;
  language: string;
  colours: Colours;
  /** The address of the second script. */
  worker: string;
  /** Words for people who don't see the map. */
  label: string;
  /** Gyms to show and tap. */
  gyms?: Dot[] | undefined;
  /** The gyms and sports halls that the map itself knows stand out, and a tap brings the middle there. */
  sports?: boolean | undefined;
}
export interface TheMap {
  middle(): Place;
  zoom(): number;
  closer(by: number): void;
  /** Keeps an element of the page on a place. */
  pin(el: HTMLElement, at: Place): void;
  recolour(c: Colours): void;
  /** The address in the middle. Null from too far away, or where the map says nothing. */
  read(): Reading | null;
  go(at: Place, zoom: number): void;
  /** The whole country. */
  land(country: string): void;
  /** So that all of these are in sight. */
  fit(places: Place[]): void;
  /** Whether a place is on the screen now. */
  shows(at: Place): boolean;
  gyms(all: Dot[]): void;
  end(): void;
}
export interface Said {
  /** The view moved, or the first picture is there. */
  moved(): void;
  ready(): void;
  /** Everything for this view is here, and nothing moves. */
  still?(): void;
  /** Somebody tapped a gym. */
  picked?(id: string): void;
  /** Nothing can be drawn: no connection, or a phone that can't. */
  failed(): void;
}
const HOST = 'https://tiles.openfreemap.org/';
const TILES = `${HOST}planet`;
/** Where the pieces are now: the service renews them every week and says so. */
let pieces: Promise<string> | undefined;
const ask = async (url: string) => {
  if (!url.startsWith(HOST)) throw new Error('elsewhere');
  const r = await fetch(url, { referrerPolicy: 'no-referrer', cache: 'no-store', credentials: 'omit', redirect: 'error' });
  if (!r.ok) throw new Error(String(r.status));
  return r;
};
const get: Fetched = async (z, x, y) => {
  pieces ??= ask(TILES)
    .then(r => r.json())
    .then(o => String(o.tiles[0]));
  pieces.catch(() => {
    pieces = undefined;
  });
  const url = (await pieces).replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
  return (await ask(url)).arrayBuffer();
};
/** A street, a house or a gym by its name, in the town that is typed with it or else around the middle of the map. */
export const find = (text: string, country: string, middle?: Place) => findIn(text, country, middle, get);
/** From here on the map has the numbers of the houses, and people see them. */
export const CLOSE = 16;
/** A pin is good to about 10 m, enough for a door. */
const DIGITS = 4;
/** Asked for in place of anything that isn't at the one host. */
const NOWHERE = 'about:blank';

export function start(box: HTMLElement, look: Look, say: Said): TheMap {
  setWorkerUrl(new URL(look.worker, document.baseURI).href);
  const landOf = (country = ''): [number, number, number] => {
    const [lat, lon, far] = (COUNTRIES as unknown as Record<string, [number, number, number]>)[country] ?? [30, 10, 0];
    // Cities stand in the pieces from step 6 on, and there a middle-sized country is still nearly whole.
    return [lat, lon, far >= 4.5 ? Math.max(far, 6) : far];
  };
  // A town the app knows is found at once, a smaller one by its name in the pieces of the country.
  const [first] = !look.at && look.town ? townsLike(look.town, look.country ?? '', 1) : [];
  const sure = first && first.country === look.country && bare(first.name) === bare(look.town ?? '') ? first.at : undefined;
  const at = look.at ?? sure;
  const [lat, lon, zoom] = at ? [...at, look.at ? (look.zoom ?? 16) : 13] : landOf(look.country);
  let gyms = look.gyms;
  const style = (c: Colours) => styleOf(c, look.language, TILES, { gyms, sports: look.sports });
  const map = new Drawn({
    container: box,
    style: style(look.colours),
    center: [lat, lon].reverse() as Place,
    zoom,
    maxZoom: 19,
    // Pieces drawn larger than they are stay whole, or a city far from the middle would be cut out of what is read.
    zoomLevelsToOverscale: undefined as unknown as number,
    // Turning and tilting only gets people lost here.
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    maxPitch: 0,
    // It would write what the server sends into the page as HTML. The app says it in its own words.
    attributionControl: false,
    maplibreLogo: false,
    // The address of a picture of the map stays out of the page's own.
    hash: false,
    fadeDuration: 0,
    // Nothing is kept on the phone, or the pieces would show where somebody looked.
    transformRequest: url => ({ url: url.startsWith(HOST) ? url : NOWHERE, referrerPolicy: 'no-referrer', cache: 'no-store' }),
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.getCanvas().setAttribute('aria-label', look.label);
  const pins = new Map<HTMLElement, Place>();
  const put = () => {
    for (const [el, at] of pins) {
      const { x, y } = map.project([at[1], at[0]]);
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  };
  map.on('move', () => {
    put();
    say.moved();
  });
  map.on('resize', put);
  /** Tiles that don't come are normal at the edge of a connection. Without a single one there is no map. */
  let drawn = false;
  map.on('error', () => {
    if (!drawn) say.failed();
  });
  map.on('sourcedata', e => {
    if (drawn || !e.tile?.hasData()) return;
    drawn = true;
    say.ready();
  });
  map.on('idle', () => say.still?.());
  const near = (p: { x: number; y: number }) =>
    [
      [p.x - TOUCH, p.y - TOUCH],
      [p.x + TOUCH, p.y + TOUCH],
    ] as [[number, number], [number, number]];
  map.on('click', e => {
    const hits = (...layers: string[]) =>
      map.queryRenderedFeatures(near(e.point), { layers: layers.filter(l => map.getLayer(l)) });
    const [hit] = hits('gym', 'gyms');
    if (hit?.geometry.type === 'Point') {
      const { id } = hit.properties;
      if (id) return say.picked?.(String(id));
      return void map.easeTo({ center: hit.geometry.coordinates as Place, zoom: map.getZoom() + 2, duration: 200 });
    }
    const [hall] = look.sports ? hits(SPORT) : [];
    if (hall?.geometry.type === 'Point')
      map.easeTo({ center: hall.geometry.coordinates as Place, zoom: Math.max(17, map.getZoom()), duration: 200 });
  });
  if (!at && look.town) {
    const town = bare(look.town);
    // Whoever moves the map has found the way without it.
    let own = false;
    map.on('dragstart', () => {
      own = true;
    });
    map.once('idle', () => {
      if (own) return;
      const away = (p: number[]) => Math.hypot(p[0]! - lon, p[1]! - lat);
      const [found] = map
        .querySourceFeatures('map', { sourceLayer: 'place' })
        .flatMap(f => {
          const called = Object.entries(f.properties).some(([k, v]) => /^name(:|$)/.test(k) && bare(String(v)) === town);
          return f.geometry.type === 'Point' && called && /^(city|town|village)$/.test(String(f.properties.class))
            ? [f.geometry.coordinates]
            : [];
        })
        .sort((a, b) => away(a) - away(b));
      if (found) map.jumpTo({ center: found as Place, zoom: 13 });
    });
  }
  return {
    middle() {
      const { lat, lng } = map.getCenter().wrap();
      return [+lat.toFixed(DIGITS), +lng.toFixed(DIGITS)];
    },
    zoom: () => map.getZoom(),
    closer: by => void map.easeTo({ zoom: map.getZoom() + by, duration: 200 }),
    pin(el, at) {
      pins.set(el, at);
      put();
    },
    recolour: c => void map.setStyle(style(c)),
    read() {
      if (map.getZoom() < CLOSE) return null;
      const { lat, lng } = map.getCenter().wrap();
      return addressAt([lat, lng], around(map));
    },
    go: ([lat, lon], zoom) => void map.jumpTo({ center: [lon, lat], zoom }),
    land(country) {
      const [lat, lon, zoom] = landOf(country);
      map.jumpTo({ center: [lon, lat], zoom });
    },
    fit(places) {
      const box = new LngLatBounds();
      for (const [lat, lon] of places) box.extend([lon, lat]);
      if (places.length) map.fitBounds(box, { padding: 48, maxZoom: 15, animate: false });
    },
    shows: ([lat, lon]) => map.getBounds().contains([lon, lat]),
    gyms(all) {
      gyms = all;
      (map.getSource(GYMS) as GeoJSONSource | undefined)?.setData(dots(all));
    },
    end: () => map.remove(),
  };
}
/** A finger is wider than a dot. */
const TOUCH = 14;
/** What the map knows close to its middle. */
function around(map: Drawn): Around {
  const of = (source: string, sourceLayer: string) => map.querySourceFeatures(source, { sourceLayer });
  const points = (source: string, layer: string) =>
    of(source, layer).flatMap(f =>
      f.geometry.type === 'Point'
        ? [{ is: f.properties, at: f.geometry.coordinates, name: String(f.properties.name ?? '') }]
        : [],
    );
  const places = [...points('map', 'place'), ...points(TOWNS, 'place')].filter(p => p.name);
  return {
    numbers: points('map', 'housenumber').map(p => ({ text: String(p.is.housenumber ?? ''), at: p.at })),
    streets: of('map', 'transportation_name').flatMap(f => {
      const { name, class: kind } = f.properties;
      if (!name || f.properties.brunnel === 'tunnel' || /^(motorway|rail|transit|ferry|aerialway)/.test(String(kind))) return [];
      const lines: number[][][] =
        f.geometry.type === 'LineString'
          ? [f.geometry.coordinates]
          : f.geometry.type === 'MultiLineString'
            ? f.geometry.coordinates
            : [];
      return lines.map(line => ({ name: String(name).replace(/\s+/g, ' '), line }));
    }),
    places: places.map(p => ({ name: p.name, kind: String(p.is.class), rank: Number(p.is.rank ?? 99), at: p.at })),
    sports: points('map', 'poi').filter(p => p.is.class === 'sports_centre' && p.name),
  };
}
