// Finds our exercise for a name from another app. Only a sure match is taken, a wrong exercise is worse than a question.
import { EXERCISES, exercise, type Load, OFFERED, ownOffered } from '../exercises/exercises';
import { renown } from '../exercises/search';
import { choices, KNOWN_VERSIONS, SAY, versionId } from '../exercises/versions';
import { t } from '../i18n/i18n';
import { EXERCISE_LANGUAGES } from '../i18n/languages';
import { plainText } from '../i18n/names';
import KNOWN from './known.json';

const SAME: Record<string, string> = {
  biceps: 'bicep',
  triceps: 'tricep',
  hamstrings: 'hamstring',
  flye: 'fly',
  flyes: 'fly',
  dbs: 'dumbbell',
};
const SMALL = new Set(['a', 'an', 'and', 'the', 'with', 'on', 'of', 'in']);
const words = (name: string) =>
  plainText(name)
    .replace(/['’]s\b/g, '')
    .replace(/pull-?ups?\b/g, 'pull up')
    .replace(/push-?ups?\b/g, 'push up')
    .replace(/chin-?ups?\b/g, 'chin up')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(w => w && !SMALL.has(w))
    .map(w => SAME[w] ?? (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
/** Brackets, plurals and the order of words make no difference: "Squat (Barbell)" is "Barbell squat". */
export const keyOf = (name: string) => [...new Set(words(name))].sort().join(' ');

let table: Map<string, string> | undefined;
function known() {
  if (table) return table;
  table = new Map();
  const others = Object.values(EXERCISE_LANGUAGES).map(l => l.names.exercises as Record<string, string>);
  for (const [id, names] of Object.entries(KNOWN.names)) for (const n of names) table.set(keyOf(n), id);
  for (const id of KNOWN_VERSIONS) table.set(keyOf(exercise(id).name), id);
  for (const e of EXERCISES) for (const n of [...others.map(o => o[e.id]), e.name]) if (n) table.set(keyOf(n), e.id);
  return table;
}
/** One of ours with this very name, in any language it speaks. */
export const sure = (name: string) => known().get(keyOf(name)) ?? null;
/** No name of ours has nearly as many commas. */
const MOST_PARTS = 12;
/** "Pull-up, wide grip", as this app writes it itself. */
function own(name: string): string | null {
  const parts = name.split(', ');
  if (parts.length > MOST_PARTS) return null;
  for (let k = parts.length - 1; k > 0; k--) {
    const e = EXERCISES.find(o => o.name === parts.slice(0, k).join(', '));
    if (!e) continue;
    const said = parts.slice(k);
    const c = Object.fromEntries(
      choices(e).flatMap(g => {
        const v = g.values.find(o => o && said.includes((SAY[o] ?? o).toLowerCase()));
        return v ? [[g.id, v]] : [];
      }),
    );
    return Object.keys(c).length === said.length ? versionId(e, c) : null;
  }
  return null;
}
export const match = (name: string): string | null =>
  (Object.hasOwn(KNOWN.garmin, name) ? (KNOWN.garmin as Record<string, string>)[name]! : null) ??
  // The person's own first: they may have made one before we had it.
  ownOffered().find(e => keyOf(e.name) === keyOf(name))?.id ??
  sure(name) ??
  own(name);

/** Kit says little about the movement. */
const KIT = new Set(['barbell', 'dumbbell', 'cable', 'machine', 'kettlebell', 'bodyweight', 'weighted', 'band', 'smith']);
const KIT_OF: Record<Load, string[]> = {
  barbell: ['barbell'],
  pair: ['dumbbell'],
  single: ['dumbbell', 'kettlebell'],
  plates: ['machine'],
  stack: ['machine', 'cable'],
  body: ['bodyweight', 'weighted'],
  band: ['band'],
};
/** "Squat" alone means the back squat, although "Bodyweight squat" has fewer other words. */
const LIFT = 0.3;
const NEAR = 0.35;
/** 0 to 1: how much of two names is the same. */
function alike(a: string[], b: string[]): number {
  const weigh = (l: Iterable<string>) => [...l].reduce((n, w) => n + (KIT.has(w) ? 0.3 : 1), 0);
  const [x, y] = [new Set(a), new Set(b)];
  return (2 * weigh([...y].filter(w => x.has(w)))) / (weigh(x) + weigh(y) || 1);
}
/** The other way: names of another app that could be this exercise of ours. */
export const likely = <T extends { title: string }>(ex: string, list: T[]): T[] =>
  list
    .map(e => ({ e, like: alike(words(exercise(ex).name), words(e.title)) }))
    .filter(o => o.like >= NEAR)
    .sort((a, b) => b.like - a.like)
    .slice(0, 3)
    .map(o => o.e);
/** Up to three exercises that share the telling words, for one tap instead of a search. */
export function guesses(name: string): string[] {
  const mine = words(title(name));
  const kit = mine.filter(w => KIT.has(w));
  return OFFERED.map(e => {
    const its = words(e.name);
    const tools = its.filter(w => KIT.has(w));
    // A kettlebell row is not a guess for a dumbbell row, although both are done with a pair.
    const other =
      kit.length && (!kit.some(w => KIT_OF[e.load].includes(w)) || (tools.length && !tools.some(w => kit.includes(w))));
    return { id: e.id, like: alike(mine, its) * (other ? 0.5 : 1) };
  })
    .filter(o => o.like >= NEAR)
    .sort((a, b) => b.like - a.like + LIFT * (renown(b.id) - renown(a.id)))
    .slice(0, 3)
    .map(o => o.id);
}
/** What stands on the screen. Garmin files hold numbers, whose groups have names here. */
export function title(name: string): string {
  const g = /^(\d+)(?:\.(\d+))?$/.exec(name);
  if (!g) return name || t('load.no_name');
  const group = (KNOWN.garminGroups as Record<string, string>)[g[1]!];
  if (!group) return t('load.no_name');
  return g[2] ? t('load.garmin_type', { group, n: g[2] }) : group;
}
