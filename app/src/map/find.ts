// A street with its number, or a gym the map knows, looked for by name in the pieces of map around a town.
// OpenFreeMap has no search. It sees which pieces are fetched, as for any look at a map, and never a typed word.
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { bare, plate } from './names';
import { type Town, townsLike } from './towns';

type Place = [lat: number, lon: number];
export interface Spot {
  name: string;
  /** For a street: the town it was looked for in. */
  town: string;
  country: string;
  at: Place;
  kind: 'street' | 'hall';
  /** Whether the house itself was found, not only its street. */
  house: boolean;
}
interface Piece {
  streets: { name: string; line: Place[] }[];
  numbers: { text: string; at: Place }[];
  halls: { name: string; at: Place }[];
}
const STEP = 14;
/** Pieces to every side of the middle, each about 1.5 km wide here. Rings are fetched one after another until something is found. */
const RINGS = 4;
/** Without a town in the words it is often a name that the map doesn't have, and that should cost little. */
const CLOSE_BY = 2;
/** A house stands no further from its street. */
const BESIDE = 150;

const tileOf = ([lat, lon]: Place): [number, number] => {
  const n = 2 ** STEP;
  return [Math.floor(((lon + 180) / 360) * n), Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n)];
};
function read(bytes: ArrayBuffer, x: number, y: number): Piece {
  const tile = new VectorTile(new PbfReader(bytes));
  const n = 2 ** STEP;
  const out: Piece = { streets: [], numbers: [], halls: [] };
  const each = (layer: string, f: (is: Record<string, unknown>, lines: Place[][], type: number) => void) => {
    const l = tile.layers[layer];
    for (let k = 0; l && k < l.length; k++) {
      const one = l.feature(k);
      const lines = one.loadGeometry().map(line =>
        line.map((p): Place => {
          const down = (y + p.y / l.extent) / n;
          return [(Math.atan(Math.sinh(Math.PI * (1 - 2 * down))) * 180) / Math.PI, ((x + p.x / l.extent) / n) * 360 - 180];
        }),
      );
      f(one.properties, lines, one.type);
    }
  };
  each('transportation_name', (is, lines, type) => {
    if (type !== 2 || !is.name || /^(motorway|rail|transit|ferry|aerialway)/.test(String(is.class))) return;
    for (const line of lines) out.streets.push({ name: String(is.name).replace(/\s+/g, ' '), line });
  });
  each('housenumber', (is, lines) => {
    const at = lines[0]?.[0];
    if (at && is.housenumber) out.numbers.push({ text: String(is.housenumber).replace(/^ev\.\s*/, ''), at });
  });
  each('poi', (is, lines) => {
    const at = lines[0]?.[0];
    if (at && is.name && is.class === 'sports_centre') out.halls.push({ name: String(is.name), at });
  });
  return out;
}
/** Kept while the app is open, never on the disk. */
const had = new Map<string, Promise<Piece>>();
export type Fetched = (z: number, x: number, y: number) => Promise<ArrayBuffer>;
export const piece = (x: number, y: number, get: Fetched) => {
  const key = `${x}/${y}`;
  let p = had.get(key);
  if (!p) {
    p = get(STEP, x, y).then(b => read(b, x, y));
    p.catch(() => had.delete(key));
    had.set(key, p);
  }
  return p;
};

const flat = ([lat, lon]: Place, from: Place): [number, number] => [
  (lon - from[1]) * 111_320 * Math.cos((from[0] * Math.PI) / 180),
  (lat - from[0]) * 111_320,
];
/** How far a street is from a point, in metres, and where it is nearest. */
function toLine(line: Place[], from: Place) {
  let best = { d: Number.POSITIVE_INFINITY, at: line[0]! };
  for (let k = 0; k < line.length; k++) {
    const [a, b] = [line[k]!, line[k + 1] ?? line[k]!];
    const [[ax, ay], [bx, by]] = [flat(a, from), flat(b, from)];
    const [dx, dy] = [bx - ax, by - ay];
    const s = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(ax + s * dx, ay + s * dy);
    if (d < best.d) best = { d, at: [a[0] + s * (b[0] - a[0]), a[1] + s * (b[1] - a[1])] };
  }
  return best;
}
const metres = (a: Place, b: Place) => Math.hypot(...flat(a, b));
/** "Vzorová 13" is the street and its number. Some write the number first. */
export function parts(text: string): { street: string; number: string } {
  const words = text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/ ?\/ ?/g, '/')
    .replace(/(\d) ([a-z])$/i, '$1$2');
  const last = /^(.*\S) (\d+[a-z]?(?:\/\d+[a-z]?)?)$/i.exec(words);
  if (last) return { street: last[1]!.replace(/[\s,]+$/, ''), number: last[2]! };
  const first = /^(\d+[a-z]?)[\s,]+(\D.*)$/i.exec(words);
  return first ? { street: first[2]!, number: first[1]! } : { street: words, number: '' };
}
const begins = (name: string, typed: string) => ` ${bare(name)}`.includes(` ${typed}`);

/** The house of this number on this street. Pieces of map don't say which street a number belongs to, so the best fit counts. */
export function houseOn(street: string, number: string, all: Piece[]) {
  const want = number.toLowerCase();
  const own = all.flatMap(p => p.streets.filter(s => s.name === street));
  const others = all.flatMap(p => p.streets.filter(s => s.name !== street));
  const far = (list: typeof own, at: Place) => list.reduce((least, s) => Math.min(least, toLine(s.line, at).d), 1e9);
  const same = all.flatMap(p => p.numbers).filter(n => plate(n.text) === plate(want));
  /** Beside another street, with no house of this number nearer to that one: then it is the house of the other street. */
  const taken = (at: Place) => {
    const next = others.map(s => ({ s, d: toLine(s.line, at).d })).sort((a, b) => a.d - b.d)[0];
    if (!next || next.d > far(own, at)) return false;
    const its = others.filter(s => s.name === next.s.name);
    return same.every(o => far(its, o.at) >= next.d);
  };
  return all
    .flatMap(p => p.numbers)
    .flatMap(n => {
      const said = n.text.toLowerCase().replace(/\s/g, '');
      if (said !== want && !said.split('/').includes(want)) return [];
      const d = far(own, n.at);
      if (d > BESIDE) return [];
      const less = d - far(others, n.at);
      // The one before the slash counts the houses of the whole town.
      return [
        { ...n, score: d + Math.max(0, less) + (said === want || plate(said) === want ? 0 : 60) + (taken(n.at) ? 100 : 0) },
      ];
    })
    .sort((a, b) => a.score - b.score)[0];
}
/** Whatever is called so around this place, the nearest first. */
export async function findNear(
  text: string,
  { at, name: town, country }: { at: Place; name: string; country: string },
  get: Fetched,
  most = 4,
): Promise<Spot[]> {
  const { street, number } = parts(text);
  const typed = bare(street);
  const whole = bare(text);
  if (typed.length < 3) return [];
  const [x, y] = tileOf(at);
  const seen = new Map<string, Piece>();
  const load = async (some: [number, number][]) => {
    const all = [...new Map(some.map(o => [o.join('/'), o]))].filter(([key]) => !seen.has(key));
    const came = await Promise.allSettled(all.map(([, [a, b]]) => piece(a, b, get)));
    for (const [k, o] of came.entries()) if (o.status === 'fulfilled') seen.set(all[k]![0], o.value);
  };
  for (let r = 0; r <= (town ? RINGS : CLOSE_BY); r++) {
    const ring: [number, number][] = [];
    for (let a = -r; a <= r; a++)
      for (let b = -r; b <= r; b++) if (Math.max(Math.abs(a), Math.abs(b)) === r) ring.push([x + a, y + b]);
    await load(ring);
    if (!seen.size) throw new Error('offline');
    const now = () => [...seen.values()];
    const streets = new Map<string, number>();
    for (const s of now().flatMap(p => p.streets))
      if (begins(s.name, typed)) streets.set(s.name, Math.min(streets.get(s.name) ?? 1e9, toLine(s.line, at).d));
    const halls = now()
      .flatMap(p => p.halls)
      .filter(h => begins(h.name, whole));
    if (!streets.size && !halls.length) continue;
    const names = [...streets]
      // Exactly that name first, then the one nearer the middle of the town.
      .sort((a, b) => Number(bare(b[0]) === typed) - Number(bare(a[0]) === typed) || a[1] - b[1])
      .slice(0, most);
    // The street may go on in the next piece, and its houses stand there.
    if (number)
      await load(
        now()
          .flatMap(p => p.streets.filter(s => names.some(([name]) => name === s.name)))
          .flatMap(s => s.line)
          .flatMap(([lat, lon]) => {
            const by = BESIDE / 111_320;
            return [-by, by].flatMap(a => [-by, by].map(b => tileOf([lat + a, lon + b / Math.cos((lat * Math.PI) / 180)])));
          }),
      );
    const spots = names.map(([name]): Spot => {
      const lines = now().flatMap(p => p.streets.filter(s => s.name === name));
      const house = number ? houseOn(name, number, now()) : undefined;
      const middle = lines.sort((a, b) => b.line.length - a.line.length)[0]!.line;
      return {
        name: number ? `${name} ${number}` : name,
        town,
        country,
        at: house?.at ?? middle[middle.length >> 1]!,
        kind: 'street',
        house: !!house,
      };
    });
    const known = new Map(halls.sort((a, b) => metres(a.at, at) - metres(b.at, at)).map(h => [h.name, h]));
    return [
      ...[...known.values()].slice(0, most).map((h): Spot => ({ ...h, town, country, kind: 'hall', house: true })),
      ...spots,
    ].slice(0, most);
  }
  return [];
}

/** Splits "Vzorová 13, Brno" or "Brno Vzorová 13" into the town and the rest. Without a town the middle of the map counts. */
export function whereTo(
  text: string,
  country: string,
  middle?: Place,
): { rest: string; town: Pick<Town, 'name' | 'country' | 'at'> } | null {
  const exact = (name: string) => {
    const [o] = townsLike(name, country, 1);
    return o && bare(o.name) === bare(name) ? o : undefined;
  };
  const [first = '', ...more] = text.split(',');
  const last = more.at(-1) ?? '';
  const byComma = more.length ? exact(last) : undefined;
  if (byComma) return { rest: [first, ...more.slice(0, -1)].join(' '), town: byComma };
  const words = text.replace(/,/g, ' ').trim().split(/\s+/);
  for (let n = Math.min(3, words.length - 1); n > 0; n--) {
    const after = exact(words.slice(-n).join(' '));
    if (after) return { rest: words.slice(0, -n).join(' '), town: after };
    const before = exact(words.slice(0, n).join(' '));
    if (before) return { rest: words.slice(n).join(' '), town: before };
  }
  return middle ? { rest: text, town: { name: '', country: '', at: middle } } : null;
}
export async function find(text: string, country: string, middle: Place | undefined, get: Fetched): Promise<Spot[]> {
  const to = whereTo(text, country, middle);
  return to ? findNear(to.rest, to.town, get) : [];
}
