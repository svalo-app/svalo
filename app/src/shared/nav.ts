// Screens on a stack, tied to the browser history so the phone's Back button closes the top one.
import type { Placed } from '../gym/gym';
import type { Needs } from '../sync/spare';
import { hush, redraw } from './store';

type Tab = 'home' | 'body' | 'history' | 'library' | 'you';
export const TABS: Tab[] = ['home', 'body', 'history', 'library', 'you'];
/** Screens that lead to signing in or confirming, and go on after it. */
export type Next = 'intervals' | 'coach' | 'ai' | 'hevy' | 'devices' | 'account';
export type Route =
  | { at: Tab }
  | { at: 'settings' }
  | { at: 'language' }
  /** Apps and files from elsewhere. */
  | { at: 'files' }
  | { at: 'help' }
  /** One made-up set, to see what Svalo does with it. */
  | { at: 'try' }
  | { at: 'bodyWeight' }
  | { at: 'trash' }
  | { at: 'gym' }
  | { at: 'plan'; desk: 'draft' | 'edit' }
  | { at: 'workout' }
  | { at: 'training' }
  | { at: 'path' }
  | { at: 'running' }
  | { at: 'look' }
  | { at: 'credits' }
  | { at: 'licences' }
  | { at: 'changes' }
  | { at: 'bands' }
  | { at: 'style' }
  /** The same choices as a sheet over a large body. */
  | { at: 'styleHere' }
  | { at: 'data' }
  | { at: 'madeUp' }
  | { at: 'ready' }
  | { at: 'plans' }
  /** Which muscles matter more. */
  | { at: 'focus' }
  /** What a plan would add to a week, beside the goals. */
  | { at: 'ahead'; desk: 'draft' | 'edit' }
  | { at: 'received' }
  | { at: 'buddies' }
  | { at: 'load' }
  | { at: 'hevy' }
  | { at: 'intervals' }
  | { at: 'intervalsInfo' }
  | { at: 'friends' }
  | { at: 'phoneApp' }
  | { at: 'feedback' }
  | { at: 'inbox' }
  | { at: 'report'; ex?: string; moment?: number | undefined; view?: string | undefined }
  | { at: 'loadPick'; name: string }
  /** next: where somebody was going who had to sign in first. */
  | { at: 'account'; next?: Next | undefined }
  /** code: opened by the app's button, to make a code for it. */
  | { at: 'devices'; code?: boolean }
  /** From one's own server to the official one. */
  | { at: 'move' }
  /** The new spare key. hello: right after joining, on to the gyms. */
  | { at: 'spareKey'; hello?: string }
  /** An address or a spare key, for whoever has neither. hello: as above. */
  | { at: 'wayBack'; hello?: string }
  | { at: 'ai' }
  | { at: 'coach' }
  | { at: 'client'; id: string }
  /** Every time a client did one exercise. */
  | { at: 'times'; client: string; ex: string }
  | { at: 'notices' }
  | { at: 'proposal'; id: string }
  | { at: 'gymLog' }
  | { at: 'gymFind' }
  | { at: 'gymMap'; id: string }
  /** Where a gym is: a new one without an id, a private one that is about to be shared, or one everyone has. near: where the map was. */
  | { at: 'gymPlace'; id?: string; near?: [number, number] | undefined; text?: string | undefined }
  /** One from the list or from a code, before anybody trains there. */
  | { at: 'gymSeen' }
  /** The server's rules for shared gyms, to read or to accept. */
  | { at: 'gymRules' }
  /** Report a gym or one change in it, or hide whoever it is from. */
  | { at: 'gymReport'; gym: string; name: string; edit?: string }
  /** People this person hid. */
  | { at: 'gymHidden' }
  | { at: 'summary'; id: string }
  | { at: 'past'; id: string }
  | { at: 'exercise'; ex: string; down?: boolean }
  /** One body of the Body tab. back: from behind. close: the height in metres to begin closer to. */
  | { at: 'figure'; back: boolean; close?: number }
  /** An exercise of one's own: a new one without an id. */
  | { at: 'own'; id?: string; name?: string }
  | { at: 'ownJoin'; id: string }
  /** new: a workout without a plan begins with what is picked. */
  | { at: 'pick'; for: 'draft' | 'edit' | 'workout' | 'new'; swap?: string; k?: number; join?: string; regions?: string[] }
  /** Another exercise for one in a workout that came in words: by its place, or by that of a question. */
  | { at: 'pickReceived'; item?: number; unclear?: number; day?: number | undefined }
  // sheets
  /** A run: an existing one by its id, or a new one. */
  | { at: 'run'; id?: string }
  /** One weekday of the usual week, "1" is Monday. */
  | { at: 'usual'; day: string }
  /** A run close to the leg workout about to start. */
  | { at: 'legs' }
  | { at: 'ownAsk'; id: string }
  | { at: 'send'; past?: string }
  /** A finished workout, in any of the ways there are. */
  | { at: 'share'; id: string }
  | { at: 'paste' }
  /** Who trains along. draft: before the plan starts. */
  | { at: 'turns'; draft?: boolean }
  | { at: 'loading' }
  | { at: 'hand'; buddy: string; id: string }
  | { at: 'more' }
  | { at: 'order' }
  | { at: 'finish' }
  | { at: 'note'; ex: string }
  | { at: 'keypad'; field: 'kg' | 'n' }
  | { at: 'join' }
  | { at: 'target' }
  | { at: 'planned'; desk: 'draft' | 'edit'; k: number }
  | { at: 'nameTemplate'; id: string }
  /** Another name for the open workout, or for one in the history. */
  | { at: 'nameWorkout'; id?: string }
  | { at: 'template'; id: string }
  | { at: 'leave' }
  | { at: 'muscles' }
  | { at: 'week' }
  | { at: 'picture' }
  /** A finished workout as a picture. */
  | { at: 'workoutPicture'; id: string }
  | { at: 'gyms'; hello?: string }
  /** place: chosen on the map before, for a gym everyone here will see. */
  | { at: 'gymName'; id?: string; place?: Placed }
  | { at: 'gymCode'; id: string }
  /** What others changed in the gym now. */
  | { at: 'gymNews' }
  | { at: 'ratio'; part: string }
  | { at: 'empty'; part: string }
  | { at: 'aside'; id: string }
  /** Typing the spare key to confirm. */
  | { at: 'spareConfirm'; needs?: Needs }
  /** Before the browser opens for a confirmation. */
  | { at: 'toBrowser' }
  /** Somebody came in with the key that is the only way in. */
  | { at: 'notMe'; id: string }
  | { at: 'when' }
  /** The body weight of today, or of a workout that was just finished. */
  | { at: 'weigh'; id?: string }
  | { at: 'origin'; ex: string; muscle: string }
  | { at: 'bandPick' }
  /** Metres and calories of one set of the exercise that is on. */
  | { at: 'display'; set: number }
  | { at: 'pathStart'; ex: string }
  | { at: 'band'; id?: string; pick?: boolean }
  | { at: 'bandTest'; id: string }
  /** What hurts today, and others to do instead of one exercise: k in the plan, item in the workout. */
  | { at: 'hurts' }
  | { at: 'instead'; k?: number; item?: string }
  /** Easier, harder, grip and tempo: of the exercise on screen, of one in a plan, or of one that is looked at. */
  | { at: 'variant'; ex?: string; desk?: 'draft' | 'edit'; k?: number }
  /** The moving body on the whole screen: what is selected in the sheet below, or one exercise. */
  | { at: 'large'; ex?: string; down?: boolean };
const SHEETS = new Set([
  'run',
  'usual',
  'legs',
  'ownAsk',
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
  'template',
  'leave',
  'week',
  'picture',
  'gyms',
  'gymName',
  'gymCode',
  'gymNews',
  'gymRules',
  'gymReport',
  'ratio',
  'empty',
  'aside',
  'spareConfirm',
  'toBrowser',
  'notMe',
  'when',
  'weigh',
  'origin',
  'variant',
  'large',
  'styleHere',
  'instead',
  'bandPick',
  'display',
  'band',
  'bandTest',
  'pathStart',
  'report',
  'send',
  'share',
  'paste',
  'turns',
  'loading',
  'hand',
]);
export const isSheet = (r: Route) => SHEETS.has(r.at);

export let routes: Route[] = [{ at: 'home' }];
let moved = () => {};
/** Called after every change of the screens. */
export const onScreens = (f: () => void) => {
  moved = f;
};
const show = (r: Route[]) => {
  routes = r;
  moved();
};
export const top = () => routes.at(-1)!;
/** A tab other than Home is one step away from it, so that Back leads to Home before it leaves the app. */
const away = () => (routes[0]!.at === 'home' ? 0 : 1);
const depth = () => routes.length - 1 + away();
/** Steps the app itself takes back in the browser history, whose events must not close anything more. */
let skip = 0;
/**
 * A click on a list that stands beside what was opened from it. While its button works, the screens above the list are lifted off, so every button does
 * there what it does on a phone. Afterwards they come back if no other screen was opened.
 */
let lifted: { all: Route[]; below: Route[]; steps: number } | null = null;
/** The screens as they are to be drawn. */
export const screens = () => (lifted && routes === lifted.below ? lifted.all : routes);
/** What stands beside a list although nobody opened it was clicked: from now on it is open, and its buttons find it on top. */
export const clickedFirst = (r: Route) => {
  show([...routes, r]);
  push(depth());
};
/** The screen this far down was clicked. False: something has to be answered first, and the click must not count. */
export function clicked(k: number): boolean {
  if (lifted || k >= routes.length - 1) return true;
  const instead = guard(top());
  if (instead) {
    go(instead);
    return false;
  }
  const below = routes.slice(0, k + 1);
  lifted = { all: routes, below, steps: depth() };
  routes = below;
  setTimeout(() => {
    const { all, steps } = lifted!;
    const same = routes === below;
    lifted = null;
    if (same) routes = all;
    else if (depth() > steps) push(depth());
    else drop(steps - depth());
  });
  return true;
}
const push = (d: number) => {
  if (lifted) return;
  try {
    window.history.pushState({ d }, '');
  } catch {
    // Some viewers forbid it; the buttons still work.
  }
};
/** Asked before a screen closes. It may answer with a screen to open instead, such as "save the changes?". */
let guard: (closing: Route) => Route | null = () => null;
export const guardWith = (f: typeof guard) => {
  guard = f;
};

export const go = (r: Route) => {
  show([...routes, r]);
  push(depth());
  hush();
};
/** Puts a screen in place of the top one. */
export const replace = (r: Route) => {
  show([...routes.slice(0, -1), r]);
  redraw();
};
/** Puts a screen in place of the one below the open sheet, which stays. */
export const replaceBelow = (r: Route) => {
  show([...routes.slice(0, -2), r, top()]);
  redraw();
};
const drop = (n: number) => {
  if (n <= 0 || lifted) return;
  skip++;
  window.history.go(-n);
  setTimeout(() => {
    skip = 0;
  }, 400);
};
/** Closes the top screen without asking. */
export const close = (n = 1) => {
  const many = Math.min(n, routes.length - 1);
  if (many < 1) return;
  show(routes.slice(0, -many));
  drop(many);
  redraw();
};
/** Whether Back does anything but leave the app. */
export const canBack = () => depth() > 0;
export const back = () => {
  if (routes.length < 2) return away() ? tab('home') : undefined;
  const instead = guard(top());
  if (instead) go(instead);
  else close();
};
export const tab = (t: Tab) => {
  const n = depth();
  show([{ at: t }]);
  if (depth() > n) push(depth());
  else drop(n - depth());
  redraw();
};
/** A tab pressed while a screen is open, which only a wide screen allows. */
export const tabFrom = (t: Tab) => {
  // The one with something to save may lie below others, such as a template while its next exercise is picked. Those close, and it asks.
  const k = routes.findLastIndex((r, i) => i > 0 && guard(r));
  if (k < 0) return tab(t);
  const n = depth();
  show([...routes.slice(0, k + 1), guard(routes[k]!)!]);
  if (depth() > n) push(depth());
  else drop(n - depth());
  redraw();
};
/** Closes the open sheet or picker and puts a screen in place of the one below it. */
export const closeInto = (r: Route) => {
  show([...routes.slice(0, -2), r]);
  drop(1);
  redraw();
};
/** Back on the phone or in the browser: the step has been taken already, so only the screens follow. */
function popped(d: number) {
  if (skip) {
    skip--;
    return;
  }
  if (!canBack()) return;
  const instead = routes.length > 1 ? guard(top()) : null;
  if (instead) {
    push(depth());
    return go(instead);
  }
  const left = Math.min(routes.length - 1, d + 1 - away());
  show(left > 0 ? routes.slice(0, left) : [{ at: 'home' }]);
  redraw();
}
export function listen() {
  window.addEventListener('popstate', e => popped((e.state as { d?: number } | null)?.d ?? 0));
  try {
    window.history.replaceState({ d: 0 }, '');
  } catch {
    // See push().
  }
}
