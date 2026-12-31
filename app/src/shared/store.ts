// Everything the app remembers. Change it inside update(), which saves what is different.

import { STYLE } from '../config';
import { Book } from '../data/book';
import { emptySmall, openDisk, type Small } from '../data/disk';
import { Keeper } from '../data/keeper';
import { isSynced, keyOf, type Rec } from '../data/records';
import { fresh, join, mend, place, type State, split, touched } from '../data/state';
import { exercise, record, setOwn } from '../exercises/exercises';
import { baseId } from '../exercises/versions';
import type { Focus } from '../focus/focus';
import { type Answers, type Gym, inside, missing, NO_GYM, only } from '../gym/gym';
import { sampleHistory } from '../history/sample';
import { forgetHurts } from '../hurts/today';
import { speak } from '../i18n/i18n';
import { inLight, setLight } from '../workout/light';
import { type Best, perGym, scoreHistory, type Work } from '../workout/score';
import type { Item, Workout } from '../workout/types';
import { setBody } from '../workout/weight';

export type { Draft, Live, Settings, State } from '../data/state';

export let S: State = fresh();
export let book: Book;
/** 'no': this browser refuses to store anything. 'later': the last change is not on the disk yet, for example because it is full. */
export let saves: 'yes' | 'later' | 'no' = 'yes';
let keeper: Keeper | undefined;
let draw = () => {};
let inSmall = false;
let changed = () => {};
export const onChange = (f: () => void) => {
  draw = f;
};
const watchers: (() => void)[] = [];
const watch = () => {
  for (const f of watchers) f();
};
/** Called after every change, also one from elsewhere. Several places may listen. */
export const onUpdate = (f: () => void) => {
  watchers.push(f);
};
/** Called when there is something new for the server. */
export const onNews = (f: () => void) => {
  changed = f;
};
export const redraw = () => draw();

function small(): Small | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}
/** Loads everything. Must finish before the first screen is drawn. */
export async function open(rescue?: () => Promise<Rec[] | null>) {
  const ls = small();
  const disk = await openDisk(globalThis.indexedDB, ls);
  inSmall = disk.name === 'small storage';
  const works = () => (disk.name === 'memory' ? 'no' : keeper?.works ? 'yes' : 'later');
  const got = await Keeper.open(disk, ls, () => {
    if (!keeper) return; // still opening
    saves = works();
    draw();
  });
  keeper = got.keeper;
  saves = works();
  book = new Book(keeper, got.records);
  let records = book.all();
  const copy = records.length ? null : await rescue?.();
  if (copy) records = copy;
  S = records.length ? join(records) : fresh();
  follows();
  book.commit(split(S));
  if (copy?.length) book.fromCopy();
  follow();
}
let account = () => {};
/** Called when another tab signs in or out. */
export const onAccount = (f: () => void) => {
  account = f;
};
/** Two tabs of the web version show the same thing. */
function follow() {
  if (!('BroadcastChannel' in globalThis)) return;
  const others = new BroadcastChannel('svalo');
  keeper!.saved = (put, drop) => others.postMessage([put, drop]);
  others.onmessage = (e: MessageEvent<[Rec[], string[]]>) => {
    const [put, drop] = e.data;
    for (const r of put) take(book.mirror(r));
    for (const k of drop) take(book.gone(k));
    if (put.some(r => r.kind === 'account') || drop.some(k => k.startsWith('account/'))) account();
    settled();
  };
}
export const settle = () => keeper!.settle();
/** Longer than any write takes. A phone that hangs on its disk must still ring. */
const PATIENCE = 1000;
/** Before anything is asked of the phone itself: whatever goes wrong there, the set just done is on the disk. */
export const savedFirst = () => Promise.race([settle(), new Promise<void>(done => setTimeout(done, PATIENCE))]);

/** What other modules keep a copy of. */
const follows = () => {
  setBody(S.settings);
  setLight(S.settings.lightWeeks);
  setOwn(S.own);
  speak(S.settings.language, S.settings.exerciseLanguage);
};

/** Puts a record that came from elsewhere into the state. */
export function take(r: Pick<Rec, 'kind' | 'id' | 'body'> | null) {
  if (r) place(S, r.body && r.kind !== 'workout' ? structuredClone(r) : r);
}
/** After take(): everything that depends on the state follows. */
export function settled() {
  mend(S);
  follows();
  book.commit(split(S));
  draw();
  watch();
}

let edited = () => {};
/** Called inside every change made here, before it is saved. */
export const onEdit = (f: () => void) => {
  edited = f;
};
export function update(f: (s: State) => void) {
  f(S);
  edited();
  follows();
  if (book.commit(split(S))) changed();
  draw();
  watch();
}
/** The picture of the body on Home. It can always be drawn again, so it is no record and never leaves this phone. */
const PORTRAIT = 'svalo-body';
let picture: string | null = null;
export function portrait(put?: string): string | null {
  try {
    if (put) small()?.setItem(PORTRAIT, put);
    picture = put ?? picture ?? small()?.getItem(PORTRAIT) ?? null;
  } catch {
    picture = put ?? picture; // no room, or refused: then it is drawn at the next start
  }
  return picture;
}
/** What lies beside the records: the picture of the body, what hurts today, and what was logged while the database was refused. */
export function forgetBeside() {
  forgetHurts();
  picture = null;
  try {
    const ls = small();
    ls?.removeItem(PORTRAIT);
    ls?.removeItem('svalo-early-form'); // workouts of the app before Svalo, in browsers that once opened it
    if (ls && !inSmall) emptySmall(ls);
  } catch {
    // Refused: then it could not be read either.
  }
}
/** Removes everything from this phone. Returns what was there, for undo. */
export function resetAll(): State {
  const old = S;
  const { theme, language, exerciseLanguage } = old.settings;
  update(() => {
    S = { ...fresh(), settings: { ...fresh().settings, theme, language, exerciseLanguage } };
  });
  // Trainings with others that still wait to say goodbye (together/room.ts).
  book.put('account', 'byes', null);
  // Coaches somebody was asked about (hurts/CoachLine.tsx).
  book.put('account', 'asked', null);
  // Whether messages to the owner go without a name (feedback/outbox.ts).
  book.put('account', 'nameless', null);
  return old;
}
export function restoreAll(old: State) {
  update(() => {
    S = old;
  });
}
/** Adds the records of a backup. What is here stays as it is, also when the backup has an older version of it. An empty phone takes everything. */
export function restore(file: Rec[]): number {
  // Only what a backup holds. Settings of one phone, claims about a gym or an account in a file are somebody's own work.
  const records = file.filter(r => isSynced(r.kind) || r.kind === 'shared_gym' || r.kind === 'buddy');
  const from = join(records);
  const empty = !S.mine.length && !S.templates.length && !S.buddies.length;
  const here = new Set((empty ? touched(S).filter(p => p.kind !== 'settings') : split(S)).map(keyOf));
  const has = new Set(records.map(keyOf).filter(k => !here.has(k)));
  update(s => {
    for (const p of split(from))
      if (has.has(keyOf(p))) {
        // The file may come from a phone at another server, which counts its versions by itself.
        const { rev: _, ...body } = p.body as { rev?: number };
        place(s, p.kind === 'shared_gym' ? { ...p, body } : p);
      }
    mend(s);
  });
  return from.mine.length;
}

// ---- history, newest first, with its scores; worked out again only when it changes
interface Past {
  mine: Workout[];
  /** Their muscles count too, so another estimate changes every workout they are in. */
  ownExercises: State['own'];
  from: number | null;
  kg: string;
  own: Workout[];
  /** What is shown: the person's own, or the made-up ones while there are none. */
  list: Workout[];
  best: Best;
  muscles: Map<string, Record<string, number>>;
  work: Map<string, Work[]>;
  /** By record: each time it was done, the latest first. Lists ask for all exercises at once, so nothing may go through the whole history for one. */
  times: Map<string, Time[]>;
  /** By exercise: its versions, the latest first. */
  versions: Map<string, string[]>;
}
interface Time {
  item: Item;
  at: number;
  gym: string;
}
function index(list: Workout[]): Pick<Past, 'times' | 'versions'> {
  const times: Past['times'] = new Map();
  const versions: Past['versions'] = new Map();
  for (const w of list)
    for (const item of w.items) {
      const v = getOr(versions, baseId(item.ex));
      if (!v.includes(item.ex)) v.push(item.ex);
      if (!item.sets.some(s => s.done)) continue;
      const all = getOr(times, record(item.ex));
      // Twice in one workout: the first one counts.
      if (all.at(-1)?.at !== w.start) all.push({ item, at: w.start, gym: w.gym ?? NO_GYM.id });
    }
  return { times, versions };
}
function getOr<T>(m: Map<string, T[]>, k: string): T[] {
  let v = m.get(k);
  if (!v) {
    v = [];
    m.set(k, v);
  }
  return v;
}
let seen: Past | null = null;
const bodyMarks = () => {
  const { bodyKg, bodyAt, restKg, guessedKg } = S.settings;
  return [bodyKg, bodyAt > 0, restKg, guessedKg].join();
};
function past(): Past {
  if (!seen || seen.mine !== S.mine || seen.ownExercises !== S.own || seen.from !== S.sampleFrom || seen.kg !== bodyMarks()) {
    const own = [...S.mine].sort((a, b) => b.start - a.start);
    const made = samples() ? sampleHistory(S.sampleFrom!) : [];
    const { best, muscles, work } = scoreHistory(own);
    if (made.length) {
      const shown = scoreHistory(made);
      for (const [id, m] of shown.muscles) muscles.set(id, m);
      for (const [id, d] of shown.work) work.set(id, d);
    }
    // Weights, records and suggestions come from real workouts only.
    seen = {
      mine: S.mine,
      ownExercises: S.own,
      from: S.sampleFrom,
      kg: bodyMarks(),
      own,
      list: made.length ? made : own,
      best,
      muscles,
      work,
      ...index(own),
    };
  }
  return seen;
}
/** Made-up workouts are only shown to somebody who has none. They are worked out anew each time, never saved and never sent. */
export const samples = () => !!S.sampleFrom && !S.mine.length;
export const history = () => past().list;
/** Without the made-up ones: everything a new workout is filled from. */
export const logged = () => past().own;
export const best = () => past().best;
export const musclesIn = (w: Workout) => past().muscles.get(w.id) ?? {};
/** The same, exercise by exercise. */
export const workIn = (w: Workout): Work[] => past().work.get(w.id) ?? [];
/** What matters to the person, with how strictly it is meant. For marks and order; what is saved is settings.focus. */
export const focusNow = (): Focus | null => (S.settings.focus ? { ...S.settings.focus, easy: !!S.settings.easyGoals } : null);
/** The muscle style on screen. */
export const styleNow = () => S.settings.style || STYLE;
/** A chosen gym that is not here was deleted on another phone, or it comes with a later part of the first sync: until then none is chosen, never another one. */
export const gymNow = (): Gym => S.gyms.find(g => g.id === S.gymId) ?? NO_GYM;
/** Its id, or nothing without one. */
export const chosenGym = () => (S.gyms.some(g => g.id === S.gymId) ? S.gymId : '');
/** What there is to train with: what the chosen gym has, the person's own bands, and what is there today although it isn't on the list. */
export const here = (): Answers => {
  const more = [...(S.settings.myBands ? ['band'] : []), ...(S.live?.got ?? [])];
  return more.length ? { ...inside(gymNow()), ...only(more) } : inside(gymNow());
};
function* timesHere(ex: string, before = Number.POSITIVE_INFINITY) {
  const own = perGym(ex);
  for (const o of past().times.get(record(ex)) ?? []) if (o.at < before && !(own && o.gym !== gymNow().id)) yield o;
}
/** What weights start from. On machines only the last time in the same gym counts. Times with lighter weights on purpose count only when there are no others. Before: only workouts older than this. */
export const lastTimes = (ex: string, count: number, before?: number): { item: Item; at: number }[] => {
  const out: Time[] = [];
  const light: Time[] = [];
  for (const o of timesHere(ex, before)) if ((inLight(o.at) ? light : out).push(o) === count && out.length === count) break;
  return out.length ? out : light.slice(0, count);
};
/** The heaviest set of an exercise so far, null without one. */
export const heaviest = (ex: string): number | null => {
  let most: number | null = null;
  for (const { item } of timesHere(ex)) for (const s of item.sets) if (s.done && s.kg) most = Math.max(most ?? 0, s.kg);
  return most;
};
/** The last time, whatever week it was. */
export const lastTime = (ex: string): { item: Item; at: number } | undefined => timesHere(ex).next().value ?? undefined;

/** Versions of an exercise used so far, the latest first. */
export const versionsUsed = (ex: string): string[] => past().versions.get(baseId(ex)) ?? [];
/** The version used last time, if the gym allows it. */
export const latest = (ex: string) => {
  const id = versionsUsed(ex)[0];
  return id && !missing(exercise(id), here()).length ? id : ex;
};
/** One note for all versions of an exercise. */
export const noteOf = (ex: string): string | undefined => {
  const id = baseId(ex);
  // One that took the place of the person's own exercise shows what was noted there.
  const from = [id, ...S.own.filter(o => o.now === id).map(o => o.id)].find(k => Object.hasOwn(S.notes, k));
  return from && S.notes[from];
};
export const isFavourite = (ex: string) => S.favourites.includes(baseId(ex));
export const favourite = (ex: string) =>
  update(s => {
    const id = baseId(ex);
    s.favourites = s.favourites.includes(id) ? s.favourites.filter(f => f !== id) : [...s.favourites, id];
  });

// ---- one message at the bottom, with a way back
interface Toast {
  text: string;
  undo?: () => void;
  action?: string;
  /** The kettlebell stands beside it. */
  face?: 'report';
}
export let toast: Toast | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
export const hush = () => {
  toast = null;
  draw();
};
function show(next: Toast) {
  toast = next;
  clearTimeout(timer);
  timer = setTimeout(hush, next.undo ? 8000 : 5000);
  draw();
}
/** Undo must take back only its own change, never put an older copy of everything in place. */
export const say = (text: string, undo?: () => void, action?: string) =>
  show({ text, ...(undo ? { undo } : {}), ...(action ? { action } : {}) });
export const sayWithFace = (text: string, face: 'report') => show({ text, face });
