// What a report takes along so that somebody else can see what the person saw. Taken at once with the tap, shown to the person line by line, and gone when the sheet closes.
import { motionOf, negativesOf } from '../body/motion';
import { exercise } from '../exercises/exercises';
import { languageNow } from '../i18n/i18n';
import { fpsLately } from '../shared/frames';
import { go, isSheet, type Route, routes } from '../shared/nav';
import { book, logged, S, saves, styleNow } from '../shared/store';
import { me, onNewPerson, signedIn } from '../sync/account';
import { current, desk } from '../workout/actions';
import type { Where } from './outbox';
import { whereNow } from './outbox';
import { type Page, readPage } from './picture';
import { exerciseIn, forgetTrail, isPrivate, nameOfRoute, realExercise, trail } from './trail';

export type Facts = Record<string, string | number | boolean>;
/** As the server takes it, docs/api.md. */
export interface Seen {
  facts?: Facts;
  steps?: [ago: number, what: string][];
  errors?: [ago: number, what: string][];
  /** JPEG in base64. In a list from the server only whether there is one. */
  picture?: string | boolean;
}
export interface Shot {
  app: Where;
  facts: Facts;
  steps: [number, string][];
  errors: [number, string][];
  page: Page | null;
}
/** Every fact there is. A test holds this list: a new one is a decision, not an accident. Never a name, a note, a gym, the body weight, or an id of the person. */
export const FACTS = [
  'under',
  'exercise',
  'drawn',
  'set',
  'sets',
  'set_kind',
  'set_kg',
  'set_n',
  'set_bar',
  'load',
  'asking',
  'timer',
  'workout_kind',
  'items',
  'style',
  'figure',
  'look',
  'colours',
  'theme',
  'weight_shown',
  'ask',
  'rest',
  'rest_seconds',
  'counter',
  'online',
  'saves',
  'workouts',
  'templates',
  'unsent',
  'refused',
  'signed_in',
  'installed',
  'text_size',
] as const;

function facts(route: Route, open: Route[]): Facts {
  const l = desk();
  const s = S.settings;
  const base = open.findLast(r => !isSheet(r))!;
  const inWorkout = base.at === 'workout' && !!l;
  const i = inWorkout ? current(l) : undefined;
  const ex = exerciseIn(route) || exerciseIn(base) || realExercise(i?.ex);
  const e = ex ? exercise(ex) : undefined;
  const set = i?.sets[l!.set];
  const down = (base.at === 'exercise' && base.down) || !!set?.down;
  const drawn = e && ((down && negativesOf(e)) || motionOf(e)?.play);
  const { waiting, refused } = book.left;
  const all: Partial<Record<(typeof FACTS)[number], string | number | boolean | undefined>> = {
    under: route === base ? undefined : nameOfRoute(base),
    exercise: ex,
    drawn: drawn?.filter(Boolean).join(' '),
    set: i ? l!.set + 1 : undefined,
    sets: i?.sets.length,
    set_kind: set
      ? [set.done && 'done', set.drop && 'drop', set.down && 'negatives', set.band && 'band'].filter(Boolean).join(' ')
      : undefined,
    set_kg: set?.kg ?? undefined,
    set_n: set?.n,
    set_bar: set?.bar,
    load: e?.load,
    asking: inWorkout ? !!l.ask : undefined,
    timer: inWorkout ? [l.rest && 'rest', l.hold && 'hold', l.warm && 'warm-up'].filter(Boolean).join(' ') : undefined,
    workout_kind: inWorkout ? (l.was ? 'correcting' : l.later ? 'filled in' : 'live') : undefined,
    items: inWorkout ? l.workout.items.length : undefined,
    style: styleNow(),
    figure: s.figure,
    look: s.look,
    colours: [s.scale, s.more, s.up, s.lower && 'lower'].filter(Boolean).join(' '),
    theme: s.theme,
    weight_shown: s.weight,
    ask: s.ask,
    rest: s.rest,
    rest_seconds: s.restSeconds,
    counter: s.counter,
    online: navigator.onLine,
    saves,
    workouts: logged().length,
    templates: S.templates.length,
    unsent: waiting,
    refused,
    signed_in: !!me() && !signedIn()!.out,
    installed: matchMedia('(display-mode: standalone)').matches,
    text_size: Math.round(Number.parseFloat(getComputedStyle(document.documentElement).fontSize)),
  };
  const out: Facts = {};
  for (const k of FACTS) {
    const v = all[k];
    if (v !== undefined && v !== '') out[k] = typeof v === 'string' ? v.slice(0, 80) : v;
  }
  return out;
}
let shot: Shot | null = null;
export const shotNow = () => shot;
export const forgetShot = () => {
  shot = null;
};
export function takeShot(): Shot {
  const open = routes.filter(r => !isPrivate(r));
  const route = open.at(-1)!;
  const { steps, errors } = trail();
  let page: Page | null = null;
  try {
    page = readPage();
  } catch {
    // A report without its picture is still a report.
  }
  shot = { app: whereNow(languageNow(), nameOfRoute(route), fpsLately()), facts: facts(route, open), steps, errors, page };
  return shot;
}
/** From the button on every screen. */
export function tellNow() {
  takeShot();
  go({ at: 'report' });
}
onNewPerson(() => {
  forgetShot();
  forgetTrail();
});
