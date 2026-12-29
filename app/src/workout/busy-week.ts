// Two ways to do less, only when the person asks: one workout for a busy week, and a week with fewer sets, lighter weights or a bit of both.
// Evidence: one hard workout a week was enough for beginners for 8 to 12 weeks (Behm 2023);
// coaches cut a third to a half of the sets, or a tenth of the weight, now and then (Bell 2022). Nothing here is ever suggested by the app.
import { exercise } from '../exercises/exercises';
import { missing } from '../gym/gym';
import { t } from '../i18n/i18n';
import { halfLegs, withoutLegs } from '../running/legs';
import { here, isFavourite, lastTimes, latest, S, update } from '../shared/store';
import { canBeLighter, type Easier } from './light';
import { differs } from './plan';
import type { Planned, Template, Workout } from './types';

/** One exercise for each big movement, the best known first. Together about 4 sets for every larger muscle, in about an hour. */
export const SHORT: { sets: number; from: string }[] = [
  { sets: 4, from: 'back-squat leg-press hack-squat goblet-squat split-squat bodyweight-squat' },
  {
    sets: 4,
    from: 'romanian-deadlift deadlift trap-bar-deadlift dumbbell-romanian-deadlift hip-thrust lying-leg-curl seated-leg-curl glute-bridge',
  },
  { sets: 4, from: 'bench-press dumbbell-bench-press machine-chest-press incline-dumbbell-press dip push-up' },
  { sets: 3, from: 'lat-pulldown pull-up chin-up' },
  { sets: 3, from: 'seated-cable-row barbell-row one-arm-dumbbell-row t-bar-row inverted-row' },
  { sets: 3, from: 'seated-dumbbell-press overhead-press lateral-raise cable-lateral-raise pike-push-up' },
];
/** What the person does most comes first, then what is best known. Only what this gym has. */
export function shortWeek(): Planned[] {
  const has = here();
  const times = (id: string) => (isFavourite(id) ? 1 : 0) + lastTimes(id, 5).length;
  return SHORT.flatMap(({ sets, from }) => {
    const possible = from
      .split(' ')
      .map(latest)
      .filter(id => !missing(exercise(id), has).length);
    const ex = possible.sort((x, y) => times(y) - times(x))[0];
    return ex ? [{ ex, sets }] : [];
  });
}

const DAY = 864e5;
const DAYS = 7;
/** On now, or null. */
export const easier = () => {
  const e = S.settings.easier;
  return e && Date.now() >= e.from && Date.now() < e.until ? e : null;
};
export const endEasier = () =>
  update(s => {
    s.settings.easier = null;
    const now = Date.now();
    s.settings.lightWeeks = s.settings.lightWeeks.map(w => (w.until > now ? { ...w, until: now } : w));
  });
/** Today and the six days after it. */
export const startEasier = (how: Easier = 'sets') =>
  update(s => {
    const week = {
      from: Date.now(),
      until: new Date(new Date().setHours(0, 0, 0, 0) + DAYS * DAY + DAY / 2).setHours(0, 0, 0, 0),
      ...(how === 'sets' ? {} : { how }),
    };
    s.settings.easier = week;
    if (how !== 'sets') s.settings.lightWeeks = [...s.settings.lightWeeks, week];
  });
/** A third to a half less: 5 sets become 3, 4 and 3 become 2, 2 become 1. */
export const fewer = (sets: number) => Math.max(1, sets - Math.ceil(sets / 3));
const setsIn = (i: Planned, how: Easier = 'sets') => {
  if (how === 'sets' || !canBeLighter(exercise(i.ex))) return fewer(i.sets);
  return how === 'both' ? Math.max(1, i.sets - 1) : i.sets;
};
const easedAs = (items: Planned[], how?: Easier): Planned[] => items.map(i => ({ ...i, sets: setsIn(i, how) }));
/** The sets of a plan as they are in an easier week. Lighter weights come when the sets are filled in. */
export const eased = (items: Planned[]): Planned[] => {
  const on = easier();
  return on ? easedAs(items, on.how) : items;
};
/** Workouts of the easier week are easier already. */
export const inEasier = (start: number) => {
  const e = S.settings.easier;
  return !!e && start >= e.from && start < e.until;
};
/** Whether to ask what happens to the template. Fewer sets in an easier week are no change, nor is what was left out because of a run. */
export const changed = (w: Workout, from: Template) => {
  const plans = [from.items];
  if (inEasier(w.start)) plans.push(easedAs(from.items, S.settings.easier?.how));
  // A run and an easier week can meet.
  if (S.settings.running.on) plans.push(...plans.flatMap(p => [halfLegs(p), withoutLegs(p)]));
  return plans.every(items => differs(w, { ...from, items }));
};
export const shortName = () => t('week.short');
