// Picking a variant: easier and harder ways, bands, grip and tempo in one sheet, and the picture of each.

import { useEffect, useMemo, useRef } from 'preact/hooks';
import { Figure } from '../body/Figure';
import { motionOf, negativesOf } from '../body/motion';
import { inside, missing } from '../gym/gym';
import { lacking, Take } from '../gym/Take';
import { facts, list, num, t } from '../i18n/i18n';
import { choiceName, groupName, muscleName, nameOf, partName, plainName, versionName } from '../i18n/names';
import { back, close, go, replace } from '../shared/nav';
import { gymNow, lastTimes, logged, redraw, S, update } from '../shared/store';
import { Icon, IconButton, Seg, Sheet } from '../shared/ui';
import { howText } from '../shared/words';
import { kitFor } from '../sync/coaching';
import { personOf } from '../together/turns';
import { current, type Desk, desk as deskNow, editPlan, type HowSet, howOf, sameHow, takeWay, waysOf } from '../workout/actions';
import { Dot } from '../workout/BandSheets';
import { inUse, keepBand, onSet } from '../workout/bands';
import { advised, changes, hasWays, inWays, ladder, type Rung } from '../workout/easier';
import { PathButton } from '../workout/PathScreen';
import { loweredBefore, newId, setWeight, targetFor } from '../workout/plan';
import type { Item, OwnBand, Place } from '../workout/types';
import { nextWeight } from '../workout/weight';
import { exercise } from './exercises';
import { halvesOf, paintHalves } from './halves';
import { InEnglish } from './InEnglish';
import { PracticeToo } from './Practice';
import { baseId, choiceOf, choices, easesWithHelp, versionId } from './versions';

/** Bands somebody without any can take at once. The most help first, as in the list of bands. */
const READY = ['thick', 'medium', 'thin'] as const;
const ANY = 'any';
/** Where the sheet was opened: in a workout, in a plan, or on the page about an exercise. */
interface Place0 {
  ex?: string | undefined;
  desk?: Desk | undefined;
  k?: number | undefined;
}
/** What is selected in the sheet. The large picture shows and changes the same, so it is kept here and not in the sheet. */
interface Picked {
  tab: 'ways' | 'grip';
  key: string;
  /** Grip, tempo and side, without what stands among the easier ways. */
  base: string;
  /** ANY, one of READY, or the id of an own band. */
  band: string;
  /** A name being typed for a new band. */
  typed: string | null;
}
let picked: Picked = { tab: 'ways', key: 'usual', base: '', band: ANY, typed: null };
const pick = (more: Partial<Picked>) => {
  picked = { ...picked, ...more };
  redraw();
};
/** The row that says how it is done now. */
const rowOf = (how: HowSet): string => {
  const { easier } = ladder(how.ex);
  return (
    (how.down ? easier.find(r => r.kind === 'negatives') : easier.find(r => r.ex === how.ex && r.kind === 'version'))?.key ??
    'usual'
  );
};
const present = ({ ex, desk, k }: Place0): { how: HowSet; l?: Place; i?: Item } | null => {
  if (desk) {
    const p = S[desk]?.items[k!];
    return p ? { how: { ex: p.ex } } : null;
  }
  if (ex) return { how: { ex } };
  const l = deskNow();
  const i = l && current(l);
  return l && i ? { how: howOf(i, i.sets.find(s => !s.done) ?? i.sets[l.set]), l, i } : null;
};
/** What changes in a row, in one line. */
function about(r: Rung, usual: string): string {
  if (r.kind === 'more') return t('variant.more_weight_why');
  if (r.kind === 'negatives') return t('negatives.how');
  if (r.kind === 'usual') return easesWithHelp(exercise(baseId(r.ex))) ? t('variant.no_help_why') : '';
  if (r.kind === 'version') {
    const c = choiceOf(r.ex);
    if (c.help === 'band') return t('variant.band_why');
    if (c.help === 'machine') return t('variant.machine_why');
    if (c.help) return t('variant.box_why');
    return t(c.body === 'kneeling' ? 'variant.knees_why' : 'variant.hands_why');
  }
  const best = advised(usual);
  if (best?.ex === r.ex) return t(best.why);
  const { more, less } = changes(usual, r.ex);
  const names = (all: string[]) => list(all.map(m => muscleName(m).toLocaleLowerCase()));
  return (
    facts(
      more.length > 0 && t('variant.more', { what: names(more) }),
      less.length > 0 && t('variant.less', { what: names(less) }),
    ) || t('variant.same_muscles')
  );
}
const nameOfRow = (r: Rung) =>
  r.kind === 'more'
    ? t('variant.more_weight')
    : r.kind === 'negatives'
      ? t('negatives.name')
      : r.kind === 'usual'
        ? plainName(r.ex)
        : r.kind === 'other'
          ? nameOf(r.ex)
          : versionName(`${baseId(r.ex)}~${r.key}`);
/** All rows as they stand, and what is selected. */
function read(at: Place0) {
  const now = present(at);
  if (!now) return null;
  const { harder, usual, easier } = ladder(picked.base || now.how.ex);
  // A plan holds no weights and no negatives, and nobody lifts on the page about an exercise.
  const fits = (r: Rung) => (r.kind !== 'more' || !!now.i) && (r.kind !== 'negatives' || !at.desk);
  const rows = [...harder, usual, ...easier].filter(fits);
  const row = rows.find(r => r.key === picked.key) ?? usual;
  return { ...now, rows, row, usual, live: !!now.i };
}
const own = () => inUse(S.settings.bands);
/** The band that is meant, made on the spot if it is a new one. Somebody else's band does not land among the owner's. */
function bandNow(l: Place | undefined): HowSet['band'] {
  const known = own().find(b => b.id === picked.band);
  if (known) return onSet(known);
  const name = picked.typed?.trim() || (picked.band === ANY ? '' : t(`variant.band_${picked.band as 'thin'}`));
  if (!name) return undefined;
  const same = own().find(b => b.name.toLocaleLowerCase() === name.toLocaleLowerCase());
  if (same) return onSet(same);
  const fresh: OwnBand = { id: newId(), name };
  if (!l || !personOf(l))
    update(s => {
      s.settings.bands = keepBand(s.settings.bands, fresh);
    });
  return onSet(fresh);
}
/** Closes the sheet, and the large picture above it. */
const shut = (large: boolean) => close(large ? 2 : 1);
function use(at: Place0, large: boolean) {
  const o = read(at)!;
  const { row, l, i } = o;
  const banded = !!exercise(row.ex).banded;
  if (at.desk) {
    shut(large);
    return editPlan(at.desk, d => {
      const p = d.items[at.k!]!;
      const { target } = targetFor(row.ex, p.ex, p.target);
      if (target) p.target = target;
      else delete p.target;
      p.ex = row.ex;
    });
  }
  if (!l || !i) {
    if (large) close();
    return replace({ at: 'exercise', ex: row.ex, ...(row.kind === 'negatives' ? { down: true } : {}) });
  }
  const band = banded ? bandNow(l) : undefined;
  shut(large);
  if (row.kind === 'more') {
    // On the way back from help the extra weight goes onto the free way.
    if (i.ex !== row.ex || o.how.down) takeWay(l, i, { ex: row.ex });
    const to = current(l)!;
    const k = to.sets.findIndex(s => !s.done);
    return update(() => setWeight(to, Math.max(0, k), nextWeight(exercise(to.ex), to.sets[Math.max(0, k)]!.kg, true)));
  }
  const how: HowSet = { ex: row.ex, ...(row.kind === 'negatives' ? { down: true } : {}), ...(band ? { band } : {}) };
  if (!sameHow(how, o.how)) takeWay(l, i, how);
}
/** The gold button, or the question about what the gym's list lacks. */
function Foot({ at, large = false }: { at: Place0; large?: boolean }) {
  const o = read(at);
  if (!o) return null;
  const { row, how, live } = o;
  const e = exercise(row.ex);
  const groups = at.desk ? [] : lacking(e.needs);
  const band =
    e.banded && live
      ? (own().find(b => b.id === picked.band)?.name ??
        picked.typed?.trim() ??
        (picked.band === ANY ? '' : t(`variant.band_${picked.band as 'thin'}`)))
      : '';
  if (live && groups.length) return <Take groups={groups} onTaken={() => use(at, large)} key={row.key} />;
  const same =
    row.kind !== 'more' &&
    row.ex === how.ex &&
    (row.kind === 'negatives') === !!how.down &&
    (!e.banded || !live || (how.band?.name ?? '') === band);
  // On the page about an exercise there is nothing to keep.
  if (same && !live && !at.desk) return null;
  const what =
    row.kind === 'other' || row.kind === 'more'
      ? nameOfRow(row)
      : howText({ ex: row.ex, down: row.kind === 'negatives', band: band ? { name: band } : undefined });
  return (
    <button type="button" class="btn main" onClick={() => (same && live ? shut(large) : use(at, large))}>
      {t(!live && !at.desk ? 'variant.look' : same ? 'variant.keep' : 'variant.use', { what })}
    </button>
  );
}
const picture = (r: Rung) => {
  const e = exercise(r.ex);
  const m = motionOf(e);
  return { e, play: (r.kind === 'negatives' && negativesOf(e)) || m?.play, note: m && m.drawn !== 'exact' ? m.drawn : null };
};
function Moving({ row, large }: { row: Rung; large?: boolean }) {
  const { e, play, note } = picture(row);
  return (
    <>
      <Figure
        effort={{ ...e.muscles, ...paintHalves(row.ex), ...(play ? {} : halvesOf(row.ex)) }}
        motion={play}
        label={t('exercise.picture', { what: nameOf(row.ex) })}
        {...(large ? {} : { onTap: () => go({ at: 'large' }) })}
      />
      {note && <p class="drawn">{t(`exercise.drawn_${note}`)}</p>}
      {!large && <LargeButton onClick={() => go({ at: 'large' })} />}
    </>
  );
}
export const LargeButton = ({ onClick }: { onClick: () => void }) => (
  <button type="button" class="enlarge" aria-label={t('variant.large')} onClick={onClick}>
    <Icon name="large" />
  </button>
);
/** A band for the row "Band help": any, one of the person's own, or a new one with a name typed on the spot. */
function Bands() {
  const box = useRef<HTMLInputElement>(null);
  const typing = picked.typed !== null;
  useEffect(() => {
    if (typing) box.current?.focus();
  }, [typing]);
  const mine = own();
  const chip = (id: string, name: string, dot?: string) => (
    <button type="button" key={id} aria-pressed={!typing && picked.band === id} onClick={() => pick({ band: id, typed: null })}>
      {dot && <Dot of={dot} />}
      {name}
    </button>
  );
  return (
    <div class="row-more">
      <div class="chips" role="group" aria-label={t('band.which')}>
        {chip(ANY, t('variant.any_band'))}
        {mine.length ? mine.map(b => chip(b.id, b.name, b.dot)) : [...READY].reverse().map(b => chip(b, t(`variant.band_${b}`)))}
        <button type="button" aria-pressed={typing} onClick={() => pick({ band: ANY, typed: typing ? null : '' })}>
          <Icon name="plus" />
          {t('variant.new_band')}
        </button>
      </div>
      {typing && (
        <input
          ref={box}
          type="text"
          value={picked.typed!}
          maxLength={60}
          aria-label={t('name')}
          placeholder={t('band.name_hint')}
          onInput={e => pick({ typed: e.currentTarget.value })}
        />
      )}
    </div>
  );
}
export function VariantSheet(at: Place0) {
  useMemo(() => {
    const now = present(at);
    if (!now) return;
    const row = rowOf(now.how);
    const last = lastTimes(now.how.ex, 1)[0]?.item.sets.findLast(s => s.band)?.band;
    const band = now.how.band ?? last;
    picked = {
      key: row,
      base: ladder(now.how.ex).usual.ex,
      tab: 'ways',
      band: band && own().some(b => b.id === band.id) ? band.id : ANY,
      typed: null,
    };
  }, []);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The way of now in the middle: harder ones above, easier ones below.
    const b = box.current;
    const on = b?.querySelector<HTMLElement>('[aria-current=true]');
    if (b && on) b.scrollTop = on.offsetTop - b.clientHeight / 2 + on.offsetHeight / 2;
  }, []);
  const o = read(at);
  const chosen = o?.row.key;
  useEffect(() => {
    // The question about missing equipment takes room below: the row it is about stays in sight.
    box.current?.querySelector('li.on')?.scrollIntoView({ block: 'nearest' });
  }, [chosen]);
  if (!o) return null;
  const { rows, row, usual, how, live } = o;
  const base = exercise(baseId(how.ex));
  const c = choiceOf(picked.base || how.ex);
  const groups = choices(base).filter(g => !(g.id === 'help' && easesWithHelp(base)));
  // A second list with nothing but what stands among the easier ways would only say it twice.
  const both = rows.length > 1 && groups.some(g => !inWays(base, g));
  const tab = both ? picked.tab : rows.length > 1 ? 'ways' : 'grip';
  const now = rowOf(how);
  const kit = at.desk ? kitFor(at.desk) : inside(gymNow());
  const isNow = (r: Rung) => r.key === now;
  const at0 = rows.indexOf(usual);
  const line = (r: Rung) => {
    const lack = at.desk ? missing(exercise(r.ex), kit) : lacking(exercise(r.ex).needs).map(g => g[0]!);
    const on = r.key === row.key;
    return (
      <li class={on ? 'on' : ''} key={r.key}>
        <button type="button" aria-pressed={on} aria-current={isNow(r)} onClick={() => pick({ key: r.key, typed: null })}>
          <span>
            <b>{nameOfRow(r)}</b>
            {(r.kind === 'usual' || r.kind === 'other') && <InEnglish ex={r.ex} />}
            <small>
              {r.kind === 'usual' && versionName(r.ex) ? facts(versionName(r.ex), about(r, usual.ex)) : about(r, usual.ex)}
              <PracticeToo ex={r.ex} />
            </small>
            {lack.length > 0 && (
              <small class="unlisted">
                {at.desk ? t('version.needs', { parts: list(lack.map(partName)) }) : t('variant.not_listed')}
              </small>
            )}
          </span>
          {isNow(r) && <em>{t('variant.now')}</em>}
        </button>
        {on && live && exercise(r.ex).banded && <Bands />}
      </li>
    );
  };
  return (
    <Sheet
      title={plainName(how.ex)}
      wide
      more={
        (live || !!at.desk) && (
          <button type="button" class="link" onClick={() => replace({ at: 'exercise', ex: how.ex, down: !!how.down })}>
            {t('variant.about')}
          </button>
        )
      }
    >
      <div class="stage variant-stage">
        <Moving row={row} />
      </div>
      {both && (
        <Seg
          label={t('variant')}
          value={tab}
          options={[
            ['ways', t('variant.ways')],
            ['grip', t('variant.grip')],
          ]}
          onPick={v => pick({ tab: v })}
        />
      )}
      <div class="variant-list" ref={box}>
        {tab === 'ways' ? (
          <>
            {at0 > 0 && <h3>{t('variant.harder')}</h3>}
            <ul>{rows.slice(0, at0).map(line)}</ul>
            <ul class="usual">{line(usual)}</ul>
            {at0 < rows.length - 1 && <h3>{t('variant.easier')}</h3>}
            <ul>{rows.slice(at0 + 1).map(line)}</ul>
            {row.kind === 'negatives' && live && !loweredBefore(logged()) && <p>{t('negatives.first')}</p>}
            {!at.desk && <PathButton ex={how.ex} />}
          </>
        ) : (
          groups.map(g => (
            <div class="choice" key={g.id} role="group" aria-label={groupName(g.name)}>
              <h3>{groupName(g.name)}</h3>
              <div class="chips">
                {g.values.map(v => {
                  const on = (c[g.id] ?? g.values[0]) === v;
                  const next = versionId(base, { ...c, [g.id]: v });
                  const miss = on ? [] : missing(exercise(next), kit).filter(m => !missing(base, kit).includes(m));
                  return (
                    <button
                      type="button"
                      key={v}
                      aria-pressed={on}
                      onClick={() => pick({ base: next, ...(row.kind === 'other' ? { key: 'usual' } : {}) })}
                    >
                      <span>
                        {v ? choiceName(v) : t('version.normal')}
                        {miss.length > 0 && <small>{t('version.needs', { parts: list(miss.map(partName)) })}</small>}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
      <Foot at={at} />
    </Sheet>
  );
}
/** The same picture on the whole screen, with the next easier and harder way. Without a sheet below it shows one exercise. */
export function LargeSheet({ ex, down, at }: { ex?: string | undefined; down?: boolean | undefined; at: Place0 | null }) {
  const o = at && !ex ? read(at) : null;
  if (!o && !ex) return null;
  const row: Rung = o?.row ?? { key: '', kind: down ? 'negatives' : 'usual', ex: ex! };
  const k = o ? o.rows.indexOf(row) : -1;
  const step = (by: number) => pick({ key: o!.rows[k + by]!.key, typed: null });
  return (
    <div class="large" role="dialog" aria-modal="true" aria-label={nameOf(row.ex)}>
      <div class="sheet-head">
        <h2>{o ? plainName(o.how.ex) : nameOf(row.ex)}</h2>
        <IconButton icon="palette" label={t('settings.style')} onClick={() => go({ at: 'styleHere' })} />
        <button type="button" class="icon-btn" aria-label={t('close')} onClick={back}>
          <Icon name="close" />
        </button>
      </div>
      <div class="stage full">
        <Moving row={row} large />
      </div>
      {o && (
        <div class="large-foot">
          {picked.tab === 'ways' && (
            <div class="large-nav">
              <button
                type="button"
                class="icon-btn"
                aria-label={t('variant.next_harder')}
                disabled={k < 1}
                onClick={() => step(-1)}
              >
                <Icon name="back" />
              </button>
              <p>
                <b>{nameOfRow(row)}</b>
                <small>{about(row, o.usual.ex)}</small>
              </p>
              <button
                type="button"
                class="icon-btn"
                aria-label={t('variant.next_easier')}
                disabled={k >= o.rows.length - 1}
                onClick={() => step(1)}
              >
                <Icon name="next" />
              </button>
            </div>
          )}
          <Foot at={at!} large />
        </div>
      )}
    </div>
  );
}

/** Under the name in a workout: how it is done now, and the way to change it. Nothing where there is nothing to pick. */
export function VariantButton({ i, how }: { i: Item; how: HowSet }) {
  if (!hasWays(i.ex)) return null;
  return (
    <button type="button" class="btn small variant" onClick={() => go({ at: 'variant' })}>
      <Icon name="steps" />
      <span>
        {t('variant')}
        <small>{howText(how)}</small>
      </span>
    </button>
  );
}
const MOST = 3;
/** The ways of last time and of today, each with the reason why it is there. At most three, in the order they were done, so nothing moves under the finger. */
export function used(l: Place, i: Item): { how: HowSet; why: string }[] {
  const out: { how: HowSet; why: string }[] = [];
  const add = (items: Item[], last: boolean) => {
    const sets = items.flatMap(o => o.sets.filter(s => s.done && !s.drop).map(s => howOf(o, s)));
    for (const how of sets) {
      if (out.some(o => sameHow(o.how, how))) continue;
      const at = sets.flatMap((h, k) => (sameHow(h, how) ? [k + 1] : []));
      const n = list(at.map(k => num(k)));
      const why =
        last && at.length === sets.length
          ? t('variant.last_time')
          : t(last ? 'variant.last_sets' : 'variant.today_sets', { n: at.length, sets: n });
      out.push({ how, why });
    }
  };
  const base = baseId(i.ex);
  if (!personOf(l)) {
    const last = logged().find(
      w => w.start < l.workout.start && w.items.some(o => baseId(o.ex) === base && o.sets.some(s => s.done)),
    );
    if (last)
      add(
        last.items.filter(o => baseId(o.ex) === base),
        true,
      );
  }
  add(waysOf(l, i), false);
  return out.slice(0, MOST);
}
export function UsedWays({ l, i, how }: { l: Place; i: Item; how: HowSet }) {
  const all = used(l, i);
  if (!all.some(o => !sameHow(o.how, how))) return null;
  return (
    <div class="used" role="group" aria-label={t('version.used')}>
      {all.map(o => (
        <button
          type="button"
          key={`${o.how.ex} ${o.how.down} ${o.how.band?.id}`}
          aria-pressed={sameHow(o.how, how)}
          onClick={() => !sameHow(o.how, how) && takeWay(l, i, o.how)}
        >
          {howText(o.how)}
          <small>{o.why}</small>
        </button>
      ))}
    </div>
  );
}
