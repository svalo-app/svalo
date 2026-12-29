// What could be tried today, with the reason, from the last two times. The rule is suggest-rule.js: it says nothing without a good reason.
// Here is what the app knows around it: help from a machine, the weights of this gym, tired legs. Drawn by WorkoutScreen.tsx.
import { exercise } from '../exercises/exercises';
import { baseId } from '../exercises/versions';
import { weightsFor } from '../gym/gym';
import { t } from '../i18n/i18n';
import { forLegs } from '../running/legs';
import { tiredThen } from '../running/runs';
import { gymNow } from '../shared/store';
import { stepHere } from './plates';
import { type Suggestion, suggest } from './suggest';
import type { Item } from './types';
import { bodyKg, HELP_STEP, least } from './weight';

export const daysBefore = (start: number, at: number) => Math.max(0, (start - at) / 864e5);

/** times: the last ones first. guest: trains along on this phone, and nobody asked how much they weigh. */
export function tryToday(
  l: { workout: { start: number } },
  i: Item,
  times: { at: number; item: Item }[],
  guest: boolean,
): Suggestion | null {
  const last = times[0];
  if (!last) return null;
  const e = exercise(i.ex);
  const end = last.item.sets.at(-1)!;
  const { bar } = i.sets.find(s => !s.done && !s.drop) ?? end;
  const rack = weightsFor(e, gymNow());
  // Help is weight below zero: 20 kg of help is -20, and the way up ends at 0, which is the exercise without the machine.
  const sign = e.helped ? -1 : 1;
  // Who needs a band needs no extra weight. And a machine that helps with nothing is no longer this version.
  const found =
    e.aided || (e.helped && !end.kg) || (guest && e.load === 'body') // nobody asked how much they weigh
      ? null
      : suggest(
          {
            load: e.load,
            step: e.helped ? Math.min(HELP_STEP, end.kg!) : stepHere(e.load),
            ...(rack ? { weights: rack } : {}),
            least: e.helped ? 1 - bodyKg : least(e.load, bar),
            body: e.load === 'body' ? bodyKg : 0,
            timed: !!e.timed,
            legPress: baseId(i.ex) === 'leg-press',
          },
          times.map(o => ({
            daysAgo: daysBefore(l.workout.start, o.at),
            sets: o.item.sets.filter(q => q.done && !q.down).map(q => ({ ...q, kg: q.kg && sign * q.kg })),
          })),
          e.helped && i.target?.kg ? { ...i.target, kg: [-i.target.kg[1], -i.target.kg[0]] } : i.target,
        );
  // Legs that were tired from a run say nothing about the weight.
  return found?.why === 'too heavy twice' && forLegs(i) && times.slice(0, 2).some(o => tiredThen(o.at))
    ? { kind: 'same', kg: found.from, from: found.from, why: 'nothing left' }
    : found;
}

const ago = (days: number) =>
  days < 56 ? t('ago.weeks', { n: Math.round(days / 7) }) : t('ago.months', { n: Math.round(days / 30.4) });
/** The advice and its reason in words. days: since the last time. reps: of its last set. show: a weight as the screen writes it. */
export function tipWords(
  o: Suggestion,
  { helped, days, reps, show }: { helped: boolean; days: number; reps: number; show: (kg: number) => string },
): [string, string] {
  if (o.kind === 'up')
    return [
      helped && !o.kg ? t('tip.no_help') : t('tip.up', { kg: show(o.kg) }),
      o.why === 'enough reps for the step'
        ? t(o.jump! > 0.1 ? 'tip.up_why_step' : 'tip.up_why_little', { p: Math.round(100 * o.jump!), n: o.reps! })
        : t('tip.up_why'),
    ];
  if (o.kind === 'rep') {
    // The way to the next weight says more than how the last set went.
    const why = o.goal
      ? helped && !o.goal.kg
        ? t('tip.goal_no_help', { n: o.goal.reps })
        : t('tip.goal', { n: o.goal.reps, kg: show(o.goal.kg) })
      : o.left! >= 4
        ? t('tip.rep_why_many')
        : t('tip.rep_why', { n: o.left! });
    return [t('tip.rep', { n: o.reps! }), o.beyond ? `${why} ${t('tip.beyond')}` : why];
  }
  if (o.kind === 'down')
    return [
      t(helped ? 'tip.more_help' : 'tip.down', { kg: show(o.kg) }),
      t(o.why === 'step too large' ? (helped ? 'tip.too_little_help' : 'tip.too_large') : 'tip.down_why'),
    ];
  if (o.kind === 'lighter') return [t('tip.lighter', { kg: show(o.kg) }), t('tip.long_ago', { ago: ago(days) })];
  const why =
    o.why === 'break'
      ? t('tip.long_ago', { ago: ago(days) })
      : o.why === 'bad day'
        ? t('tip.bad_day')
        : o.why === 'nothing left'
          ? t('tip.nothing_left')
          : t('tip.enough_reps', { n: reps });
  return [t('tip.same'), why];
}
