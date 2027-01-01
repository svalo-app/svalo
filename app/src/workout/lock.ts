// Logging from the lock screen: what the phone is told in advance, and how its taps get into the workout. No drawing, no phone.
// The phone may answer a tap while this page sleeps or is gone. So it gets every set to come, worked out here with the usual rules,
// and keeps a list of taps until the page has saved them.
import { exercise } from '../exercises/exercises';
import { nextDumbbell, weightsFor } from '../gym/gym';
import { t } from '../i18n/i18n';
import { nameOf } from '../i18n/names';
import { gymNow, type Live, S, type State } from '../shared/store';
import { unit, weightless, weightShort, weightText } from '../shared/words';
import { asksAfter, careful, current, onward, restSeconds, ticked } from './actions';
import { proposed } from './first-weight';
import { after, kin, pending, setReps, setWeight } from './plan';
import type { Item, Workout, WorkSet } from './types';
import { nextWeight } from './weight';

/** One weight to choose: kg as stored, how it is shown big, and in the short line. The last is '' when only the reps matter. */
type Weight = [number, string, string];
/** One set to come. */
export interface Step {
  item: string;
  k: number;
  ex: string;
  title: string;
  sub: string;
  /** Without these the phone shows no numbers and sends none. */
  n?: number;
  jump?: number;
  word?: string;
  unit?: string;
  /** Which list of weights, and where in it. -1: no weight here, or not known yet (then `unknown`). */
  list?: number;
  at?: number;
  unknown?: true;
  drop?: true;
  /** Seconds of rest after it, 0 = none. */
  rest: number;
  /** The question after it, '' = none. */
  ask: string;
}
interface LockPlan {
  workout: string;
  /** The last tap that is in here already. */
  heard: number;
  steps: Step[];
  lists: Weight[][];
  /** The next set. The one before it, if any, can be undone. */
  at: number;
  /** The step whose question is open, or -1. */
  ask: number;
  rest: { from: number; until: number } | null;
  sound: boolean;
  words: Record<string, string>;
}
/** A tap on the phone. s grows with every tap and never comes twice. */
export interface Tap {
  s: number;
  workout: string;
  what: 'done' | 'undo' | 'left' | 'change';
  item: string;
  k: number;
  ex: string;
  at: number;
  kg?: number;
  n?: number;
  /** Reps left, missing when the question was skipped. */
  rir?: number;
}

/** So many buttons one way. Further away the app is quicker. */
const REACH = 30;
/** A plan with more sets than this is cut; the phone gets the rest once the page wakes up. */
const MOST = 200;

function weights(i: Item, q: WorkSet): { list: Weight[]; at: number } {
  const e = exercise(i.ex);
  const gym = gymNow();
  const rack = weightsFor(e, gym) && ((kg: number, up: boolean) => nextDumbbell(kg, up, gym));
  const to = (kg: number | null, up: boolean) => nextWeight(e, kg, up, q.bar, rack);
  const walk = (up: boolean) => {
    const out: number[] = [];
    let kg = q.kg;
    while (out.length < REACH) {
      const next = to(kg, up);
      if (kg != null && (up ? next <= kg : next >= kg)) break;
      out.push((kg = next));
    }
    return out;
  };
  const below = q.kg == null ? [] : walk(false).reverse();
  const small =
    e.load === 'band'
      ? ''
      : ` ${S.settings.weight === 'side' && (e.load === 'barbell' || e.load === 'plates') ? t('unit.side') : e.load === 'pair' ? t('unit.each') : 'kg'}`;
  const list = [...below, ...(q.kg == null ? [] : [q.kg]), ...walk(true)].map((kg): Weight => {
    const big = weightShort(i.ex, kg, q.bar);
    return [kg, big, e.load === 'body' && !kg ? '' : e.helped ? t('weight.help', { kg }) : big + small];
  });
  return { list, at: q.kg == null ? -1 : below.length };
}

/** Everything the phone needs to go on alone, or null when there is nothing to log from outside. */
export function lockPlan(s: State): LockPlan | null {
  const l = s.live;
  const { lock } = s.settings;
  // With others the turns are taken in the app: the phone could not know whose is next.
  if (!l || l.together || l.later || l.was || (lock !== 'full' && lock !== 'quiet')) return null;
  const quiet = lock === 'quiet';
  const w: Workout = { ...l.workout, items: l.workout.items.map(i => ({ ...i, sets: i.sets.map(q => ({ ...q })) })) };
  if (!w.items.length) return null;
  const steps: Step[] = [];
  const lists: Weight[][] = [];
  const known = new Map<string, number>();
  const add = (i: Item, k: number) => {
    const q = i.sets[k]!;
    const e = exercise(i.ex);
    // Counted over all ways it is done today, as on the screen.
    const ways = kin(w.items, i);
    const every = ways.flatMap(o => o.sets);
    const all = every.filter(o => !o.drop).length;
    const no = every.slice(0, every.indexOf(q) + 1).filter(o => !o.drop).length;
    const set = q.drop ? t('drop_set') : t('lock.set', { n: no, all });
    // Only the first set: the phone counts on without the app, and once one is done the weight is the person's own.
    const idea = proposed(l, i)[0];
    const marks = [
      ...(q.down ? [t('negatives')] : []),
      ...(q.band ? [q.band.name] : []),
      ...(q === idea ? [t('recommended.that', { kg: weightText(i.ex, q.kg, q.bar) })] : []),
    ];
    const step: Step = {
      item: i.id,
      k,
      ex: i.ex,
      title: quiet ? t('lock.running') : nameOf(i.ex),
      sub: quiet ? set : [set, ...marks].join(' · '),
      rest: 0,
      ask: '',
    };
    if (q.drop) step.drop = true;
    if (!quiet) {
      Object.assign(step, {
        n: q.n,
        jump: e.timed ? 5 : 1,
        word: t(e.timed ? 'seconds' : q.down ? 'lowerings' : 'reps'),
        unit: '',
        list: -1,
        at: -1,
      });
      if (!weightless(e, q.kg)) {
        const key = `${i.id} ${q.kg} ${q.bar}`;
        const { list, at } = weights(i, q);
        if (!known.has(key)) known.set(key, lists.push(list) - 1);
        Object.assign(step, { list: known.get(key)!, at, unit: e.load === 'band' ? '' : unit(e, s.settings.weight) });
      }
    }
    if (q.kg == null) step.unknown = true;
    steps.push(step);
    // What ticking it would do, by the same rules as in the app.
    const was = q.done;
    q.done = 1;
    if (s.settings.rest === 'auto' && after(w, i).rest) step.rest = restSeconds(s, i, k);
    if (asksAfter(s, i)) step.ask = t(q.down ? 'ask.lowered' : 'ask.short');
    if (was) q.done = was;
    return step;
  };

  // The last set done, to be able to take it back.
  const asked = l.ask ? w.items.find(i => i.id === l.ask) : undefined;
  let last: { i: Item; k: number } | undefined = asked && { i: asked, k: l.set };
  if (!last) {
    let latest = 0;
    for (const i of w.items)
      for (const [k, q] of i.sets.entries())
        if (q.done && q.done > latest) {
          latest = q.done;
          last = { i, k };
        }
  }
  if (last) add(last.i, last.k);
  const at = steps.length;

  let i = w.items.find(o => o.id === l.item);
  let k = l.set;
  if (asked) i = after(w, asked).to ?? undefined;
  if (!i || !pending(i)) i = w.items.find(pending);
  if (!i || asked || i.id !== l.item || !i.sets[k] || i.sets[k]!.done) k = i ? i.sets.findIndex(q => !q.done) : 0;
  while (i && steps.length < MOST) {
    add(i, k);
    i = after(w, i).to ?? undefined;
    k = i ? i.sets.findIndex(q => !q.done) : 0;
  }
  return {
    workout: l.workout.id,
    heard: l.heard ?? 0,
    steps,
    lists,
    at,
    ask: asked ? 0 : -1,
    rest: l.rest ? { from: l.rest.from, until: l.rest.until } : null,
    sound: s.settings.sound,
    words: {
      done: t('done'),
      undo: t('undo'),
      skip: t('ask.skip'),
      open: t('lock.open'),
      over: t('lock.over'),
      all: t('lock.all_done'),
      weight: t('dock.enter_weight'),
      less: t('editor.less'),
      more: t('editor.more'),
      fewer: t('lock.fewer'),
      further: t('lock.further'),
      name: t('lock.running'),
    },
  };
}

/** Puts one tap into the workout. Doing it twice changes nothing. Inside update(). */
export function hear(s: State, e: Tap) {
  const l = s.live;
  if (l?.workout.id !== e.workout) return e.what === 'done' ? tooLate(s, e) : undefined;
  if (e.s <= (l.heard ?? 0)) return;
  l.heard = e.s;
  const i = l.workout.items.find(o => o.id === e.item);
  // Removed in the app since: then so was the set.
  if (!i) return;
  if (e.what === 'done') done(s, l, i, e);
  else if (e.what === 'change') numbers(i, e.k, e);
  else if (e.what === 'undo') {
    const q = i.sets[e.k];
    if (!q?.done) return;
    delete q.done;
    delete q.rir;
    delete l.rest;
    delete l.ask;
    l.item = i.id;
    l.set = e.k;
  } else {
    const q = i.sets[e.k];
    if (q?.done && e.rir != null) q.rir = e.rir;
    if (l.ask === i.id && l.set === e.k) onward(l, i);
  }
}
function numbers(i: Item, k: number, e: Tap) {
  const q = i.sets[k];
  if (!q || q.done) return;
  if (e.kg != null && e.kg !== q.kg) setWeight(i, k, e.kg);
  if (e.n != null && e.n !== q.n) setReps(i, k, e.n);
}
function done(s: State, l: Live, i: Item, e: Tap) {
  // The set was removed meanwhile, but it was trained.
  if (!i.sets[e.k]) i.sets.push({ kg: e.kg ?? i.sets.at(-1)?.kg ?? null, n: e.n ?? i.sets.at(-1)?.n ?? 1 });
  const k = Math.min(e.k, i.sets.length - 1);
  const q = i.sets[k]!;
  if (q.done) return; // ticked here at the same moment
  const held = l.hold && current(l) === i && l.set === k ? l.hold.from : null;
  numbers(i, k, e);
  if (held != null) q.n = Math.max(1, Math.round((e.at - held) / 1000));
  delete l.hold;
  delete l.ask;
  l.item = i.id;
  l.set = k;
  q.done = e.at;
  careful(s, l, i);
  ticked(s, l, i, e.at);
}
/** Finished in the app before the tap was read: the set still counts. */
function tooLate(s: State, e: Tap) {
  s.mine = s.mine.map(w => {
    if (w.id !== e.workout || w.items.some(i => i.sets.some(q => q.done === e.at))) return w;
    const old = w.items.find(i => i.id === e.item);
    const from = old?.sets.at(-1);
    const n = e.n ?? from?.n;
    if (n == null) return w;
    const { rir: _, m: __, kcal: ___, ...like } = from ?? { kg: null, n };
    const set: WorkSet = { ...like, kg: e.kg ?? like.kg, n, done: e.at };
    const items = old
      ? w.items.map(i => (i === old ? { ...i, sets: [...i.sets, set] } : i))
      : [...w.items, { id: e.item, ex: e.ex, sets: [set] }];
    return { ...w, items };
  });
}
