// What hurt that day inside a finished workout, for a coach. It is written only once the server says that a coach may see it, and can be taken out again.
// Every file and every other way out leaves it behind: data/book.ts (unhurt), feedback/picture.ts.
import MUSCLES from '../../../body-viewer/data/muscles.json';
import type { State } from '../data/state';
import { t } from '../i18n/i18n';
import { book, redraw, S, say, update } from '../shared/store';
import type { Workout } from '../workout/types';
import { isJoint } from './parts';
import { noLongerWaits, waiting } from './today';

/** Only what we know, whatever the record holds: it may come from another version or be damaged. */
export const hurtIn = ({ hurt }: Workout): string[] =>
  Array.isArray(hurt)
    ? [...new Set(hurt)].filter(p => typeof p === 'string' && (isJoint(p) || Object.hasOwn(MUSCLES.groups, p)))
    : [];

/** Puts what waits into its workouts. Only right after the server said that a coach may see it. */
export function tellHurts() {
  const now = waiting();
  const ready = S.mine.filter(w => now[w.id]?.length);
  if (!ready.length) return;
  update(s => {
    s.mine = s.mine.map(w => (ready.includes(w) ? { ...w, hurt: now[w.id]! } : w));
  });
  for (const w of ready) noLongerWaits(w.id);
}

const change = (s: State, f: (w: Workout) => Workout) => {
  s.mine = s.mine.map(f);
  s.trash = s.trash.map(o => ({ ...o, workout: f(o.workout) }));
  s.asides = s.asides.map(a => (a.kind === 'workout' ? { ...a, other: f(a.other) } : a));
};
function takeOut(of: (w: Workout) => boolean) {
  const old = new Map<string, string[]>();
  update(s =>
    change(s, w => {
      if (!w.hurt || !of(w)) return w;
      const { hurt, ...rest } = w;
      old.set(w.id, hurt);
      return rest;
    }),
  );
  say(t('hurts.is_out'), () => {
    update(s => {
      s.mine = s.mine.map(w => (old.has(w.id) && !w.hurt ? { ...w, hurt: old.get(w.id)! } : w));
    });
  });
}
export const takeOutOf = (id: string) => takeOut(w => w.id === id);
export const takeAllOut = () => takeOut(() => true);

/** Coaches this phone has asked about, by the server's id. Somebody who comes back as a coach has another one. */
const about = () => (book.get('account', 'asked') as { ids: string[] } | null)?.ids ?? [];
export const wasAsked = (id: string) => about().includes(id);
export function askedAbout(id: string) {
  if (!wasAsked(id)) book.put('account', 'asked', { ids: [...about(), id] });
  redraw();
}
