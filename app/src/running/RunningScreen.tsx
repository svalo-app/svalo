// Runs beside the lifting: the usual week, single runs, a race, and the one note before a leg workout.
import { useState } from 'preact/hooks';
import type { Key } from '../i18n/i18n';
import { date, facts, locale, t, upper } from '../i18n/i18n';
import { close, closeInto, go, replace, routes } from '../shared/nav';
import { type Draft, logged, S, say, update } from '../shared/store';
import { Bar, Icon, IconButton, Line, Radio, Sheet, Switch } from '../shared/ui';
import { fillPlan, fromTemplate, plan, start } from '../workout/actions';
import { inTurn } from '../workout/next-template';
import { halfLegs, legSets, withoutLegs } from './legs';
import {
  dayOf,
  daysTo,
  ENOUGH,
  KINDS,
  legDays,
  MATTERS,
  type Marks,
  type Matters,
  type Near,
  noonIn,
  noonOf,
  raceAsks,
  weekdayOf,
} from './rule';
import {
  addRun,
  asked,
  changeRun,
  dropRun,
  isRunning,
  moveRun,
  near,
  raceFirst,
  raceOver,
  runLater,
  setMatters,
  setRace,
  setRunning,
  setUsual,
  tiredNow,
} from './runs';

const WEEKDAYS = ['1', '2', '3', '4', '5', '6', '7'];
/** 1 January 2024 was a Monday. */
const weekdayName = (day: string, weekday: 'long' | 'short' = 'long') =>
  new Date(2024, 0, Number(day)).toLocaleDateString(locale(), { weekday });
const KNOWN = [...KINDS, 'race'] as const;
const kindName = (r: Marks) => {
  const kind = KNOWN.find(k => k === r.kind);
  return t(kind === 'race' && r.far ? 'run.race_far' : kind ? `run.${kind}` : 'run');
};
/** "Easy run · downhill", for lists. */
const runName = (r: Marks) => facts(kindName(r), r.down && t('run.down'));
/** "on Sunday". Czech needs another form for each day, so they are whole entries. */
function onDay(at: number, now = Date.now()): string {
  const days = daysTo(at, now);
  if (Math.abs(days) > 6) return date(at, { day: 'numeric', month: 'short' });
  if (days >= -1 && days <= 1) return t((['day.yesterday', 'day.today', 'day.tomorrow'] as const)[days + 1]!);
  return t(`day.on_${weekdayOf(at)}` as Key);
}
function untilDay(at: number, now = Date.now()): string {
  const days = daysTo(at, now);
  if (days < 1) return t('day.until_later');
  if (days === 1) return t('day.until_tomorrow');
  return days > 6
    ? t('day.until_date', { date: date(at, { day: 'numeric', month: 'long' }) })
    : t(`day.until_${weekdayOf(at)}` as Key);
}
/** "Long run yesterday" */
const runWhen = (r: Near) => t('running.when', { run: kindName(r), day: onDay(r.at) });

/** "Long run yesterday. Legs may be tired until Tuesday." or what lifting could still come before, or what comes next. */
function nowLine(): string {
  const now = Date.now();
  const tired = tiredNow(now);
  if (tired) return t('running.tired', { run: runWhen(tired.run), until: untilDay(tired.until) });
  const later = runLater(now);
  if (later) return t('running.lift_first', { run: runWhen(later) });
  const next = near(now).find(r => r.at > now);
  return next ? runWhen(next) : '';
}
/** On Home while it is switched on. A run is two taps away. */
export function RunningRow() {
  if (!isRunning()) return null;
  return (
    <div class="gym-line run">
      <button type="button" class="row-main" onClick={() => go({ at: 'running' })}>
        <b>{t('running')}</b>
        <small>{nowLine() || t('running.nothing')}</small>
      </button>
      <IconButton icon="plus" label={t('running.add')} onClick={() => go({ at: 'run' })} />
    </div>
  );
}
/** Asks once before a race and once after it. What matters more changes only with a tap here. */
export function RaceCard() {
  const r = S.settings.running;
  const what = isRunning() ? raceAsks(r, Date.now()) : null;
  if (!what) return null;
  const over = what === 'over';
  return (
    <section class="card">
      <b>{over ? t('race.over') : t('race.in', { n: daysTo(noonOf(r.race!.day), Date.now()) })}</b>
      <p>{over ? t('race.back_ask', { what: t(`matters.${r.race!.back!}`) }) : t('race.ask')}</p>
      <div class="stack">
        <button type="button" class="btn wide" onClick={() => (over ? raceOver(true) : raceFirst(true))}>
          {over ? t('race.back', { what: t(`matters.${r.race!.back!}`) }) : t('race.first')}
        </button>
        <button type="button" class="btn wide quiet" onClick={() => (over ? raceOver(false) : raceFirst(false))}>
          {t(over ? 'race.stay_running' : 'race.leave')}
        </button>
      </div>
    </section>
  );
}

/** Days before and after today in the list. */
const [LISTED_BEFORE, LISTED_AFTER] = [-3, 7];
export function RunningScreen() {
  const r = S.settings.running;
  return (
    <div class="screen">
      <Bar title={t('running')} />
      <main class="scroll pad settings">
        <Switch
          label={t('running.use')}
          on={r.on}
          set={v =>
            setRunning(o => {
              o.on = v;
            })
          }
        />
        <p class="dim">{t('running.what')}</p>
        {r.on && <Runs />}
      </main>
    </div>
  );
}
function Runs() {
  const r = S.settings.running;
  const now = Date.now();
  const list = near(now, LISTED_BEFORE, LISTED_AFTER);
  const tired = tiredNow(now);
  const any = Object.keys(r.week).length > 0;
  const good = legDays(r);
  return (
    <>
      <RaceCard />
      <section>
        <h2>{t('running.near')}</h2>
        {tired && <p>{t('running.tired', { run: runWhen(tired.run), until: untilDay(tired.until) })}</p>}
        {list.length > 0 && (
          <ul class="rows">
            {list.map(o => (
              <li key={o.id}>
                <button type="button" class="row-main" onClick={() => go({ at: 'run', id: o.id })}>
                  <b>{runName(o)}</b>
                  <small>{facts(upper(onDay(o.at)), o.assumed && o.kind !== 'race' && t('running.as_usual'))}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" class="btn" onClick={() => go({ at: 'run' })}>
          <Icon name="plus" />
          {t('running.add')}
        </button>
      </section>
      <section>
        <h2>{t('running.usual')}</h2>
        <div class="lines">
          {WEEKDAYS.map(d => (
            <Line
              key={d}
              label={upper(weekdayName(d))}
              value={r.week[d] && runName(r.week[d])}
              onClick={() => go({ at: 'usual', day: d })}
            />
          ))}
        </div>
        {any && (
          <p>
            {good.days.length
              ? t(good.sure ? 'running.leg_days' : 'running.leg_days_maybe', {
                  days: good.days.map(d => weekdayName(d, 'short')).join(', '),
                })
              : t('running.no_leg_days')}
          </p>
        )}
      </section>
      <section>
        <h2>{t('matters')}</h2>
        <Radio<Matters>
          ours
          label={t('matters')}
          value={r.matters}
          options={MATTERS.map(m => ({ id: m, name: t(`matters.${m}`), sub: t(`matters.${m}_what`) }))}
          onPick={setMatters}
        />
      </section>
      <RaceField />
    </>
  );
}
function RaceField() {
  const { race } = S.settings.running;
  const today = dayOf(Date.now());
  const day = race && race.day >= today ? race.day : '';
  return (
    <section>
      <h2>{t('run.race')}</h2>
      {!day && <p class="dim">{t('race.none')}</p>}
      <div class="range two">
        <input
          type="date"
          value={day}
          min={today}
          aria-label={t('race.day')}
          onChange={e => {
            const v = e.currentTarget.value;
            // Half a date, while it is typed, is empty too: only the button takes the race away.
            if (v >= today) setRace(v, !!race?.far);
          }}
        />
        {day && <IconButton icon="close" label={t('race.remove')} onClick={() => setRace(null, false)} />}
      </div>
      {day && <Switch label={t('run.race_far')} on={!!race!.far} set={v => setRace(day, v)} />}
    </section>
  );
}

const KIND_ROWS: Marks[] = [...KINDS.map(kind => ({ kind })), { kind: 'race' }, { kind: 'race', far: true }];
const sameKind = (a: Marks, b: Marks) => a.kind === b.kind && (a.kind !== 'race' || !a.far === !b.far);
const noteFor = (r: Marks) => (KINDS.some(k => k === r.kind) ? t(`run.${r.kind as (typeof KINDS)[number]}_what`) : '');
/** A tap on the kind saves a new run. A run that is there already changes with each tap. */
export function RunSheet({ id }: { id?: string | undefined }) {
  const now = Date.now();
  const [found] = useState(() => near(now).find(r => r.id === id) ?? S.runs.find(r => r.id === id));
  const [day, setDay] = useState(dayOf(found?.at ?? now));
  const [down, setDown] = useState(!!found?.down);
  // It may have been assumed when the sheet opened, and be saved by the first tap.
  const r: Near | undefined = found && (S.runs.find(o => o.id === found.id) ?? found);
  const days = Array.from({ length: LISTED_AFTER - LISTED_BEFORE + 1 }, (_, k) => noonIn(LISTED_BEFORE + k, now));
  return (
    <Sheet title={r ? runWhen(r) : t('running.add')}>
      <div class="chips" role="group" aria-label={t('run.day')}>
        {days.map(at => (
          <button
            type="button"
            key={at}
            aria-pressed={dayOf(at) === day}
            onClick={() => {
              setDay(dayOf(at));
              if (r && dayOf(r.at) !== dayOf(at)) moveRun(r, dayOf(at));
            }}
          >
            {upper(Math.abs(daysTo(at, now)) < 2 ? onDay(at) : date(at, { weekday: 'short', day: 'numeric' }))}
          </button>
        ))}
      </div>
      <Switch
        label={t('run.down_much')}
        on={down}
        set={v => {
          setDown(v);
          if (r) changeRun(r, { down: v });
        }}
      />
      <div class="menu">
        {KIND_ROWS.map(k => (
          <button
            type="button"
            key={k.kind + (k.far ?? '')}
            aria-current={r && sameKind(k, r)}
            onClick={() => {
              if (r) return changeRun(r, { kind: k.kind, far: !!k.far });
              addRun(day, { ...k, ...(down ? { down: true } : {}) });
              close();
            }}
          >
            {runName(k)}
            {noteFor(k) && <small>{noteFor(k)}</small>}
          </button>
        ))}
      </div>
      {r && (
        <button
          type="button"
          class={r.usual ? 'btn wide' : 'btn wide danger'}
          onClick={() => {
            close();
            dropRun(r);
          }}
        >
          {t(!r.usual ? 'delete' : r.at > now ? 'run.off' : 'run.was_not')}
        </button>
      )}
    </Sheet>
  );
}
/** What is usually run on one weekday. */
export function UsualSheet({ day }: { day: string }) {
  const u = S.settings.running.week[day];
  return (
    <Sheet title={upper(weekdayName(day))}>
      <Radio
        ours
        label={t('running.usual')}
        value={u?.kind ?? ''}
        options={[
          { id: '', name: t('run.no') },
          ...KINDS.map(k => ({ id: k as string, name: runName({ kind: k }), sub: noteFor({ kind: k }) })),
        ]}
        onPick={k => setUsual(day, k ? { ...u, kind: k } : null)}
      />
      {u && (
        <Switch
          label={t('run.down_much')}
          on={!!u.down}
          set={v => setUsual(day, { kind: u.kind, ...(v ? { down: true } : {}) })}
        />
      )}
    </Sheet>
  );
}

/** Before a leg workout close to a run: says why, and leaves the choice. Closing it starts nothing. */
export function LegsSheet() {
  const a = asked;
  if (!a) return null;
  const { draft, why, run } = a;
  const begin = (items = draft.items) => {
    const d: Draft = { ...draft, items };
    // The plan has done its job, also when fewer sets of it are started.
    if (S.draft === draft)
      update(s => {
        s.draft = d;
      });
    start(d, false, true);
  };
  const rest = withoutLegs(draft.items);
  const other = inTurn(
    S.templates.filter(o => o.items.length > 0 && legSets(o.items) < ENOUGH),
    o => logged().find(w => w.template === o.id)?.start,
    Date.now(),
  )[0];
  /** Another workout in the place of this one, which can still be changed. */
  const instead = () => {
    if (rest.length > 1) return begin(rest);
    const planning = routes.at(-2)?.at === 'plan';
    if (other && planning) {
      close();
      fillPlan(fromTemplate(other));
      return say(t('plan.replaced'), () => {
        update(s => {
          s.draft = draft;
        });
      });
    }
    if (other) return plan(fromTemplate(other));
    if (planning) closeInto({ at: 'muscles' });
    else replace({ at: 'muscles' });
  };
  return (
    <Sheet
      title={why === 'race' && daysTo(run.at, Date.now()) > 0 ? t('race.in', { n: daysTo(run.at, Date.now()) }) : runWhen(run)}
    >
      <p>{why === 'after' ? t('legs.after', { until: untilDay(tiredNow()?.until ?? Date.now()) }) : t(`legs.${why}`)}</p>
      <div class="stack">
        <button type="button" class="btn wide" onClick={instead}>
          {rest.length > 1 ? t('legs.without') : other ? t('legs.other', { name: other.name }) : t('legs.upper')}
        </button>
        <button type="button" class="btn wide" onClick={() => begin(halfLegs(draft.items))}>
          {t('legs.half')}
        </button>
        <button type="button" class="btn wide" onClick={() => begin()}>
          {t('legs.as_planned')}
        </button>
        {run.assumed && (
          <button
            type="button"
            class="link centre"
            onClick={() => {
              dropRun(run);
              start(draft, false, true);
            }}
          >
            {t(run.at > Date.now() ? 'run.off' : 'run.was_not')}
          </button>
        )}
      </div>
    </Sheet>
  );
}
