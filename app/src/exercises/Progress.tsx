// How strong the person is in one exercise over time: the best single rep that rated sets point to.

import { NO_GYM } from '../gym/gym';
import { date, day, num, t } from '../i18n/i18n';
import { gymNow, logged } from '../shared/store';
import { bandOf, oneRepMaxOf, perGym, roughMaxOf, weighed } from '../workout/score';
import type { Workout } from '../workout/types';
import { bodyIn, bodyKnown } from '../workout/weight';
import { exercise, record } from './exercises';
import { baseId, withHelp } from './versions';

const W = 320;
const H = 96;
export interface Point {
  at: number;
  /** Estimated best single rep in kg, or reps or seconds where no weight is known. */
  v: number;
  /** With help: from a machine, or from a band whose help is only roughly known. */
  with?: 'machine' | 'band';
}
export interface Line {
  points: Point[];
  unit: 'kg' | 'reps' | 'seconds';
  /** Only sets with this band, the one used last. */
  band?: string | undefined;
}
/** The way from help to a belt is one line: the versions with the same grip, without help, with a machine and with a band. */
function family(ex: string): Map<string, Point['with']> {
  const base = exercise(baseId(ex));
  const out = new Map<string, Point['with']>([[record(ex), exercise(ex).helped ? 'machine' : undefined]]);
  if (!base.lifts) return out;
  for (const [help, by] of [
    ['', undefined],
    ['machine', 'machine'],
    ['band', 'band'],
  ] as const) {
    const id = withHelp(base, ex, help);
    if (id) out.set(record(id), by);
  }
  return out;
}
/** Whose workouts these are, the latest first. */
export interface Whose {
  workouts: Workout[];
  gym: string;
  /** Whether the weight of a lifted body is known. */
  body: boolean;
}
const mine = (): Whose => ({ workouts: logged(), gym: gymNow().id, body: bodyKnown });
/** One point per workout, oldest first. Machines are compared only within the gym in use. */
export function progress(ex: string, { workouts, gym, body }: Whose = mine()): Line {
  const e = exercise(ex);
  const unit = e.timed ? 'seconds' : e.load === 'band' || e.aided || (e.load === 'body' && !(e.lifts && body)) ? 'reps' : 'kg';
  const keys = unit === 'kg' ? family(ex) : new Map([[record(ex), undefined]]);
  const points: Point[] = [];
  let band: string | undefined;
  let named: string | undefined;
  for (const w of workouts) {
    if (perGym(ex) && (w.gym ?? NO_GYM.id) !== gym) continue;
    let top: Point | null = null;
    for (const i of w.items) {
      if (!keys.has(record(i.ex))) continue;
      const by = keys.get(record(i.ex));
      for (const s of i.sets) {
        if (!s.done || s.drop || s.down || (unit === 'kg' && !weighed(i.ex, s))) continue;
        if (unit === 'reps' && e.banded) {
          if (band == null) {
            band = bandOf(ex, s);
            named = s.band?.name;
          }
          if (bandOf(ex, s) !== band) continue;
        }
        // Without an answer to "how many more" the set counts as if nothing was left, so the line never promises too much.
        const v = unit !== 'kg' ? s.n : by === 'band' ? roughMaxOf(i.ex, s, bodyIn(w)) : oneRepMaxOf(i.ex, s, bodyIn(w));
        if (v == null || !Number.isFinite(v) || v <= 0) continue;
        // A rough number never takes the place of a known one.
        const better = !top || (top.with === 'band' ? by !== 'band' || v > top.v : by !== 'band' && v > top.v);
        if (better) top = { at: w.start, v, ...(by ? { with: by } : {}) };
      }
    }
    if (top) points.push(top);
  }
  return { points: points.reverse(), unit, ...(named ? { band: named } : {}) };
}
/** Most lowerings in one set. They have a record of their own and are in no chart. */
export function mostDown(ex: string, { workouts }: Whose = mine()): { n: number; at: number } | null {
  let out: { n: number; at: number } | null = null;
  for (const w of workouts)
    for (const i of w.items)
      if (record(i.ex) === record(ex))
        for (const s of i.sets) if (s.done && s.down && s.n >= (out?.n ?? 1)) out = { n: s.n, at: w.start };
  return out;
}
export function Progress({ ex, of }: { ex: string; of?: Whose }) {
  const { points, unit, band } = progress(ex, of);
  const down = mostDown(ex, of);
  return (
    <>
      {points.length > 1 && (
        <Chart
          hide={unit === 'kg' && exercise(ex).load === 'body'}
          points={points}
          unit={unit}
          band={band}
          by={exercise(ex).helped ? 'machine' : undefined}
        />
      )}
      {down && (
        <p class="most">
          <span>{t('progress.negatives')}</span> <b>{t('amount.reps', { n: down.n })}</b> <small>{day(down.at)}</small>
        </p>
      )}
    </>
  );
}
/** hide: the numbers contain the body weight, so a report leaves them out. */
function Chart({ points, unit, band, by, hide }: Line & { by: Point['with']; hide: boolean }) {
  const from = points[0]!.at;
  const span = Math.max(1, points.at(-1)!.at - from);
  const low = Math.min(...points.map(p => p.v));
  const high = Math.max(...points.map(p => p.v));
  const room = Math.max(high - low, high * 0.05);
  const x = (p: Point) => 6 + ((W - 12) * (p.at - from)) / span;
  const y = (p: Point) => H - 8 - ((H - 16) * (p.v - low)) / room;
  // The numbers are those of this version. Help on one machine is not the same on another, so records stay apart.
  const own = points.filter(p => p.with === by);
  const last = own.at(-1) ?? points.at(-1)!;
  const top = own.reduce((a, p) => (p.v > a.v ? p : a), own[0] ?? last);
  const marks = (['machine', 'band'] as const).filter(k => k !== by && points.some(p => p.with === k));
  const say = (v: number) =>
    unit === 'kg' ? `${num(Math.round(v))} kg` : t(unit === 'reps' ? 'amount.reps' : 'amount.seconds', { n: v });
  return (
    <figure class="progress" data-own={hide || undefined}>
      <figcaption>
        <span>{band ? t('progress.most_band', { band }) : t(unit === 'kg' ? 'progress.max' : 'progress.most')}</span>
        <b>{say(last.v)}</b>
        {top !== last && <small>{t('progress.best', { value: say(top.v), day: day(top.at) })}</small>}
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={t('progress.label', { first: say(points[0]!.v), last: say(last.v), n: points.length })}
      >
        <polyline points={points.map(p => `${x(p).toFixed(1)},${y(p).toFixed(1)}`).join(' ')} />
        {points.map(p => p.with && p.with !== by && <circle key={p.at} class={p.with} cx={x(p)} cy={y(p)} r="3.5" />)}
        <circle cx={x(last)} cy={y(last)} r="4.5" />
      </svg>
      <div class="ends">
        <small>{date(from, { month: 'short', year: 'numeric' })}</small>
        <small>{day(points.at(-1)!.at)}</small>
      </div>
      {marks.map(k => (
        <small class="mark" key={k}>
          <svg viewBox="0 0 10 10" aria-hidden="true">
            <circle class={k} cx="5" cy="5" r="3.5" />
          </svg>
          {t(`progress.with_${k}`)}
        </small>
      ))}
    </figure>
  );
}
