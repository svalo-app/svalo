// What to change at the bar before the next set, in words and as a drawing of one side. Who loads differently picks another way.
import { exercise } from '../exercises/exercises';
import { num, t } from '../i18n/i18n';
import { go } from '../shared/nav';
import { S, update } from '../shared/store';
import { Seg, Sheet, Switch } from '../shared/ui';
import { current, desk } from '../workout/actions';
import type { Item, WorkSet } from '../workout/types';
import { otherLoads, type Turn, turnOfBar } from './bar';
import type { Load } from './plates-rule.js';
import { loaded, stationOf } from './turns';

const all = (l: Load) => l.map(kg => num(kg)).join(' + ');
const each = (l: Load) => (l.length ? t('loading.each', { plates: all(l) }) : t('loading.empty'));

/** One end of the bar: what stays is grey, what goes on is full, what comes off is only an outline. */
function Drawing({ b, full }: { b: Turn; full: boolean }) {
  const stay = full ? b.now.slice(0, b.now.length - b.off.length) : b.load!;
  const plates = [
    ...stay.map(kg => ({ kg, kind: full ? 'stay' : 'on' })),
    ...(full ? b.on.map(kg => ({ kg, kind: 'on' })) : []),
    ...(full ? [...b.off].reverse().map(kg => ({ kg, kind: 'off' })) : []),
  ];
  let x = 30;
  return (
    <svg class="bar-end" viewBox={`0 0 ${Math.max(110, 34 + plates.length * 19)} 72`} aria-hidden="true">
      <rect class="steel" y="33" width="24" height="6" />
      <rect class="steel" x="24" y="26" width="5" height="20" rx="1" />
      <rect class="sleeve" x="29" y="31" width="100%" height="10" rx="2" />
      {plates.map(({ kg, kind }, k) => {
        const h = 22 + Math.sqrt(kg) * 9.2;
        const w = kg >= 10 ? 17 : 14;
        const at = x;
        x += w + 2;
        return (
          <g key={k} class={kind}>
            <rect x={at} y={36 - h / 2} width={w} height={h} rx="3" />
            <text x={at + w / 2} y="40" text-anchor="middle" font-size={kg % 1 ? 8 : 11}>
              {num(kg)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
/** What to prepare where no plates are loaded: a band, a step, the help of a machine. */
function setup(i: Item, s: WorkSet): string {
  if (s.band) return t('loading.hang', { name: s.band.name });
  if (s.down) return t('loading.step');
  return exercise(i.ex).helped && s.kg ? t('loading.help', { kg: s.kg }) : '';
}
export function PlatesHint({ station }: { station: string }) {
  const l = S.live!;
  const { hints } = S.settings;
  const p = desk()!;
  const i = current(p);
  if (hints === 'off' || !i || p.ask || p.hold) return null;
  // Nobody knows yet what belongs on the bar.
  if (loaded(i.ex) && i.sets[p.set]?.kg == null) return null;
  const b = turnOfBar(l, station);
  if (!b) {
    const s = i.sets[p.set];
    const text = !loaded(i.ex) && s && !s.done ? setup(i, s) : '';
    return text ? <p class="advice">{text}</p> : null;
  }
  const full = hints === 'full';
  const off = b.off.map(kg => num(kg)).join(', ');
  const on = b.on.map(kg => num(kg)).join(', ');
  const change =
    off && on
      ? t('loading.swap', { off, on })
      : off
        ? t('loading.off', { plates: off })
        : on
          ? t('loading.on', { plates: on })
          : t('loading.stay');
  return (
    <button type="button" class="advice loading" onClick={() => go({ at: 'loading' })}>
      {b.load ? (
        <>
          <Drawing b={b} full={full} />
          <span>
            <b>{full ? change : each(b.load)}</b>
            {full && <small>{b.tips ? t('loading.tips') : each(b.load)}</small>}
          </span>
        </>
      ) : (
        <span>
          <b>{t('loading.cannot', { kg: b.set.kg! })}</b>
          <small>
            {b.near.length > 1
              ? t('loading.near', { a: b.near[0]!, b: b.near[1]! })
              : b.near.length > 0 && t('loading.near_one', { kg: b.near[0]! })}
          </small>
        </span>
      )}
    </button>
  );
}
export function LoadingSheet() {
  const l = S.live;
  const p = desk();
  const i = p && current(p);
  const b = l?.together && i ? turnOfBar(l, stationOf(l, i.id)) : null;
  const s = S.settings;
  const ways = b ? [...(b.load ? [b.load] : []), ...otherLoads(b.side)] : [];
  const own = b && l!.together!.own[b.side];
  const kit = l?.together?.kit;
  const fewest = kit?.fewest ?? s.fewest;
  return (
    <Sheet title={b ? t('loading.title', { kg: b.set.kg! }) : t('plates')}>
      {b && ways.length > 0 && (
        <div class="menu" role="group" aria-label={t('loading.other')}>
          {ways
            .filter((a, k) => ways.findIndex(o => String(o) === String(a)) === k)
            .map((a, k) => (
              <button
                type="button"
                key={String(a)}
                aria-current={k === 0}
                onClick={() =>
                  update(() => {
                    l!.together!.own[b.side] = a;
                  })
                }
              >
                {all(a) || t('loading.empty')}
                {k === 0 && <small>{t(own ? 'loading.own' : fewest ? 'loading.by_moves' : 'loading.by_size')}</small>}
              </button>
            ))}
          {own && (
            <button
              type="button"
              onClick={() =>
                update(() => {
                  delete l!.together!.own[b.side];
                })
              }
            >
              {t('loading.ours')}
            </button>
          )}
        </div>
      )}
      <Switch
        label={t('loading.fewest')}
        on={fewest}
        set={v =>
          update(() => {
            s.fewest = v;
            if (kit) kit.fewest = v;
          })
        }
      />
      <p class="dim">{t('loading.fewest_what')}</p>
      <h3>{t('loading.hints')}</h3>
      <Seg
        label={t('loading.hints')}
        value={s.hints}
        options={(['full', 'goal', 'off'] as const).map(v => [v, t(`loading.hints_${v}`)])}
        onPick={v =>
          update(() => {
            s.hints = v;
          })
        }
      />
    </Sheet>
  );
}
