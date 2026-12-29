import type { Place, Workout } from '../workout/types';

/** Somebody who trained along, with their past workouts. Only on this phone, and in a file the owner saves. */
export interface Buddy {
  id: string;
  name: string;
  /** The last time. */
  at: number;
  /** The latest first. */
  past: Workout[];
}
/** Somebody who trains along now, with a workout of their own. */
export interface Person extends Place {
  /** The same as in Buddy. */
  id: string;
  name: string;
  /** Their own phone, while phones are in sync. It keeps their sets, and asks them about effort. */
  phone?: string;
}
export type Way = 'one' | 'round';
/** Taking Turns: people at one bar, each with their own workout. A station is an exercise of the plan; it has the id of the owner's item. */
export interface Together {
  /** Ids in the order of the turns, with OWNER for the one whose phone it is. */
  order: string[];
  people: Person[];
  turn: string;
  /** Left early. What they did stays. */
  away: string[];
  /** One by one or a whole round, by station. Kept from the first set on, so that it never changes by itself. */
  ways: Record<string, Way>;
  /** An exercise put in place of a planned one for one person, to the station it belongs to. */
  same: Record<string, string>;
  /** What is on each side of the bar now, from the inside out. */
  bar?: { at: string; bar: number; load: number[] };
  /** Own combinations of plates, by weight on each side. */
  own: Record<string, number[]>;
  /** The plates of whoever started, so that all phones say the same about the bar. Only while phones are in sync. */
  kit?: { plates: number[]; fewest: boolean };
  /** Phones in sync. */
  link?: Link;
}
/** One shared thing: how often it was written, whether the phone of the person it is about wrote it, which phone, and the value. */
export type Reg = [count: number, own: 0 | 1, phone: string, value: unknown];
export interface Link {
  /** The server where the phones meet, as an origin. */
  host: string;
  room: string;
  key: string;
  /** This phone, and the id its owner has for the others. */
  phone: string;
  me: string;
  name: string;
  /** This phone opened the room. */
  starter: boolean;
  /** When the room ends. */
  until: number;
  /** Sets of others that their own phone has confirmed: the name of the register and when the set was done. */
  told?: Record<string, number>;
  /** When this phone joined. */
  joined?: number;
  /** Everything shared, by its name in a fixed form (see KEY in sync.ts). */
  regs: Record<string, Reg>;
}
