// The people who trained along on this phone: their past sets, which fill in the next ones. Nothing here is sent anywhere.
import { exercise, record } from '../exercises/exercises';
import { NO_GYM } from '../gym/gym';
import { t } from '../i18n/i18n';
import { gymNow, S, say, update } from '../shared/store';
import { perGym } from '../workout/score';
import type { Item, Workout } from '../workout/types';
import type { Buddy } from './types';

export const NAME_MOST = 40;
/** Enough for the last weights; the rest belongs in their own Svalo. */
const PAST_MOST = 50;
export const buddy = (id: string): Buddy | undefined => S.buddies.find(b => b.id === id);
/** The last times somebody did an exercise, the latest first. On machines only in the same gym, as for the owner. */
export function timesOf(id: string, ex: string, count: number): { item: Item; at: number }[] {
  const out: { item: Item; at: number }[] = [];
  const own = perGym(ex);
  for (const w of buddy(id)?.past ?? []) {
    if (own && (w.gym ?? NO_GYM.id) !== gymNow().id) continue;
    const item = w.items.find(i => record(i.ex) === record(ex) && i.sets.some(s => s.done));
    if (item && out.push({ item, at: w.start }) === count) break;
  }
  return out;
}
/** After a training: the workout goes to the others, never into the owner's history. */
export function keepPast(list: Buddy[], id: string, name: string, w: Workout): Buddy[] {
  const old = list.find(b => b.id === id);
  const past = [w, ...(old?.past ?? []).filter(o => o.id !== w.id)].slice(0, PAST_MOST);
  return [{ id, name, at: w.end ?? w.start, past }, ...list.filter(b => b.id !== id)];
}
export function forget(b: Buddy) {
  update(s => {
    s.buddies = s.buddies.filter(o => o.id !== b.id);
  });
  say(t('undo.deleted', { what: b.name }), () =>
    update(s => {
      if (!s.buddies.some(o => o.id === b.id)) s.buddies = [...s.buddies, b].sort((a, c) => c.at - a.at);
    }),
  );
}
/** Exercises this app does not know any more are left out of lists. */
export const known = (w: Workout) => w.items.filter(i => !exercise(i.ex).unknown);
