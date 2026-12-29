// When the body weight is asked for, and what a new one changes. No drawing.
import { exercise } from '../exercises/exercises';
import { S, update } from '../shared/store';
import type { Workout } from './types';
import { knows } from './weight';

const HOUR = 36e5;
/** Somebody who loses half a kilo a week is one pull-up rep off after four weeks. */
const OLD_DAYS = 28;

/** Lifts the whole body, so its best single depends on the body weight. */
const needsBody = (ex: string) => {
  const e = exercise(ex);
  return e.load === 'body' && !!e.lifts && !e.aided;
};
/** Whether this workout asks. after: it was just finished. */
export function asksWeight(w: Workout, after = false, now = Date.now()): boolean {
  const s = S.settings;
  // Weighed for this workout already, perhaps in the changing room before it. A workout of another day says nothing about today.
  if (w.sample || s.weighSkip === w.id || s.bodyAt >= w.start - HOUR || (after && now - (w.end ?? now) > HOUR)) return false;
  const here = w.gym ? s.weighAt[w.gym] : undefined;
  if (here) return after || here === 'start';
  return s.weighAsk && w.items.some(i => needsBody(i.ex)) && (!knows(s) || now - s.bodyAt > OLD_DAYS * 864e5);
}
/** The weight of today. It counts for the workout that is running, or for the one that was just finished, and for no older one. */
export const weigh = (kg: number, finished?: string) =>
  update(s => {
    const o = s.settings;
    if (!knows(o)) {
      o.guessedKg = Date.now();
      o.restKg = kg;
    } else if (Date.now() - o.bodyAt < HOUR) {
      // A slip put right, or a few taps on plus: the first number was never anybody's weight.
      if (o.restKg === o.bodyKg) o.restKg = kg;
    } else if (!o.restKg && s.mine.some(w => w.bodyKg == null)) o.restKg = o.bodyKg;
    o.bodyKg = kg;
    o.bodyAt = Date.now();
    const l = s.live;
    if (l && !l.was && !l.later) l.workout.bodyKg = kg;
    if (finished) s.mine = s.mine.map(w => (w.id === finished ? { ...w, bodyKg: kg } : w));
  });
/** weigh() and a way back, for one tap or a closed sheet. */
export function weighBack(kg: number, finished?: string): () => void {
  const { bodyKg, bodyAt, restKg, guessedKg } = S.settings;
  const was = (finished ? S.mine.find(w => w.id === finished) : S.live?.workout)?.bodyKg;
  const live = S.live?.workout.id;
  weigh(kg, finished);
  const put = (w: Workout) => {
    const { bodyKg: _, ...rest } = w;
    return was == null ? rest : { ...rest, bodyKg: was };
  };
  return () =>
    update(s => {
      Object.assign(s.settings, { bodyKg, bodyAt, restKg, guessedKg });
      const id = finished ?? live;
      s.mine = s.mine.map(w => (w.id === id ? put(w) : w));
      if (s.live && s.live.workout.id === id) s.live.workout = put(s.live.workout);
    });
}
/** Not again in this workout. */
export const skipWeight = (id: string) =>
  update(s => {
    s.settings.weighSkip = id;
  });
/** Never again on this occasion: in this gym, or anywhere for an old weight. */
export const stopAsking = (w: Workout) =>
  update(s => {
    if (w.gym && s.settings.weighAt[w.gym]) {
      const { [w.gym]: _, ...rest } = s.settings.weighAt;
      s.settings.weighAt = rest;
    } else s.settings.weighAsk = false;
  });
