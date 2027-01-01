// The last steps in the app and the last faults, kept in memory only, so that a report can say how it came to be.
// Never a word of the person: a button is known by the key of its word, a fault by its kind and its place in the script.

import { EXERCISES } from '../exercises/exercises';
import { baseId } from '../exercises/versions';
import { keyOf } from '../i18n/known';
import { type Route, routes } from '../shared/nav';

/** When, and what. */
type Event = [at: number, what: string];
const STEPS = 30;
const FAULTS = 5;
let steps: Event[] = [];
let faults: Event[] = [];
const keep = (list: Event[], what: string, most: number) => [...list, [Date.now(), what] as Event].slice(-most);

/** Screens that hold little besides the app's own words and the person's training. Only these can be drawn, and only on these a tap is remembered. A new screen is not among them until somebody adds it here. */
const OPEN = new Set<Route['at']>([
  'home',
  'you',
  'body',
  'history',
  'library',
  'gym',
  'plan',
  'ahead',
  'workout',
  'training',
  'settings',
  'language',
  'files',
  'help',
  'try',
  'trash',
  'path',
  'pathStart',
  'running',
  'run',
  'usual',
  'legs',
  'look',
  'muscles',
  'week',
  'credits',
  'style',
  'styleHere',
  'bands',
  'bandPick',
  'display',
  'band',
  'bandTest',
  'changes',
  'data',
  'madeUp',
  'ready',
  'plans',
  'phoneApp',
  'summary',
  'past',
  'exercise',
  'figure',
  'pick',
  'more',
  'order',
  'finish',
  'note',
  'keypad',
  'join',
  'target',
  'planned',
  'nameTemplate',
  'nameWorkout',
  'leave',
  'gyms',
  'gymName',
  'ratio',
  'empty',
  'when',
  'origin',
  'variant',
  'large',
]);
export const isOpen = (r: Route) => OPEN.has(r.at);

const REAL = new Set(EXERCISES.map(e => e.id));
/** An exercise with its version, never a made-up id. One of the person's own that was joined to ours goes by the id of ours. */
export const realExercise = (ex: unknown): string => {
  if (typeof ex !== 'string' || !REAL.has(baseId(ex))) return '';
  return [baseId(ex), ...ex.split('~').slice(1)].join('~');
};
export const exerciseIn = (r: Route): string => ('ex' in r ? realExercise(r.ex) : '');
/** Screens about health. A report names the one below: that somebody was here says already that something hurts. */
const PRIVATE = new Set<Route['at']>(['hurts', 'instead', 'weigh', 'bodyWeight']);
export const isPrivate = (r: Route) => PRIVATE.has(r.at);
export const nameOfRoute = (r: Route) => (isPrivate(r) ? 'private' : openName(r));
const openName = (r: Route) => [r.at, exerciseIn(r)].filter(Boolean).join(' ');

let seen: Route | undefined;
/** Called after every drawing: a step when another screen is on top. */
export function screenShown() {
  const now = routes.at(-1)!;
  // Coming back from a private screen is no step either: the same screen twice in a row would show the gap.
  if (now === seen || isPrivate(now)) return;
  seen = now;
  if (now.at !== 'report') steps = keep(steps, nameOfRoute(now), STEPS);
}
/** What a tapped thing is called in the code. */
function called(e: Element): string {
  const b = e.closest('button, a, summary, label, input, textarea, [role="slider"], canvas');
  if (!b) return '';
  const texts = [b.getAttribute('aria-label'), b.querySelector('b, h2')?.textContent, b.textContent];
  const key = texts.map(s => keyOf(s ?? '')).find(Boolean);
  const kind = [b.tagName.toLowerCase(), ...b.classList].slice(0, 3).join('.');
  return key ? `${key} (${kind})` : kind;
}
const tapped = (what: string) => (e: globalThis.Event) => {
  if (!isOpen(routes.at(-1)!)) return;
  // data-health: what is tapped there says that something hurts.
  const name = e.target instanceof Element && !e.target.closest('[data-health]') ? called(e.target) : '';
  if (name) steps = keep(steps, `${what} ${name}`.slice(0, 80), STEPS);
};

/** The kind of a fault, its text without anything quoted, and where in the script it happened. */
export function plainFault(e: unknown): string {
  if (!(e instanceof Error)) return typeof e;
  const code = 'code' in e && typeof e.code === 'string' ? ` ${e.code.replace(/\W+/g, ' ').slice(0, 30)}` : '';
  // A text from the server can repeat what was sent to it; its code says enough.
  const text = code
    ? ''
    : e.message
        .replace(/(["'`„“”‘’«»]).*["'`„“”‘’«»]/gs, '…')
        .replace(/…[^…]*is not valid JSON/, '…')
        .replace(/\b\w+:\/\/\S+/g, '…')
        .replace(/\S*[/@#?=]\S*/g, '…')
        .replace(/\b(?=\w*\d)\w{6,}\b/g, '…');
  const place = [...(e.stack ?? '').matchAll(/((?:app|old)-\w+\.js:\d+:\d+)/g)].slice(0, 3).map(m => m[1]);
  return [`${e.name}${code}`, text.trim(), place.join(' ')].filter(Boolean).join(': ').slice(0, 200);
}
export function fault(e: unknown) {
  const what = plainFault(e);
  if (faults.at(-1)?.[1] !== what) faults = keep(faults, what, FAULTS);
}
/** Both lists with seconds before now, the newest last. */
export function trail(now = Date.now()): { steps: Event[]; errors: Event[] } {
  const ago = (list: Event[]) => list.map(([at, what]): Event => [Math.max(0, Math.round((now - at) / 1000)), what]);
  return { steps: ago(steps), errors: ago(faults) };
}
/** Somebody else is here now. */
export const forgetTrail = () => {
  steps = [];
  faults = [];
};
export function follow() {
  addEventListener('error', e => fault(e.error ?? new Error('script')));
  addEventListener('unhandledrejection', e => fault(e.reason));
  // Before the screen reacts, so that the button is still there to be named.
  document.addEventListener('click', tapped('tap'), true);
  document.addEventListener('change', tapped('change'), true);
}
