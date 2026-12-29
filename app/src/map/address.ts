// The address of a point, read from the pieces of map that are drawn anyway: the nearest number of a house, the street beside it, and the town.
// Compared with 320 official addresses in 8 places (Czechia, Slovakia, Austria, Germany), see README, "The map of a gym".
import { countryAt } from './towns';

type LonLat = readonly number[];
export interface Around {
  numbers: { text: string; at: LonLat }[];
  streets: { name: string; line: LonLat[] }[];
  places: { name: string; kind: string; rank: number; at: LonLat }[];
  /** Gyms and sports halls that the map knows by name. */
  sports: { name: string; at: LonLat }[];
}
export interface Reading {
  street: string;
  town: string;
  country: string;
  /** The same with the other streets close by, for a house on a corner. */
  others: string[];
  /** What the map calls the gym there. */
  name: string;
}
/** In metres. Further away a number belongs to somebody else, and a street to another block. */
const NUMBER = 45;
const STREET = 150;
const CORNER = 150;
const DOOR = 35;
/** How far a place reaches, in metres: a village ends sooner than a city. */
const REACH: Record<string, number> = {
  city: 9000,
  town: 2500,
  village: 1000,
  suburb: 1500,
  quarter: 900,
  neighbourhood: 700,
  hamlet: 500,
};
const OWN = ['city', 'town', 'village'];
/** Cities of this rank or above are twice as wide. */
const LARGE = 4;
/** Where the number stands before the street. */
const FIRST = new Set('us gb ie ca au nz fr in za il sg my ph lu'.split(' '));

export function addressAt([lat, lon]: readonly [number, number], m: Around): Reading | null {
  const x = 111_320 * Math.cos((lat * Math.PI) / 180);
  const flat = (p: LonLat) => [(p[0]! - lon) * x, (p[1]! - lat) * 111_320] as const;
  const away = (p: LonLat, from: LonLat = [lon, lat]) => {
    const [a, b] = [flat(p), flat(from)];
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  };
  const toLine = (line: LonLat[], from: LonLat) => {
    const [px, py] = flat(from);
    let least = Number.POSITIVE_INFINITY;
    for (let k = 0; k < line.length; k++) {
      const [ax, ay] = flat(line[k]!);
      const [bx, by] = flat(line[k + 1] ?? line[k]!);
      const [dx, dy] = [bx - ax, by - ay];
      const s = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
      least = Math.min(least, Math.hypot(ax + s * dx - px, ay + s * dy - py));
    }
    return least;
  };
  const nearest = <T>(all: T[], far: (o: T) => number, most: number) => {
    const one = all.map(o => ({ o, d: far(o) })).sort((a, b) => a.d - b.d)[0];
    return one && one.d <= most ? one.o : undefined;
  };
  const house = nearest(m.numbers, o => away(o.at), NUMBER);
  const from = house?.at ?? [lon, lat];
  const streets = new Map<string, number>();
  for (const s of m.streets) {
    const d = toLine(s.line, from);
    if (d <= STREET && d < (streets.get(s.name) ?? STREET + 1)) streets.set(s.name, d);
  }
  const [street, ...more] = [...streets].sort((a, b) => a[1] - b[1]);
  const places = m.places
    .filter(p => p.kind in REACH)
    .map(p => ({ p, d: away(p.at) / (REACH[p.kind]! * (p.kind === 'city' && p.rank <= LARGE ? 1.8 : 1)) }))
    .sort((a, b) => a.d - b.d);
  // A part of a city says that the city is there. Its own name is not the town of an address.
  const town = (places.find(o => OWN.includes(o.p.kind)) ?? places[0])?.p.name ?? '';
  if (!street && !house && !town) return null;
  const country = countryAt([lat, lon], town);
  // "ev. 12" is a number of its own kind in Czech villages, and on the door it says 12.
  const number = house?.text.replace(/^ev\.\s*/, '') ?? '';
  const line = (name: string) => (FIRST.has(country) ? [number, name] : [name, number]).filter(Boolean).join(' ');
  return {
    // Where streets have no names, the number goes with the village.
    street: street ? line(street[0]) : number && town ? line(town) : '',
    town,
    country,
    others: more
      .filter(([, d]) => d <= CORNER)
      .slice(0, 4)
      .map(([name]) => line(name)),
    name: nearest(m.sports, o => away(o.at), DOOR)?.name ?? '',
  };
}
