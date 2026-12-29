// The only place where a language is registered. A file may be incomplete: whatever is missing is shown in English.
// `npm run missing` counts what a language still lacks and writes the English beside it. How to add one: README.md, "Languages".
import csEquipment from '../exercises/equipment/cs.json';
import skEquipment from '../exercises/equipment/sk.json';
import csNames from '../exercises/names/cs.json';
import csSteps from '../exercises/steps/cs.json';
import cs from './cs.json';
import en from './en.json';
import sk from './sk.json';
import csThings from './things/cs.json';
import skThings from './things/sk.json';

/** A text with a number picks the form by the plural rules of the language. */
type Forms = Partial<Record<Intl.LDMLPluralRule, string>>;
type Texts = Record<string, string | Forms>;
/** Names of muscles, colours and the like, by kind and id. The English ones are in the data. */
type Things = Record<string, Record<string, string>>;
interface AppLanguage {
  /** In the language itself. */
  name: string;
  locale: string;
  texts: Texts;
  things: Things;
}
/** These words become those, in the one step that has them. */
type Changes = [was: string, now: string][];
export interface Steps {
  steps: string[];
  /** What a version changes, by "group:choice". An empty list says that nothing has to change. */
  versions?: Record<string, Changes>;
}
interface ExerciseLanguage {
  name: string;
  locale: string;
  names: { exercises: Record<string, string>; choices: Record<string, string> };
  steps: Record<string, Steps>;
}
/** What the app itself speaks. */
export const APP_LANGUAGES = {
  en: { name: 'English', locale: 'en-GB', texts: en, things: {} },
  cs: { name: 'Čeština', locale: 'cs-CZ', texts: cs, things: csThings },
  sk: { name: 'Slovenčina', locale: 'sk-SK', texts: sk, things: skThings },
} satisfies Record<string, AppLanguage>;
/** Names and steps of exercises. English comes with the exercises. */
export const EXERCISE_LANGUAGES = {
  en: { name: 'English', locale: 'en-GB', names: { exercises: {}, choices: {} }, steps: {} },
  cs: { name: 'Čeština', locale: 'cs-CZ', names: csNames, steps: csSteps as unknown as Record<string, Steps> },
} satisfies Record<string, ExerciseLanguage>;

/** Names of equipment and of its groups. They go with the exercises, but a language may have them before it has any exercise. */
export const EQUIPMENT = { cs: csEquipment, sk: skEquipment };

export type Language = keyof typeof APP_LANGUAGES;
export type ExerciseLanguageId = keyof typeof EXERCISE_LANGUAGES;
export const appLanguage = (id: Language): AppLanguage => APP_LANGUAGES[id];
export const exerciseLanguage = (id: ExerciseLanguageId): ExerciseLanguage => EXERCISE_LANGUAGES[id];
