// What was trained in the time picked: hard sets by week and month, and per muscle.

import { useState } from 'preact/hooks';
import { regionOf } from '../exercises/exercises';
import { HALVES } from '../exercises/halves';
import { InEnglish } from '../exercises/InEnglish';
import { markFor } from '../focus/focus';
import {
  lastTrained,
  month as monthOf,
  monthStart,
  PERIODS,
  type Period,
  rarely,
  type Shown,
  sources,
  strip,
} from '../history/periods';
import { date, day, list, num, t, upper } from '../i18n/i18n';
import { nameOf, regionName } from '../i18n/names';
import { go } from '../shared/nav';
import { history, S } from '../shared/store';
import { Icon, Seg } from '../shared/ui';
import { plan } from '../workout/actions';
import { WEEK_GOOD } from '../workout/defaults';
import { periodColour } from '../workout/effort.js';
import { Bars, MuscleUse } from './Figure';

/** Bars by week, and under them the sums of three months. A tap goes to that month. */
export function Strip({ month, muscle, onPick }: { month: number; muscle: string | null; onPick: (m: number) => void }) {
  // The last three months, or the three that end with an earlier one.
  const last = Math.max(month, Math.min(monthStart(Date.now()), monthStart(month, 2)));
  const { of, slots } = strip(last);
  if (!slots.some(s => s.hard)) return null; // an empty chart says nothing
  const value = (s: { hard: number; sets: Record<string, number> }) => (muscle ? (s.sets[muscle] ?? 0) : s.hard);
  const most = Math.max(1, ...slots.map(value));
  const months = [-2, -1, 0].map(k => monthStart(last, k));
  return (
    <div class="card by-time">
      <div class="cols">
        {slots.map(s => (
          <button
            type="button"
            key={s.from}
            class={s.month === month ? 'on' : ''}
            aria-label={`${of === 'week' ? day(s.from) : date(s.from, { month: 'long' })}, ${t('body.hard_sets', { n: Math.round(value(s) * 10) / 10 })}`}
            onClick={() => onPick(s.month)}
          >
            <i style={{ height: value(s) ? `${Math.max(3, (100 * value(s)) / most)}%` : 0 }} />
          </button>
        ))}
      </div>
      <div class="sums">
        {months.map(m => (
          <button type="button" key={m} aria-pressed={m === month} onClick={() => onPick(m)}>
            <small>{date(m, { month: 'short' })}</small>
            <b>{num(value(monthOf(m)), 1)}</b>
          </button>
        ))}
      </div>
      <small>{t(of === 'week' ? 'body.by_week' : 'body.by_month')}</small>
    </div>
  );
}

/** One muscle: how much, through which exercises, and what to do about it. */
function Muscle({ of, p, now, clear, ask }: { of: string; p: Period; now: Shown; clear: () => void; ask: () => void }) {
  const r = regionOf(of);
  const own = Object.fromEntries(
    [of, ...HALVES.filter(h => h.of === of).map(h => h.id)].filter(m => now.sets[m] != null).map(m => [m, now.sets[m]!]),
  );
  const from = sources(now.workouts, of).map(([ex, v]) => [ex, v / Math.max(1, p === 'year' ? PERIODS.year.weeks : 1)] as const);
  const train = () => {
    if (S.live) return go({ at: 'pick', for: 'workout', regions: [r!.id] });
    plan({ name: regionName(r!.id), regions: [r!.id] });
    go({ at: 'pick', for: 'draft', regions: [r!.id] });
  };
  return (
    <>
      <MuscleUse of={of} />
      <Bars sets={own} colours={now.colours} selected={of} onPick={clear} mark={markOf(p)} />
      <ul class="card from">
        {from
          .filter(([, v]) => v >= 0.05)
          .map(([ex, v]) => (
            <li key={ex}>
              <span>
                {nameOf(ex)}
                <InEnglish ex={ex} />
              </span>
              <b>{num(v, 1)}</b>
            </li>
          ))}
        {!from.length && <li class="dim">{t('body.nothing')}</li>}
      </ul>
      <div class="two-btn">
        <button type="button" class="btn" onClick={ask}>
          {t('body.is_stronger')}
        </button>
        {r && (
          <button type="button" class="btn" onClick={train}>
            {t(S.live ? 'body.add' : 'body.train', { what: regionName(r.id) })}
          </button>
        )}
      </div>
    </>
  );
}
/** The mark says how much a week does for growth, so it stands only where a week is shown. */
const markOf = (p: Period) =>
  PERIODS[p].weeks && !rarely()
    ? { of: markFor(S.settings.focus, WEEK_GOOD), at: (sets: number) => periodColour([sets]) }
    : undefined;
/** For whoever comes now and then, instead of marks. */
const LastTrained = () => (
  <section class="last-trained">
    <h3>{t('body.last_trained')}</h3>
    <ul class="card from">
      {lastTrained().map(o => (
        <li key={o.at}>
          <span>{upper(list(o.regions.map((r, k) => (k ? regionName(r).toLowerCase() : regionName(r)))))}</span>
          <b>{day(o.at)}</b>
        </li>
      ))}
    </ul>
  </section>
);

export function Trained({
  p,
  now,
  sel,
  toggle,
  ask,
}: {
  p: Period;
  now: Shown;
  sel: string | null;
  toggle: (g: string | null) => void;
  ask: () => void;
}) {
  const [least, setLeast] = useState(false);
  // Nothing to put in order. Without any workout at all it says what will be here.
  if (!sel && !Object.keys(now.sets).length)
    return <p class="empty">{t(history().length ? 'body.nothing' : 'body.nothing_yet')}</p>;
  if (sel) return <Muscle of={sel} p={p} now={now} clear={() => toggle(null)} ask={ask} />;
  return (
    <>
      {p !== 'workout' && rarely() && <LastTrained />}
      <div class="split-row">
        <h2>{t('body.by_muscle')}</h2>
        <button type="button" class="btn small" onClick={() => go({ at: 'focus' })}>
          <Icon name="target" />
          {t('focus.title')}
        </button>
      </div>
      <Seg
        label={t('body.order')}
        value={least ? 'least' : 'most'}
        options={[
          ['most', t('body.most')],
          ['least', t('body.least')],
        ]}
        onPick={v => setLeast(v === 'least')}
      />
      <p class="dim">{t(least ? 'body.least_what' : 'body.tap')}</p>
      <Bars sets={now.sets} colours={now.colours} onPick={toggle} least={least} mark={markOf(p)} />
    </>
  );
}
