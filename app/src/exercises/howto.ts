// How an exercise is done. English in howto.json, mostly from the Open Exercises Dataset (CC BY 4.0, "open/" and the name there), Czech begun with Hypertrophica (MIT), both credited in the app.
// The other languages are in steps/, and people write them by hand.
import { exercisesNow, t } from '../i18n/i18n';
import { APP_LANGUAGES, exerciseLanguage, type Language, type Steps } from '../i18n/languages';
import DATA from './howto.json';
import { baseId, choiceOf } from './versions';

const ENGLISH = DATA as unknown as Record<string, Steps & { from: string }>;
/** The steps of negatives, by exercise: getting to the top without the lift is a different one each time. */
const DOWN: Record<string, 'pull' | 'dip' | 'push' | 'row' | 'nordic' | 'pistol'> = {
  'pull-up': 'pull',
  'chin-up': 'pull',
  dip: 'dip',
  'push-up': 'push',
  'inverted-row': 'row',
  'ring-row': 'row',
  'nordic-curl': 'nordic',
  'pistol-squat': 'pistol',
};
/** These belong to the app's own texts, but are read beside the names of exercises. */
const inApp = () => (Object.hasOwn(APP_LANGUAGES, exercisesNow()) ? (exercisesNow() as Language) : 'en');
export function howDown(id: string): { steps: string[] } | undefined {
  const k = DOWN[baseId(id)];
  return k && { steps: t(`negatives.steps_${k}`, {}, inApp()).split('\n') };
}
/** Whose the steps are: 'ours', 'open' with the page of the Open Exercises Dataset, or 'theirs' for a translation, which may also rest on Hypertrophica. */
export function stepsFrom(id: string): { whose: 'ours' | 'open' | 'theirs'; page?: string } | undefined {
  const base = baseId(id);
  if (!Object.hasOwn(ENGLISH, base)) return undefined;
  if (Object.hasOwn(exerciseLanguage(exercisesNow()).steps, base)) return { whose: 'theirs' };
  const { from } = ENGLISH[base]!;
  return from.startsWith('open/') ? { whose: 'open', page: from.slice(5) } : { whose: 'ours' };
}
/** Of an exercise or a version of it. All in one language: English when the text is missing, or what this version changes in it. */
export function howTo(id: string): { steps: string[] } | undefined {
  const base = baseId(id);
  const english = Object.hasOwn(ENGLISH, base) ? ENGLISH[base] : undefined;
  if (!english) return undefined;
  const picked = Object.entries(choiceOf(id)).map(([group, choice]) => `${group}:${choice}`);
  const all = exerciseLanguage(exercisesNow()).steps;
  const theirs = Object.hasOwn(all, base) ? all[base] : undefined;
  const whole = theirs?.steps.length && picked.every(k => !english.versions?.[k] || theirs.versions?.[k]);
  const e = whole ? theirs : english;
  let { steps } = e;
  for (const k of picked) for (const [was, now] of e.versions?.[k] ?? []) steps = steps.map(s => s.replace(was, () => now));
  return { steps };
}
