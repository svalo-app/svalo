// The same workout or template was changed on two devices. The one changed here stays, the other one waits for a choice.
import { type Aside, place } from '../data/state';
import { partNames } from '../hurts/parts';
import { hurtIn } from '../hurts/told';
import { day, t, time } from '../i18n/i18n';
import { nameOf } from '../i18n/names';
import { S, say, update } from '../shared/store';
import { setsText, targetText } from '../shared/words';
import { newId } from '../workout/plan';
import type { Template, Workout } from '../workout/types';

export const mineOf = (a: Aside): Workout | Template | undefined =>
  (a.kind === 'workout' ? S.mine : S.templates).find(o => o.id === a.other.id);
const put = (kind: Aside['kind'], body: Workout | Template) => update(s => place(s, { kind, id: body.id, body }));
const settle = (a: Aside) =>
  update(s => {
    s.asides = s.asides.filter(o => o.id !== a.id);
  });

/** Puts the question back. */
const ask = (a: Aside) =>
  update(s => {
    s.asides = [...s.asides, a];
  });
export function keepMine(a: Aside) {
  settle(a);
  say(t('aside.kept', { name: mineOf(a)?.name ?? a.other.name }), () => {
    ask(a);
  });
}
export function takeOther(a: Aside) {
  const mine = mineOf(a);
  put(a.kind, a.other);
  settle(a);
  if (mine)
    say(t('aside.taken', { name: a.other.name }), () => {
      put(a.kind, mine);
      ask(a);
    });
}
/** Only for templates: a workout that is there twice would count twice. */
export function keepBoth(a: Aside) {
  if (a.kind !== 'template') return;
  put('template', { ...a.other, id: newId(), name: t('aside.copy_name', { name: a.other.name }), made: Date.now() });
  settle(a);
}

interface Difference {
  what: string;
  mine: string;
  other: string;
}
const lines = (kind: Aside['kind'], o: Workout | Template): Map<string, string> => {
  const out = new Map<string, string>();
  const add = (key: string, text: string) => out.set(key, out.has(key) ? `${out.get(key)}; ${text}` : text);
  if (kind === 'workout') for (const i of (o as Workout).items) add(nameOf(i.ex), setsText(i));
  else
    for (const i of (o as Template).items)
      add(
        nameOf(i.ex),
        [t('count.sets', { n: i.sets }), i.target ? targetText(i.ex, i.target) : '', i.coach ?? ''].filter(Boolean).join(', '),
      );
  return out;
};
/** What is not the same, the exercises in the order of the version here. Empty when only small things differ, such as the order. */
export function differences(a: Aside): Difference[] {
  const own = mineOf(a);
  if (!own) return [];
  const [mine, other] = [lines(a.kind, own), lines(a.kind, a.other)];
  const none = t('aside.none');
  const out = [...new Set([...mine.keys(), ...other.keys()])]
    .filter(k => mine.get(k) !== other.get(k))
    .map(what => ({ what, mine: mine.get(what) ?? none, other: other.get(what) ?? none }));
  const when = (w: Workout) => t('aside.span', { day: day(w.start), from: time(w.start), to: time(w.end ?? w.start) });
  if (a.kind === 'workout' && when(own as Workout) !== when(a.other))
    out.unshift({ what: t('aside.when'), mine: when(own as Workout), other: when(a.other) });
  if (a.kind === 'workout') {
    const [here, there] = [own as Workout, a.other as Workout].map(w => partNames(hurtIn(w)) || none);
    if (here !== there) out.push({ what: t('hurts.row'), mine: here!, other: there! });
  }
  if (own.name !== a.other.name) out.unshift({ what: t('aside.name'), mine: own.name, other: a.other.name });
  return out;
}
