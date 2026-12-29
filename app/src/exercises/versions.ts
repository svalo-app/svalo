// Versions of an exercise: the movement is stored once, a version adds fixed choices to it.
// A version is part of the exercise's id, "pull-up~grip:wide", so plans, history and records keep versions apart by themselves.

import type { Exercise } from './exercises';
import DATA from './versions.json';

type Choice = Record<string, string>;
export const GROUPS = DATA.groups;
const ALLOWED = DATA.allowed as Record<string, Record<string, string[]>>,
  NONE_FIRST = ['help', 'raised', 'rep'];
export const ALL_CHOICES = [...new Set(Object.values(ALLOWED).flatMap(g => Object.values(g).flat()))];
/** Words that need more than the bare choice once the group's name is not beside them. */
export const SAY: Record<string, string> = {
  wide: 'wide grip',
  close: 'close grip',
  overhand: 'overhand grip',
  underhand: 'underhand grip',
  neutral: 'neutral grip',
  'shoulder width': 'shoulder-width grip',
  medium: 'medium grip',
  band: 'band help',
  machine: 'machine help',
  heels: 'heels raised',
  toes: 'toes raised',
  'front foot': 'front foot raised',
  hands: 'hands raised',
  'hand on something for balance': 'hand for balance',
  parallel: 'to parallel',
  half: 'half depth',
  quarter: 'quarter depth',
};
const NEEDS: Record<string, string[]> = {
  'help:band': ['band'],
  'help:feet on a box': ['box', 'bench'],
  'help:machine': ['assist-machine'],
  'help:chest on a pad': ['bench'],
  'raised:heels': ['barbell', 'box'],
  'raised:toes': ['barbell', 'box'],
  'raised:front foot': ['box', 'barbell'],
  'raised:hands': ['box', 'dumbbells'],
  'body:on an incline': ['bench'],
  'body:seated': ['bench'],
  // A bar that stays where it is: in a rack, or the fixed one of a Smith machine.
  'body:hands on a bar': ['rack', 'smith'],
  'rep:push against something fixed': ['rack'],
};
/** Versions that people know as an exercise of their own. The search lists them too. */
export const KNOWN_VERSIONS = [
  'back-squat~load:front of the shoulders',
  'dumbbell-romanian-deadlift~sides:one side',
  'bench-press~grip:close',
];
/** Exercises a person made that ours took the place of: from then on their sets belong to it, wherever they are looked up. */
const joined = new Map<string, string>();
export function setJoined(all: [own: string, ours: string][]) {
  joined.clear();
  for (const [own, ours] of all) joined.set(own, ours);
}
/** The id others know it by: ours, when it was joined to one of ours. */
export const joinedId = (id: string) => joined.get(id) ?? id;
export const baseId = (id: string) => {
  const base = id.split('~')[0]!;
  return joinedId(base);
};
export const choiceOf = (id: string): Choice =>
  Object.fromEntries(
    id
      .split('~')
      .slice(1)
      .map(t => t.split(':') as [string, string]),
  );
/** The choices offered for an exercise. '' stands for nothing special; the first one is the usual version. */
export function choices(e: Exercise): { id: string; name: string; values: string[] }[] {
  const own = ALLOWED[baseId(e.id)] ?? {};
  return GROUPS.flatMap(g => {
    const v = own[g.id];
    if (!v) return [];
    const values = NONE_FIRST.includes(g.id) && !(g.id === 'rep' && v[0] === 'hold still') ? ['', ...v] : v;
    return values.length > 1 ? [{ ...g, values }] : [];
  });
}
export const hasVersions = (e: Exercise) => choices(e).length > 0;
/** The id of a version. Usual choices are left out, so the usual version is the plain id. */
export const versionId = (base: Exercise, c: Choice) =>
  [
    base.id,
    ...choices(base)
      .filter(g => c[g.id] && c[g.id] !== g.values[0])
      .map(g => `${g.id}:${c[g.id]}`),
  ].join('~');
/** In English, for data that leaves the app. The screens use versionName in names.ts. */
export const versionText = (id: string) => {
  const t = Object.values(choiceOf(id))
    .map(v => SAY[v] ?? v)
    .join(', ');
  return t && t[0]!.toUpperCase() + t.slice(1);
};
/** The exercise with its choices worked in: name, load, equipment, sides, seconds. */
export function versionOf(base: Exercise, id: string): Exercise {
  const c = choiceOf(id),
    e: Exercise = { ...base, id, name: `${base.name}, ${versionText(id).toLowerCase()}`, needs: [...base.needs] },
    legs = ['quads', 'hamstrings', 'glutes'].some(m => (base.muscles[m] ?? 0) >= 0.7);
  for (const [g, v] of Object.entries(c)) {
    const n = NEEDS[`${g}:${v}`];
    if (n && !e.needs.some(o => n.some(p => o.includes(p)))) e.needs.push(n);
  }
  if (c.sides) {
    if (c.sides === 'both sides') delete e.sides;
    else e.sides = true;
    if (c.sides === 'one side' && base.load === 'pair' && !legs) e.load = 'single';
  }
  // Where own weight comes first the others are held.
  if (c.load && ALLOWED[base.id]?.load?.[0] === 'own weight') e.needs.push(['dumbbells', 'kettlebells']);
  if (c.body === 'on the floor') e.needs = e.needs.filter(n => !n.includes('box'));
  if (base.load === 'pair' && c.load) {
    if (c.load === 'on the back') {
      e.load = 'barbell';
      e.needs = [['barbell'], ['rack'], ...e.needs.filter(n => !n.includes('dumbbells'))];
    } else if (c.load !== 'at the sides') e.load = 'single';
  }
  if (c.help === 'machine') {
    e.helped = true;
    // The machine has its own bar and handles.
    e.needs = e.needs.filter(n => !n.includes('pull-up-bar') && !n.includes('dip-stand'));
  }
  // Feet on a box make a row under a bar harder, not easier.
  if (base.load === 'body' && (c.help === 'band' || (c.help === 'feet on a box' && base.id !== 'inverted-row'))) e.aided = true;
  if (e.aided && c.help === 'band') e.banded = true;
  if (e.helped || e.aided || c.rep === 'hold still' || c.rep === 'explosive') delete e.negatives;
  if (c.help) delete e.practice;
  if (c.rep) {
    if (c.rep === 'hold still') e.timed = true;
    else delete e.timed;
  }
  return e;
}
/** Help that makes it easier stands with the easier ways, any other help beside the grips. */
export const easesWithHelp = (base: Exercise) => base.load === 'body' && base.id !== 'inverted-row' && !!ALLOWED[base.id]?.help;
/** The same version with another kind of help, '' for none. Null where there is no such help. */
export function withHelp(base: Exercise, id: string, help: string) {
  if (help && !ALLOWED[base.id]?.help?.includes(help)) return null;
  return versionId(base, { ...choiceOf(id), help });
}
/** The version with help from a machine, or null where there is none. */
export const withMachine = (base: Exercise, id: string) => (choiceOf(id).help ? null : withHelp(base, id, 'machine'));
/** Versions with the same key share last time and best. How a rep is done does not split them, except holds, which are counted in seconds. */
export function recordId(base: Exercise, id: string) {
  const c = choiceOf(id);
  if (c.rep && !!base.timed === (c.rep === 'hold still')) delete c.rep;
  return versionId(base, c);
}
