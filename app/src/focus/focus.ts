// What matters to somebody: a level for each muscle. It moves marks and the order of things, and never colours, scores, records or what "stronger" means.
import MUSCLES from '../../../body-viewer/data/muscles.json';
import { KINDS, type Kind, marksOf } from '../plans/goals';

export type Level = 'more' | 'normal' | 'little';
export interface Focus {
  kinds: Kind[];
  /** Muscles set by hand. They stay when a goal is added or taken away. */
  hand: Record<string, Level>;
  /** For one or two workouts a week. Never saved here: it is a setting of its own (easyGoals), which older apps keep. */
  easy?: boolean;
}
/** Hard sets a week. 0: no mark, and never listed as a gap. */
export const MARK: Record<Level, number> = { more: 10, normal: 4, little: 0 };
/** About the least that still builds muscle. Reachable with one or two workouts for the whole body. */
const EASY = MARK.normal;
/** Muscles that everybody finds in the list. Smaller ones join it when a goal asks for them. */
export const BIG = marksOf(['muscle']);
/** A tap goes round. */
const NEXT: Record<Level, Level> = { normal: 'more', more: 'little', little: 'normal' };

/** More everywhere is no focus: one muscle raised by hand takes the others of "Build muscle" down to Normal. */
export const raised = (hand: Focus['hand']) => Object.values(hand).includes('more');
/**
 * What the goals alone say. More everywhere is no focus, so once a muscle is raised by hand, building muscle asks for less elsewhere.
 * Without a goal every big muscle is at Normal, and what was set by hand stands out against it.
 */
function fromKinds({ kinds, hand }: Focus): Record<string, Level> {
  const flat = !kinds.length || raised(hand);
  const marks = kinds.length ? marksOf(kinds) : BIG;
  return Object.fromEntries(Object.entries(marks).map(([m, n]) => [m, n >= MARK.more && !flat ? 'more' : 'normal']));
}
export const isSet = (f: Focus | null | undefined): f is Focus => !!f && (f.kinds.length > 0 || Object.keys(f.hand).length > 0);
/** The level of each muscle that has one. Any other is at Little. null: nothing was picked, and everything is as it always was. */
export const levels = (f: Focus | null | undefined): Record<string, Level> | null =>
  isSet(f) ? { ...fromKinds(f), ...f.hand } : null;
/** The mark of a muscle, 0 for none. usual: for whoever picked nothing. */
export const markFor = (f: Focus | null | undefined, usual: number) => {
  const l = levels(f);
  const of = (level: Level) => (f?.easy ? Math.min(EASY, MARK[level]) : MARK[level]);
  return (muscle: string) => (l ? of(l[muscle] ?? 'little') : usual);
};

/** Nothing picked is no focus, and a level that the goals give anyway need not be kept. */
const tidy = (f: Focus): Focus | null => {
  const plain = fromKinds(f);
  const hand = Object.fromEntries(Object.entries(f.hand).filter(([m, l]) => l !== (plain[m] ?? 'little')));
  const out = { kinds: f.kinds, hand };
  return isSet(out) ? out : null;
};
export function toggleKind(f: Focus | null, kind: Kind): Focus | null {
  const { kinds, hand } = f ?? { kinds: [], hand: {} };
  // Not tidied: a goal that gives the same level may be taken away again, and what was set by hand has to be there then.
  const out = { kinds: kinds.includes(kind) ? kinds.filter(k => k !== kind) : [...kinds, kind], hand };
  return isSet(out) ? out : null;
}
/** "No goal" leaves what was set by hand. */
export function withoutGoals({ hand }: Focus): Focus | null {
  const out = { kinds: [], hand };
  return isSet(out) ? out : null;
}
/** What the screen shows before anything was picked: the same for all big muscles. */
export const shownLevels = (f: Focus | null) => levels(f) ?? fromKinds({ kinds: [], hand: {} });
/** The first tap raises a muscle, also where all of them are at More: otherwise nobody could pick one out of "Build muscle". */
export function tapped(f: Focus | null, muscle: string): Focus | null {
  const now = f ?? { kinds: [], hand: {} };
  const level = shownLevels(f)[muscle] ?? 'little';
  const next = level === 'more' && !raised(now.hand) ? 'more' : NEXT[level];
  return tidy({ ...now, hand: { ...now.hand, [muscle]: next } });
}

/** One muscle back to what the goals say. The other picks stay, also one that says the same as a goal. */
export function takenBack(f: Focus, muscle: string): Focus | null {
  const { [muscle]: _, ...hand } = f.hand;
  const out = { kinds: f.kinds, hand };
  return isSet(out) ? out : null;
}
/** The goals of a muscle, without what was set by hand. */
export const wantedBy = (f: Focus | null, muscle: string): boolean => !!f && muscle in marksOf(f.kinds);

/** The order of "Least first": what is furthest below its own mark on top, what matters little at the end. */
export function leastFirst(sets: Record<string, number>, f: Focus | null | undefined, all: string[]): string[] {
  const n = (m: string) => sets[m] ?? 0;
  if (!isSet(f)) return [...all].sort((a, b) => n(a) - n(b));
  const mark = markFor(f, 0);
  return [...all].sort(
    (a, b) =>
      Number(!mark(a)) - Number(!mark(b)) || (mark(a) ? n(a) / mark(a) - n(b) / mark(b) : n(a) - n(b)) || mark(b) - mark(a),
  );
}

/** From a file, the account or a newer version: only what this one understands. */
export function readFocus(v: unknown): Focus | null {
  const f = v as Partial<Focus> | null;
  if (!f || typeof f !== 'object') return null;
  const kinds = Array.isArray(f.kinds) ? [...new Set(f.kinds)].filter(k => KINDS.includes(k)) : [];
  const hand = Object.fromEntries(
    Object.entries(f.hand && typeof f.hand === 'object' ? f.hand : {}).filter(
      ([m, l]) => Object.hasOwn(MUSCLES.groups, m) && typeof l === 'string' && Object.hasOwn(MARK, l),
    ),
  );
  const out = { kinds, hand };
  return isSet(out) ? out : null;
}
