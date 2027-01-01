import type { HevyLink } from '../exchange/hevy';

/** A person's own band. Colours and prints differ between makers, so it goes by the name they gave it. */
export interface OwnBand {
  id: string;
  name: string;
  /** Colour of the dot beside the name, a key of DOTS or a colour such as #e0569b. Says nothing about the help. */
  dot?: string;
  /** Rough help in kg, only to put bands in order and for rough points in a chart. */
  kg?: number;
  from?: 'printed' | 'dumbbell' | 'scale' | 'typed';
  /** The test: help in kg at the bottom and at the top, and when. */
  low?: number;
  high?: number;
  at?: number;
  /** Removed. It stays in the list, or another phone would bring it back. */
  old?: true;
}
export interface WorkSet {
  /** What the person reads: one dumbbell, bar with plates, all plates, the stack. null = not known yet. */
  kg: number | null;
  /** Reps, or seconds in a timed exercise. */
  n: number;
  /** What the bar weighs, included in kg. On a plate machine its empty weight, not included in kg. */
  bar?: number;
  /** Reps in reserve, 5 = 4 or more. */
  rir?: number;
  done?: number;
  /** Metres and calories, read off the display of a machine that has one. Kept and shown, never part of a score. */
  m?: number;
  kcal?: number;
  drop?: boolean;
  /** A negative: only the way down, with the whole body weight. n are lowerings, rir the lowerings left. Counts on the body map, never for strength. */
  down?: true;
  /** Only while phones are in sync, so that they mean the same set. Never in a finished workout. */
  id?: string;
  /** The band that helped, as it was that day. */
  band?: Pick<OwnBand, 'id' | 'name' | 'kg'>;
}
/** From and to; kg as in WorkSet. */
export interface Target {
  kg?: [number, number];
  n?: [number, number];
}
/** What a plan can say about an exercise. The coach's words stay apart from the person's own note. */
export interface Advice {
  target?: Target;
  coach?: string;
}
export interface Item extends Advice {
  id: string;
  ex: string;
  sets: WorkSet[];
  /** Same value = same superset. */
  ss?: string;
}
export interface Workout {
  id: string;
  name: string;
  template?: string;
  start: number;
  end?: number;
  /** Minutes. */
  warmup?: number;
  /** Where it was done. The first versions wrote nothing down: then it is a gym nobody named. */
  gym?: string;
  /** Body weight that day, so that later changes do not rewrite old scores. */
  bodyKg?: number;
  /** What hurt that day, joints and muscles, only once a coach may see it. Read it with hurtIn (hurts/told.ts). */
  hurt?: string[];
  items: Item[];
  /** The same workout in Hevy, when the person connected it. */
  hevy?: HevyLink;
  /** Made up, for looking around. Never saved as a record and never sent. */
  sample?: boolean;
}
/** An exercise in a template or in the builder: no weights, those come from last time. */
export interface Planned extends Advice {
  ex: string;
  sets: number;
  ss?: string;
  /** The workout begins with the planned weight, not with that of the last time. Only in a plan for today, never in a template. */
  exact?: boolean;
}
/** How an exercise begins the next time, typed into a plan or a template. It counts until the exercise was done again after `at`: then it goes on from there, as always. */
export interface Begin {
  at: number;
  sets: { kg: number | null; n: number }[];
  /** What the exercise was to reach when they were typed. A coach or an AI who changes that later wants something newer, so the numbers no longer count. */
  target?: Target;
}
export interface Template {
  id: string;
  name: string;
  items: Planned[];
  /** Workouts a week, once the person said it. Missing: counted from the history (focus/week.ts). */
  times?: number;
  /** When it was made; templates are listed in this order. */
  made?: number;
  /** Instructions of whoever sent it by link, by exercise without its version. Apart from the exercises, so that neither a coach nor an AI gets them. */
  said?: Record<string, string>;
  /** By exercise with its version. Weights are the person's own: apart from the exercises, so that neither a coach nor an AI gets them. */
  begin?: Record<string, Begin>;
}
/** Where somebody is in their workout: the exercise and the set on screen, and what runs. */
export interface Place {
  workout: Workout;
  item: string;
  set: number;
  ask?: string;
  rest?: { from: number; until: number; rung?: boolean };
  hold?: { from: number; rung?: boolean };
  warm?: { from: number };
  /** Filled in after the training: no timers, and the length is typed. */
  later?: { minutes: number };
  /** Correcting a finished workout: this is how it was before. */
  was?: Workout;
}
