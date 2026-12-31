// What the body shows at the moment: its colours, and what they mean for a muscle. The Body tab and the full screen share it.
import { useMemo } from 'preact/hooks';
import MUSCLES from '../../../body-viewer/data/muscles.json';
import { exercise } from '../exercises/exercises';
import { missing, ofMark, parts } from '../focus/week';
import { month, monthStart, period, type Shown, usualWeek, week } from '../history/periods';
import { type Lift, lifts } from '../history/strength';
import { t } from '../i18n/i18n';
import { focusNow, history, S } from '../shared/store';
import { role } from '../workout/effort.js';
import type { Workout } from '../workout/types';
import { VERDICTS, verdictOf } from './colours';
import { look, sides, spanNow } from './look';

/** Whether an exercise trains a muscle at all, and whether mainly. */
export const share = (l: Lift, m: string) => role(exercise(l.ex).muscles[m] ?? 0);
/** This month, or the last one with a workout. */
export const latest = (list: Workout[]) => monthStart(Math.min(Date.now(), list[0]?.start ?? Date.now()));

export function useShown() {
  const list = history();
  // Goals taken away on another phone: their side is gone, and nothing here may be empty.
  if (!sides().includes(look.side)) look.side = 'trained';
  const trained = look.side === 'trained';
  const goals = look.side === 'goals';
  const p = look.period;
  const now: Shown & { last?: Workout | undefined } = p === 'month' ? month(look.month ?? latest(list)) : period(p);
  const today = new Date().setHours(0, 0, 0, 0);
  const all = useMemo(() => (trained || goals ? [] : lifts(list, Date.now())), [list, today, trained, goals]);
  const wanted = goals ? parts(spanNow() === 'week' ? week() : usualWeek(), focusNow(), Object.keys(MUSCLES.groups)) : [];
  const strong: Record<string, number> = {};
  const says: Record<string, string[]> = {};
  for (const l of all) for (const m in exercise(l.ex).muscles) if (share(l, m) === 1) (says[m] ??= []).push(l.says);
  const verdict = Object.fromEntries(Object.entries(says).map(([m, l]) => [m, verdictOf(l, S.settings.lower)]));
  for (const m in verdict) if (verdict[m]) strong[m] = VERDICTS[verdict[m]];
  const caption = (id: string) => {
    if (goals) {
      const p = wanted.find(o => o.muscle === id);
      return p ? ofMark(p.sets, p.mark) : '';
    }
    if (!trained) return verdict[id] ? t(`strong.${verdict[id]}`) : '';
    const v = now.sets[id] ?? 0;
    if (v < 0.05) return t('body.not_trained');
    return t(p === 'year' ? 'body.hard_sets_week' : 'body.hard_sets', { n: Math.round(v * 10) / 10 });
  };
  return { list, trained, goals, wanted, now, all, strong: goals ? missing(wanted) : strong, caption };
}
