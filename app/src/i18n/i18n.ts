// All words the person sees. A sentence is one entry, never glued from pieces (rule A3). What a language lacks is shown in English.
import type en from './en.json';
import {
  APP_LANGUAGES,
  appLanguage,
  EQUIPMENT,
  EXERCISE_LANGUAGES,
  type ExerciseLanguageId,
  exerciseLanguage,
  type Language,
} from './languages';

export type { ExerciseLanguageId, Language };
export type Key = keyof typeof en;
/** A number as {n} picks the plural form. */
type Params = Record<string, string | number>;

const LANGUAGES = Object.keys(APP_LANGUAGES) as Language[];
const RULES = new Map(LANGUAGES.map(l => [l, new Intl.PluralRules(appLanguage(l).locale)]));

let language: Language = 'en';
let exercises: ExerciseLanguageId = 'en';
/** The language of equipment: the one picked for exercises, else the app's, also when that has no exercises yet. */
let equipment: string = 'en';
export const languageNow = () => language;
/** The language of the names and steps of exercises. It can be another one than the app's. */
export const exercisesNow = () => exercises;
export const locale = () => appLanguage(language).locale;
const phones = () => globalThis.navigator?.language?.toLowerCase().split('-')[0] ?? '';
/** want: "auto" = like the phone. names: "app" = like the app. */
export function speak(want: Language | 'auto', names: ExerciseLanguageId | 'app' = 'app') {
  // Anything unknown, from a newer app or a damaged file, counts as "like the phone" or "like the app".
  const known = (l: string): l is Language => Object.hasOwn(APP_LANGUAGES, l);
  language = known(want) ? want : known(phones()) ? (phones() as Language) : 'en';
  // A language that only the app has shows the exercises in English
  const all = (l: string): l is ExerciseLanguageId => Object.hasOwn(EXERCISE_LANGUAGES, l);
  exercises = all(names) ? names : all(language) ? language : 'en';
  equipment = all(names) ? names : language;
  return language;
}

export function t(key: Key, p: Params = {}, lang = language): string {
  const said = appLanguage(lang).texts;
  const from = Object.hasOwn(said, key) ? lang : 'en';
  const entry = appLanguage(from).texts[key]!;
  const text = typeof entry === 'string' ? entry : (entry[RULES.get(from)!.select(Number(p.n))] ?? entry.other!);
  return text.replace(/\{(\w+)\}/g, (all, k: string) => {
    const v = p[k];
    return v == null ? all : typeof v === 'number' ? num(v) : v;
  });
}
/** Every word and sentence of the language now, by key, with all its plural forms. */
export const wordsNow = (): [Key, string[]][] =>
  Object.entries({ ...appLanguage('en').texts, ...appLanguage(language).texts }).map(([k, v]) => [
    k as Key,
    typeof v === 'string' ? [v] : Object.values(v),
  ]);
/** Building one of these costs up to 50 times more than using it, and a list of exercises needs hundreds. */
const KEPT = new Map<string, unknown>();
function kept<T>(what: string, o: object, build: (l: string) => T, by = locale()): T {
  const key = `${what} ${by} ${JSON.stringify(o)}`;
  let f = KEPT.get(key) as T | undefined;
  if (!f) {
    f = build(by);
    KEPT.set(key, f);
  }
  return f;
}
/** At most three decimals unless told otherwise, with the comma or point of the language. */
export function num(v: number, decimals = 3): string {
  const o = { maximumFractionDigits: decimals, useGrouping: false };
  return kept('number', o, l => new Intl.NumberFormat(l, o)).format(Math.round(v * 10 ** decimals) / 10 ** decimals);
}
/** A change: "+4.4%", in Czech "+4,4 %". v is 4.4. */
export const change = (v: number, decimals = 0) =>
  kept(
    'change',
    { decimals },
    l => new Intl.NumberFormat(l, { style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: decimals }),
  ).format(v / 100);
/** "a", "a and b", "a, b and c" */
export const list = (all: string[]) => kept('list', {}, l => new Intl.ListFormat(l, { type: 'conjunction' })).format(all);
/** For sorting names of exercises: "ch" comes after "h" in Czech, but not in English names. */
export const byName = (a: string, b: string) =>
  kept('names', {}, l => new Intl.Collator(l), exerciseLanguage(exercises).locale).compare(a, b);
/** Short facts in one line. They are no sentences, so no full stops; the space before the dot keeps it off the start of a line. */
export const facts = (...all: (string | false | null | undefined)[]) => all.filter(Boolean).join('\u00a0· ');
/** In the language of the app: a phone set to Turkish would make another letter of a capital I. */
export const lower = (s: string) => s.toLocaleLowerCase(locale());
export const upper = (s: string) => s && s[0]!.toLocaleUpperCase(locale()) + s.slice(1);

const own = (of: Record<string, string> | undefined, id: string) => (of && Object.hasOwn(of, id) ? of[id] : undefined);
/** Names of things that come from data files. English is in the data, other languages in a list by id. */
type Group = keyof typeof APP_LANGUAGES.cs.things;
export const named = (group: Group, id: string, english: string): string =>
  own(appLanguage(language).things[group], id) ?? english;
/** The same for exercises and the choices of their versions, in the language picked for them. */
export const namedExercise = (group: 'exercises' | 'choices', id: string, english: string, lang = exercises): string =>
  own(exerciseLanguage(lang).names[group], id) ?? english;

/** The same for equipment, its groups and those of the versions. */
export const namedEquipment = (group: 'parts' | 'groups', id: string, english: string): string =>
  own((EQUIPMENT as Record<string, Record<'parts' | 'groups', Record<string, string>>>)[equipment]?.[group], id) ?? english;

/** One of these keeps the time zone it was built in, and an app left open goes along on a flight. */
const zone = () => new Date().getTimezoneOffset();
/** A date that cannot be read stays empty; the formatter alone would throw and take the screen with it. */
const LAST_DATE = 8.64e15;
const dateText = (at: number, o: Intl.DateTimeFormatOptions) =>
  Math.abs(at) <= LAST_DATE ? kept(`date ${zone()}`, o, l => new Intl.DateTimeFormat(l, o)).format(at) : '';
export const date = (at: number, o: Intl.DateTimeFormatOptions) => dateText(at, o);
export const time = (at: number) => dateText(at, { hour: 'numeric', minute: '2-digit' });
/** "today", "yesterday", "12 Dec", with the year when it is long ago or asked for. */
export function day(at: number, year = false): string {
  const n = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5);
  if (n === 0) return t('day.today');
  if (n === 1) return t('day.yesterday');
  return date(at, { day: 'numeric', month: 'short', ...(year || n > 300 ? { year: 'numeric' } : {}) });
}
