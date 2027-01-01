import { useEffect, useRef, useState } from 'preact/hooks';
import { exercise } from '../exercises/exercises';
import { InEnglish } from '../exercises/InEnglish';
import { PracticeToo } from '../exercises/Practice';
import { UsedWays, VariantButton } from '../exercises/VariantSheet';
import { baseId, withHelp } from '../exercises/versions';
import { missing, nextDumbbell, substitutes, weightsFor } from '../gym/gym';
import { askStill } from '../gym/SharedGym';
import { lacking, Take } from '../gym/Take';
import { HurtsMark, isToday } from '../hurts/HurtsScreen';
import { date, day, facts, list, num, t, time, upper } from '../i18n/i18n';
import { gymName, nameOf, partName, plainName, versionName } from '../i18n/names';
import { back, go, replace } from '../shared/nav';
import { gymNow, here, type Live, lastTimes, noteOf, S, update } from '../shared/store';
import { NotSaved } from '../shared/Trouble';
import { Icon, IconButton, Stepper, TellButton, useNow } from '../shared/ui';
import {
  also,
  amount,
  bandName,
  clock,
  displayText,
  effortColour,
  howText,
  LEFT,
  leftText,
  ownBandText,
  setsText,
  sinceText,
  targetText,
  unit,
  weightless,
  weightShort,
  weightText,
} from '../shared/words';
import { timesOf } from '../together/buddies';
import { Lanes, Ways } from '../together/Lanes';
import { PlatesHint } from '../together/Plates';
import { justChanged, status } from '../together/room';
import {
  asksHere,
  everybody,
  giveTurn,
  itemAt,
  keptHere,
  mustFinish,
  passOn,
  personOf,
  placeOf,
  present,
  roundsLeft,
  stationOf,
  unheard,
  waiting,
  wayAt,
} from '../together/turns';
import {
  addSet,
  answer,
  beside,
  current,
  desk,
  finish,
  focus,
  howOf,
  openItem,
  removeItem,
  removeSet,
  rest,
  restSeconds,
  saidIn,
  sameHow,
  shiftRest,
  swap,
  tick,
  tickAll,
  tickRound,
  untick,
  warmedUp,
  waysOf,
} from './actions';
import { DotOf } from './BandSheets';
import { Blocks } from './Blocks';
import { onSet } from './bands';
import { easier } from './busy-week';
import { warmUpSets } from './defaults';
import { nextEasier, READY } from './easier';
import { proposed } from './first-weight';
import { lessAt } from './light';
import { myPath, NotToday, pathTip } from './PathScreen';
import { doneSets, group, hasDisplay, openSets, pending, plannedKg, setReps, setWeight } from './plan';
import { platesFor } from './plates';
import { WorkoutName } from './Rename';
import { ready } from './sound';
import { daysBefore, tipWords, tryToday } from './tip';
import type { Item, Place, WorkSet } from './types';
import { WeighLine } from './WeighLine';
import { nextWeight, toShown } from './weight';

const Elapsed = ({ from }: { from: number }) => {
  useNow(1000);
  return <>{clock(Date.now() - from)}</>;
};

const Since = ({ l }: { l: Place }) => <>{sinceText(l.workout.start, useNow(5000), !l.rest && !l.hold && !l.warm)}</>;

function Strip({ l }: { l: Place }) {
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef(false);
  useEffect(() => {
    const b = box.current;
    const c = b?.querySelector<HTMLElement>('[aria-current=true]');
    if (b && c)
      b.scrollTo({ left: c.offsetLeft - b.clientWidth / 2 + c.offsetWidth / 2, behavior: shown.current ? 'smooth' : 'instant' });
    shown.current = true;
  }, [l.item]);
  const w = l.workout;
  const live = S.live!;
  /** What tells two of the same name apart. */
  const way = (i: Item) => {
    const ways = waysOf(l, i);
    if (!live.together && ways.every(o => o.sets.every(s => s.down))) return upper(t('negatives'));
    if (ways.length > 1) return '';
    const twin = w.items.some(o => o !== i && baseId(o.ex) === baseId(i.ex));
    return twin ? versionName(i.ex) : '';
  };
  // Several ways of one exercise share a place, as in the list.
  const places = w.items.filter(i => waysOf(l, i)[0] === i);
  const place = places.findIndex(i => waysOf(l, i).some(o => o.id === l.item)) + 1;
  const strip = (
    <div class={live.together ? 'strip many' : w.items.some(way) ? 'strip tall' : 'strip'} ref={box}>
      <button type="button" aria-current={l.item === 'warm'} onClick={() => focus('warm')}>
        <span>{t('warmup')}</span>
        <small>{l.warm ? t('warmup.on') : w.warmup ? t('minutes', { n: w.warmup }) : t('optional')}</small>
      </button>
      {w.items.map((i, k) => {
        const ways = waysOf(l, i);
        const sets = ways.flatMap(o => o.sets);
        return ways[0] !== i ? null : (
          <button
            type="button"
            key={i.id}
            class={i.ss && w.items[k + 1]?.ss === i.ss ? 'joined' : ''}
            aria-current={ways.some(o => o.id === l.item)}
            aria-label={t('workout.strip', {
              what: [ways.length > 1 ? plainName(i.ex) : nameOf(i.ex), sets.every(s => s.down) && t('negatives')]
                .filter(Boolean)
                .join(', '),
              done: sets.filter(s => s.done).length,
              all: sets.length,
            })}
            onClick={() => (live.together ? focus(i.id) : openItem(i))}
          >
            <span>{plainName(i.ex)}</span>
            {way(i) && <small>{way(i)}</small>}
            {live.together ? (
              present(live).map(id => {
                const o = placeOf(live, id);
                const theirs = itemAt(live, o, stationOf(live, i.id));
                return theirs && <Blocks key={id} item={theirs} w={o.workout} />;
              })
            ) : (
              <span class="strip-ways">
                {ways.map(o => (
                  <Blocks item={o} w={w} key={o.id} />
                ))}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
  return (
    <nav class="strip-row" aria-label={t('workout.exercises')}>
      <button type="button" class="strip-end" aria-label={t('workout.list')} onClick={() => go({ at: 'order' })}>
        <Icon name="menu" />
        <small>{place ? `${num(place)}/${num(places.length)}` : num(places.length)}</small>
      </button>
      {strip}
      <button type="button" class="strip-end add" aria-label={t('pick.title')} onClick={() => go({ at: 'pick', for: 'workout' })}>
        <Icon name="plus" />
        <small>{t('pick.add_one')}</small>
      </button>
    </nav>
  );
}

/** Last time in one line, and what could be tried today with the reason: tip.ts. brief: a part is missing here, or the week is an easier one, so only last time counts. */
function Tip({ l, i, brief }: { l: Place; i: Item; brief: boolean }) {
  const person = personOf(l);
  const times = person ? timesOf(person.id, i.ex, 2) : lastTimes(i.ex, 2, l.workout.start);
  const last = times[0];
  const e = exercise(i.ex);
  const mode = S.settings.weight;
  const path = brief ? null : pathTip(l, i);
  const open = i.sets.filter(s => !s.done && !s.drop);
  const { bar } = open[0] ?? last?.item.sets.at(-1) ?? {};
  const show = (kg: number) =>
    e.load === 'band'
      ? bandName(kg)
      : e.helped
        ? t('weight.help', { kg: Math.abs(kg) })
        : `${num(toShown(kg, e.load, mode, bar))} ${e.load === 'pair' ? t('unit.each') : 'kg'}`;
  const planned = plannedKg(i, bar);
  if (!last)
    return (
      <div class="last">
        {/* Whoever has their own phone may have done it often. */}
        {!person?.phone && <p class="dim">{t(versionName(i.ex) ? 'last.first_version' : 'last.first')}</p>}
        {path}
        {planned != null && open.some(q => q.kg == null) && (
          <button
            type="button"
            class="btn small"
            aria-label={t('tip.planned', { kg: show(planned) })}
            onClick={() =>
              update(() => {
                for (const q of open) q.kg ??= planned;
              })
            }
          >
            {show(planned)}
          </button>
        )}
      </div>
    );
  const end = last.item.sets.at(-1)!;
  const days = (at: number) => daysBefore(l.workout.start, at);
  /** Lighter this week because the person wants it so. */
  const light = !person && lessAt(e, l.workout.start) > 0;
  const s = tryToday(l, i, times, !!person);
  const fit = s && s.kg !== s.from ? open.filter(q => !q.down && q.kg === Math.abs(s.from)) : [];
  const use = (kg: number) => {
    if (e.helped && !kg) return without(s!.reps);
    update(() => {
      for (const q of fit) q.kg = Math.abs(kg);
    });
  };
  /** The last step of help is taken away: on with the exercise itself. */
  const without = (reps = 1) => {
    swap(i.id, withHelp(exercise(baseId(i.ex)), i.ex, '')!);
    update(() => {
      for (const q of current(l)!.sets) Object.assign(q, { kg: 0, n: reps });
    });
  };
  const near = nextEasier(
    e,
    times.map(o => o.item),
    S.settings.bands,
  );
  // On the path its own offer comes instead, earlier or later.
  const way = path || (near?.kind === 'full' && myPath(i.ex)) ? null : near;
  const words =
    !brief && !path && !l.was && s && open.length > 0 && !i.sets.some(q => q.done) && (s.kg === s.from || fit.length > 0)
      ? tipWords(s, { helped: !!e.helped, days: days(last.at), reps: end.n, show })
      : null;
  const warm = brief || l.was || l.later ? [] : warmUpSets(l.workout, i);
  return (
    <div class="last">
      <button type="button" class="one-line" onClick={() => go({ at: 'exercise', ex: i.ex })}>
        <b>{t('last.when', { day: day(last.at) })}</b> {setsText(last.item)}
        {end.rir != null ? `, ${leftText(end.rir)}` : ''}
      </button>
      {warm.length > 0 && (
        <p>
          {t('warmup.sets', {
            sets: list(warm.map(o => t('warmup.set', { weight: num(toShown(o.kg, e.load, mode, bar)), n: o.reps }))),
          })}
        </p>
      )}
      {path}
      {way && !brief && !l.was && !i.sets.some(q => q.done) && <WayUp i={i} way={way} open={open} />}
      {light && !l.was && !i.sets.some(q => q.done) && <p>{t('week.light_tip')}</p>}
      {words && (
        <div class="tip">
          <p>
            <b>{words[0]}</b> {words[1]}
          </p>
          {fit.length > 0 && (
            <button type="button" class="btn small" onClick={() => use(s!.kg)}>
              {t('tip.use')}
            </button>
          )}
          {fit.length > 0 && s!.bigger && s!.bigger.reps > 0 && (
            <button type="button" class="link" onClick={() => use(s!.bigger!.kg)}>
              {t('tip.bigger', { kg: show(s!.bigger.kg), n: s!.bigger.reps })}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
/** The step after negatives or a band, when two workouts in a row went well. */
function WayUp({ i, way, open }: { i: Item; way: NonNullable<ReturnType<typeof nextEasier>>; open: WorkSet[] }) {
  const fit = open.filter(q => (way.kind === 'full' ? q.down : q.band?.id === way.from));
  if (!fit.length || (way.kind === 'full' && fit.length < open.length)) return null;
  const use = () =>
    update(() => {
      if (way.kind === 'band') for (const q of fit) q.band = onSet(way.to);
      else {
        delete i.sets[0]!.down;
        i.sets[0]!.n = 1;
      }
    });
  return (
    <div class="tip">
      <p>
        <b>{way.kind === 'full' ? t('tip.full_rep') : t('tip.thinner', { name: way.to.name })}</b>{' '}
        {t(way.kind === 'full' ? 'tip.full_rep_why' : 'tip.thinner_why', {
          n: READY[way.kind === 'full' ? 'negatives' : 'band'],
        })}
      </p>
      <button type="button" class="btn small" onClick={use}>
        {t('tip.use')}
      </button>
    </div>
  );
}
function Hold({ from, goal }: { from: number; goal: number }) {
  useNow(200);
  return (
    <div class="hold" role="timer">
      <b>{Math.floor((Date.now() - from) / 1000)}</b>
      <span>{t('hold.of', { n: goal })}</span>
    </div>
  );
}
/** What to take from the rack for this set. */
function PlatesLine({ i, s }: { i: Item; s: WorkSet }) {
  // With others the hint above says it for all of them.
  if (S.live?.together) return null;
  const p = platesFor(i.ex, s.kg, s.bar);
  if (!p) return null;
  const list = p.plates.map(kg => num(kg)).join(' + ');
  return (
    <p class="plates-line">
      {t('plates.each')} <b>{list || '0'}</b>
      {p.missing > 0 && ` ${t('plates.missing', { kg: p.missing })}`}
    </p>
  );
}
function Editor({ l, i, idea }: { l: Place; i: Item; idea: boolean }) {
  const e = exercise(i.ex);
  const s = i.sets[l.set]!;
  const mode = S.settings.weight;
  if (l.hold) return <Hold from={l.hold.from} goal={s.n} />;
  const band = e.load === 'band';
  const jump = e.timed ? 5 : 1;
  const rack = weightsFor(e, gymNow());
  const kg = (up: boolean) =>
    update(() => setWeight(i, l.set, nextWeight(e, s.kg, up, s.bar, rack && ((v, u) => nextDumbbell(v, u, gymNow())))));
  const type = (field: 'kg' | 'n') => go({ at: 'keypad', field });
  const plates = e.load === 'barbell' || e.load === 'plates';
  const more =
    s.kg == null
      ? e.load === 'barbell'
        ? t('sum.bar_only', { bar: s.bar ?? 20 })
        : e.load === 'plates' && mode === 'side'
          ? t('unit.plates_word')
          : ''
      : e.load === 'body' && personOf(l)
        ? '' // nobody asked how much they weigh
        : also(i.ex, s.kg, s.bar);
  return (
    <>
      <div class="editor">
        {!weightless(e, s.kg) && (
          <div class="dial">
            {band ? (
              <span class="value word">{weightShort(i.ex, s.kg)}</span>
            ) : (
              <button
                type="button"
                class={idea ? 'value idea' : 'value'}
                aria-label={t('editor.weight', { value: weightText(i.ex, s.kg, s.bar) })}
                onClick={() => type('kg')}
              >
                {s.kg == null ? '?' : num(toShown(s.kg, e.load, mode, s.bar))}
              </button>
            )}
            {plates ? (
              <button type="button" class="unit" onClick={() => type('kg')}>
                {unit(e, mode)}
                <br />
                {more ? <u>{more}</u> : '\u00a0'}
              </button>
            ) : (
              <span class="unit">
                {unit(e, mode)}
                <br />
                {more || '\u00a0'}
              </span>
            )}
            <div class="pm">
              <button
                type="button"
                aria-label={t(band ? 'editor.weaker' : e.helped ? 'editor.less_help' : 'editor.less')}
                onClick={() => kg(false)}
              >
                <Icon name="minus" />
              </button>
              <button
                type="button"
                aria-label={t(band ? 'editor.stronger' : e.helped ? 'editor.more_help' : 'editor.more')}
                onClick={() => kg(true)}
              >
                <Icon name="plus" />
              </button>
            </div>
          </div>
        )}
        <div class="dial">
          <button
            type="button"
            class="value"
            aria-label={t(e.timed ? 'editor.seconds' : 'editor.reps', { n: s.n })}
            onClick={() => type('n')}
          >
            {num(s.n)}
          </button>
          <span class="unit">
            {t(e.timed ? 'seconds' : s.down ? 'lowerings' : 'reps')}
            <br />
            {e.sides ? t('per_side') : '\u00a0'}
          </span>
          <div class="pm">
            <button
              type="button"
              aria-label={t(e.timed ? 'editor.fewer_seconds' : 'editor.fewer_reps')}
              onClick={() => update(() => setReps(i, l.set, Math.max(1, s.n - jump)))}
            >
              <Icon name="minus" />
            </button>
            <button
              type="button"
              aria-label={t(e.timed ? 'editor.more_seconds' : 'editor.more_reps')}
              onClick={() => update(() => setReps(i, l.set, s.n + jump))}
            >
              <Icon name="plus" />
            </button>
          </div>
        </div>
      </div>
      <PlatesLine i={i} s={s} />
      <NotToday l={l} i={i} s={s} />
    </>
  );
}
const WhichBand = ({ s }: { s: WorkSet }) => (
  <button type="button" class="line which-band" onClick={() => go({ at: 'bandPick' })}>
    <span>{t('band')}</span>
    <b>
      {s.band ? (
        <>
          <DotOf id={s.band.id} /> {ownBandText(s.band)}
        </>
      ) : (
        t('variant.any_band')
      )}
    </b>
    <Icon name="next" />
  </button>
);
/** The way to the numbers on the display of the machine, for a set that is done. */
const DisplayLine = ({ s, k }: { s: WorkSet; k: number }) => (
  <button type="button" class="line which-band" onClick={() => go({ at: 'display', set: k })}>
    <span>{t('display.title')}</span>
    <b>{displayText(s)}</b>
    <Icon name="next" />
  </button>
);
/** Whose idea the weight is. A target of one exact weight may well be the coach's, so there it only says that it is not last time's. */
function OnlyRecommended({ i, s }: { i: Item; s: WorkSet }) {
  const exact = i.target!.kg!.every(kg => kg === s.kg);
  return (
    <p class="recommended">
      <b>{t('recommended.title')}</b> {t(exact ? 'recommended.exact' : 'recommended.why')}
    </p>
  );
}
const setRir = (s: WorkSet, v: number) =>
  update(() => {
    s.rir = v;
  });
/** What the main button does with the set that is on: without a weight it asks for that first. */
function finishSet(i: Item, s: WorkSet) {
  const live = S.live!;
  const station = stationOf(live, i.id);
  if (live.together && !desk()!.hold && wayAt(live, station) === 'round') return finishRound(station);
  if (s.kg == null) return go({ at: 'keypad', field: 'kg' });
  ready();
  tick();
  askStill(exercise(i.ex));
}
/** Taking turns, everybody one set after the other: the next one of each, or all that are left. */
function finishRound(station: string, all = false) {
  const l = S.live!;
  const blank = blankIn(l, station);
  if (blank) {
    update(() => giveTurn(l, blank, station));
    return go({ at: 'keypad', field: 'kg' });
  }
  ready();
  tickRound(station, undefined, all);
}
/** Whoever is next in this round and has no weight yet. */
const blankIn = (l: Live, station: string) =>
  waiting(l, station).find(id => itemAt(l, placeOf(l, id), station)!.sets.find(q => !q.done)!.kg == null);
/** The box of the set that is on, where the other sets have theirs. */
const SetBox = ({ i, s, label }: { i: Item; s: WorkSet; label: string }) => (
  <button
    type="button"
    role="checkbox"
    class="set-box"
    aria-checked={!!s.done}
    aria-label={`${label}, ${t('done_already')}`}
    onClick={() => (s.done ? untick() : finishSet(i, s))}
  >
    <i class={s.done ? 'tick done' : 'tick open'}>{s.done && <Icon name="check" />}</i>
  </button>
);
function Sets({ l, i }: { l: Place; i: Item }) {
  let normal = 0;
  const ways = waysOf(l, i);
  const all = ways.flatMap(o => o.sets.map((s, k) => ({ o, s, k })));
  /** Each set says how it is done, once they are not all the same. */
  const ideas = ways.flatMap(o => proposed(l, o));
  /** Whoever has a phone of their own types it in there: from here it would not reach them. */
  const reads = !S.live || asksHere(S.live, l);
  const last = reads && hasDisplay(i.ex) ? i.sets.findLastIndex(q => q.done) : -1;
  const unread = last >= 0 && !displayText(i.sets[last]!) ? last : -1;
  const mixed = all.some(q => !sameHow(howOf(q.o, q.s), howOf(all[0]!.o, all[0]!.s)));
  return (
    <ol class="sets">
      {all.map(({ o, s, k }) => {
        const e = exercise(o.ex);
        if (!s.drop) normal++;
        const on = o === i && k === l.set && !l.ask;
        const calm = !l.ask && !l.hold;
        return (
          <li key={`${o.id} ${k}`} class={on ? 'on' : ''}>
            {on ? (
              <>
                <div class="set-head">
                  <b>{s.drop ? t('drop_set') : t('set_no', { n: normal })}</b>
                  {mixed && !e.banded && <small> {howText(howOf(o, s))}</small>}
                  <span class="grow" />
                  {calm && all.length > 1 && (
                    <button type="button" class="link" onClick={() => (i.sets.length > 1 ? removeSet() : removeItem(i.id))}>
                      {t('remove')}
                    </button>
                  )}
                  <SetBox i={i} s={s} label={s.drop ? t('drop_set') : t('set_no', { n: normal })} />
                </div>
                {S.live!.together && !s.done && <PlatesHint station={stationOf(S.live!, i.id)} />}
                {e.banded && calm && <WhichBand s={s} />}
                {ideas.includes(s) && !l.hold && <OnlyRecommended i={i} s={s} />}
                <Editor l={l} i={i} idea={ideas.includes(s)} />
                {s.done && calm && reads && hasDisplay(o.ex) && <DisplayLine s={s} k={k} />}
                {s.done && !l.ask && !e.timed && (
                  <div class="left">
                    <span>{t('ask.short')}</span>
                    <div class="seg small" role="group" aria-label={t('ask.question')}>
                      {LEFT.map((text, r) => (
                        <button
                          type="button"
                          key={text}
                          aria-pressed={s.rir === (r === 4 ? 5 : r)}
                          onClick={() => setRir(s, r === 4 ? 5 : r)}
                        >
                          {text}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <button type="button" class="set-row" onClick={() => focus(o.id, k)}>
                <span class="set-no">{s.drop ? t('drop_short') : num(normal)}</span>
                <span class="set-main">
                  {!weightless(e, s.kg) && (
                    <>
                      <b>{weightShort(o.ex, s.kg, s.bar)}</b> ×{' '}
                    </>
                  )}
                  <b>{amount(o.ex, s)}</b>
                  {ideas.includes(s) && <small> {t('recommended.short')}</small>}
                  {mixed ? (
                    <small>
                      {' '}
                      {s.band && <DotOf id={s.band.id} />} {howText(howOf(o, s))}
                    </small>
                  ) : (
                    <>
                      {s.down && <small> {t('negatives')}</small>}
                      {s.band && (
                        <small>
                          {' '}
                          <DotOf id={s.band.id} /> {s.band.name}
                        </small>
                      )}
                    </>
                  )}
                </span>
                {s.done ? (
                  <>
                    <small>{[s.rir != null && leftText(s.rir), displayText(s)].filter(Boolean).join(', ')}</small>
                    <i class="tick done">
                      <Icon name="check" />
                    </i>
                  </>
                ) : (
                  <i class="tick open" />
                )}
              </button>
            )}
            {/* Read off right after the set, when the next one is on already. */}
            {!on && calm && o === i && k === unread && <DisplayLine s={s} k={k} />}
          </li>
        );
      })}
    </ol>
  );
}
function Rest({ l }: { l: Place }) {
  useNow(200);
  const r = l.rest!;
  const left = r.until - Date.now();
  return (
    <div class={`rest ${left <= 0 ? 'over' : ''}`}>
      <i style={{ transform: `scaleX(${Math.max(0, Math.min(1, left / (r.until - r.from)))})` }} />
      <b role="timer">{left > 0 ? clock(left + 999) : t('rest.over', { time: clock(Date.now() - r.from) })}</b>
      <button type="button" aria-label={t('rest.less')} onClick={() => shiftRest(l, -15)}>
        −15
      </button>
      <button type="button" aria-label={t('rest.more')} onClick={() => shiftRest(l, 15)}>
        +15
      </button>
      <button
        type="button"
        onClick={() =>
          update(() => {
            delete l.rest;
          })
        }
      >
        {t(left > 0 ? 'rest.skip' : 'close')}
      </button>
    </div>
  );
}
/** Saves at once when everything is ticked, otherwise asks. */
export function end() {
  const l = S.live!;
  // Whoever left has nothing open any more.
  const open = mustFinish(l).some(id => openSets(placeOf(l, id).workout));
  if (open || !keptHere(l).some(p => doneSets(p.workout)) || everybody(l).some(p => unheard(l, p).length))
    return go({ at: 'finish' });
  const { was } = S.live!;
  const id = finish();
  if (id === '') return replace({ at: 'buddies' });
  if (!id) return;
  if (was) back();
  else replace({ at: 'summary', id });
}
function Dock({ l, i }: { l: Place; i: Item | undefined }) {
  const w = l.workout;
  const next = w.items.find(pending);
  const s = i?.sets[l.set];
  const e = i && exercise(i.ex);
  const toNext = () => {
    const o = i && pending(i) ? i : next;
    if (o) focus(o.id);
  };
  const live = S.live!;
  const name = personOf(l)?.name;
  const byHand = S.settings.rest === 'hand' && !l.later && !l.hold && doneSets(w) > 0;
  const main = () => {
    if (l.ask && i)
      return (
        <div class="ask" role="group" aria-label={t(s?.down ? 'ask.lowered' : 'ask.question')}>
          <p>
            <b>
              {live.together && <span data-own>{name ?? t('turns.you')}: </span>}
              {t(s?.down ? 'ask.lowered' : 'ask.question')}
            </b>
          </p>
          <div class="answers">
            {LEFT.map((text, k) => (
              <button type="button" key={text} aria-label={leftText(k === 4 ? 5 : k)} onClick={() => answer(k === 4 ? 5 : k)}>
                <i style={{ background: effortColour(k) }} />
                {text}
              </button>
            ))}
          </div>
          <button type="button" class="link centre" onClick={() => answer(null)}>
            {t('ask.skip')}
          </button>
        </div>
      );
    if (!i || !e || !s)
      return (
        <button type="button" class="btn main" onClick={next ? toNext : () => go({ at: 'pick', for: 'workout' })}>
          {next ? t('dock.to', { what: plainName(next.ex) }) : t('pick.title')}
        </button>
      );
    const station = stationOf(live, i.id);
    if (live.together && !l.hold && wayAt(live, station) === 'round') return <Round station={station} />;
    const others = live.together && !next && present(live).find(id => placeOf(live, id).workout.items.some(pending));
    if (s.done && others)
      return (
        <button type="button" class="btn main" onClick={() => update(() => passOn(live, new Set([station])))}>
          {t('turns.to', { name: personOf(placeOf(live, others))?.name ?? t('turns.you') })}
        </button>
      );
    if (s.done)
      return next ? (
        <button type="button" class="btn main" onClick={toNext}>
          {i && pending(i) ? t('dock.next_set') : t('dock.to', { what: plainName(next.ex) })}
        </button>
      ) : (
        <div class="split">
          <button type="button" class="btn main" onClick={end}>
            {t(l.was ? 'save' : 'finish')}
          </button>
          <button type="button" class="btn main quiet" onClick={() => go({ at: 'pick', for: 'workout' })}>
            {t('pick.title')}
          </button>
        </div>
      );
    if (s.kg == null)
      return (
        <button type="button" class="btn main" onClick={() => go({ at: 'keypad', field: 'kg' })}>
          {t('dock.enter_weight')}
        </button>
      );
    const open = waysOf(l, i)
      .flatMap(o => o.sets)
      .filter(q => !q.done && q.kg != null).length;
    if (l.later && !l.was && open > 1)
      return (
        <div class="split">
          <button type="button" class="btn main" onClick={tickAll}>
            {t('dock.all_done', { n: open })}
          </button>
          <button type="button" class="btn main quiet" onClick={tick}>
            {t('dock.this_set')}
          </button>
        </div>
      );
    if (e.timed && !l.hold && !l.later)
      return (
        <div class="split">
          <button
            type="button"
            class="btn main"
            onClick={() => {
              ready();
              update(() => {
                l.hold = { from: Date.now() };
                delete l.rest;
                warmedUp(l);
              });
            }}
          >
            {t('dock.start_hold', { n: s.n })}
          </button>
          <button type="button" class="btn main quiet" onClick={() => finishSet(i, s)}>
            {name ? t('turns.done', { name }) : t('done')}
          </button>
        </div>
      );
    return (
      <button type="button" class="btn main" onClick={() => finishSet(i, s)}>
        {l.hold ? t('stop') : name ? t('turns.done', { name }) : t('done')}
      </button>
    );
  };
  return (
    <div class="dock" aria-disabled={justChanged()} onClickCapture={e => justChanged() && e.stopPropagation()}>
      {l.rest ? (
        <Rest l={l} />
      ) : (
        byHand &&
        i && (
          <button
            type="button"
            class="btn"
            onClick={() => {
              ready();
              rest();
            }}
          >
            {t('rest.start', { time: clock(restSeconds(S, i, l.set) * 1000) })}
          </button>
        )
      )}
      {main()}
    </div>
  );
}
/** One tap for everybody. Somebody without a weight comes first. */
function Round({ station }: { station: string }) {
  const l = S.live!;
  const left = roundsLeft(l, station);
  const blank = blankIn(l, station);
  if (blank)
    return (
      <button type="button" class="btn main" onClick={() => finishRound(station)}>
        {t('turns.weight', { name: personOf(placeOf(l, blank))?.name ?? t('turns.you') })}
      </button>
    );
  return (
    <div class="split">
      <button type="button" class="btn main" onClick={() => finishRound(station)}>
        {t('turns.round_done')}
      </button>
      {left > 1 && (
        <button type="button" class="btn main quiet" onClick={() => finishRound(station, true)}>
          {t('turns.all_rounds', { n: left })}
        </button>
      )}
    </div>
  );
}
function Warm({ l }: { l: Place }) {
  const w = l.workout;
  const m = w.warmup ?? 0;
  const toggle = () => {
    ready();
    update(() => {
      if (l.warm) return warmedUp(l);
      l.warm = { from: Date.now() };
      delete l.rest;
    });
  };
  return (
    <section class="warm">
      <h2>{t('warmup')}</h2>
      {l.warm ? (
        <div class="hold" role="timer">
          <b>
            <Elapsed from={l.warm.from} />
          </b>
          <span>{t('warmup.counts')}</span>
        </div>
      ) : (
        <Stepper
          wide
          text={t('minutes', { n: m })}
          less={t('warmup.less')}
          more={t('warmup.more')}
          onLess={() =>
            update(() => {
              w.warmup = Math.max(0, m - 1);
            })
          }
          onMore={() =>
            update(() => {
              w.warmup = m + 1;
            })
          }
        />
      )}
      {!l.later && (
        <button type="button" class="btn" onClick={toggle}>
          {t(l.warm ? 'warmup.stop' : 'warmup.time')}
        </button>
      )}
    </section>
  );
}
/** Swiping the exercise sideways goes to the next one. */
function swiper() {
  let x = 0;
  let y = 0;
  return {
    onTouchStart: (e: TouchEvent) => {
      const f = e.touches[0]!;
      x = e.touches.length === 1 ? f.clientX : Number.NaN;
      y = f.clientY;
    },
    onTouchEnd: (e: TouchEvent) => {
      const f = e.changedTouches[0]!;
      const dx = f.clientX - x;
      if (Math.abs(dx) > 70 && Math.abs(dx) > 2.5 * Math.abs(f.clientY - y)) beside(dx < 0 ? 1 : -1);
    },
  };
}
export function WorkoutScreen() {
  const live = S.live;
  const l = desk();
  const top = useRef<HTMLElement>(null);
  const swipe = useRef(swiper()).current;
  const item = l?.item;
  const set = l?.set;
  const asking = !!l?.ask;
  useEffect(() => {
    top.current?.scrollTo({ top: 0 });
  }, [item]);
  /** Brings the open set, or the question about the last one, into sight. */
  const bring = () => {
    const b = top.current;
    const on = asking ? b?.querySelector('.sets')?.lastElementChild : b?.querySelector('.sets .on');
    if (!b || !on) return;
    const o = on.getBoundingClientRect();
    const v = b.getBoundingClientRect();
    const by = o.bottom + 8 - v.bottom;
    if (by > 0) b.scrollTop += by;
    else if (o.top < v.top) b.scrollTop -= v.top - o.top + 60;
  };
  useEffect(bring, [item, set, asking, !!l?.rest, live?.together?.turn]);
  useEffect(() => {
    const side = matchMedia('(orientation: landscape)');
    // Not while somebody types: a keyboard makes the room as low as a phone on its side.
    const turned = () => !document.activeElement?.matches('input, textarea') && requestAnimationFrame(bring);
    side.addEventListener('change', turned);
    return () => side.removeEventListener('change', turned);
  });
  if (!l || !live) return null;
  const w = l.workout;
  const i = current(l);
  return (
    <div class="screen workout">
      <header class="bar">
        <IconButton icon="back" label={t('back')} onClick={back} />
        <div class="bar-text">
          <h1>
            <WorkoutName w={w} text={l.was ? t('workout.correct', { name: w.name }) : w.name} />
          </h1>
          <p>
            <button type="button" class="when" aria-label={t('workout.when')} onClick={() => go({ at: 'when' })}>
              {l.later ? (
                `${date(w.start, { day: 'numeric', month: 'short' })} ${time(w.start)}, ${t('minutes', { n: l.later.minutes })}`
              ) : (
                <Since l={l} />
              )}
            </button>
            <button type="button" class="when where" onClick={() => go({ at: 'gyms' })}>
              {gymName(gymNow()) || t('gyms.title')}
            </button>
            {live.together && (
              <button type="button" class="when" onClick={() => go({ at: 'turns' })}>
                {facts(
                  t('turns.people', { n: present(live).length }),
                  live.together.link && t(status === 'on' ? 'sync.short_on' : 'sync.short_off'),
                )}
              </button>
            )}
          </p>
        </div>
        <TellButton />
        <button type="button" class="btn small" onClick={end}>
          {t(l.was ? 'save' : 'finish.short')}
        </button>
      </header>
      <NotSaved />
      <Strip l={l} />
      <main class="scroll" ref={top} {...swipe} onClickCapture={e => justChanged() && e.stopPropagation()}>
        {!l.was && !l.later && !personOf(l) && <WeighLine w={w} />}
        {i ? <Lift l={l} i={i} key={i.id} /> : <Warm l={l} />}
      </main>
      <Dock l={l} i={i} />
    </div>
  );
}
/** Once per barbell lift, then never again. */
function Careful({ l, i }: { l: Place; i: Item }) {
  const e = exercise(i.ex);
  if (e.load !== 'barbell' || l.later || S.settings.careful.includes(baseId(i.ex))) return null;
  return <p class="last">{t(e.needs.some(g => g.includes('rack')) ? 'careful.rack' : 'careful.bar')}</p>;
}
function Lift({ l, i }: { l: Place; i: Item }) {
  const e = exercise(i.ex);
  const partners = group(l.workout, i).filter(o => o !== i);
  const live = S.live!;
  const person = personOf(l);
  // The owner's notes are about the owner.
  const note = person ? undefined : noteOf(i.ex);
  const station = stationOf(live, i.id);
  const round = !!live.together && wayAt(live, station) === 'round';
  const [shown, show] = useState('');
  const lack = l.was ? [] : missing(e, here());
  const sub = lack.length ? substitutes(e, here())[0] : undefined;
  const what = nameOf(i.ex);
  const said = i.coach ? '' : saidIn(l.workout.template, i.ex, live.said);
  const open = waysOf(l, i)
    .flatMap(o => o.sets)
    .filter(s => !s.done);
  const how = howOf(i, i.sets[l.set]);
  const [taking, take] = useState(false);
  return (
    <div class="lift">
      <div class="lift-head">
        <div class="lift-name">
          <button type="button" onClick={() => go({ at: 'exercise', ex: i.ex, down: !!i.sets[l.set]?.down })}>
            <h2>{plainName(i.ex)}</h2>
            <InEnglish ex={i.ex} />
          </button>
        </div>
        <IconButton icon="more" label={t('more_for', { what })} onClick={() => go({ at: 'more' })} />
      </div>
      <div class="acts">
        <VariantButton i={i} how={how} />
        <button type="button" class="btn small" onClick={() => go({ at: 'pick', for: 'workout', swap: i.id })}>
          <Icon name="swap" />
          {t('swap')}
        </button>
      </div>
      {!l.ask && !l.hold && <UsedWays l={l} i={i} how={how} />}
      {lack.length > 0 && (
        <div class="warn tip">
          <p>{t('missing', { parts: list(lack.map(partName)) })}</p>
          {sub && (
            <button type="button" class="btn small" onClick={() => swap(i.id, sub.id)}>
              {t('use_instead', { what: plainName(sub.id) })}
              <PracticeToo ex={sub.id} />
            </button>
          )}
          {taking ? (
            <Take groups={lacking(e.needs)} onTaken={() => take(false)} />
          ) : (
            <button type="button" class="btn small" onClick={() => take(true)}>
              {t('take.is_here')}
            </button>
          )}
        </div>
      )}
      {isToday(l) && <HurtsMark ex={i.ex} item={i.id} />}
      {partners.length > 0 && <p class="super">{t('superset_with', { what: list(partners.map(o => plainName(o.ex))) })}</p>}
      {note && (
        <button type="button" class="note" data-own onClick={() => go({ at: 'note', ex: i.ex })}>
          {note}
        </button>
      )}
      {(i.target || i.coach || said) && (
        <button type="button" class="advice" onClick={() => go({ at: 'target' })}>
          {i.target && (
            <span>
              {t('target.is', {
                target: targetText(
                  i.ex,
                  i.target,
                  i.sets.every(s => s.down),
                ),
              })}
            </span>
          )}
          {i.coach && <span>{t('coach.says', { text: i.coach })}</span>}
          {said && <span>{t('said', { text: said })}</span>}
        </button>
      )}
      <Careful l={l} i={i} />
      {live.together ? (
        <>
          <Ways station={station} />
          {round && !shown && <PlatesHint station={station} />}
          <Lanes station={station} open={shown} setOpen={show}>
            <Tip l={l} i={i} brief={lack.length > 0} />
            <Sets l={l} i={i} />
          </Lanes>
        </>
      ) : (
        <>
          <Tip l={l} i={i} brief={lack.length > 0 || !!easier()} />
          <Sets l={l} i={i} />
        </>
      )}
      {!l.ask && !l.hold && !live.together && !l.was && !l.later && (
        <button type="button" class="link" onClick={() => go({ at: 'turns' })}>
          {t('turns')}
        </button>
      )}
      {!l.ask && !l.hold && (!round || !!shown) && (
        <div class="set-actions">
          {!l.later && !live.together && open.length > 1 && open.every(s => s.kg != null) && (
            <button type="button" class="btn small" onClick={tickAll}>
              <Icon name="check" />
              {t('all_done')}
            </button>
          )}
          <button type="button" class="btn small" onClick={() => addSet()}>
            <Icon name="plus" />
            {t('add_set')}
          </button>
          {!e.timed && e.load !== 'body' && e.load !== 'band' && (
            <button type="button" class="btn small" onClick={() => addSet(true)}>
              <Icon name="plus" />
              {t('drop_set')}
            </button>
          )}
          {!note && !person && (
            <button type="button" class="btn small" onClick={() => go({ at: 'note', ex: i.ex })}>
              <Icon name="plus" />
              {t('note')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
