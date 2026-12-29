// Finds made-up workouts among the person's own. A workout begun while they were shown could be filled with
// their weights, and looked like a real one as soon as it was ticked. Nothing here removes anything without a tap.
import { t } from '../i18n/i18n';
import { S, say, update } from '../shared/store';
import { bringBack } from '../workout/actions';
import type { Item, Workout } from '../workout/types';
import { sampleHistory } from './sample';

interface Suspect {
  w: Workout;
  /** Certainly made up. Otherwise the person has to say. */
  sure: boolean;
}
/** Workouts could be filled with made-up weights only in these days. Later ones are never doubted. */
const FROM = Date.UTC(2026, 11, 23);
const UNTIL = Date.UTC(2027, 0, 8);
/** So many sets have to be the same as the made-up ones before a workout is doubted. */
const SAME_SETS = 3;

const shape = (i: Item) => `${i.ex}:${i.sets.map(s => `${s.kg}x${s.n}`).join(',')}`;
let made: { byId: Map<string, string>; last: Map<string, Item> } | undefined;
function madeUp() {
  if (made) return made;
  const byId = new Map<string, string>();
  const last = new Map<string, Item>();
  for (const w of sampleHistory(FROM)) {
    byId.set(w.id, w.items.map(shape).join(';'));
    for (const i of w.items) if (!last.has(i.ex)) last.set(i.ex, i);
  }
  made = { byId, last };
  return made;
}
/** How many sets are what a new workout was filled with. */
const filled = (w: Workout) =>
  w.items.reduce((n, i) => {
    const old = madeUp().last.get(i.ex)?.sets ?? [];
    return n + i.sets.filter((s, k) => old[k] && s.kg === old[k].kg && s.n === old[k].n).length;
  }, 0);

export function suspects(all = S.mine, kept: string[] = S.settings.real): Suspect[] {
  return all.flatMap((w): Suspect[] => {
    if (kept.includes(w.id)) return [];
    const theirs = madeUp().byId.get(w.id);
    if (w.sample || theirs != null) return [{ w, sure: theirs === w.items.map(shape).join(';') }];
    if (w.start < FROM || w.start >= UNTIL) return [];
    const sets = w.items.reduce((n, i) => n + i.sets.length, 0);
    const same = filled(w);
    return same >= SAME_SETS && same * 2 >= sets ? [{ w, sure: false }] : [];
  });
}
/** Into the deleted ones, where they stay for 30 days. With an account they go from the server and the other devices too. */
export function removeAll(ids: string[]) {
  const gone = S.mine.filter(w => ids.includes(w.id));
  if (!gone.length) return;
  update(s => {
    s.mine = s.mine.filter(w => !gone.includes(w));
    s.trash = [...gone.map(workout => ({ at: Date.now(), workout })), ...s.trash.filter(o => !ids.includes(o.workout.id))];
  });
  say(t('madeup.removed', { n: gone.length }), () => {
    for (const w of gone) bringBack(w.id);
  });
}
/** The person says that these are real, so nobody asks again, on no device. */
export const keepAll = (ids: string[]) =>
  update(s => {
    s.settings.real = [...new Set([...s.settings.real, ...ids])];
  });
