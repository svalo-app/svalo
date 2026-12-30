// One made-up set to try the app with: what it trained and what would come next, by the same rules as a real one. Nothing of it is saved.
import { workoutColours } from '../body/colours';
import { num, t } from '../i18n/i18n';
import { S, update } from '../shared/store';
import { undecided } from '../sync/account';
import { setScore } from './effort.js';
import { musclesOf } from './score';
import { tipWords, tryToday } from './tip';
import type { Item, WorkSet } from './types';

/** Known in every gym, moves on the 3D body, and has a bar whose weight counts. */
export const TRY = 'bench-press';
export const FIRST: WorkSet = { kg: 40, n: 10, bar: 20 };
/** Offered on Home until somebody has tried it, put it away or trained. */
export const offered = () => !S.settings.trySeen && !S.mine.length && !S.live && !undecided();
export const seen = () => {
  if (!S.settings.trySeen)
    update(s => {
      s.settings.trySeen = true;
    });
};

const DAY = 864e5;
const item = (s: WorkSet, times: number): Item => ({
  id: 'try',
  ex: TRY,
  sets: Array.from({ length: times }, () => ({ ...s, done: 1 })),
});
/** times: so many sets like this one. */
export function whatItDid(s: WorkSet & { rir: number }, times: number) {
  const done = item(s, times);
  const sets = musclesOf([done], {}, 0);
  const next = tryToday({ workout: { start: 2 * DAY } }, item(s, 1), [{ at: 0, item: done }], false);
  return {
    sets,
    colours: workoutColours(sets),
    next: next && tipWords(next, { helped: false, days: 2, reps: s.n, show: kg => `${num(kg)} kg` }),
  };
}
/** Why the number of hard sets is not always the number of sets. */
export const countsWords = (s: WorkSet & { rir: number }) => {
  const v = setScore(s.n, s.rir);
  return v >= 0.995 ? t('try.full') : t('try.part', { v: num(v, 1) });
};
