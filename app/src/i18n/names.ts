// Names of exercises, muscles, equipment and choices in the person's language.

import USES from '../../../body-viewer/data/muscle-uses.json';
import MUSCLES from '../../../body-viewer/data/muscles.json';
import { exercise, otherName, REGIONS } from '../exercises/exercises';
import { isOwn } from '../exercises/own';
import { baseId, choiceOf, SAY } from '../exercises/versions';
import { type Gym, PARTS, type Part, RACKS, REST } from '../gym/gym';
import { type ExerciseLanguageId, exercisesNow, lower, named, namedEquipment, namedExercise, t, upper } from './i18n';
import { APP_LANGUAGES, appLanguage, EXERCISE_LANGUAGES, type Language } from './languages';

const NAMES = MUSCLES.groups as Record<string, { name: string }>;
const FOR = USES.groups as Record<string, { en: string }>;
/** Parts of a muscle are not in the file of the body. */
export const HALF: Record<string, string> = {
  quads_hip: 'Quads across the hip',
  calves_upper: 'Upper calf',
  calves_deep: 'Deep calf',
};
/** Small muscles that only help a group: a name of their own, and one line in place of the numbers of the group. */
export const HELPERS = MUSCLES.helpers as Record<string, { name: string; line: string }>;
export const muscleName = (id: string) => named('muscles', id, NAMES[id]?.name ?? HALF[id] ?? HELPERS[id]?.name ?? id);
/** "Helps the triceps", or nothing for a muscle that counts by itself. */
export const helperLine = (id: string) => (HELPERS[id] ? named('helpers', id, HELPERS[id].line) : '');
/** One short line on what a muscle does. */
export const muscleUse = (id: string) => named('uses', id, FOR[id]?.en ?? '');
export const regionName = (id: string) => named('regions', id, REGIONS.find(r => r.id === id)?.name ?? id);
const part = new Map<string, Part>(PARTS.map(p => [p.id, p]));
export const partName = (id: string) => {
  if (id === RACKS.fine) return t('gym.dumbbells_fine');
  if (id === REST) return t('gym.rest');
  if (id === RACKS.second) return t('gym.dumbbells_second');
  return namedEquipment('parts', id, part.get(id)?.name ?? otherName(id) ?? id);
};
/** The English name of a part, when the shown one is a translation: it is what stands on many machines, and shows a translation that is wrong. */
export const englishPart = (id: string) => {
  const name = part.get(id)?.name ?? otherName(id) ?? '';
  return partName(id) === name ? '' : name;
};
export const groupName = (english: string) => namedEquipment('groups', english, english);
/** One choice of a version, "wide". */
export const choiceName = (v: string) => upper(namedExercise('choices', v, v));
const versionIn = (lang: ExerciseLanguageId, id: string) =>
  upper(
    Object.values(choiceOf(id))
      .map(v => namedExercise('choices', SAY[v] ?? v, SAY[v] ?? v, lang))
      .join(', '),
  );
const plainIn = (lang: ExerciseLanguageId, id: string) => {
  const e = exercise(baseId(id));
  // One of somebody's own whose description is not here has an id that says nothing.
  return e.unknown && isOwn(e.id) ? t('own') : namedExercise('exercises', e.id, e.name, lang);
};
const nameIn = (lang: ExerciseLanguageId, id: string) => {
  const v = versionIn(lang, id);
  return v ? `${plainIn(lang, id)}, ${lower(v[0]!)}${v.slice(1)}` : plainIn(lang, id);
};
/** "Wide grip, pause", or nothing for the usual version. */
export const versionName = (id: string) => versionIn(exercisesNow(), id);
export const plainName = (id: string) => plainIn(exercisesNow(), id);
/** With its version: "Pull-up, wide grip". */
export const nameOf = (id: string) => nameIn(exercisesNow(), id);
/** What the search looks for: the name that is shown, and the names in every language we have. People mix them in the gym. */
export const namesOf = (id: string): string[] => [
  ...new Set([
    nameOf(id),
    exercise(id).name,
    ...(Object.keys(EXERCISE_LANGUAGES) as ExerciseLanguageId[]).map(l => nameIn(l, id)),
  ]),
];
/** A muscle or a part of the body in every language of the app. */
export const inEvery = (kind: 'muscles' | 'regions', id: string): string[] =>
  (Object.keys(APP_LANGUAGES) as Language[]).flatMap(l => appLanguage(l).things[kind]?.[id] ?? []);
/** The gym at home that comes with the app has a name in both languages, until the person gives it one. */
export const gymName = (g: Pick<Gym, 'id' | 'name'>) => (g.id === 'home' && g.name === 'Home' ? t('gym.home') : g.name);
/** The English name with its version, when the shown one is a translation. Nothing for somebody's own exercise. */
export const englishName = (id: string) => {
  const name = nameIn('en', id);
  return exercise(baseId(id)).own || nameOf(id) === name ? '' : name;
};
/** The same for a muscle. */
export const englishMuscle = (id: string) => {
  const name = NAMES[id]?.name ?? HALF[id] ?? HELPERS[id]?.name ?? '';
  return muscleName(id) === name ? '' : name;
};
/** Lower case without accents, so that "drep" finds "Dřep". */
export const plainText = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
