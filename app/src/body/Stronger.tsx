// What got stronger: all exercises together, and each one with its own small line.

import { useState } from 'preact/hooks';
import { exercise } from '../exercises/exercises';
import { InEnglish } from '../exercises/InEnglish';
import { monthStart } from '../history/periods';
import type { Change, Lift, Point, Together } from '../history/strength';
import { change, date, day, num, t } from '../i18n/i18n';
import { nameOf } from '../i18n/names';
import { go } from '../shared/nav';
import { S } from '../shared/store';
import { ownBandText } from '../shared/words';
import type { WorkSet } from '../workout/types';
import { toShown } from '../workout/weight';
import { monthName, monthWord } from './look';

/** "100 kg × 8", "+5 kg × 9" or "12 reps", in the way the person types weight. */
export function setShort(l: Lift, s: WorkSet): string {
  const { load, helped } = exercise(l.ex);
  const kg = s.kg ?? 0;
  const kilos = () => `${num(toShown(kg, load, S.settings.weight, s.bar))} ${load === 'pair' ? t('unit.each') : 'kg'}`;
  if (l.held) return `${kilos()} × ${t('amount.seconds', { n: s.n })}`;
  if (l.unit !== 'kg') return t(l.unit === 'reps' ? 'amount.reps' : 'amount.seconds', { n: s.n });
  if (load === 'body') return kg ? `${helped ? '−' : '+'}${num(kg)} kg × ${num(s.n)}` : t('amount.reps', { n: s.n });
  return `${kilos()} × ${num(s.n)}`;
}

const Tile = ({ name, c, none }: { name: string; c: Change | null; none?: string }) => (
  <div>
    <small>{name}</small>
    <b class={c?.says}>{c ? change(c.percent, 1) : '–'}</b>
    <small>{c ? t(c.says === 'same' ? 'strong.same' : c.says === 'up' ? 'strong.clear_up' : 'strong.clear_down') : none}</small>
  </div>
);
const W = 330;
const H = 120;
const FOOT = 20;
/** All exercises together. The months stand under it, the last one on a lighter ground. */
export function AllTogether({ trend, month }: { trend: Together | null; month: number }) {
  if (!trend)
    return (
      <div class="card">
        <p class="dim">{t('strong.none')}</p>
      </div>
    );
  const { from, long, points } = trend;
  const now = Date.now();
  const end = long.percent;
  const low = Math.min(-2, end, ...points.map(p => p.v));
  const high = Math.max(2, end, ...points.map(p => p.v));
  const x = (at: number) => 4 + ((at - from) / (now - from)) * (W - 8);
  const y = (v: number) => H - FOOT - 6 - ((v - low) / (high - low)) * (H - FOOT - 12);
  const months: number[] = [];
  for (let m = monthStart(from); m <= now; m = monthStart(m, 1)) months.push(m);
  const middle = (m: number) => (x(Math.max(from, m)) + x(Math.min(now, monthStart(m, 1)))) / 2;
  const wide = (m: number) => x(Math.min(now, monthStart(m, 1))) - x(Math.max(from, m));
  return (
    <div class="card together">
      <div class="tiles">
        <Tile
          name={t('strong.month', { month: monthName(month), before: monthWord(monthStart(month, -1)) })}
          c={trend.month}
          none={t('strong.too_few')}
        />
        <Tile name={trend.year ? t('strong.since', { day: day(from, true) }) : t('strong.three')} c={long} />
      </div>
      <svg class="trend" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('strong.chart', { n: points.length })}>
        <rect x={x(Math.max(from, month))} y="0" width={wide(month)} height={H - FOOT} rx="6" />
        <path class="zero" d={`M${x(from)} ${y(0)}H${x(now)}`} />
        <path class={long.says} d={`M${x(from)} ${y(0)}L${x(now)} ${y(end)}`} />
        {points.map(p => (
          <circle key={p.at} cx={x(p.at)} cy={y(p.v)} r="3" />
        ))}
        {months
          .filter(m => wide(m) > (trend.year ? 14 : 50))
          .map(m => (
            <text key={m} x={middle(m)} y={H - 4}>
              {date(m, { month: trend.year ? 'narrow' : 'long' })}
            </text>
          ))}
      </svg>
    </div>
  );
}
/** One dot per workout, and the line where there are enough for one. */
function Small({ l, w, h, r }: { l: Lift; w: number; h: number; r: number }) {
  const { points } = l;
  const from = points[0]!.at;
  const span = points.at(-1)!.at - from || 1;
  const all = points.map(p => p.v);
  const low = Math.min(...all);
  const room = Math.max(...all) - low || 1;
  const x = (at: number) => r + 2 + ((at - from) / span) * (w - 2 * r - 4);
  const y = (v: number) => h - r - 2 - ((v - low) / room) * (h - 2 * r - 4);
  const line = l.says === 'few' || l.says === 'once' ? null : through(points);
  return (
    <svg class="trend" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={t('strong.chart', { n: points.length })}>
      {line && <path class={l.says} d={`M${x(from)} ${y(line(from))}L${x(from + span)} ${y(line(from + span))}`} />}
      {points.map(p => (
        <circle key={p.at} cx={x(p.at)} cy={y(p.v)} r={r} />
      ))}
    </svg>
  );
}
function through(p: Point[]) {
  const mx = p.reduce((a, q) => a + q.at, 0) / p.length;
  const my = p.reduce((a, q) => a + q.v, 0) / p.length;
  const slope = p.reduce((a, q) => a + (q.at - mx) * (q.v - my), 0) / (p.reduce((a, q) => a + (q.at - mx) ** 2, 0) || 1);
  return (at: number) => my + slope * (at - mx);
}
const GROUPS = ['up', 'same', 'down', 'few', 'once'] as const;
export function LiftList({ all }: { all: Lift[] }) {
  const [open, setOpen] = useState('');
  const [inPercent, setPercent] = useState(false);
  if (!all.length) return <p class="empty">{t('strong.nothing')}</p>;
  const key = (l: Lift) => [l.ex, l.gym, l.band, l.held].join();
  const row = (l: Lift) => {
    const band = l.late.set.band;
    const once = l.says === 'once';
    return (
      <li key={key(l)}>
        <button
          type="button"
          class="lift-row"
          aria-expanded={open === key(l)}
          onClick={() => setOpen(open === key(l) ? '' : key(l))}
        >
          <span>
            <b>{nameOf(l.ex)}</b>
            <InEnglish ex={l.ex} />
            <small>
              {[once ? day(l.late.at) : t('strong.chart', { n: l.points.length }), band && ownBandText(band)]
                .filter(Boolean)
                .join(', ')}
            </small>
          </span>
          {!once && <Small l={l} w={60} h={30} r={1.8} />}
          <span class="then">
            {inPercent && l.says === 'up' && l.percent != null ? (
              <b>{change(l.percent)}</b>
            ) : (
              <>
                {!once && <small>{setShort(l, l.early.set)}</small>}
                <b>{setShort(l, l.late.set)}</b>
              </>
            )}
          </span>
        </button>
        {open === key(l) && (
          <div class="more">
            {!once && (
              <>
                <Small l={l} w={300} h={70} r={3} />
                <small>
                  {l.says === 'few'
                    ? t('strong.soon', { first: day(l.early.at), last: day(l.late.at) })
                    : t(l.says === 'up' ? 'strong.rises' : l.says === 'down' ? 'strong.falls' : 'strong.apart')}
                </small>
              </>
            )}
            <button type="button" class="btn small" onClick={() => go({ at: 'exercise', ex: l.ex })}>
              {t('strong.open')}
            </button>
          </div>
        )}
      </li>
    );
  };
  return (
    <>
      {GROUPS.map(g => {
        const mine = all.filter(l => l.says === g);
        return (
          mine.length > 0 && (
            <section class="lifts" key={g}>
              <h3 class={g}>{t(`strong.${g}`)}</h3>
              <ul class="rows">{mine.map(row)}</ul>
            </section>
          )
        );
      })}
      {all.some(l => l.says === 'up') && (
        <button type="button" class="btn" onClick={() => setPercent(!inPercent)}>
          {t(inPercent ? 'strong.weights' : 'strong.percent')}
        </button>
      )}
    </>
  );
}
