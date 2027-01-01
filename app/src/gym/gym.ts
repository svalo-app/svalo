// Gyms and what is in them. The app knows no gym of its own: they come from the server, or people add them.
import { BAR_KG } from '../config';
import { EXERCISES, type Exercise, exercise, mainMuscle, OFFERED, offered, otherParts } from '../exercises/exercises';
import { baseId, choiceOf, choices, versionId } from '../exercises/versions';

export interface Part {
  id: string;
  name: string;
  group: string;
}
/** What people switched on or off. A part without an answer is not there, or not known yet in a gym that isOpen. */
export type Answers = Record<string, 'here' | 'gone'>;
export interface Gym {
  id: string;
  name: string;
  place?: string;
  private: boolean;
  answers: Answers;
  bars: Bar[];
  /** Empty weight of plate machines in kg, by part. */
  empty: Record<string, number>;
  /** Pulley ratio by part: 2 means that 40 on the stack is 20 on the handle. */
  ratio: Record<string, number>;
  address?: Address;
  /** Latitude and longitude, set by hand. */
  at?: [number, number];
  /** At somebody's home: it has no address, and only who may hide it can give it one. */
  home?: true;
  /** This person added it, or owns the server: their word about the address counts at once. */
  mayHide?: true;
  /** This person added it. */
  mine?: true;
  /** When it was agreed that it closed. */
  closed?: number;
  /** Shared gyms: what somebody says and nobody has confirmed. */
  doubts?: Doubt[];
  /** Shared gyms: parts switched on by one person so far. */
  fresh?: string[];
  /** The server's number of this version. Missing while the server was not asked about this gym. */
  rev?: number;
  /** Only on this phone: what this person set, while others say something else. */
  kept?: Kept[];
  /** Only on this phone: changes by others that arrived and were not looked at. */
  news?: News[];
  /** Only on this phone: found in the public list of a country, and when that was read last. */
  listed?: { country: string; at: number };
}
export interface Address {
  /** With the number of the house. */
  street: string;
  town: string;
  /** Two small letters, ISO 3166-1. */
  country: string;
}
/** A place somebody chose for a gym. */
export interface Placed {
  address: Address;
  at?: [number, number] | undefined;
  /** What the map calls the gym there. */
  name?: string | undefined;
}
export interface Doubt {
  field: GymField;
  key?: string;
  to: unknown;
  since: number;
  /** This person said it. The server never says who else. */
  mine: boolean;
}
export interface Kept {
  field: GymField;
  key?: string;
  /** What this person set, and what the gym says now. */
  to: unknown;
  theirs: unknown;
  /** The history was looked at, and it was really somebody else. */
  sure?: boolean;
  /** The person decided to keep theirs. */
  settled?: boolean;
}
export interface News {
  field: GymField;
  key?: string;
  from: unknown;
  to: unknown;
  sure?: boolean;
}
export interface Bar {
  id: string;
  /** barbell, ez-bar or trap-bar */
  part: string;
  kg: number;
}
export type GymField = 'name' | 'place' | 'part' | 'bar' | 'empty' | 'ratio' | 'removed' | 'address' | 'at' | 'closed' | 'home';
/** One change to a gym, with what was there before. The shape is agreed in docs/api.md. */
export interface GymEdit {
  id: string;
  gym: string;
  field: GymField;
  key?: string;
  from: unknown;
  to: unknown;
  at: number;
  /** Who, when it was somebody else. Empty where the server gives no names. */
  by?: string;
  /** Waits for a second person, or came to nothing. */
  state?: 'waits' | 'dropped';
  /** Taken back by a later edit. */
  undone?: boolean;
  /** The server has it. */
  sent?: boolean;
  /** Learned from training: others get it no sooner than this. */
  later?: number;
}
const BARS = ['barbell', 'ez-bar', 'trap-bar'];
/** Usual weights, to be corrected on the spot. */
export const usualBars = (): Bar[] => [
  { id: 'barbell', part: 'barbell', kg: BAR_KG },
  { id: 'ez-bar', part: 'ez-bar', kg: 10 },
  { id: 'trap-bar', part: 'trap-bar', kg: 25 },
];
/** What nearly every big gym has. The rest is a switch away. */
const BIG_GYM =
  'dumbbells bench barbell flat-rack rack smith ez-bar kettlebells preacher cable lat-seat row-seat rope single-handle wide-bar v-bar straight-bar leg-press hack-squat lying-leg-curl seated-leg-curl leg-extension hip-abduction hip-adduction seated-calf pec-deck chest-press shoulder-press row-machine back-extension box pull-up-bar dip-stand'.split(
    ' ',
  );
const HOME_BASICS = ['dumbbells', 'bench', 'band', 'pull-up-bar'];
export const only = (ids: string[]): Answers => Object.fromEntries(ids.map(id => [id, 'here' as const]));
/** Some phones began with this one. Where it is untouched, nobody chose or typed anything. */
export const oldHome = (): Gym => ({
  id: 'home',
  name: 'Home',
  private: true,
  answers: only(HOME_BASICS),
  bars: usualBars(),
  empty: {},
  ratio: {},
});
/** Kept as an answer like the racks: "here" while there may be more in a gym than is listed, "gone" once somebody said that this is all. */
export const REST = 'rest-unknown';
/** Whether a part without an answer is not known yet, and not missing. Also where nobody has ever said anything about any part. */
export const isOpen = (g: Pick<Gym, 'answers'>) =>
  g.answers[REST] === 'here' || (g.answers[REST] !== 'gone' && !PARTS.some(p => g.answers[p.id]));
/** What to begin a new private gym with. */
export const STARTS: ['open' | 'big' | 'home' | 'none' | 'copy', (g: Gym) => Answers][] = [
  ['open', () => only([REST])],
  ['big', () => only(BIG_GYM)],
  ['home', () => only(HOME_BASICS)],
  ['none', () => ({ [REST]: 'gone' })],
  [
    'copy',
    g => {
      const all = g.id === NO_GYM.id ? g.answers : stated(g);
      const own = only(PARTS.filter(p => has(p.id, all)).map(p => p.id));
      if (isOpen(g)) return { ...own, [REST]: 'here' };
      return Object.keys(own).length ? own : { [REST]: 'gone' };
    },
  ],
];
/** What somebody said is there. To show or to pass on: what is not known is not in it. */
export const stated = (g: Gym): Answers => Object.fromEntries(PARTS.map(p => [p.id, g.answers[p.id] ?? 'gone'] as const));
/** What can be used, with every gap closed, ready for has() and missing(). What is not known counts as there. */
export const inside = (g: Gym): Answers => {
  const gap = isOpen(g) ? 'here' : 'gone';
  const all = Object.fromEntries(PARTS.map(p => [p.id, g.answers[p.id] ?? gap] as const));
  const more = otherParts(g.id === NO_GYM.id ? undefined : g.id);
  return more.length ? { ...all, ...Object.fromEntries(more.map(p => [p, 'here' as const])) } : all;
};
/** A gym nobody knows anything about: nothing is marked as missing. */
export const anything = (): Answers => Object.fromEntries(PARTS.map(p => [p.id, 'here']));
/** While no gym is chosen everything is offered. Workouts that name no gym count as done here. */
export const NO_GYM: Gym = {
  id: 'other',
  name: '',
  private: true,
  get answers() {
    return anything();
  },
  bars: usualBars(),
  empty: {},
  ratio: {},
};
/** The equipment in an answer of the server. Older servers send only the name of the gym. */
export const kitOf = (g: unknown): Answers => {
  const o = g as Partial<Gym> | null;
  return o && typeof o.id === 'string' && o.answers && typeof o.answers === 'object' ? inside(o as Gym) : anything();
};
const p = (group: string, id: string, name: string): Part => ({ id, name, group });
export const PARTS: Part[] = [
  p('Free weights', 'dumbbells', 'Dumbbells'),
  p('Free weights', 'bench', 'Adjustable bench'),
  p('Free weights', 'barbell', 'Barbell and plates'),
  p('Free weights', 'flat-rack', 'Flat bench with a rack'),
  p('Free weights', 'decline-bench', 'Decline bench with a rack'),
  p('Free weights', 'rack', 'Squat rack'),
  p('Free weights', 'smith', 'Smith machine'),
  p('Free weights', 'ez-bar', 'EZ bar'),
  p('Free weights', 'trap-bar', 'Trap bar'),
  p('Free weights', 'kettlebells', 'Kettlebells'),
  p('Free weights', 'med-ball', 'Medicine or slam ball'),
  p('Free weights', 't-bar', 'Landmine or T-bar holder'),
  p('Free weights', 'preacher', 'Preacher curl bench'),
  p('Free weights', 'seal-bench', 'High flat bench for seal rows'),
  p('Free weights', 'wrist-roller', 'Wrist roller'),
  p('Cables', 'cable', 'Cable tower'),
  p('Cables', 'lat-seat', 'Lat pulldown seat'),
  p('Cables', 'row-seat', 'Low row seat'),
  p('Cables', 'rope', 'Rope'),
  p('Cables', 'single-handle', 'Single handle'),
  p('Cables', 'wide-bar', 'Wide bar'),
  p('Cables', 'v-bar', 'V-bar handle'),
  p('Cables', 'straight-bar', 'Straight bar'),
  p('Cables', 'ankle-cuff', 'Ankle cuff'),
  p('Machines', 'leg-press', 'Leg press'),
  p('Machines', 'hack-squat', 'Hack squat or sloped leg press'),
  p('Machines', 'lying-leg-curl', 'Lying leg curl'),
  p('Machines', 'leg-extension', 'Leg extension'),
  p('Machines', 'hip-thrust', 'Hip thrust machine'),
  p('Machines', 'hip-abduction', 'Hip abduction machine'),
  p('Machines', 'hip-adduction', 'Hip adduction machine'),
  p('Machines', 'rotary-calf', 'Rotary calf machine'),
  p('Machines', 'seated-calf', 'Seated calf raise'),
  p('Machines', 'standing-calf', 'Standing calf raise'),
  p('Machines', 'donkey-calf', 'Donkey calf machine'),
  p('Machines', 'belt-squat', 'Belt squat machine'),
  p('Machines', 'glute-kickback', 'Glute kickback machine'),
  p('Machines', 'preacher-machine', 'Preacher curl machine'),
  p('Machines', 'triceps-machine', 'Triceps extension machine'),
  p('Machines', 'delts-machine', 'Delts machine'),
  p('Machines', 'pec-deck', 'Pec deck'),
  p('Machines', 'chest-press', 'Seated chest press'),
  p('Machines', 'incline-press', 'Incline press machine'),
  p('Machines', 'decline-press', 'Decline press machine'),
  p('Machines', 'shoulder-press', 'Shoulder press machine'),
  p('Machines', 'supported-row', 'Chest-supported row'),
  p('Machines', 'row-machine', 'Seated row machine'),
  p('Machines', 'high-row', 'High row machine'),
  p('Machines', 'pulldown-machine', 'Plate-loaded pulldown'),
  p('Machines', 'pullover-machine', 'Pullover machine'),
  p('Machines', 'dip-machine', 'Dip machine'),
  p('Machines', 'crunch-machine', 'Crunch machine'),
  p('Machines', 'torso-rotation', 'Torso rotation machine'),
  p('Machines', 'seated-leg-curl', 'Seated leg curl'),
  p('Machines', 'ghd', 'GHD bench'),
  p('Machines', 'ski-erg', 'Ski erg'),
  p('Machines', 'rower', 'Rowing machine'),
  p('Machines', 'back-extension', 'Back extension bench'),
  p('Machines', 'back-machine', 'Back extension machine'),
  p('Body weight', 'jump-rope', 'Jump rope'),
  p('Body weight', 'rings', 'Gymnastic rings'),
  p('Body weight', 'box', 'Plyo box'),
  p('Body weight', 'band', 'Resistance bands'),
  p('Body weight', 'pull-up-bar', 'Pull-up bar'),
  p('Body weight', 'dip-stand', 'Knee raise and dip stand'),
  p('Body weight', 'assist-machine', 'Assisted pull-up machine'),
  p('Body weight', 'ab-wheel', 'Ab wheel'),
  p('Body weight', 'dip-belt', 'Dip belt'),
];
/** Racks of dumbbells, kept as answers like parts: every gym goes by 2 kg, and unless it says otherwise by 1 kg up to 10. A second rack is an extra. */
export const RACKS = { fine: 'dumbbells-by-1', second: 'dumbbells-by-2-5' } as const;
export const finely = (g: Gym) => g.answers[RACKS.fine] !== 'gone';
export const secondRack = (g: Gym) => g.answers[RACKS.second] === 'here';
/** Every dumbbell this gym has, lightest first. How far the rack goes is not known, so it never ends too early. */
export function dumbbells(g: Gym, to = 80): number[] {
  const all = new Set<number>();
  for (let w = 2; w <= to; w += 2) all.add(w);
  if (finely(g)) for (let w = 1; w <= 10; w++) all.add(w);
  if (secondRack(g)) for (let w = 2.5; w <= to; w += 2.5) all.add(w);
  return [...all].sort((a, b) => a - b);
}
/** The next dumbbell this gym has, heavier or lighter. */
export function nextDumbbell(kg: number, up: boolean, g: Gym): number {
  const list = dumbbells(g, Math.max(kg, 10) + 6);
  return (up ? list.find(w => w > kg) : list.findLast(w => w < kg)) ?? 0;
}
const isDumbbell = (e: Exercise) =>
  (e.load === 'pair' || e.load === 'single') && (e.bare || e.needs.flat().includes('dumbbells'));
/** The weights to choose from for an exercise with dumbbells. Nothing for all others: they go by a fixed step. */
export const weightsFor = (e: Exercise, g: Gym) => (isDumbbell(e) ? dumbbells(g) : undefined);
const part = new Map(PARTS.map(q => [q.id, q]));
export const has = (id: string, a: Answers) => a[id] === 'here';
/** Whether anything that was there no longer is. */
export const lost = (was: Answers, now: Answers) =>
  [...part.keys(), ...Object.keys(was)].some(id => has(id, was) && !has(id, now));

/** Ids of the parts this gym lacks for an exercise. Empty means it can be done. */
export const missing = (e: Exercise, a: Answers): string[] => e.needs.filter(g => !g.some(id => has(id, a))).map(g => g[0]!);
/** The exercise as this gym allows it: as it is, or in the version whose equipment is there, such as a dip on the assisted machine. Null when there is no way. */
export function possibleAs(e: Exercise, a: Answers): Exercise | null {
  if (!missing(e, a).length) return e;
  const base = exercise(baseId(e.id));
  for (const g of choices(base))
    for (const v of g.values) {
      const other = exercise(versionId(base, { ...choiceOf(e.id), [g.id]: v }));
      if (!missing(other, a).length) return other;
    }
  return null;
}
export const possibleCount = (a: Answers) => OFFERED.filter(e => possibleAs(e, a)).length;
/** What an exercise needs and nobody knows about here yet. */
export const unsaid = (e: Exercise, g: Gym): string[] =>
  isOpen(g)
    ? e.needs
        .filter(n => !n.some(id => g.answers[id] === 'here'))
        .flatMap(n => n.filter(id => part.has(id) && !g.answers[id]).slice(0, 1))
    : [];
/** Bars this gym has: all that are listed, or those an exercise can be done with. */
export const barsIn = (g: Gym, e?: Exercise) => {
  const a = e ? inside(g) : stated(g);
  return g.bars.filter(b => has(b.part, a) && (!e || e.needs.some(n => n.includes(b.part))));
};
export const barKind = (e: Exercise) => e.needs.flat().find(p => BARS.includes(p)) ?? 'barbell';
/** The part that carries the load. */
export const machine = (e: Exercise) => e.needs[0]?.[0] ?? '';
export const plateMachines = (g: Gym) => {
  const a = stated(g);
  return [...new Set(EXERCISES.filter(e => e.load === 'plates').map(machine))].filter(id => has(id, a));
};
/** What makers print for the empty machine in kg, lightest and heaviest. A help for a guess, never filled in. */
export const EMPTY_STATED: Record<string, [number, number]> = {
  smith: [5, 16.5],
  'hack-squat': [33.5, 75.7], // the part covers a hack squat (up to 47.6) and a sloped leg press (from 38)
  'chest-press': [0.9, 8.2],
  'row-machine': [1.4, 5.4],
  'incline-press': [3.6, 5.5],
  'high-row': [0.9, 0.9],
  'pulldown-machine': [0.5, 2.5],
  'shoulder-press': [4.5, 4.5],
  'hip-thrust': [20.4, 20.4],
  'seated-calf': [11, 11],
};
/** Parts whose weight runs over a pulley, so that the stack may not be what the hand feels. */
export const pulleys = (g: Gym) => {
  const a = stated(g);
  return [...new Set(EXERCISES.filter(e => e.load === 'stack').map(machine))].filter(id => has(id, a));
};
/** The bar for a new set: the same as last time if this gym has it. */
export const barFor = (g: Gym, e: Exercise, was?: number): number | undefined => {
  if (e.load === 'plates') return g.empty[machine(e)];
  if (e.load !== 'barbell') return undefined;
  const all = barsIn(g, e);
  return (all.find(b => b.kg === (was ?? BAR_KG)) ?? all[0])?.kg ?? was ?? BAR_KG;
};

/** How alike two exercises are by muscles, 0 to 1 (cosine). */
export function likeness(a: Exercise, b: Exercise) {
  const dot = Object.entries(a.muscles).reduce((s, [m, v]) => s + v * (b.muscles[m] ?? 0), 0),
    len = (e: Exercise) => Math.hypot(...Object.values(e.muscles));
  return dot / (len(a) * len(b)) || 0; // one without muscles is like none
}
/** So much more alike a less common exercise has to be to stand before a usual one. Our judgement: a bench press is replaced by dumbbells sooner than by a Hindu push-up. */
const RARE = 0.05;
/** The order in which others are offered instead of an exercise. */
export const nearness = (a: Exercise, b: Exercise) => likeness(a, b) - (b.rare ? RARE : 0);
/** What to do instead: another version of the same exercise, then others for the same main muscle that this gym allows, closest first. */
export function substitutes(e: Exercise, a: Answers): Exercise[] {
  const main = mainMuscle(e);
  const works = (least: number) =>
    offered()
      .filter(o => (o.muscles[main] ?? 0) >= least && o.id !== e.id && !o.light && !missing(o, a).length)
      .map(o => ({ o, near: nearness(e, o) }))
      .sort((p, q) => q.near - p.near)
      .map(p => p.o);
  const close = works(0.7);
  const same = missing(e, a).length ? possibleAs(e, a) : null;
  return [...(same ? [same] : []), ...(close.length ? close : works(0.3))]; // nothing with it as a main muscle: at least a helping one
}
