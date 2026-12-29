// The map of a gym: what it may ask for, what it keeps, and how it looks. What is seen of it is in tests/ui/gyms.mjs.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { L } from './app.mjs';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const { COLOURS, styleOf } = L;
const some = Object.fromEntries(COLOURS.map(c => [c, '#123456']));

test('the style is sound, and names no address but the one it is given', () => {
  const style = styleOf(some, 'cs', 'https://tiles.example/planet');
  assert.deepEqual(validateStyleMin(style), []);
  assert.deepEqual([style.glyphs, style.sprite], [undefined, undefined], 'letters are drawn from the app’s own font');
  assert.deepEqual(JSON.stringify(style).match(/https?:[^"]+/g), ['https://tiles.example/planet']);
});
test('one service, named in one place', () => {
  const files = readdirSync(new URL('../src', import.meta.url), { recursive: true }).filter(f => /\.tsx?$/.test(f));
  const naming = files.filter(f => read(`src/${f}`).includes('tiles.openfreemap.org'));
  // Windows names it map\start.ts
  assert.deepEqual(
    naming.map(f => f.replaceAll('\\', '/')),
    ['map/start.ts'],
  );
});
test('nothing of the map stands in the app itself', () => {
  // Only types come from there: the map is a script of its own, fetched when one is opened.
  for (const f of ['GymMap', 'Place', 'FindGym', 'share']) {
    const own = read(`src/gym/${f}.tsx`);
    for (const line of own.split('\n').filter(l => /from '(\.\.\/map\/|maplibre)/.test(l)))
      assert.match(line, /^import type /, f);
    assert.doesNotMatch(own, /preconnect/i);
  }
  assert.doesNotMatch(read('src/map/start.ts'), /Geolocate|geolocation|AttributionControl|addProtocol/);
});
test('nobody is ever asked where the phone is', () => {
  const files = readdirSync(new URL('../src', import.meta.url), { recursive: true }).filter(f => /\.tsx?$/.test(f));
  for (const f of files) assert.doesNotMatch(read(`src/${f}`), /geolocation|Geolocat|getCurrentPosition|watchPosition/, f);
  assert.doesNotMatch(read('android/app/src/main/AndroidManifest.xml'), /ACCESS_(FINE|COARSE)_LOCATION/);
});
test('every colour of the map has one for light and for dark', () => {
  const css = read('src/theme.css');
  for (const c of COLOURS) assert.equal(css.split(`--map-${c}:`).length - 1, 3, c);
});
test('every country has a place to begin with, inside the world', () => {
  const at = JSON.parse(read('src/map/countries.json'));
  const missing = L.gymPlaces.COUNTRIES.filter(c => !at[c]);
  // Without one the map begins with the whole world.
  assert.deepEqual(missing, []);
  for (const [c, [lat, lon, zoom]] of Object.entries(at))
    assert.ok(Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && zoom >= 1 && zoom <= 10, c);
});
test('the yes to maps stays on this phone', () => {
  const s = L.fresh();
  s.settings.maps = true;
  const [device, me] = ['device', 'settings'].map(kind => L.split(s).find(r => r.kind === kind).body);
  assert.equal(device.maps, true);
  assert.ok(!('maps' in me));
});
test('a code for the wall holds no pin', () => {
  const g = { id: 'x', name: 'Fitness MadeUp', private: false, answers: {}, bars: [], empty: {}, ratio: {}, rev: 1 };
  assert.equal(L.gymWall.wallCode({ ...g, at: [49.2, 16.6] }), L.gymWall.wallCode(g));
});

// The address of a pin. One degree of latitude is 111 km, so 0.0001 is 11 m.
const { addressAt } = L.mapAddress;
const HERE = [49.2, 16.6];
const near = (north, east = 0) => [HERE[1] + east / 72_740, HERE[0] + north / 111_320];
const street = (name, north) => ({ name, line: [near(north, -100), near(north, 100)] });
const BRNO = { name: 'Brno', kind: 'city', rank: 7, at: near(1500) };
const around = more => ({ numbers: [], streets: [street('Horní', -20)], places: [BRNO], sports: [], ...more });
test('the address of a pin: the nearest number, the street beside it and the town', () => {
  const m = around({
    numbers: [
      { text: '728/11', at: near(8) },
      { text: '99', at: near(60) },
    ],
    streets: [street('Horní', -20), street('Rovná', 45), street('Daleká', 140)],
    sports: [{ name: 'Fitness MadeUp', at: near(5, 5) }],
  });
  assert.deepEqual(addressAt(HERE, m), {
    street: 'Horní 728/11',
    town: 'Brno',
    country: 'cz',
    others: ['Rovná 728/11', 'Daleká 728/11'],
    name: 'Fitness MadeUp',
  });
});
test('the address of a pin: a number far away is somebody else’s, and a part of a city is not the town', () => {
  const suburb = { name: 'Zábrdovice', kind: 'suburb', rank: 12, at: near(10) };
  const a = addressAt(HERE, around({ numbers: [{ text: '5', at: near(50) }], places: [suburb, BRNO] }));
  assert.deepEqual([a.street, a.town], ['Horní', 'Brno']);
  assert.equal(addressAt(HERE, around({ streets: [street('Horní', 160)] })).street, '');
});
test('the address of a pin: a village without street names, and a number before the street', () => {
  const village = { name: 'Lhota', kind: 'village', rank: 13, at: near(100) };
  const a = addressAt(HERE, around({ numbers: [{ text: 'ev. 12', at: near(3) }], streets: [], places: [village, BRNO] }));
  assert.deepEqual([a.street, a.town], ['Lhota 12', 'Lhota']);
  const [lat, lon] = [51.507, -0.128];
  const there = (n, e) => [lon + e / 69_290, lat + n / 111_320];
  const london = addressAt([lat, lon], {
    numbers: [{ text: '10', at: there(3, 0) }],
    streets: [{ name: 'Whitehall', line: [there(-10, -50), there(-10, 50)] }],
    places: [{ name: 'London', kind: 'city', rank: 1, at: there(0, 0) }],
    sports: [],
  });
  assert.deepEqual([london.street, london.country], ['10 Whitehall', 'gb']);
  assert.equal(addressAt([0, -30], { numbers: [], streets: [], places: [], sports: [] }), null);
});
test('towns: found by the first letters in any of their names, the own country first, then the large ones', () => {
  const { townsLike } = L.mapTowns;
  const names = (text, country = 'cz') => townsLike(text, country).map(o => `${o.name} ${o.country}`);
  assert.equal(names('brno')[0], 'Brno cz');
  assert.equal(names('BRAT')[0], 'Bratislava sk');
  assert.equal(names('kosice')[0], 'Košice sk');
  assert.equal(names('vied', 'sk')[0], 'Viedeň at');
  assert.equal(names('london')[0], 'London gb');
  assert.deepEqual(names('b'), []);
  assert.deepEqual(names('qqqq'), []);
});
test('towns: every one lies inside the world, in a country the app knows, and the country of a point is right', () => {
  const all = JSON.parse(read('src/map/towns.json'));
  for (const [country, list] of Object.entries(all)) {
    assert.ok(L.gymPlaces.COUNTRIES.includes(country), country);
    for (const one of list.split(';')) {
      const [name, lat, lon, ...more] = one.split(',');
      assert.ok(name && !more.length && Math.abs(lat) <= 9000 && Math.abs(lon) <= 18000, `${country}: ${one}`);
    }
  }
  const { countryAt } = L.mapTowns;
  assert.equal(countryAt([48.146, 17.107], 'Bratislava'), 'sk');
  assert.equal(countryAt([48.208, 16.372]), 'at');
  assert.equal(countryAt([49.195, 16.608]), 'cz');
});
test('countries: found by the beginning of a word in the reader’s language or in English, the likely ones before anybody types', () => {
  const { countriesLike, COUNTRIES } = L.gymPlaces;
  assert.deepEqual(countriesLike('', COUNTRIES, ['cz', 'sk', 'cz', '', 'xx']), ['cz', 'sk']);
  assert.equal(countriesLike('slova', COUNTRIES, [])[0], 'sk');
  assert.ok(countriesLike('kingdom', COUNTRIES, []).includes('gb'), 'a word in the middle of a name');
  assert.ok(countriesLike('at', COUNTRIES, []).includes('at'), 'two letters');
  assert.deepEqual(countriesLike('qqq', COUNTRIES, []), []);
});
test('the address of a pin: what is east or west counts like north, and the order in the map does not matter', () => {
  const m = around({
    numbers: [
      { text: '9', at: near(0, 30) },
      { text: '7', at: near(0, -10) },
    ],
    streets: [street('Daleká', 140), street('Rovná', 45), street('Horní', -20)],
  });
  const a = addressAt(HERE, m);
  assert.deepEqual([a.street, a.others], ['Horní 7', ['Rovná 7', 'Daleká 7']]);
  assert.equal(addressAt(HERE, around({ numbers: [{ text: '9', at: near(0, 50) }] })).street, 'Horní');
});
test('the address of a pin: a large city reaches further than a small one', () => {
  const town = { name: 'Lhota', kind: 'town', rank: 9, at: near(3000) };
  const city = rank => ({ name: 'Velké', kind: 'city', rank, at: near(-13_000) });
  const name = rank => addressAt(HERE, around({ places: [town, city(rank)] })).town;
  // 3,000 / 2,500 = 1.2 against 13,000 / 9,000 = 1.44, and for a large one 13,000 / (9,000 x 1.8) = 0.8
  assert.deepEqual([name(4), name(5)], ['Velké', 'Lhota']);
});
test('towns: a small one called exactly like that passes larger ones, and distances are right in the north too', () => {
  const { townsLike, kmBetween } = L.mapTowns;
  assert.equal(townsLike('most', 'cz')[0].name, 'Most');
  assert.equal(townsLike('vie', '')[0].name, 'Vienna');
  assert.ok(Math.abs(kmBetween([49.195, 16.608], [50.075, 14.437]) - 186) < 2, 'Brno to Prague');
  assert.ok(Math.abs(kmBetween([60, 10], [60, 11]) - 55.7) < 0.5);
});
test('countries: the ones that begin with the word come first, then by name', () => {
  const { countriesLike, countryName, COUNTRIES } = L.gymPlaces;
  const found = countriesLike('united', COUNTRIES, []).map(countryName);
  assert.deepEqual(
    found,
    [...found].sort((a, b) => a.localeCompare(b)),
  );
  // "Guinea" stands inside Equatorial Guinea and Papua New Guinea.
  const guinea = countriesLike('guinea', COUNTRIES, []);
  assert.deepEqual([guinea.slice(0, 2), guinea.includes('gq'), guinea.includes('pg')], [['gn', 'gw'], true, true]);
});

test('a search is taken apart into the street, the number and the town', () => {
  const { parts, whereTo } = L.mapFind;
  assert.deepEqual(parts('Vzorová 13'), { street: 'Vzorová', number: '13' });
  assert.deepEqual(parts('Vzorová 7079/13 a'), { street: 'Vzorová', number: '7079/13a' });
  assert.deepEqual(parts('5. května 8'), { street: '5. května', number: '8' });
  assert.deepEqual(parts('17. listopadu'), { street: '17. listopadu', number: '' });
  assert.deepEqual(parts('12 Rue Modèle'), { street: 'Rue Modèle', number: '12' });
  const to = (text, middle) => {
    const o = whereTo(text, 'cz', middle);
    return o && [o.rest.trim(), o.town.name, o.town.country];
  };
  assert.deepEqual(to('Vzorová 13, Prešov'), ['Vzorová 13', 'Prešov', 'sk']);
  assert.deepEqual(to('vzorova 13 presov'), ['vzorova 13', 'Prešov', 'sk']);
  assert.deepEqual(to('Brno Vzorová'), ['Vzorová', 'Brno', 'cz']);
  assert.equal(to('Vzorová 13'), null, 'nobody knows in which town');
  assert.deepEqual(to('Vzorová 13', [49, 16]), ['Vzorová 13', '', '']);
});
test('a house belongs to its own street, also when one with the same number stands beside another', () => {
  const { houseOn } = L.mapFind;
  const line = lon => [48.99, 48.991, 48.992].map(lat => [lat, lon]);
  const all = [
    {
      halls: [],
      streets: [
        { name: 'Vzorová', line: line(21.27) },
        { name: 'Jiná', line: line(21.2712) },
      ],
      numbers: [
        // Right beside the other street, and nearer to ours than the house that is meant.
        { text: '100/13', at: [48.9905, 21.2711] },
        { text: '200/13', at: [48.992, 21.2714] },
      ],
    },
  ];
  assert.equal(houseOn('Jiná', '13', all).text, '100/13');
  assert.equal(houseOn('Vzorová', '13', all).text, '200/13');
  assert.equal(houseOn('Vzorová', '200/13', all).text, '200/13');
  assert.equal(houseOn('Vzorová', '14', all), undefined);
});
