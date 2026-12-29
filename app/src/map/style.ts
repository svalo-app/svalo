// What the map looks like: Svalo's own, so that no style, font or picture comes from outside. The names of layers and fields are those of OpenMapTiles.
import type { ExpressionSpecification, FilterSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';

/** The colours, by the end of their names in theme.css: --map-land and so on. */
export const COLOURS = [
  'land',
  'green',
  'water',
  'built',
  'house',
  'edge',
  'road',
  'main',
  'path',
  'rail',
  'text',
  'halo',
] as const;
export type Colours = Record<(typeof COLOURS)[number], string>;

const SOURCE = 'map';
/** The same service, but only the wide pieces: a city stands in them, wherever in it somebody looks. */
export const TOWNS = 'towns';
export const GYMS = 'gyms';
export const SPORT = 'sport';
/** A gym on the map. */
export interface Dot {
  id: string;
  name: string;
  at: [lat: number, lon: number];
}
export const dots = (all: Dot[]) => ({
  type: 'FeatureCollection' as const,
  features: all.map(({ id, name, at: [lat, lon] }) => ({
    type: 'Feature' as const,
    properties: { id, name },
    geometry: { type: 'Point' as const, coordinates: [lon, lat] },
  })),
});
/** Streets and houses are called what their signs say, places as the reader calls them. */
const THERE: ExpressionSpecification = ['get', 'name'];
const FONT = ['Barlow Semi Condensed'];
const is = (field: string, ...values: string[]): ExpressionSpecification => ['in', ['get', field], ['literal', values]];
/** A width that doubles with each step closer from the last pair on, as roads do. */
const wide = (...stops: number[]): ExpressionSpecification =>
  ['interpolate', ['exponential', 1.5], ['zoom'], ...stops] as unknown as ExpressionSpecification;

/** language: the app's own, for places with a name in it. */
export function styleOf(
  c: Colours,
  language: string,
  tiles: string,
  { gyms, sports }: { gyms?: Dot[] | undefined; sports?: boolean | undefined } = {},
): StyleSpecification {
  const name: ExpressionSpecification = ['coalesce', ['get', `name:${language}`], ['get', 'name']];
  const fill = (id: string, layer: string, colour: string, filter?: FilterSpecification, minzoom = 0): LayerSpecification => ({
    id,
    type: 'fill',
    source: SOURCE,
    'source-layer': layer,
    minzoom,
    paint: { 'fill-color': colour },
    ...(filter ? { filter } : {}),
  });
  const line = (
    id: string,
    colour: string,
    width: ExpressionSpecification,
    filter: FilterSpecification,
    { layer = 'transportation', from = 0, dash = undefined as number[] | undefined } = {},
  ): LayerSpecification => ({
    id,
    type: 'line',
    source: SOURCE,
    'source-layer': layer,
    minzoom: from,
    filter,
    layout: dash ? {} : { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': colour, 'line-width': width, ...(dash ? { 'line-dasharray': dash } : {}) },
  });
  const words = (
    id: string,
    layer: string,
    size: number | ExpressionSpecification,
    more: {
      from?: number;
      to?: number;
      filter?: FilterSpecification;
      field?: ExpressionSpecification;
      along?: boolean;
      colour?: string;
    },
  ): LayerSpecification => ({
    id,
    type: 'symbol',
    source: SOURCE,
    'source-layer': layer,
    minzoom: more.from ?? 0,
    maxzoom: more.to ?? 24,
    ...(more.filter ? { filter: more.filter } : {}),
    layout: {
      'text-field': more.field ?? name,
      'text-font': FONT,
      'text-size': size,
      'text-max-width': 8,
      ...(more.along ? { 'symbol-placement': 'line' as const } : {}),
      ...(layer === 'place' || layer === 'poi'
        ? { 'symbol-sort-key': ['coalesce', ['get', 'rank'], 99] as ExpressionSpecification }
        : {}),
    },
    paint: { 'text-color': more.colour ?? c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.5 },
  });
  /** What the map itself knows as a gym or a sports hall, and the wide pieces, which are only read. */
  const hall: LayerSpecification[] = [
    {
      id: SPORT,
      type: 'symbol',
      source: SOURCE,
      'source-layer': 'poi',
      minzoom: 14,
      filter: ['all', is('class', 'sports_centre'), ['has', 'name']],
      layout: {
        'text-field': ['concat', '● ', THERE],
        'text-font': FONT,
        'text-size': 14,
        'text-max-width': 9,
        'symbol-sort-key': ['coalesce', ['get', 'rank'], 999],
      },
      paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 2 },
    },
    {
      id: TOWNS,
      type: 'circle',
      source: TOWNS,
      'source-layer': 'place',
      minzoom: 15,
      paint: { 'circle-radius': 1, 'circle-opacity': 0 },
    },
  ];
  const several: ExpressionSpecification = ['has', 'point_count'];
  const own: LayerSpecification[] = [
    {
      id: 'gyms',
      type: 'circle',
      source: GYMS,
      filter: several,
      paint: { 'circle-radius': 17, 'circle-color': c.text, 'circle-stroke-color': c.halo, 'circle-stroke-width': 2 },
    },
    {
      id: 'gyms-number',
      type: 'symbol',
      source: GYMS,
      filter: several,
      layout: {
        'text-field': ['to-string', ['get', 'point_count']],
        'text-font': FONT,
        'text-size': 15,
        'text-allow-overlap': true,
      },
      paint: { 'text-color': c.halo },
    },
    {
      id: 'gym',
      type: 'circle',
      source: GYMS,
      filter: ['!', several],
      paint: { 'circle-radius': 9, 'circle-color': c.text, 'circle-stroke-color': c.halo, 'circle-stroke-width': 3 },
    },
    {
      id: 'gym-name',
      type: 'symbol',
      source: GYMS,
      minzoom: 10,
      filter: ['!', several],
      layout: {
        'text-field': THERE,
        'text-font': FONT,
        'text-size': 15,
        'text-anchor': 'top',
        'text-offset': [0, 0.9],
        'text-max-width': 9,
      },
      paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 2 },
    },
  ];
  const BIG = ['motorway', 'trunk', 'primary'];
  const MIDDLE = ['secondary', 'tertiary'];
  const SMALL = ['minor', 'service', 'busway', 'raceway'];
  const streets = wide(12, 0.5, 14, 3, 17, 14, 20, 48);
  const streetEdges = wide(12, 0.5, 14, 4.5, 17, 16, 20, 51);
  const middle = wide(8, 0.6, 12, 2.5, 15, 8, 17, 18, 20, 60);
  const middleEdges = wide(8, 0.6, 12, 4, 15, 10, 17, 20.5, 20, 63);
  const big = wide(5, 0.6, 9, 2, 12, 4, 15, 10, 17, 22, 20, 70);
  const bigEdges = wide(5, 0.6, 9, 3, 12, 6, 15, 12.5, 17, 25, 20, 73);
  return {
    version: 8,
    sources: {
      [SOURCE]: { type: 'vector', url: tiles },
      ...(sports ? { [TOWNS]: { type: 'vector' as const, url: tiles, maxzoom: 10 } } : {}),
      ...(gyms
        ? { [GYMS]: { type: 'geojson' as const, data: dots(gyms), cluster: true, clusterRadius: 36, clusterMaxZoom: 15 } }
        : {}),
    },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': c.land } },
      fill(
        'built',
        'landuse',
        c.built,
        is('class', 'residential', 'suburb', 'neighbourhood', 'commercial', 'industrial', 'retail'),
      ),
      fill('green', 'landcover', c.green, is('class', 'wood', 'grass')),
      fill('park', 'park', c.green),
      fill('pitch', 'landuse', c.green, is('class', 'pitch', 'cemetery', 'stadium')),
      fill('water', 'water', c.water, ['!=', ['get', 'brunnel'], 'tunnel']),
      line('stream', c.water, wide(8, 0.5, 14, 2, 20, 20), ['!=', ['get', 'brunnel'], 'tunnel'], { layer: 'waterway' }),
      fill('house', 'building', c.house, undefined, 13),
      line('border', c.rail, wide(0, 0.6, 10, 2), ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]], {
        layer: 'boundary',
      }),
      line('path', c.path, wide(14, 0.8, 17, 2, 20, 8), is('class', 'path', 'track'), { from: 14, dash: [2, 1.5] }),
      line('street-edge', c.edge, streetEdges, is('class', ...SMALL), { from: 12 }),
      line('middle-edge', c.edge, middleEdges, is('class', ...MIDDLE), { from: 8 }),
      line('big-edge', c.edge, bigEdges, is('class', ...BIG), { from: 5 }),
      line('street', c.road, streets, is('class', ...SMALL), { from: 12 }),
      line('middle', c.road, middle, is('class', ...MIDDLE), { from: 8 }),
      line('big', c.main, big, is('class', ...BIG), { from: 5 }),
      line('rail', c.rail, wide(10, 0.5, 14, 1.2, 20, 5), ['all', is('class', 'rail', 'transit'), ['!', ['has', 'service']]], {
        from: 10,
        dash: [4, 2],
      }),
      words('number', 'housenumber', 11, { from: 17, field: ['get', 'housenumber'], colour: c.path }),
      words('street-name', 'transportation_name', wide(13, 11, 20, 18), { field: THERE, from: 13, along: true }),
      words('thing', 'poi', 12, { field: THERE, from: 16 }),
      words('part', 'place', 13, { from: 11, to: 17, filter: is('class', 'suburb', 'quarter', 'neighbourhood', 'hamlet') }),
      words('town', 'place', wide(5, 12, 14, 18), { from: 3, to: 15, filter: is('class', 'city', 'town', 'village') }),
      words('country', 'place', 13, { to: 6, filter: is('class', 'country') }),
      ...(sports ? hall : []),
      ...(gyms ? own : []),
    ],
  };
}
