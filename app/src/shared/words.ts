// Weights, sets and targets in words, in the way the person types weight.
import { css } from '../../../body-viewer/src/colors.js';
import { heatNow } from '../body/colours';
import { BAR_KG } from '../config';
import { type Exercise, exercise, type Load } from '../exercises/exercises';
import { baseId, easesWithHelp } from '../exercises/versions';
import { machine } from '../gym/gym';
import { day, facts, lower, num, t, time } from '../i18n/i18n';
import { versionName } from '../i18n/names';
import type { Item, Target, Workout, WorkSet } from '../workout/types';
import { BANDS, bodyKg, bodyKnown, round, toShown, type WeightMode } from '../workout/weight';
import { gymNow, S } from './store';

/** How long a workout took. */
export const minutes = (w: Workout) => t('minutes', { n: Math.max(1, Math.round(((w.end ?? w.start) - w.start) / 6e4)) });
export const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  const min = Math.floor(s / 60);
  return `${min < 60 ? min : `${Math.floor(min / 60)}:${two(min % 60)}`}:${two(s % 60)}`;
};
/** Somebody forgot to finish it: the time alone would look like today, and 2,400 minutes say nothing. */
const LONG = 12 * 36e5;
/** When a workout began. The minutes since then are left out while another clock runs, so that only one counts at a time. */
export const sinceText = (start: number, now: number, alone: boolean) =>
  now - start > LONG
    ? t('workout.since', { time: `${day(start)} ${time(start)}` })
    : facts(
        t('workout.since', { time: time(start) }),
        alone && now - start >= 6e4 ? t('minutes', { n: Math.floor((now - start) / 6e4) }) : '',
      );
export const bandName = (n: number) => t(`band.${BANDS[Math.max(0, Math.min(BANDS.length - 1, n))]!}`);

/** What the big number means: "kg with the bar". */
export function unit({ load, helped, aided }: Pick<Exercise, 'load' | 'helped' | 'aided'>, mode: WeightMode): string {
  switch (load) {
    case 'barbell':
      return t(mode === 'side' ? 'unit.side' : 'unit.with_bar');
    case 'pair':
      return t('unit.each');
    case 'plates':
      return t(mode === 'side' ? 'unit.side' : 'unit.plates');
    case 'stack':
      return t('unit.stack');
    case 'body':
      return t(helped ? 'unit.help' : aided ? 'unit.not_counted' : 'unit.extra');
    case 'single':
      return 'kg';
    case 'band':
      return t('unit.band');
  }
}
/** The whole sum: "20 bar + 2 × 40 = 100". */
export function sum(kg: number, load: Load, bar?: number): string {
  if (load === 'barbell') {
    const b = bar ?? BAR_KG;
    return kg > b ? t('sum.bar', { bar: b, side: round((kg - b) / 2), all: round(kg) }) : t('sum.bar_only', { bar: b });
  }
  if (load === 'plates')
    return bar
      ? t('sum.machine', { machine: bar, side: round(kg / 2), all: round(kg + bar) })
      : t('sum.two', { side: round(kg / 2), all: round(kg) });
  return '';
}
/** The part of the sum that the big number does not say. */
export function also(ex: string, kg: number, bar?: number): string {
  const e = exercise(ex);
  const mode = S.settings.weight;
  switch (e.load) {
    case 'barbell': {
      const b = bar ?? BAR_KG;
      if (mode === 'side') return t('also.bar', { bar: b, all: round(kg) });
      return kg > b ? t('also.plates', { bar: b, side: round((kg - b) / 2) }) : t('sum.bar_only', { bar: b });
    }
    case 'plates':
      if (mode === 'side')
        return bar ? t('also.machine', { machine: bar, all: round(kg + bar) }) : t('also.total', { all: round(kg) });
      if (bar) return t('also.machine', { machine: bar, all: round(kg + bar) });
      return t('also.two', { side: round(kg / 2) });
    case 'stack': {
      const r = gymNow().ratio[machine(e)];
      return r && r !== 1 && kg ? t('also.handle', { kg: round(kg / r) }) : '';
    }
    case 'body':
      return e.lifts && !e.aided && bodyKnown ? t('also.body', { all: round(e.helped ? bodyKg - kg : bodyKg + kg) }) : '';
    default:
      return '';
  }
}

/** A held body, or help from a band or a box: its weight is asked for only where one was typed. */
export const weightless = (e: Pick<Exercise, 'load' | 'timed' | 'aided'>, kg?: number | null) =>
  e.load !== 'band' && (!!e.aided || (!!e.timed && e.load === 'body')) && !kg;
export const amount = (ex: string, s: WorkSet) => (exercise(ex).timed ? t('amount.seconds', { n: s.n }) : num(s.n));
/** "1000 m, 62 kcal", or nothing where nobody read the display. */
export const displayText = (s: Pick<WorkSet, 'm' | 'kcal'>) =>
  [s.m && t('amount.metres', { n: s.m }), s.kcal && t('amount.kcal', { n: s.kcal })].filter(Boolean).join(', ');
const amountWith = (ex: string, s: WorkSet) => {
  const seen = displayText(s);
  return seen ? `${amount(ex, s)} (${seen})` : amount(ex, s);
};
export function weightText(ex: string, kg: number | null, bar?: number): string {
  const e = exercise(ex);
  const { load } = e;
  if (kg == null) return t('weight.none');
  if (load === 'band') return t('weight.band', { colour: lower(bandName(kg)) });
  if (load === 'body')
    return kg ? t(e.helped ? 'weight.help' : e.aided ? 'weight.not_counted' : 'weight.extra', { kg }) : t('weight.body');
  const mode = S.settings.weight;
  const kgShown = toShown(kg, load, mode, bar);
  if (load === 'barbell' && bar != null && bar !== BAR_KG)
    return t(mode === 'side' ? 'weight.side_of_bar' : 'weight.with_that_bar', { kg: kgShown, bar });
  return `${num(kgShown)} ${unit(e, mode)}`;
}
/** "green Decathlon, about 20 kg help". The kg is always rough. */
export const ownBandText = (b: NonNullable<WorkSet['band']>) =>
  b.kg == null ? b.name : t('band.with_about', { name: b.name, kg: b.kg });
/** How a set is done, in a few words: "Band help, Thick", or "No help" and "Usual". */
export const howText = ({ ex, down, band }: { ex: string; down?: boolean; band?: { name: string } | undefined }) =>
  [versionName(ex), down && t('negatives.name'), band?.name].filter(Boolean).join(', ') ||
  t(easesWithHelp(exercise(baseId(ex))) ? 'variant.no_help' : 'variant.usual');
/** "80 kg with the bar: 8, 8, 7", grouped when the weight, the band or the way of doing it changes. */
export function setsText(i: Item): string {
  const e = exercise(i.ex);
  const runs: { s: WorkSet; n: string[] }[] = [];
  const same = (a: WorkSet, b: WorkSet) => a.kg === b.kg && a.bar === b.bar && !a.down === !b.down && a.band?.id === b.band?.id;
  for (const s of i.sets.filter(q => q.done)) {
    const last = runs.at(-1);
    if (last && same(last.s, s)) last.n.push(amountWith(i.ex, s));
    else runs.push({ s, n: [amountWith(i.ex, s)] });
  }
  const bare = e.load === 'body' && runs.every(r => !r.s.kg);
  const text = runs
    .map(({ s, n }) => {
      const what = [
        ...(bare || (s.band && !s.kg) ? [] : [weightText(i.ex, s.kg, s.bar)]),
        ...(s.band ? [ownBandText(s.band)] : []),
        ...(s.down ? [t('negatives')] : []),
      ].join(', ');
      return what ? `${what}: ${n.join(', ')}` : n.join(', ');
    })
    .join('; ');
  return e.sides ? t('sets.per_side', { sets: text }) : text;
}
/** The number or colour shown big in the logging screen. */
export const weightShort = (ex: string, kg: number | null, bar?: number) => {
  const { load } = exercise(ex);
  if (kg == null) return '?';
  if (load === 'band') return bandName(kg);
  return load === 'body' && !kg ? t('weight.body_short') : num(toShown(kg, load, S.settings.weight, bar));
};
const span = ([a, b]: [number, number]) => (a === b ? num(a) : t('range', { a, b }));
/** "20 to 25 kg each, 8 to 10 reps", in the way the person types weight. */
export function targetText(ex: string, g: Target, down = false): string {
  const e = exercise(ex);
  const m = S.settings.weight;
  const out: string[] = [];
  if (g.kg) out.push(`${span([toShown(g.kg[0], e.load, m), toShown(g.kg[1], e.load, m)])} ${unit(e, m)}`);
  if (g.n)
    out.push(
      t(down ? 'target.down' : e.timed ? 'target.seconds' : e.sides ? 'target.reps_side' : 'target.reps', { range: span(g.n) }),
    );
  return out.join(', ');
}

export const LEFT = ['0', '1', '2', '3', '4+'];
/** For sentences, "left" alone is too short. */
export const leftLong = (rir: number) => (rir >= 5 ? t('left.long_many') : t('left.long', { n: rir }));
export const leftText = (rir: number) => (rir >= 5 ? t('left.many') : t('left.short', { n: rir }));
/** How hard the sets were: "2 reps left" where only the last one was rated, otherwise each: "reps left: 3, –, 1". */
export function leftOver(i: Item): string {
  const all = i.sets.filter(q => q.done).map(q => q.rir);
  const last = all.at(-1);
  if (all.every(r => r == null)) return '';
  if (last != null && all.slice(0, -1).every(r => r == null)) return leftLong(last);
  return t('left.each', { sets: all.map(r => (r == null ? '–' : r >= 5 ? '4+' : num(r))).join(', ') });
}
/** How hard a set was, on the same colours as the body: nothing left is the darkest, 4 or more left the lightest. */
export const effortColour = (rir: number) => css(heatNow(Math.max(0.05, 1 - 0.235 * Math.min(4, Math.max(0, rir)))));
