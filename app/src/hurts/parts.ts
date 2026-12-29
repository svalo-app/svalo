// What an exercise does with a joint or a muscle, and what trains the same without it. Facts only: never whether something is safe.
import { motionOf } from '../body/motion';
import { type Exercise, offered } from '../exercises/exercises';
import { type Answers, missing, nearness } from '../gym/gym';
import { list, t } from '../i18n/i18n';
import { muscleName } from '../i18n/names';
import JOINTS_OF from './joints.json';

/** The joints, in the order of joints.json, and the muscles that work right at them. */
const JOINTS = {
  shoulder: ['shoulders_front', 'shoulders_side', 'shoulders_rear', 'rotator_cuff'],
  elbow: ['biceps', 'triceps'],
  wrist: ['forearm_flexors', 'forearm_extensors'],
  lower_back: ['lower_back'],
  hip: ['glutes', 'hip_flexors', 'hip_abductors', 'adductors'],
  knee: ['quads'],
  ankle: ['calves', 'peroneals', 'shins'],
} as const;
type Joint = keyof typeof JOINTS;
export const JOINT_IDS = Object.keys(JOINTS) as Joint[];
export const isJoint = (p: string): p is Joint => Object.hasOwn(JOINTS, p);
export const partLabel = (p: string) => (isJoint(p) ? t(`joint.${p}`) : muscleName(p));
/** "Knee, lower back" */
export const partNames = (parts: readonly string[]) =>
  parts.map((p, k) => (k ? partLabel(p).toLocaleLowerCase() : partLabel(p))).join(', ');

/** How a movement uses a joint. Counted from the animations, held weight calculated. */
interface Use {
  /** Degrees between its two ends. */
  moves: number;
  /** The wrist only: the most it is bent. */
  bent: number;
  /** Carries much while it hardly moves. */
  holds: boolean;
  /** Whether it carries much could not be calculated. */
  unsure: boolean;
  /** Measured on the usual version, because this one is not drawn. */
  usual: boolean;
}
function useOf(e: Exercise, p: Joint): Use | null {
  const m = motionOf(e);
  const row = m && (JOINTS_OF as Record<string, number[]>)[m.play.filter(Boolean).join(' ')];
  if (!row) return null;
  const k = JOINT_IDS.indexOf(p);
  const [bent, holds, unsure] = row.slice(JOINT_IDS.length) as [number, number, number];
  return {
    moves: row[k]!,
    bent: p === 'wrist' ? bent : 0,
    holds: !!(holds & (1 << k)),
    unsure: !!(unsure & (1 << k)),
    usual: m.drawn !== 'exact',
  };
}
const MAIN = 0.7;
const HELPS = 0.3;
/** Degrees. Our choice: a third of the way of a knee is much, and below 20 nobody sees it move. */
const MUCH = 60;
const SOME = 20;
const byMuscle = (v: number) => (v >= MAIN ? 2 : v >= HELPS ? 1 : 0);
/** 2 = much, 1 = some, 0 = nearly nothing, null = not known. */
export function level(e: Exercise, p: string): 0 | 1 | 2 | null {
  if (!isJoint(p)) return byMuscle(e.muscles[p] ?? 0);
  const works = Math.max(0, ...JOINTS[p].map(m => e.muscles[m] ?? 0));
  const u = useOf(e, p);
  if ((u && u.moves >= MUCH) || (p === 'lower_back' && works >= MAIN)) return 2;
  if (works >= HELPS || (u && (u.moves >= SOME || u.bent >= MUCH || u.holds))) return 1;
  return !u || u.unsure ? null : 0;
}
const round5 = (degrees: number) => Math.round(degrees / 5) * 5;
/** One fact about one part, never a sentence about health. */
export function fact(e: Exercise, p: string): string {
  const part = partLabel(p);
  const v = level(e, p);
  if (!isJoint(p)) return t(v === 2 ? 'hurts.main' : v ? 'hurts.helps' : 'hurts.idle', { part });
  const u = useOf(e, p);
  if (u) {
    const said = (s: string) => (u.usual ? t('hurts.usual', { fact: s }) : s);
    if (u.bent >= MUCH && u.moves < MUCH) return said(t('hurts.bent', { n: round5(u.bent) }));
    if (u.moves >= SOME) return said(t(`hurts.moves.${p}`, { n: round5(u.moves) }));
  }
  const muscles = JOINTS[p].filter(m => (e.muscles[m] ?? 0) >= HELPS && m !== p).map(m => muscleName(m).toLowerCase());
  if (muscles.length) return t(u ? 'hurts.works' : 'hurts.works_only', { part, muscles: list(muscles.slice(0, 2)) });
  if (v && !u?.holds) return t('hurts.works_itself', { part });
  if (!u || (v === null && u.unsure)) return t('hurts.unknown', { part });
  return t(u.holds ? 'hurts.holds' : 'hurts.still', { part });
}
/** The parts that hurt and that this exercise uses. */
export const usedBy = (e: Exercise, hurts: readonly string[]) => hurts.filter(p => level(e, p));

const mains = (e: Exercise) =>
  Object.entries(e.muscles)
    .filter(([, v]) => v >= MAIN)
    .sort((a, b) => b[1] - a[1])
    .map(([m]) => m);
const OFFERS = 3;
export interface Others {
  /** Whether what hurts is at rest in them, or only used less. */
  rest: boolean;
  /** The muscle they are for. None: the exercise is for nothing but what hurts. */
  goal: string | undefined;
  list: Exercise[];
}
/** Others for the same main muscle that this gym allows: first those that leave alone what hurts, then those that use it less. */
export function others(e: Exercise, hurts: readonly string[], a: Answers, taken: string[]): Others {
  const goals = mains(e).filter(m => !hurts.includes(m));
  const pool = offered().filter(o => o.id !== e.id && !o.light && !taken.includes(o.id) && !missing(o, a).length);
  const rests = (o: Exercise) => hurts.every(p => level(o, p) === 0);
  // Not known never counts as less.
  const now = hurts.map(p => level(e, p) ?? 0);
  const less = (o: Exercise) => {
    const then = hurts.map(p => level(o, p) ?? 2);
    return then.every((v, k) => v <= now[k]!) && then.some((v, k) => v < now[k]!);
  };
  for (const rest of [true, false])
    for (const goal of goals) {
      const found = pool.filter(o => (o.muscles[goal] ?? 0) >= MAIN && (rest ? rests(o) : less(o)));
      if (found.length) return { rest, goal, list: found.sort((x, y) => nearness(e, y) - nearness(e, x)).slice(0, OFFERS) };
    }
  return { rest: false, goal: goals[0], list: [] };
}
/** Main muscles that the other one hardly trains. */
export const leftOut = (e: Exercise, o: Exercise, hurts: readonly string[]) =>
  mains(e).filter(m => (o.muscles[m] ?? 0) < HELPS && !hurts.includes(m));
