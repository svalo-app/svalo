// Towns to jump to on the map, and the country a place is in. All of it is in the app: nobody is asked.
import { bare } from './names';
import TOWNS from './towns.json';

export interface Town {
  /** As its own signs say. */
  name: string;
  country: string;
  at: [lat: number, lon: number];
}
interface Known extends Town {
  /** Every name somebody may type, and the same ready to compare. */
  called: string[];
  names: string[];
  /** 0 is the largest town of its country. */
  size: number;
}
let all: Known[] | undefined;
/** The largest of each country first. */
const towns = () => {
  all ??= Object.entries(TOWNS as Record<string, string>).flatMap(([country, list]) =>
    list.split(';').map((one, size): Known => {
      const [names = '', lat, lon] = one.split(',');
      const called = names.split('|');
      return { name: called[0]!, country, at: [Number(lat) / 100, Number(lon) / 100], called, names: called.map(bare), size };
    }),
  );
  return all;
};
/** Towns whose name begins with what was typed: those of this country first, then the ones that are large where they are. */
export function townsLike(text: string, country: string, most = 3): Town[] {
  const typed = bare(text);
  if (typed.length < 2) return [];
  // A small town called exactly that may pass larger ones, but not the largest.
  const order = (o: Known) => o.size / (o.names.includes(typed) ? 4 : 1) - (o.country === country ? 1e6 : 0);
  return towns()
    .filter(o => o.names.some(n => n.startsWith(typed)))
    .sort((a, b) => order(a) - order(b))
    .slice(0, most)
    .map(o => ({ name: o.called[o.names.findIndex(n => n.startsWith(typed))]!, country: o.country, at: o.at }));
}
const KM = 111.32;
export const kmBetween = (a: readonly [number, number], b: readonly [number, number]) =>
  Math.hypot((a[0] - b[0]) * KM, (a[1] - b[1]) * KM * Math.cos((a[0] * Math.PI) / 180));
/** Two countries can meet between two towns, so a town of the right name counts for more than the nearest one. */
const AROUND = 15;
export function countryAt(at: readonly [number, number], town = ''): string {
  const near = towns()
    .map(o => ({ o, km: kmBetween(at, o.at) }))
    .sort((a, b) => a.km - b.km);
  const named = near.find(n => n.km < AROUND && n.o.names.includes(bare(town)));
  return (named ?? near[0])?.o.country ?? '';
}
