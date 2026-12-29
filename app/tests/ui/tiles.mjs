// A made-up OpenFreeMap: one town with a river, a park, a grid of streets and houses, written as the real service writes its pieces of map.

import { execFile } from 'node:child_process';
import { GeoJSONVT } from '@maplibre/geojson-vt';
import { fromGeojsonVt } from '@maplibre/vt-pbf';

export const HOST = 'https://tiles.openfreemap.org';
/** The middle of the made-up town, [lat, lon]. */
export const TOWN = [49.2, 16.6];
const [LAT, LON] = TOWN;
const f = (type, coordinates, properties) => ({ type: 'Feature', geometry: { type, coordinates }, properties });
const box = (x, y, w, h) => [
  [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
    [x, y],
  ],
];
const at = (x, y) => [LON + x * 0.0015, LAT + y * 0.001];
const steps = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6];
const layers = town => ({
  place: [
    f('Point', [LON, LAT], { class: 'town', name: town, 'name:cs': town, rank: 5 }),
    f('Point', at(3.5, 2.5), { class: 'suburb', name: 'Horní', rank: 9 }),
  ],
  water: [f('Polygon', box(LON - 0.03, LAT - 0.0052, 0.06, 0.0007), { class: 'river' })],
  landcover: [f('Polygon', box(...at(-3, 1), 0.003, 0.002), { class: 'grass' })],
  landuse: [f('Polygon', box(LON - 0.02, LAT - 0.02, 0.04, 0.04), { class: 'residential' })],
  transportation: steps.flatMap(n => [
    f('LineString', [at(n, -7), at(n, 7)], { class: n ? (n % 3 ? 'minor' : 'tertiary') : 'primary' }),
    f('LineString', [at(-7, n), at(7, n)], { class: n % 2 ? 'minor' : 'path' }),
  ]),
  transportation_name: steps.map(n => f('LineString', [at(-7, n), at(7, n)], { class: 'minor', name: `Příkladná ${n + 7}` })),
  building: steps.flatMap(x => steps.map(y => f('Polygon', box(...at(x + 0.25, y + 0.25), 0.0007, 0.0004), {}))),
  housenumber: steps.flatMap(x => steps.map(y => f('Point', at(x + 0.45, y + 0.45), { housenumber: `${(x + 7) * 13 + y}` }))),
  poi: [f('Point', at(0.5, 0.4), { class: 'sports_centre', name: 'Fitness MadeUp', rank: 1 })],
});
/** Answers instead of the service. Gives the list of what was asked, with the headers that say who asks. */
export async function mapFrom(page, { town = 'Vzorov', more = {} } = {}) {
  const asked = [];
  const cut = Object.fromEntries(
    Object.entries(layers(town)).map(([name, features]) => [
      name,
      new GeoJSONVT({ type: 'FeatureCollection', features }, { maxZoom: 14, indexMaxZoom: 5, extent: 4096, buffer: 64 }),
    ]),
  );
  const headers = { 'access-control-allow-origin': '*' };
  await page.context().route(`${HOST}/**`, async route => {
    const r = route.request();
    asked.push({ url: r.url(), headers: await r.allHeaders() });
    const path = new URL(r.url()).pathname;
    if (path === '/planet')
      return route.fulfill({
        headers,
        json: {
          tilejson: '3.0.0',
          tiles: [`${HOST}/planet/20261220_made_up/{z}/{x}/{y}.pbf`],
          minzoom: 0,
          maxzoom: 14,
          attribution: '<img src=x onerror="window.hurt=1"><a href="https://example.com">Somebody</a>',
          vector_layers: [],
          ...more,
        },
      });
    const [, z, x, y] = /(\d+)\/(\d+)\/(\d+)\.pbf$/.exec(path).map(Number);
    const here = Object.fromEntries(
      Object.entries(cut).flatMap(([k, v]) => (v.getTile(z, x, y) ? [[k, v.getTile(z, x, y)]] : [])),
    );
    await route.fulfill({
      headers,
      contentType: 'application/x-protobuf',
      body: Buffer.from(fromGeojsonVt(here, { version: 2 })),
    });
  });
  return asked;
}
/** The real service, asked by curl: a browser here may have no way out. Gives what was asked and how large the answers were. */
export async function realMap(page) {
  const asked = [];
  await page.context().route(`${HOST}/**`, async route => {
    const url = route.request().url();
    const body = await new Promise((done, fail) =>
      execFile('curl', ['-sSf', '-m', '20', '--compressed', url], { encoding: 'buffer', maxBuffer: 2 ** 26 }, (e, out) =>
        e ? fail(e) : done(out),
      ),
    ).catch(() => null);
    asked.push([url, body?.length ?? -1]);
    if (!body) return route.abort();
    await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, body });
  });
  return asked;
}
/** What the websites allow a page, with the one address more that the map needs. */
export const RULES = `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' ${HOST}; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;
/** Opens the app again with these rules on every file, as the websites send them. Gives what the browser refused. */
export async function under(page, rules) {
  const { origin } = new URL(page.url());
  await page.route(`${origin}/**`, async route => {
    const r = await route.fetch();
    await route.fulfill({ response: r, headers: { ...r.headers(), 'content-security-policy': rules } });
  });
  const refused = [];
  page.on('console', m => /Content Security Policy/i.test(m.text()) && refused.push(m.text()));
  await page.reload();
  return refused;
}
