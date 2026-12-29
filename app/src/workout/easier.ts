// Easier ways of an exercise and the way up from them. Only offered where they are possible.
import { type Exercise, exercise, OFFERED } from '../exercises/exercises';
import { fame } from '../exercises/search';
import { baseId, choiceOf, choices, easesWithHelp, versionId, withHelp } from '../exercises/versions';
import { thinner } from './bands';
import type { Item, OwnBand, WorkSet } from './types';

/** Other exercises that lead to this one, the closest first. Our judgement. */
const RELATED: Record<string, string[]> = {
  'pull-up': ['inverted-row', 'lat-pulldown'],
  'chin-up': ['inverted-row', 'lat-pulldown~grip:underhand'],
  dip: ['machine-dip', 'push-up', 'bench-dip'],
  'weighted-dip': ['dip'],
  'push-up': ['wall-push-up'],
  'decline-push-up': ['push-up'],
  'pike-push-up': ['machine-shoulder-press', 'push-up'],
  'ring-row': ['seated-cable-row'],
  'inverted-row': ['seated-cable-row'],
  'nordic-curl': ['lying-leg-curl', 'seated-leg-curl'],
  'pistol-squat': ['ring-pistol-squat', 'floor-split-squat', 'bodyweight-squat'],
  'hanging-leg-raise': ['bar-knee-raise', 'hanging-knee-raise', 'lying-leg-raise'],
  'toes-to-bar': ['hanging-leg-raise', 'bar-knee-raise'],
  'side-plank': ['kneeling-side-plank'],
  'side-plank-leg-raise': ['side-plank'],
  'hollow-hold': ['dead-bug'],
  'l-sit': ['bar-knee-raise'],
  'v-up': ['crunch'],
  'decline-sit-up': ['sit-up'],
  'reverse-nordic-curl': ['leg-extension'],
  'single-leg-glute-bridge': ['glute-bridge'],
  'single-leg-calf-raise': ['calf-raise'],
  'neutral-grip-pull-up': ['inverted-row', 'lat-pulldown'],
  'flexed-arm-hang': ['dead-hang'],
  'ring-dip': ['dip'],
  'ring-push-up': ['push-up'],
  'archer-push-up': ['push-up'],
  'shrimp-squat': ['floor-split-squat', 'bodyweight-squat'],
  'glute-ham-raise': ['lying-leg-curl', 'seated-leg-curl'],
  'single-leg-hip-thrust': ['bodyweight-hip-thrust'],
  'copenhagen-plank': ['side-lying-hip-adduction'],
  'dragon-flag': ['lying-leg-raise'],
  'decline-crunch': ['crunch'],
  'weighted-crunch': ['crunch'],
  'weighted-sit-up': ['sit-up'],
  'handstand-push-up': ['pike-push-up', 'machine-shoulder-press'],
  'ring-pull-up': ['inverted-row', 'lat-pulldown'],
  'l-sit-pull-up': ['pull-up', 'lat-pulldown'],
  'sternum-chin-up': ['chin-up', 'lat-pulldown~grip:underhand'],
  'straight-bar-dip': ['bench-dip', 'push-up'],
  'diamond-push-up': ['push-up'],
  'dumbbell-deficit-push-up': ['push-up'],
  'pseudo-planche-push-up': ['push-up'],
  'spiderman-push-up': ['push-up'],
  'hindu-push-up': ['push-up'],
  'long-lever-plank': ['plank'],
  'weighted-plank': ['plank'],
  'weighted-decline-sit-up': ['decline-sit-up', 'sit-up'],
  'dumbbell-pistol-squat': ['pistol-squat', 'ring-pistol-squat'],
  'ring-pistol-squat': ['floor-split-squat', 'bodyweight-squat'],
  'ab-wheel-standing-rollout': ['ab-wheel'],
  'hanging-twisting-leg-raise': ['hanging-oblique-knee-raise'],
  'ring-pike': ['ring-knee-tuck'],
  'front-lever': ['tuck-front-lever'],
  'tuck-front-lever': ['inverted-row'],
  'ring-support-hold': ['scapular-dip'],
  'ring-fallout': ['ab-wheel', 'plank'],
  'barbell-rollout': ['ab-wheel', 'plank'],
  'ab-wheel': ['plank'],
  'parallel-bar-leg-raise': ['hanging-knee-raise'],
  'captains-chair-leg-raise': ['hanging-knee-raise'],
  'v-sit': ['seated-knee-tuck'],
  'sissy-squat': ['leg-extension'],
  'sliding-leg-curl': ['lying-leg-curl', 'seated-leg-curl'],
  'ring-leg-curl': ['lying-leg-curl', 'seated-leg-curl'],
  'ring-chest-fly': ['ring-push-up', 'push-up'],
  'ring-curl': ['dumbbell-curl'],
  'ring-triceps-extension': ['bodyweight-triceps-extension', 'rope-pushdown'],
  'bodyweight-triceps-extension': ['rope-pushdown'],
  'ring-bulgarian-split-squat': ['floor-split-squat'],
  'ghd-sit-up': ['sit-up'],
  'jump-lunge': ['forward-lunge'],
  'cossack-squat': ['lateral-lunge'],
  'bodyweight-single-leg-deadlift': ['dumbbell-romanian-deadlift'],
  'overhead-squat': ['goblet-squat'],
  'barbell-single-leg-deadlift': ['romanian-deadlift'],
};
/** One of the harder ways that is worth taking for most people, and the text that says why. */
const ADVISED: Record<string, { ex: string; why: 'variant.single_leg_why' }> = {
  'calf-raise': { ex: 'single-leg-calf-raise', why: 'variant.single_leg_why' },
};
export const advised = (ex: string) => ADVISED[baseId(ex)];
/** Read backwards these would be wrong: with enough weight they are as hard as what they lead to. */
const NOT_HARDER = ['seated-cable-row', 'dumbbell-romanian-deadlift'];
/** Kinds of help and easier positions, the hardest first. */
const HELP = ['band', 'machine', 'feet on a box'];
const POSITION: Record<string, [group: string, value: string][]> = {
  'push-up': [
    ['raised', 'hands'],
    ['body', 'kneeling'],
  ],
  'bodyweight-triceps-extension': [['body', 'hands on a bar']],
};
const positions = (base: Exercise) => POSITION[base.id] ?? [];
/** Whether the easier ways say all of a group of choices already. */
export const inWays = (base: Exercise, group: { id: string; values: string[] }) =>
  group.values.slice(1).every(v => positions(base).some(p => p[0] === group.id && p[1] === v));
interface Way {
  /** What it leads to. The exercise itself for negatives. */
  ex: string;
  kind: 'negatives' | 'version' | 'other';
}
/** The hardest first, the easiest last. Empty for exercises without easier ways. */
function easierAll(ex: string): Way[] {
  const base = exercise(baseId(ex));
  const now = exercise(ex);
  const way = (id: string, kind: Way['kind']): Way => ({ ex: id, kind });
  const out: Way[] = [];
  if (base.negatives && now.negatives) out.push(way(ex, 'negatives'));
  if (base.load === 'body' && base.id !== 'inverted-row')
    for (const h of HELP) {
      const id = withHelp(base, ex, h);
      if (id && choiceOf(ex).help !== h) out.push(way(id, 'version'));
    }
  for (const [group, value] of positions(base))
    if (choices(base).some(g => g.id === group && g.values.includes(value)) && choiceOf(ex)[group] !== value)
      out.push(way(versionId(base, { ...choiceOf(ex), [group]: value }), 'version'));
  for (const id of RELATED[base.id] ?? []) out.push(way(id, 'other'));
  return out;
}

/** So many harder ones at most: a push-up leads to a dozen. */
const MOST_HARDER = 5;
/** The same links read backwards: this exercise without its help, or else those it leads to, the closest first. */
function harderAll(ex: string): Way[] {
  const base = exercise(baseId(ex));
  const now = exercise(ex);
  const c = choiceOf(ex);
  const way = (id: string, kind: Way['kind']): Way => ({ ex: id, kind });
  const out: Way[] = [];
  if (now.helped || now.aided) out.push(way(withHelp(base, ex, '')!, 'version'));
  for (const [group, value] of positions(base))
    if (c[group] === value) out.push(way(versionId(base, { ...c, [group]: '' }), 'version'));
  if (!out.length && !NOT_HARDER.includes(base.id))
    out.push(
      ...OFFERED.map(e => ({ e, far: (RELATED[e.id] ?? []).findIndex(r => baseId(r) === base.id) }))
        .filter(o => o.far >= 0)
        .sort((a, b) => a.far - b.far || fame(a.e.id) - fame(b.e.id))
        .map(o => way(o.e.id, 'other')),
    );
  return out;
}

/** Our judgement, not from a study: so many, with this many left, in two workouts in a row. */
export const READY = { negatives: 5, band: 10, left: 1 };
const enough = (s: WorkSet | undefined, n: number) => !!s && s.n >= n && (s.rir ?? 0) >= READY.left;
/** After two good workouts in a row: a first full rep, or the thinner band. last: the latest workouts of this version, newest first. */
export function nextEasier(
  e: Exercise,
  last: Item[],
  bands: OwnBand[],
): { kind: 'full' } | { kind: 'band'; from: string; to: OwnBand } | null {
  if (last.length < 2) return null;
  const ends = last.slice(0, 2).map(i => i.sets.filter(s => s.done).at(-1));
  if (e.negatives)
    return last.slice(0, 2).every(i => i.sets.every(s => !s.done || s.down)) && ends.every(s => enough(s, READY.negatives))
      ? { kind: 'full' }
      : null;
  const from = ends[0]?.band?.id;
  if (!e.banded || !from || ends[1]?.band?.id !== from || !ends.every(s => enough(s, READY.band))) return null;
  const to = thinner(bands, from);
  return to ? { kind: 'band', from, to } : null;
}

/** One row of the sheet "Variant". */
export interface Rung {
  /** The same for a row whatever the grip is. */
  key: string;
  kind: 'usual' | 'more' | Way['kind'];
  ex: string;
}
/** The version without help and in the usual position: the middle of the ladder. Grip, tempo and side stay. */
function plainWay(ex: string): string {
  const base = exercise(baseId(ex));
  const c = { ...choiceOf(ex) };
  if (easesWithHelp(base)) c.help = '';
  for (const [group] of positions(base)) c[group] = '';
  return versionId(base, c);
}
/** Every way of an exercise in one fixed order, the hardest first, whatever is being done now and whatever the gym has. */
export function ladder(ex: string): { harder: Rung[]; usual: Rung; easier: Rung[] } {
  const free = plainWay(ex);
  const e = exercise(free);
  const rung = (w: Way): Rung => ({
    key: w.kind === 'version' ? added(w.ex, free) : w.kind === 'other' ? w.ex : w.kind,
    kind: w.kind,
    ex: w.ex,
  });
  const harder = harderAll(free).slice(0, MOST_HARDER).reverse().map(rung);
  if (e.load === 'body' && e.lifts && !e.timed && !harder.some(r => r.ex.startsWith('weighted-')))
    harder.push({ key: 'more', kind: 'more', ex: free });
  return { harder, usual: { key: 'usual', kind: 'usual', ex: free }, easier: easierAll(free).map(rung) };
}
/** What a version adds to the usual one, such as "help:band". */
const added = (ex: string, free: string) => {
  const was = choiceOf(free);
  return Object.entries(choiceOf(ex))
    .filter(([g, v]) => was[g] !== v)
    .map(o => o.join(':'))
    .join('~');
};
/** Whether there is anything to pick: 131 of 512 exercises. */
export const hasWays = (ex: string) => {
  const { harder, easier } = ladder(ex);
  return harder.length + easier.length > 0 || choices(exercise(baseId(ex))).length > 0;
};
/** The muscles that do clearly more and clearly less in another exercise, at most two and one. */
export function changes(ex: string, to: string): { more: string[]; less: string[] } {
  const [a, b] = [exercise(ex).muscles, exercise(to).muscles];
  const by = [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .map(m => ({ m, d: (b[m] ?? 0) - (a[m] ?? 0) }))
    .sort((x, y) => y.d - x.d);
  return {
    more: by
      .filter(o => o.d >= 0.3)
      .slice(0, 2)
      .map(o => o.m),
    less: by
      .filter(o => o.d <= -0.3)
      .slice(-1)
      .map(o => o.m),
  };
}
