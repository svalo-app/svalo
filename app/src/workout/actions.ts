// What the buttons of planning and logging do. Each undo takes back only its own change, so sets ticked meanwhile stay.
import { text } from '../data/records';
import { exercise, REGIONS, trains } from '../exercises/exercises';
import { baseId, KNOWN_VERSIONS } from '../exercises/versions';
import { barFor, has, missing, weightsFor } from '../gym/gym';
import { finishedHurting } from '../hurts/today';
import { t } from '../i18n/i18n';
import { nameOf, plainName, regionName } from '../i18n/names';
import { askAboutLegs } from '../running/runs';
import { closeInto, go, isSheet, replace, replaceBelow, routes, tab, top } from '../shared/nav';
import {
  type Draft,
  gymNow,
  here,
  hush,
  type Live,
  lastTime,
  lastTimes,
  logged,
  S,
  type State,
  say,
  update,
} from '../shared/store';
import { howText } from '../shared/words';
import { keepBar } from '../together/bar';
import { keepPast, timesOf } from '../together/buddies';
import { adopt } from '../together/registers';
import {
  asksHere,
  deskOf,
  enter,
  everybody,
  giveTurn,
  goTo,
  itemAt,
  keepWay,
  keptHere,
  lastDone,
  OWNER,
  passOn,
  personOf,
  placeOf,
  present,
  stationOf,
  stationsOf,
  unheard,
  waiting,
} from '../together/turns';
import type { Buddy, Person } from '../together/types';
import { refresh } from './bands';
import { eased, inEasier, shortName, shortWeek } from './busy-week';
import { restFor } from './defaults';
import { exactly, propose } from './first-weight';
import { inLight, lessAt } from './light';
import { fitTo, goalOf, isFree, isOn, type Part, sameWork } from './path';
import {
  after,
  doneSets,
  group,
  kin,
  makeItem,
  move,
  newId,
  nextSet,
  notDone,
  onlyDone,
  pending,
  planOf,
  putInstead,
  targetFor,
  tidy,
} from './plan';
import type { Begin, Item, Place, Planned, Template, Workout, WorkSet } from './types';
import { knows, least, lighter, lighterBy } from './weight';

const HOUR = 36e5;
export type Desk = 'draft' | 'edit';
export const current = (l: Place): Item | undefined => l.workout.items.find(i => i.id === l.item);
/** Where the one stands whose turn it is: the owner of the phone, or somebody who trains along. */
export const desk = (s: State = S): Place | null => s.live && deskOf(s.live);
const copy = <T>(v: T): T => structuredClone(v);

/** True when this exercise of a plan starts as negatives, because of last time or the path to a first pull-up. */
export const startsDown = (p: Planned) => make(p.ex, p.sets).sets.every(s => s.down);
/** A new exercise in the workout, filled in from last time and with a bar this gym has. who: somebody who trains along, instead of the owner. at: when the workout began. */
export function make(
  ex: string,
  sets?: number,
  ss?: string,
  advice?: Planned,
  who?: string,
  at = S.live?.workout.start ?? Date.now(),
  /** The sets to begin from, instead of all of the last time. */
  from?: Item,
): Item {
  const found = who ? timesOf(who, ex, 1)[0] : lastTimes(ex, 1)[0];
  const time = found && from ? { ...found, item: from } : found;
  const last = time?.item;
  const i = makeItem(ex, last, sets, ss, advice);
  if (!who) refresh(i, S.settings.bands);
  // On the way to a first pull-up, a pull-up without help is a negative. So is a chin-up, while that is the goal.
  const { path } = S.settings;
  if (!who && !last && isOn(path, logged()) && [path.ex, goalOf(path, logged())].some(of => isFree(ex, of)))
    fitTo(i, { ex, kind: 'negatives', sets: i.sets.length, n: advice?.target?.n ?? [3, 3] });
  const e = exercise(ex);
  // Done with weights or without, and this gym has nothing to hold.
  if (e.bare && !['dumbbells', 'kettlebells'].some(id => has(id, here()))) for (const s of i.sets) s.kg ??= 0;
  const bar = barFor(gymNow(), e, last?.sets.at(-1)?.bar); // one bar for all sets; the totals stay
  for (const s of i.sets) {
    if (bar == null) delete s.bar;
    else {
      s.bar = bar;
      if (e.load === 'barbell' && s.kg != null) s.kg = Math.max(s.kg, bar);
    }
  }
  // A lighter week, for the owner only. Weights that come from one are light already.
  const less = who || !time || inLight(time.at) ? 0 : lessAt(e, at);
  if (less) for (const s of i.sets) if (s.kg) s.kg = lighterBy(s.kg, less, e.load, s.bar, weightsFor(e, gymNow()));
  return i;
}
/** An exercise begins as it ended, set by set, in whatever ways its sets were done: free first, then with a band. The last time with the same template counts, or else the last time at all, unless the plan asks for one certain way. */
export function fill(p: Planned, at?: number, template?: string, beside: Planned[] = []): Item[] {
  const usual = () => [make(p.ex, p.sets || undefined, p.ss, p, undefined, at)];
  const base = baseId(p.ex);
  // In a superset each round takes one set of each, and a plan that names several ways means exactly those.
  if (p.ss || beside.some(o => o !== p && baseId(o.ex) === base)) return usual();
  const ways = (w: Workout) => w.items.filter(i => baseId(i.ex) === base && i.sets.some(q => q.done));
  const past = logged().filter(w => !inLight(w.start));
  const last =
    (template && past.find(w => w.template === template && ways(w).length)) ||
    past.find(w => ways(w).some(i => i.ex === p.ex || p.ex === base));
  const was = last ? ways(last) : [];
  if (was.length < 2 && (was[0]?.ex ?? p.ex) === p.ex) return usual();
  if (was.some(i => KNOWN_VERSIONS.includes(i.ex) || exercise(i.ex).retired || missing(exercise(i.ex), here()).length))
    return usual();
  const parts = was.map(i => ({ i, n: i.sets.filter(q => q.done && !q.drop).length })).filter(o => o.n);
  let left = p.sets || parts.reduce((n, o) => n + o.n, 0);
  return parts.flatMap(({ i, n }, k) => {
    const sets = k === parts.length - 1 ? left : Math.min(n, left);
    left -= sets;
    if (sets < 1) return [];
    const { coach, target } = p;
    const advice = { ex: i.ex, sets, ...targetFor(i.ex, p.ex, target), ...(coach && !k ? { coach } : {}) };
    // On a machine the weight of another gym says nothing: then only the ways are the same.
    const same = lastTimes(i.ex, 1)[0]?.at === last!.start;
    return [make(i.ex, sets, undefined, advice, undefined, at, same ? i : undefined)];
  });
}
/** What a plan has to say about how it begins. */
export type Plan = Pick<Draft, 'items' | 'begin' | 'template' | 'goal' | 'on'>;
/** The same exercise can stand in a plan twice, with other weights. */
export const placeIn = (items: Planned[], p: Planned) => {
  const n = items.filter(o => o.ex === p.ex).indexOf(p);
  return n > 0 ? `${p.ex}#${n + 1}` : p.ex;
};
export const typed = (d: Plan, p: Planned): Begin | undefined => {
  const b = d.begin?.[placeIn(d.items, p)];
  // A damaged one counts as nothing typed: it must not keep a workout from starting.
  const sound =
    Array.isArray(b?.sets) &&
    b.sets.length > 0 &&
    b.sets.every(s => s && s.n >= 1 && s.n < 1e4 && (s.kg == null || (s.kg >= 0 && s.kg < 1e3)));
  if (!b || !sound || text(b.target ?? {}) !== text(p.target ?? {})) return undefined;
  const last = lastTime(p.ex);
  return last && last.at > b.at ? undefined : b;
};
/** Drop sets come back by themselves and are not planned. */
export const plain = (items: Item[]) => items.flatMap(i => i.sets.filter(s => !s.drop).map(s => ({ i, s })));

/** One exercise of a plan as the workout begins it, one item for each way its sets are done. alone: nobody trains along. */
export function begins(d: Plan, p: Planned, at?: number, alone = true): Item[] {
  const usual = () => make(p.ex, p.sets, p.ss, p, undefined, at);
  const items = p.exact ? [exactly(usual())] : alone ? fill(p, at, templateOf(d), d.items) : [usual()];
  if (d.on == null) items.forEach(propose);
  const b = typed(d, p);
  if (!b) return items;
  // What was typed before an easier week began is made lighter in it, as the weight of a last time is.
  const now = at ?? Date.now();
  const week = S.settings.easier;
  const early = !!week && b.at < week.from;
  plain(items).forEach(({ i, s }, k) => {
    const { kg, n } = b.sets[k] ?? b.sets.at(-1)!;
    const e = exercise(i.ex);
    const less = early ? lessAt(e, now) : 0;
    if (kg != null) s.kg = less && kg ? lighterBy(kg, less, e.load, s.bar) : Math.max(kg, least(e.load, s.bar));
    s.n = n;
  });
  return items;
}
/** What was typed, without exercises that are no longer in the plan. */
export function beginFor(d: Pick<Draft, 'items' | 'begin'>): Pick<Draft, 'begin'> {
  const there = new Set(d.items.map(p => placeIn(d.items, p)));
  const left = Object.entries(d.begin ?? {}).filter(([place]) => there.has(place));
  return left.length ? { begin: Object.fromEntries(left) } : {};
}
/** The same exercise for somebody who trains along. The coach's words and the weights of the plan are the owner's. */
const alike = (i: Item, who: string): Item => ({
  ...make(
    i.ex,
    Math.max(1, i.sets.filter(q => !q.drop).length),
    i.ss,
    { ex: i.ex, sets: 0, ...(i.target?.n ? { target: { n: i.target.n } } : {}) },
    who,
  ),
  id: i.id,
});

// ---- planning

/** The name a plan gets from its muscles until the person types one. */
export const autoName = (regions: string[]) => regions.map(regionName).join(', ') || t('plan.unnamed');
/** A name from the muscles the exercises train most, for a template nobody has named. */
export function nameFor(items: Planned[]): string {
  const sets = REGIONS.map((r): [string, number] => [
    r.id,
    items.reduce((a, p) => a + (trains(exercise(p.ex), r.id) ? p.sets : 0), 0),
  ]).filter(([, n]) => n > 0);
  return autoName(
    sets
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([r]) => r),
  );
}
export const plannedSets = (ex: string) => makeItem(ex, lastTimes(ex, 1)[0]?.item).sets.filter(s => !s.drop).length;

/** Starts planning. An unfinished plan with something in it can be brought back. */
export function plan(d: Partial<Draft>) {
  const old = S.draft;
  update(s => {
    s.draft = { name: t('plan.unnamed'), regions: [], items: [], ...copy(d) };
  });
  // From a sheet the plan takes its place, so that the way back leads to the screen below it.
  (isSheet(top()) ? replace : go)({ at: 'plan', desk: 'draft' });
  if (old?.items.length)
    say(t('plan.replaced'), () => {
      update(s => {
        s.draft = old;
      });
    });
}
export const dropDraft = () => {
  const old = S.draft;
  update(s => {
    s.draft = null;
  });
  say(t('plan.dropped'), () =>
    update(s => {
      s.draft ??= old;
    }),
  );
};
/** Changes a plan. */
export const editPlan = (desk: Desk, f: (d: Draft) => void) =>
  update(s => {
    if (s[desk]) f(s[desk]);
  });
export const addToPlan = (desk: Desk, ids: string[]) =>
  editPlan(desk, d => {
    d.items.push(...ids.map(ex => ({ ex, sets: plannedSets(ex) })));
  });
export function removeFromPlan(desk: Desk, k: number) {
  const p = S[desk]?.items[k];
  if (!p) return;
  const partners = S[desk]!.items.filter(o => o.ss && o.ss === p.ss && o !== p);
  editPlan(desk, d => {
    d.items.splice(k, 1);
    tidy(d.items);
  });
  say(t('undo.removed', { what: nameOf(p.ex) }), () => {
    editPlan(desk, d => {
      d.items.splice(k, 0, p);
      if (p.ss) for (const o of partners) if (d.items.includes(o)) o.ss = p.ss;
    });
  });
}
/** Another exercise in the same place of a plan. */
export function swapInPlan(desk: Desk, k: number, ex: string) {
  const old = S[desk]?.items[k];
  if (!old) return;
  editPlan(desk, d => putInstead(d, k, ex));
  const now = S[desk]!.items[k]!;
  say(t('undo.swapped', { what: nameOf(old.ex), to: nameOf(ex) }), () => {
    editPlan(desk, d => {
      const at = d.items.indexOf(now);
      if (at >= 0) d.items[at] = old;
    });
  });
}

export function editTemplate(t0?: Template) {
  update(s => {
    s.edit = t0
      ? {
          name: t0.name,
          regions: [],
          items: copy(t0.items),
          goal: { kind: 'template', id: t0.id },
          was: copy(t0),
          ...(t0.begin ? { begin: copy(t0.begin) } : {}),
        }
      : { name: '', regions: [], items: [], goal: { kind: 'template' } };
  });
  go({ at: 'plan', desk: 'edit' });
}
/** What came in from elsewhere while this was open is not written over: it waits for a choice, as after a sync. */
function setAside(s: State, a: { kind: 'workout'; other: Workout } | { kind: 'template'; other: Template }) {
  s.asides = [...s.asides, { id: newId(), at: Date.now(), ...a }];
}
/** What the editor can change about a template. */
const edited = (o: Pick<Draft, 'name' | 'items' | 'begin'>) => text({ name: o.name, items: o.items, ...beginFor(o) });
/** What a correction can change about a workout. Whether Hevy has it is not part of that. */
const correctable = ({ hevy: _, hurt: __, ...w }: Workout) => text(w);
export function saveTemplate(d: Draft): string {
  const id = d.goal?.kind === 'template' && d.goal.id ? d.goal.id : newId();
  const name = d.name.trim() || nameFor(d.items);
  update(s => {
    const old = s.templates.find(o => o.id === id);
    s.edit = null;
    if (old && d.was && edited(old) !== edited(d.was)) {
      if (edited({ ...d, name }) === edited(d.was)) return;
      setAside(s, { kind: 'template', other: old });
    }
    const { begin: _, ...rest } = old ?? {};
    const next: Template = { ...rest, id, name, items: copy(d.items), made: old?.made ?? Date.now(), ...beginFor(copy(d)) };
    s.templates = old ? s.templates.map(o => (o.id === id ? next : o)) : [...s.templates, next];
  });
  return id;
}
/** The template a plan is made of, or the one being edited. */
export const templateOf = (d: Pick<Draft, 'goal' | 'template'> | null | undefined) =>
  d?.goal ? (d.goal.kind === 'template' ? d.goal.id : undefined) : d?.template;
/** What the sender of a template wrote beside an exercise. */
export const saidIn = (template: string | undefined, ex: string, beside?: Record<string, string>) =>
  beside?.[baseId(ex)] || (template && S.templates.find(o => o.id === template)?.said?.[baseId(ex)]) || '';
export function unsay(d: Draft, ex: string) {
  if (d.said?.[baseId(ex)])
    return update(() => {
      delete d.said![baseId(ex)];
    });
  const old = S.templates.find(o => o.id === templateOf(d));
  if (!old?.said) return;
  const { [baseId(ex)]: _, ...said } = old.said;
  update(s => {
    s.templates = s.templates.map(o => (o === old ? { ...o, said } : o));
  });
}
/** True when the editor holds something that was not saved. */
export function unsaved(): boolean {
  const d = S.edit;
  if (!d) return false;
  const old = d.goal?.kind === 'template' ? (d.was ?? S.templates.find(o => o.id === d.goal?.id)) : undefined;
  if (d.goal?.kind === 'client') return true;
  return old ? edited(old) !== edited(d) : d.items.length > 0;
}
export function deleteTemplate(id: string) {
  const old = S.templates.find(o => o.id === id);
  if (!old) return;
  update(s => {
    s.templates = s.templates.filter(o => o.id !== id);
    // Saving an edit of it would bring it back.
    if (s.edit?.goal?.kind === 'template' && s.edit.goal.id === id) s.edit = null;
  });
  say(t('undo.deleted', { what: old.name }), () => {
    update(s => {
      if (!s.templates.some(o => o.id === id)) s.templates = [...s.templates, old].sort((a, b) => (a.made ?? 0) - (b.made ?? 0));
    });
  });
}

// ---- starting and ending

/** later: the training is over and only gets written down. sure: a run nearby was already spoken about. */
export function start(d: Draft, later = d.on != null, sure = false, alone = true) {
  // Another tab may have started one. It is never replaced.
  if (S.live) return go({ at: 'workout' });
  if (!later && !sure && askAboutLegs(d)) return go({ at: 'legs' });
  const at = d.on ?? Date.now() - (later ? HOUR : 0);
  const items = d.items.flatMap(p => begins(later ? { ...d, on: at } : d, p, at, alone));
  const workout: Workout = {
    id: newId(),
    name: d.name,
    start: at,
    gym: gymNow().id,
    items,
    ...(d.template ? { template: d.template } : {}),
  };
  update(s => {
    s.live = {
      workout,
      item: workout.items[0]?.id ?? 'warm',
      set: 0,
      // An hour, or less for one of today that began less than an hour ago.
      ...(later ? { later: { minutes: Math.max(1, Math.min(60, Math.round((Date.now() - at) / 6e4))) } } : {}),
      ...(d.said ? { said: d.said } : {}),
    };
    if (s.draft === d) s.draft = null; // a plan somebody was still working on stays
  });
  const over = top().at;
  if (over === 'legs' && routes.at(-2)?.at === 'plan') closeInto({ at: 'workout' });
  else if (over === 'plan' || over === 'legs' || over === 'pick') replace({ at: 'workout' });
  else if (over === 'turns') replaceBelow({ at: 'workout' });
  else go({ at: 'workout' });
}
/** Without a plan: it begins with the first exercises picked. */
export const startEmpty = (ids: string[] = []) =>
  start({ name: t('plan.unnamed'), regions: [], items: ids.map(ex => ({ ex, sets: 0 })) }, false, true);
export const fromTemplate = (o: Template): Draft => ({
  name: o.name,
  template: o.id,
  regions: [],
  items: eased(copy(o.items)),
  ...(o.begin ? { begin: copy(o.begin) } : {}),
});
/** The plan of a past workout, made easier in an easier week unless it was already. */
export const planAgain = (w: Workout) => (inEasier(w.start) ? planOf(w) : eased(planOf(w)));
export const fromWorkout = (w: Workout): Draft => ({
  name: w.name,
  regions: [],
  items: planAgain(w),
  ...(w.template && S.templates.some(o => o.id === w.template) ? { template: w.template } : {}),
});
/** One workout for the whole body, to look over and change. */
export const planShort = () => plan({ name: shortName(), items: shortWeek() });
export const repeat = (w: Workout) => plan(fromWorkout(w));
/** Fills an empty plan, such as the one for a day in the calendar. The day stays. */
export const fillPlan = (from: Draft) =>
  update(s => {
    if (s.draft) s.draft = { ...from, ...(s.draft.on != null ? { on: s.draft.on } : {}) };
  });

/** Opens a finished workout in the logging screen, without timers. */
export function correct(w: Workout) {
  if (S.live) return go({ at: 'workout' });
  const c = copy(w);
  update(s => {
    s.live = {
      workout: c,
      item: c.items[0]?.id ?? 'warm',
      set: 0,
      later: { minutes: Math.max(1, Math.round(((c.end ?? c.start) - c.start) / 6e4)) },
      was: w,
    };
  });
  go({ at: 'workout' });
}
/** The saved workout open for editing now, by its id. */
const beingCorrected = (s: State, id: string) => (s.live?.was?.id === id ? s.live : null);
/** Changes a saved workout from its own screen. Being corrected at the moment, the open edit gets it too: saving that must not undo it, nor take it for a change from elsewhere. */
function changeSaved(s: State, id: string, change: Partial<Pick<Workout, 'name' | 'template'>>) {
  s.mine = s.mine.map(w => (w.id === id ? { ...w, ...change } : w));
  const l = beingCorrected(s, id);
  if (!l) return;
  l.was = { ...l.was!, ...change };
  Object.assign(l.workout, change);
}
/** As much of a name as a coach and an AI get to see. */
export const NAME_OF_WORKOUT = 60;
/** Another name for the open workout, or for one in the history. Its template keeps its own. */
export function renameWorkout(text: string, id?: string) {
  const name = text.trim().replace(/\s+/g, ' ').slice(0, NAME_OF_WORKOUT).trim();
  if (!name) return;
  update(s => {
    const l = s.live;
    if (!id) {
      if (!l) return;
      const old = l.workout.name;
      // Whoever trains on this phone as well has the same workout. Somebody with a phone of their own names theirs.
      for (const p of keptHere(l)) if (p.workout.name === old) p.workout.name = name;
      l.workout.name = name;
      return;
    }
    changeSaved(s, id, { name });
  });
}
/** Makes a template out of a finished workout. */
export function templateFrom(w: Workout, name: string) {
  const template = newId();
  update(s => {
    s.templates = [...s.templates, { id: template, name, items: planOf(w), made: Date.now() }];
    changeSaved(s, w.id, { template });
  });
}
const toTrash = (s: State, w: Workout) => {
  s.trash = [{ at: Date.now(), workout: w }, ...s.trash.filter(o => o.workout.id !== w.id)];
};
/** Somebody who forgot to finish did not train until the evening: after an hour without a set, the last set was the end. */
function ended(w: Workout): number {
  const last = Math.max(...w.items.flatMap(i => i.sets.map(q => q.done ?? 0)));
  // Never before the start: somebody may have put the phone's clock back meanwhile.
  return last > w.start && Date.now() - last > HOUR ? last : Math.max(w.start, Date.now());
}
/** Nothing for this long, and Home asks about it. Longer than any break in the middle. Our own choice. */
const FORGOTTEN = 4 * HOUR;
/** The open workout that somebody most likely forgot to finish, or null. Whatever is trained next would end up in it. */
export function forgotten(now = Date.now()): Live | null {
  const l = S.live;
  if (!l || l.later) return null;
  const last = Math.max(
    ...everybody(l).map(({ workout: w }) => Math.max(w.start, ...w.items.flatMap(i => i.sets.map(q => q.done ?? 0)))),
  );
  return now - last > FORGOTTEN ? l : null;
}
/** When a workout is over: one filled in later has the length the person gave it. */
const endOf = (w: Workout, later: { minutes: number } | undefined) => (later ? w.start + later.minutes * 6e4 : ended(w));
/** Sets that only this phone knows of go to the people they are about, to be handed over. */
export function keepUnheard(list: Buddy[], l: Live): Buddy[] {
  let out = list;
  for (const p of everybody(l)) {
    const items = unheard(l, p);
    if (!items.length) continue;
    const { id, name, workout } = p as Person;
    const w = onlyDone({ ...workout, items });
    const { gym } = l.workout;
    out = keepPast(out, id, name, { ...w, end: ended(w), ...(gym ? { gym } : {}) });
  }
  return out;
}
/** Exercises of others that anybody here did. */
const theirsIn = (l: Live) =>
  l.together?.link ? adopt(l.together.link, { ...l.workout, items: everybody(l).flatMap(p => onlyDone(p.workout).items) }) : [];
/** Keeps ticked sets only and closes the workout. Returns its id, null when nothing was logged, or '' when only others trained. */
export function finish(): string | null {
  const l = S.live!;
  const { workout, later, was } = l;
  const w = onlyDone(workout);
  // What was ticked a moment ago can no longer be taken back from the message.
  hush();
  const others = keptHere(l).filter(p => personOf(p) && doneSets(p.workout));
  const buddies = keepUnheard(S.buddies, l);
  const more = buddies !== S.buddies;
  const theirs = others.length || more ? theirsIn(l) : l.together?.link ? adopt(l.together.link, w) : [];
  if (!w.items.length && !others.length && !more) {
    if (!was) discard();
    return null;
  }
  if (others.length || more)
    update(s => {
      s.buddies = buddies;
      if (!w.items.length) s.own = [...s.own, ...theirs];
      for (const p of others) {
        const { id, name, workout: o } = p as Person;
        const end = later ? w.start + later.minutes * 6e4 : ended(o);
        s.buddies = keepPast(s.buddies, id, name, { ...onlyDone(o), end, ...(w.gym ? { gym: w.gym } : {}) });
      }
      if (!w.items.length) s.live = null;
    });
  if (!w.items.length) return '';
  w.end = endOf(w, later);
  // Without a weight that somebody typed it stays open, and what is typed later counts for it.
  if (knows(S.settings)) w.bodyKg ??= S.settings.bodyKg;
  update(s => {
    if (theirs.length) s.own = [...s.own, ...theirs];
    const now = was && s.mine.find(o => o.id === w.id);
    if (now) {
      if (correctable(now) !== correctable(was)) setAside(s, { kind: 'workout', other: now });
      if (now.hevy) w.hevy = now.hevy;
      else delete w.hevy;
      // Taken out while it was being corrected stays out.
      if (now.hurt) w.hurt = now.hurt;
      else delete w.hurt;
    }
    // Also when it was deleted elsewhere while it was being corrected: an edit is worth more.
    if (was) s.trash = s.trash.filter(o => o.workout.id !== w.id);
    s.mine = s.mine.some(o => o.id === w.id) ? s.mine.map(o => (o.id === w.id ? w : o)) : [w, ...s.mine];
    s.live = null;
    // The made-up ones have done their job, from here on they would spoil real suggestions.
    s.sampleFrom = null;
  });
  // The marks are about today, not about a day filled in later.
  if (!was && !later) finishedHurting(w.id);
  return w.id;
}
/** Throws the open workout away. It can be taken back at once, or for 30 days from the settings. */
export function discard() {
  const old = S.live;
  if (!old) return;
  const kept = onlyDone(old.workout);
  update(s => {
    if (kept.items.length && old.together?.link) s.own = [...s.own, ...adopt(old.together.link, kept)];
    if (kept.items.length && !old.was)
      toTrash(s, {
        ...kept,
        end: endOf(kept, old.later),
        ...(knows(s.settings) ? { bodyKg: kept.bodyKg ?? s.settings.bodyKg } : {}),
      });
    s.live = null;
  });
  tab(old.was ? 'history' : 'home');
  if (!kept.items.length && !old.workout.items.length) return;
  say(t(old.was ? 'undo.uncorrected' : 'undo.thrown'), () => {
    // Another tab may have begun one meanwhile: then this one stays in the trash.
    if (!S.live)
      update(s => {
        s.live = old;
        s.trash = s.trash.filter(o => o.workout.id !== old.workout.id);
      });
    go({ at: 'workout' });
  });
}
export function deleteWorkout(id: string) {
  const old = S.mine.find(o => o.id === id);
  if (!old) return;
  // An edit of it that stayed open would bring it back when it is saved.
  const edit = beingCorrected(S, id);
  update(s => {
    s.mine = s.mine.filter(o => o.id !== id);
    toTrash(s, old);
    if (edit) s.live = null;
  });
  tab('history');
  say(t('undo.deleted', { what: old.name }), () => {
    bringBack(id);
    if (edit)
      update(s => {
        s.live ??= edit;
      });
  });
}
export const bringBack = (id: string) =>
  update(s => {
    const o = s.trash.find(q => q.workout.id === id);
    if (!o) return;
    s.trash = s.trash.filter(q => q !== o);
    if (!s.mine.some(w => w.id === id)) s.mine = [o.workout, ...s.mine];
  });

// ---- logging

export const focus = (id: string, set?: number) =>
  update(s => {
    const l = desk(s)!;
    const i = l.workout.items.find(o => o.id === id);
    if (i && set == null && s.live!.together) return goTo(s.live!, stationOf(s.live!, id));
    enter(l, i);
    if (!i) l.item = 'warm';
    else if (set != null) l.set = set;
  });
/** The ways of the exercise on screen that count as one. With others each stands for itself, because everybody has their own. */
export const waysOf = (l: Place, i: Item) => (S.live?.together ? [i] : kin(l.workout.items, i));
/** Opens an exercise at the way that is due. */
export const openItem = (i: Item) => focus((waysOf(desk()!, i).find(pending) ?? i).id);
/** The exercise before or after this one, for swiping. */
export function beside(by: 1 | -1) {
  const l = desk()!;
  const all = l.workout.items;
  const i = current(l);
  const ways = !i ? [] : S.live!.together ? [i] : kin(all, i);
  if (by < 0 && i && !all.indexOf(ways[0]!)) return focus('warm');
  const to = all[by < 0 ? all.indexOf(ways[0]!) - 1 : i ? all.indexOf(ways.at(-1)!) + 1 : 0];
  if (to) openItem(to);
}
export function onward(l: Place, i: Item) {
  enter(l, after(l.workout, i).to ?? i);
}
/** Where a set was done by whoever has the turn. Call what it returns after the set: it gives the turn to the next person. */
function turning(s: State, l: Place, i: Item): () => void {
  const live = s.live!;
  if (!live.together) return () => {};
  const at = stationsOf(live, l, i);
  return () => passOn(live, at);
}
/** The line about safety stays until the first set of the lift was done once. */
export const careful = (s: State, l: Place, i: Item) => {
  const id = baseId(i.ex);
  if (exercise(i.ex).load === 'barbell' && !l.later && !s.settings.careful.includes(id))
    s.settings.careful = [...s.settings.careful, id];
};
/** Filled in later, sets have no time of their own. With several people they still follow each other, or the last one could not be taken back. */
const now = (l: Place) => {
  if (!l.later) return Date.now();
  if (!S.live?.together) return l.workout.start;
  const last = Math.max(0, ...everybody(S.live).flatMap(p => p.workout.items.flatMap(i => i.sets.map(q => q.done ?? 0))));
  return Math.max(l.workout.start, last + 1);
};
export function tick() {
  update(s => {
    const l = desk(s);
    const i = l && current(l);
    const q = i?.sets[l!.set];
    if (!l || !i || !q) return; // another phone has just emptied the list
    const pass = turning(s, l, i);
    if (s.live!.together) {
      const at = stationOf(s.live!, i.id);
      keepWay(s.live!, at);
      if (!q.done && l.set === nextSet(i)) keepBar(s.live!, at);
    }
    if (l.hold) {
      q.n = Math.max(1, Math.round((Date.now() - l.hold.from) / 1000));
      delete l.hold;
    }
    q.done = now(l);
    careful(s, l, i);
    ticked(s, l, i);
    pass();
  });
}
/** The turn goes back to somebody, unless they have left meanwhile. */
const turnTo = (l: Live, id: string) => {
  if (l.together && present(l).includes(id)) l.together.turn = id;
};
/** Unticks sets that were ticked together. Another window may have saved the workout meanwhile: then they are there anew, in the same places. */
function untickAll(p: Place, ticked: { q: WorkSet; item: string; k: number }[]) {
  const { items } = p.workout;
  for (const { q, item, k } of ticked) {
    const now = items.some(i => i.sets.includes(q)) ? q : items.find(i => i.id === item)?.sets[k];
    if (!now || now.done !== q.done) continue;
    notDone(now);
  }
}
const placesOf = (items: Item[], sets: WorkSet[]) =>
  items.flatMap(i => i.sets.flatMap((q, k) => (sets.includes(q) ? [{ q, item: i.id, k }] : [])));
/** Taking Turns: the next set of everybody at this exercise, or of one of them, or all they have left. */
export function tickRound(station: string, only?: string, all = false) {
  const l = S.live!;
  const t0 = l.together!;
  const ids = waiting(l, station).filter(id => !only || id === only);
  const done: WorkSet[] = [];
  const bar = copy(t0.bar);
  const turn = t0.turn;
  update(s => {
    keepWay(l, station);
    if (!only) keepBar(l, station);
    let at = new Set<string>();
    for (const id of ids) {
      const p = placeOf(l, id);
      const i = itemAt(l, p, station)!;
      at = new Set([...at, ...stationsOf(l, p, i)]);
      const open = i.sets.filter(q => !q.done && q.kg != null).slice(0, all ? undefined : 1);
      if (!open.length) continue;
      for (const q of open) q.done = now(p);
      done.push(...open);
      enter(p, i);
      p.set = i.sets.lastIndexOf(open.at(-1)!);
      careful(s, p, i);
      ticked(s, p, i);
    }
    // The question or the turn starts again with the first of them.
    if (ids[0] && !only) t0.turn = ids.at(-1)!;
    passOn(l, at);
  });
  const ticks = ids.map(id => [id, placesOf(placeOf(l, id).workout.items, done)] as const);
  say(t('undo.ticked', { n: done.length }), () => {
    update(s => {
      if (s.live?.workout.id !== l.workout.id || !s.live.together) return;
      for (const [id, sets] of ticks) {
        const p = placeOf(s.live, id);
        untickAll(p, sets);
        if (sets.length) delete p.rest;
      }
      if (bar) s.live.together.bar = bar;
      else delete s.live.together.bar;
      goTo(s.live, station);
      turnTo(s.live, turn);
    });
  });
}
/** Takes back the last set anybody did and gives them the turn again. */
export const undoLast = () =>
  update(s => {
    const last = s.live && lastDone(s.live);
    if (!last) return;
    const p = placeOf(s.live!, last.id);
    const q = last.item.sets[last.k]!;
    notDone(q);
    delete p.rest;
    enter(p, last.item);
    p.set = last.k;
    if (s.live!.together) s.live!.together.turn = last.id;
  });
/** The rest of this exercise at once, for logging it afterwards. */
export function tickAll() {
  const l = desk()!;
  const now0 = current(l)!;
  const all = waysOf(l, now0);
  const toDo = (o: Item) => o.sets.some(q => !q.done && q.kg != null);
  const i = all.findLast(toDo) ?? now0;
  const open = all.flatMap(o => o.sets).filter(q => !q.done && q.kg != null);
  const who = S.live!.together?.turn;
  update(s => {
    const pass = turning(s, l, i);
    for (const q of open) q.done = now(l);
    if (open.length) {
      l.item = i.id;
      l.set = i.sets.lastIndexOf(open.at(-1)!);
    }
    ticked(s, l, i);
    pass();
  });
  const ticks = placesOf(all, open);
  say(t('undo.ticked', { n: open.length }), () => {
    update(s => {
      const p = place(s, l.workout.id);
      const o = still(s, l.workout.id, now0.id);
      if (!o || !p) return;
      untickAll(p, ticks);
      delete p.rest;
      enter(p, o);
      if (who) turnTo(s.live!, who);
    });
  });
}
/** Seconds of rest after the set on screen: what the person chose, or what suits the exercise. */
export const restSeconds = (s: State, i: Item, set: number) =>
  s.settings.restSeconds || restFor(i.ex, (i.sets[set] ?? i.sets[0]!).n);
const restFrom = (seconds: number, at = Date.now()) => ({ from: at, until: at + seconds * 1000 });
/** Longer or shorter. Once the rest is over, more of it counts from now. */
export const shiftRest = (l: Place, seconds: number) =>
  update(() => {
    const r = l.rest;
    if (!r) return;
    const now = Date.now();
    r.until = Math.max(now, Math.max(now, r.until) + seconds * 1000);
    if (r.until > now) delete r.rung;
  });
export const rest = () =>
  update(s => {
    const l = desk(s)!;
    const i = current(l);
    if (i) l.rest = restFrom(restSeconds(s, i, l.set));
  });
/** A clock is put right by less than this all the time. */
const PUT_BACK = 1000;
/** The phone's clock was put back while timers ran: they go on as if it had not been. back: by how much, as far as the app saw it happen.
 * A timer that began in the future was put back while the app was closed, and then starts anew: a rest never lasts longer than planned. */
export function clockBack(back: number, now = Date.now()) {
  if (!S.live) return;
  const timers = everybody(S.live).flatMap(({ rest, hold, warm }) => [rest, hold, warm]);
  const late = timers.flatMap(r => {
    const by = r ? Math.max(back, r.from - now) : 0;
    return r && by > PUT_BACK ? [{ r, by }] : [];
  });
  if (!late.length) return;
  update(() => {
    for (const { r, by } of late) {
      r.from -= by;
      if ('until' in r) (r as { until: number }).until -= by;
    }
  });
}
/** Whether the app asks how many more were possible, once the set is ticked. */
export const asksAfter = (s: State, i: Item) =>
  !exercise(i.ex).timed && (s.settings.ask === 'every' || (s.settings.ask === 'last' && !pending(i)));
/** Ends a warm-up that is being timed. The first set after it does so by itself. */
export function warmedUp(l: Place, at = Date.now()) {
  if (!l.warm) return;
  l.workout.warmup = Math.max(1, Math.round((at - l.warm.from) / 6e4));
  delete l.warm;
}
/** at: when it was, for a set logged outside the app. */
export function ticked(s: State, l: Place, i: Item, at = Date.now()) {
  warmedUp(l, at);
  if (s.settings.rest === 'auto' && !l.later && after(l.workout, i).rest) l.rest = restFrom(restSeconds(s, i, l.set), at);
  else delete l.rest;
  if (asksAfter(s, i) && asksHere(s.live!, l)) l.ask = i.id;
  else onward(l, i);
}
export const answer = (rir: number | null) =>
  update(s => {
    const l = desk(s)!;
    const i = current(l)!;
    const q = i.sets[l.set]!;
    // With phones in sync the turn went on when the set was done.
    const pass = s.live!.together?.link ? () => {} : turning(s, l, i);
    if (rir == null) delete q.rir;
    else q.rir = rir;
    onward(l, i);
    pass();
  });
/** A drop set follows the set just done while the rest runs, otherwise the one on screen. */
export const addSet = (drop = false) =>
  update(s => {
    const l = desk(s)!;
    // One more set is done like the last one.
    const i = drop ? current(l)! : waysOf(l, current(l)!).at(-1)!;
    if (i.id !== l.item) enter(l, i);
    const justDone = !i.sets[l.set]!.done && l.rest && i.sets[l.set - 1]?.done;
    const at = drop ? (justDone ? l.set - 1 : l.set) : i.sets.length - 1;
    // One more after a drop set is a normal set again, with the weight of the last normal one.
    const from = drop ? i.sets[at]! : (i.sets.filter(q => !q.drop).at(-1) ?? i.sets[at]!);
    const { done } = i.sets[at]!;
    const e = exercise(i.ex);
    const kg = drop && from.kg ? lighter(from.kg, e.load, from.bar, weightsFor(e, gymNow())) : from.kg;
    i.sets.splice(at + 1, 0, {
      kg,
      n: from.n,
      ...(from.bar != null ? { bar: from.bar } : {}),
      ...(drop ? { drop: true } : {}),
      ...(from.down ? { down: true } : {}),
      ...(from.band ? { band: from.band } : {}),
    });
    if (drop && done) delete l.rest;
    delete l.ask;
    if (done) l.set = at + 1;
  });
/** Whoever's workout this is, if it is still open. */
const place = (s: State, workout: string): Place | undefined =>
  s.live ? everybody(s.live).find(p => p.workout.id === workout) : undefined;
/** The same item in the workout as it is now. */
const still = (s: State, workout: string, item: string) => place(s, workout)?.workout.items.find(i => i.id === item);
/** With phones in sync a set that was taken out may be there again: somebody did it on another phone meanwhile. */
const isIn = (i: Item, q: WorkSet) => i.sets.some(o => o === q || (!!q.id && o.id === q.id));
export function removeSet() {
  const l = desk()!;
  const i = current(l)!;
  const at = l.set;
  const q = i.sets[at]!;
  const w = l.workout.id;
  update(() => {
    i.sets.splice(at, 1);
    l.set = Math.min(nextSet(i), i.sets.length - 1);
    delete l.ask;
  });
  say(t('undo.set_removed'), () => {
    update(s => {
      const o = still(s, w, i.id);
      if (!o || isIn(o, q)) return;
      o.sets.splice(Math.min(at, o.sets.length), 0, q);
      const p = place(s, w)!;
      if (p.item === i.id) p.set = Math.min(at, o.sets.length - 1);
    });
  });
}
export const untick = () =>
  update(s => {
    const l = desk(s)!;
    const q = current(l)!.sets[l.set]!;
    notDone(q);
    delete l.rest;
  });
/** whole: with the sets that were done in another way. */
export function removeItem(id: string, whole = false) {
  const l = desk()!;
  const w = l.workout;
  const all = whole ? waysOf(l, w.items.find(i => i.id === id)!) : [];
  if (all.length > 1) return removeWays(l, all);
  const k = w.items.findIndex(i => i.id === id);
  const old = w.items[k]!;
  const { ss } = old;
  const partners = w.items.filter(o => ss && o.ss === ss && o !== old).map(o => o.id);
  update(() => {
    w.items.splice(k, 1);
    tidy(w.items);
    if (l.item === id) enter(l, w.items[Math.min(k, w.items.length - 1)]);
    if (!w.items.length) l.item = 'warm';
  });
  say(t('undo.removed', { what: nameOf(old.ex) }), () => {
    update(s => {
      const p = place(s, w.id);
      if (!p) return;
      const { items } = p.workout;
      // A partner that is in another superset by now stays there.
      const mates = items.filter(o => partners.includes(o.id) && (!o.ss || o.ss === ss));
      const again = items.find(o => o.id === old.id);
      if (again) again.sets.push(...old.sets.filter(q => !isIn(again, q)));
      else items.splice(Math.min(k, items.length), 0, old);
      if (ss && mates.length) for (const o of [again ?? old, ...mates]) o.ss = ss;
      tidy(items);
      enter(p, again ?? old);
    });
  });
}
function removeWays(l: Place, all: Item[]) {
  const { items } = l.workout;
  const k = items.indexOf(all[0]!);
  const { ss } = all[0]!;
  const partners = items.filter(o => ss && o.ss === ss && !all.includes(o)).map(o => o.id);
  update(() => {
    items.splice(k, all.length);
    tidy(items);
    if (all.some(i => i.id === l.item)) enter(l, items[Math.min(k, items.length - 1)]);
    if (!items.length) l.item = 'warm';
  });
  say(t('undo.removed', { what: plainName(all[0]!.ex) }), () => {
    update(s => {
      const p = place(s, l.workout.id);
      if (!p) return;
      const now = p.workout.items;
      now.splice(Math.min(k, now.length), 0, ...all.filter(i => !now.some(o => o.id === i.id)));
      if (ss) for (const o of now) if (partners.includes(o.id) && !o.ss) o.ss = ss;
      tidy(now);
      enter(p, all.find(pending) ?? all[0]);
    });
  });
}
/** How a set is done: the version, only the way down, and which band helps. */
export interface HowSet {
  ex: string;
  down?: boolean;
  band?: WorkSet['band'];
}
export const howOf = (i: Item, s: WorkSet | undefined): HowSet => ({
  ex: i.ex,
  ...(s?.down ? { down: true } : {}),
  ...(s?.band ? { band: s.band } : {}),
});
export const sameHow = (a: HowSet, b: HowSet) => a.ex === b.ex && !a.down === !b.down && a.band?.id === b.band?.id;
/** Reps and weight of the last set that was done this way. */
function lastLike(how: HowSet, who: string | undefined): WorkSet | undefined {
  const times = who ? timesOf(who, how.ex, 5) : lastTimes(how.ex, 5);
  for (const o of times) for (const q of o.item.sets) if (q.done && !q.drop && sameHow(howOf(o.item, q), how)) return q;
  return undefined;
}
/** The sets still to do are done this way from now on. What is done stays as it was, and the exercise stays one. */
export function takeWay(l: Place, i: Item, how: HowSet) {
  const all = waysOf(l, i);
  if (how.ex !== i.ex || !all.some(pending)) return swap(i.id, how.ex, how);
  const later = all.slice(all.indexOf(i) + 1).filter(pending);
  const was = [i, ...later].map(o => ({
    o,
    sets: [...o.sets],
    open: o.sets.filter(q => !q.done).map(q => ({ q, ...copy({ v: q }) })),
  }));
  const like = lastLike(how, personOf(l)?.id);
  const { items } = l.workout;
  const order = [...items];
  update(() => {
    for (const o of later) {
      const more = o.sets.filter(q => !q.done);
      o.sets = o.sets.filter(q => q.done);
      i.sets.push(...more.map(q => ({ kg: 0, n: q.n, ...(q.drop ? { drop: true } : {}) })));
      if (!o.sets.length) items.splice(items.indexOf(o), 1);
    }
    for (const q of i.sets) if (!q.done) put(q, how, like);
    if (i.sets[l.set]?.done || !i.sets[l.set]) l.set = nextSet(i);
  });
  const taken = was.map(c => ({ ...c, left: [...c.o.sets] }));
  say(t('variant.taken', { what: howText(how) }), () => {
    update(s => {
      const p = place(s, l.workout.id);
      const here = still(s, l.workout.id, i.id);
      if (!p || !here) return;
      const { items: now } = p.workout;
      // Another window may have saved the workout meanwhile: then all of it is there anew, with the sets in the same places.
      for (const { o, sets, open, left } of taken) {
        const at = now.find(b => b.id === o.id) ?? o;
        const back = sets.flatMap(q => {
          const k = left.indexOf(q);
          const set = k < 0 || at.sets.includes(q) ? q : at === o ? undefined : at.sets[k];
          if (!set) return []; // taken out since, perhaps on another phone
          // Ticked in the meantime: that set was done the new way.
          const v = open.find(b => b.q === q)?.v;
          if (v && !set.done) Object.assign(clear(set), v);
          return [set];
        });
        at.sets = [...back, ...at.sets.filter(q => q.done && !back.includes(q))];
        if (now.includes(at)) continue;
        const before = order.slice(0, order.indexOf(o)).findLast(b => now.some(c => c.id === b.id));
        now.splice(before ? now.findIndex(c => c.id === before.id) + 1 : 0, 0, at);
      }
      if (p.item === i.id) p.set = Math.min(p.set, here.sets.length - 1);
    });
  });
}
const clear = (q: WorkSet): WorkSet => {
  delete q.down;
  delete q.band;
  return q;
};
/** A set still to do, done this way. */
function put(q: WorkSet, how: HowSet, like?: WorkSet) {
  clear(q);
  if (how.down) q.down = true;
  if (how.band && exercise(how.ex).banded) q.band = how.band;
  if (!like) return;
  q.n = like.n;
  if (like.kg != null) q.kg = like.kg;
}
/** Puts another exercise, or another way of this one, in place of what is still to do. Sets already done stay with the old one. */
export function swap(id: string, ex: string, how?: HowSet) {
  const l = desk()!;
  const { together } = S.live!;
  const w = l.workout;
  const k = w.items.findIndex(i => i.id === id);
  const old = w.items[k];
  if (!old) return; // removed meanwhile, on another device or in another window
  const done = old.sets.filter(q => q.done);
  const open = old.sets.filter(q => !q.done);
  // What was planned in other ways after this one goes along: it is one exercise.
  const ways = waysOf(l, old);
  const later = ways.slice(ways.indexOf(old) + 1).filter(pending);
  const theirs = later.map(o => ({ o, at: w.items.indexOf(o), all: [...o.sets] }));
  const n = make(
    ex,
    Math.max(1, [...open, ...later.flatMap(o => o.sets.filter(q => !q.done))].filter(q => !q.drop).length),
    old.ss,
    {
      ex,
      sets: 0,
      ...(baseId(ex) === baseId(old.ex)
        ? { ...targetFor(ex, old.ex, old.target), ...(old.coach ? { coach: old.coach } : {}) }
        : {}),
    },
    personOf(l)?.id,
  );
  if (how) for (const q of n.sets) put(q, how, lastLike(how, personOf(l)?.id));
  if (!personOf(l) && !l.later && !l.was) propose(n);
  update(() => {
    if (together) together.same[n.id] = stationOf(S.live!, id);
    for (const { o } of theirs) {
      o.sets = o.sets.filter(q => q.done);
      if (!o.sets.length) w.items.splice(w.items.indexOf(o), 1);
    }
    if (done.length) old.sets = done;
    else w.items.splice(k, 1);
    // After everything of this exercise that is done already.
    const last = [...ways].reverse().find(o => o.sets.some(q => q.done) && w.items.includes(o));
    w.items.splice(last ? w.items.indexOf(last) + 1 : k, 0, n);
    enter(l, n);
  });
  const same = how && baseId(ex) === baseId(old.ex);
  say(same ? t('variant.taken', { what: howText(how) }) : t('undo.swapped', { what: nameOf(old.ex), to: nameOf(ex) }), () => {
    update(s => {
      const now = still(s, w.id, n.id);
      const p = place(s, w.id);
      if (!now || !p) return;
      const { items } = p.workout;
      const at = items.indexOf(now);
      // Sets done with the new exercise in the meantime were done with it.
      const kept = now.sets.filter(q => q.done);
      const was = still(s, w.id, id);
      if (was) was.sets.push(...open.filter(q => !isIn(was, q)));
      if (kept.length) now.sets = kept;
      else items.splice(at, 1);
      // Where it was, unless sets were done in its place.
      if (!was) items.splice(kept.length ? at : Math.min(k, items.length), 0, { ...old, sets: open });
      for (const { o, at: place0, all } of theirs) {
        const again = items.find(q => q.id === o.id);
        if (again) again.sets.push(...all.filter(q => !q.done && !isIn(again, q)));
        else items.splice(Math.min(place0, items.length), 0, { ...o, sets: all });
      }
      tidy(items);
      enter(p, still(s, w.id, id));
    });
  });
}
/** The machine is taken: this exercise goes to the end, with what is done already. For everybody, as they share it. */
export function doLater(id: string) {
  update(s => {
    const live = s.live!;
    const station = stationOf(live, id);
    for (const l of everybody(live)) {
      const { items } = l.workout;
      const i = itemAt(live, l, station);
      if (!i) continue;
      const g = i.ss || live.together ? group(l.workout, i) : kin(items, i);
      l.workout.items = [...items.filter(o => !g.includes(o)), ...g];
      enter(l, l.workout.items.find(o => !g.includes(o) && pending(o)) ?? i);
    }
  });
}
/** Moves an exercise in the workout. The others follow, as they do the same ones. */
export const reorder = (from: number, to: number) =>
  update(s => {
    const live = s.live!;
    const now = deskOf(live).workout.items;
    move(now, from, to);
    const order = now.map(i => stationOf(live, i.id));
    const at = (i: Item) => (order.includes(stationOf(live, i.id)) ? order.indexOf(stationOf(live, i.id)) : order.length);
    for (const p of everybody(live)) if (p.workout.items !== now) p.workout.items.sort((a, b) => at(a) - at(b));
  });
/** The same new exercises for everybody, each with their own weights. */
const append = (live: Live, news: Item[]) => {
  for (const l of everybody(live)) {
    const who = personOf(l)?.id;
    const idle = l.item === 'warm' || !l.workout.items.some(pending);
    l.workout.items.push(...(who ? news.map(i => alike(i, who)) : news));
    if (idle) enter(l, l.workout.items.at(-news.length));
  }
};
export const addExercises = (ids: string[], join?: string) =>
  update(s => {
    const news = ids.flatMap(ex => (join || s.live!.together ? [make(ex)] : fill({ ex, sets: 0 })));
    append(s.live!, news);
    if (join && news[0]) joinAll(s.live!, join, news[0].id);
  });
/** Adds the exercises of a template or a past workout to the one that is running. */
export function addToWorkout(items: Planned[]) {
  const l = S.live!;
  const w = l.workout.id;
  const was = l.item;
  const news = items.flatMap(p => (l.together ? [make(p.ex, p.sets, p.ss, p)] : fill(p, undefined, undefined, items)));
  if (!l.later && !l.was) news.forEach(propose);
  update(() => append(l, news));
  go({ at: 'workout' });
  say(t('undo.added', { n: items.length }), () => {
    update(s => {
      if (s.live?.workout.id !== w) return;
      const mine = new Set(news.map(i => i.id));
      for (const p of everybody(s.live)) {
        const o = p.workout;
        o.items = o.items.filter(i => !mine.has(i.id) || i.sets.some(q => q.done));
        tidy(o.items);
        if (o.items.some(i => i.id === p.item)) continue;
        const back = o.items.find(i => i.id === was);
        if (back) enter(p, back);
        else p.item = 'warm';
      }
    });
  });
}
function link(w: Workout, a: string, b: string) {
  const x = w.items.find(i => i.id === a)!;
  const y = w.items.find(i => i.id === b)!;
  const ss = x.ss ?? y.ss ?? newId();
  x.ss = ss;
  y.ss = ss;
  w.items.splice(w.items.indexOf(y), 1);
  w.items.splice(w.items.lastIndexOf(group(w, x).at(-1)!) + 1, 0, y);
  tidy(w.items);
}
/** A superset is one for everybody who has both exercises. */
function joinAll(l: Live, a: string, b: string) {
  const [x, y] = [stationOf(l, a), stationOf(l, b)];
  for (const p of everybody(l)) {
    const [i, o] = [itemAt(l, p, x), itemAt(l, p, y)];
    if (i && o) link(p.workout, i.id, o.id);
  }
}
export const joinWith = (a: string, b: string) => update(s => joinAll(s.live!, a, b));
export const split = (id: string) =>
  update(s => {
    const station = stationOf(s.live!, id);
    for (const p of everybody(s.live!)) {
      const i = itemAt(s.live!, p, station);
      if (i) delete i.ss;
      tidy(p.workout.items);
    }
  });

// ---- Taking Turns

export interface Along {
  id: string;
  name: string;
}
/** Others train along from now on: the same exercises, each with their own weights. */
export const invite = (people: Along[]) =>
  update(s => {
    const l = s.live!;
    l.together ??= { order: [OWNER], people: [], turn: OWNER, away: [], ways: {}, same: {}, own: {} };
    const t = l.together;
    const now = deskOf(l);
    const at = current(now);
    const station = at && stationOf(l, at.id);
    for (const { id, name } of people) {
      t.away = t.away.filter(o => o !== id);
      if (!t.order.includes(id)) {
        t.order.push(id);
        t.people.push({
          id,
          name,
          workout: {
            id: newId(),
            name: l.workout.name,
            start: l.workout.items.some(i => i.sets.some(q => q.done)) ? Date.now() : l.workout.start,
            items: l.workout.items.map(i => alike(i, id)),
          },
          item: 'warm',
          set: 0,
          ...(l.later ? { later: l.later } : {}),
        });
      }
      const p = placeOf(l, id);
      enter(p, (station && itemAt(l, p, station)) || p.workout.items.find(pending));
    }
    if (station && t.turn === OWNER && !waiting(l, station).includes(OWNER) && waiting(l, station)[0])
      giveTurn(l, waiting(l, station)[0]!, station);
  });
export const startWith = (d: Draft, people: Along[]) => {
  start(d, undefined, true, false);
  if (S.live && !S.live.together) invite(people);
};

// ---- the path to a first pull-up

const inPlan = (p: Part): Planned => ({ ex: p.ex, sets: p.sets, ...(p.n ? { target: { n: p.n } } : {}) });
/** What today's part could replace: exercises for the same work without a set done, by their place in the list. */
export function instead(to: Desk | 'workout', parts: Part[], of: string): number[] {
  const list = to === 'workout' ? (S.live?.workout.items ?? []) : (S[to]?.items ?? []);
  return list.flatMap((i, k) =>
    sameWork(i.ex, of) && !parts.some(p => p.ex === i.ex) && !(typeof i.sets !== 'number' && i.sets.some(s => s.done)) ? [k] : [],
  );
}
/** Adds today's part to the workout or the plan. out: the places it takes over. */
export function addPart(to: Desk | 'workout', parts: Part[], out: number[] = []) {
  if (to !== 'workout')
    return editPlan(to, d => {
      d.items = d.items.filter((_, k) => !out.includes(k));
      d.items.splice(out[0] ?? d.items.length, 0, ...parts.map(inPlan));
      tidy(d.items);
    });
  const l = S.live!;
  const news = parts.map(p => {
    const i = make(p.ex, p.sets, undefined, inPlan(p));
    fitTo(i, p);
    return i;
  });
  const { items } = l.workout;
  const was = [...items];
  const at = l.item;
  update(() => {
    const idle = at === 'warm' || !items.some(pending) || out.some(k => items[k]?.id === at);
    l.workout.items = items.filter((_, k) => !out.includes(k));
    l.workout.items.splice(out[0] ?? l.workout.items.length, 0, ...news);
    tidy(l.workout.items);
    if (idle) enter(l, news[0]);
  });
  if (!out.length) return;
  const mine = new Set(news.map(i => i.id));
  const gone = new Set(out.map(k => was[k]!.id));
  say(t('undo.added', { n: news.length }), () =>
    update(s => {
      if (s.live?.workout.id !== l.workout.id) return;
      const now = s.live.workout.items.filter(i => !mine.has(i.id) || i.sets.some(q => q.done));
      for (const [k, o] of was.entries()) {
        if (!gone.has(o.id) || now.some(i => i.id === o.id)) continue;
        // Behind everything that stood before it.
        const before = new Set(was.slice(0, k).map(p => p.id));
        now.splice(Math.max(0, ...now.map((i, n) => (before.has(i.id) ? n + 1 : 0))), 0, o);
      }
      s.live.workout.items = now;
      enter(s.live, s.live.workout.items.find(i => i.id === at) ?? s.live.workout.items[0]);
    }),
  );
}
/** Puts the first try, or the first negatives, before the exercise on screen. */
export function tryNow(l: Place, i: Item, kind: 'try' | 'negatives', of: string) {
  if (kind === 'try' && isFree(i.ex, of))
    return update(() => {
      // Sets that were meant to be free ones become negatives after the try.
      if (!i.sets.some(q => q.down)) fitTo(i, { ex: of, kind: 'negatives', sets: i.sets.length, n: [3, 3] });
      i.sets.unshift({ kg: 0, n: 1 });
      enter(l, i);
    });
  const n = make(of, 1);
  if (kind === 'try') n.sets = [{ kg: 0, n: 1 }];
  else fitTo(n, { ex: of, kind: 'negatives', sets: 3, n: [3, 3] });
  update(() => {
    l.workout.items.splice(l.workout.items.indexOf(i), 0, n);
    enter(l, n);
  });
}
/** Takes a first try out again. Nothing is saved about it but the moment, on this phone. */
export const notToday = (l: Place, i?: Item, set?: WorkSet) =>
  update(s => {
    s.settings.notToday = Date.now();
    if (!i) return;
    i.sets = i.sets.filter(q => q !== set);
    if (i.sets.length) return enter(l, i);
    const { items } = l.workout;
    const k = items.indexOf(i);
    items.splice(k, 1);
    enter(l, items[Math.min(k, items.length - 1)]);
    if (!items.length) l.item = 'warm';
  });
