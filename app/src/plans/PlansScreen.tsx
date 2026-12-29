// Plans by goal: pick goals, days and minutes, change the week that comes out, save it as ordinary templates.

import { useMemo, useState } from 'preact/hooks';
import { exercise } from '../exercises/exercises';
import { InEnglish } from '../exercises/InEnglish';
import { PracticeToo } from '../exercises/Practice';
import { baseId } from '../exercises/versions';
import { missing, substitutes } from '../gym/gym';
import { list, num, t } from '../i18n/i18n';
import { muscleName, nameOf, partName, plainName, versionName } from '../i18n/names';
import { close, go } from '../shared/nav';
import { here, S, say, update } from '../shared/store';
import { Bar, Icon, More, Seg } from '../shared/ui';
import { targetText } from '../shared/words';
import {
  belowMark,
  helps,
  letter,
  type Move,
  minutesOf,
  mostDays,
  moveOf,
  nothingFor,
  planFor,
  templatesOf,
  type Week,
  weekSets,
} from './build';
import { fitted, USUAL } from './fit';
import { clashesOf, KINDS, type Kind, marksOf } from './goals';
import { fitsHere, kitForPlans, OnlyHere } from './OnlyHere';

const DAYS = [1, 2, 3, 4];
const MINUTES = [45, 60, 75, 90];
const MOST_GOALS = 3;
const MOST_SETS = 10;
const SWAPS = 5;
/** Hard sets at the end of the bars. */
const FULL = 14;

interface Wish {
  kinds: Kind[];
  days: number;
  minutes: number;
  /** The week as the person changed it. Without it the plan is worked out anew for each gym. */
  week?: Week;
}
/** Kept while the app is open, so that a look at an exercise loses nothing. Never saved. */
let last: Wish | null = null;
/** It starts with the goals somebody already has. */
const first = (): Wish => {
  const mine = S.settings.focus?.kinds.slice(0, MOST_GOALS) ?? [];
  return { kinds: mine.length ? mine : ['health'], days: 2, minutes: 60 };
};
const goalNames = (kinds: Kind[]) => kinds.map(k => t(`goal.${k}`)).join(' + ');

export function PlansScreen() {
  const [wish, set] = useState(() => last ?? first());
  const [day, setDay] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const { kinds, days, minutes } = wish;
  const kit = kitForPlans();
  const key = JSON.stringify([kinds, days, minutes, kit]);
  // The key holds everything the plan depends on.
  const made = useMemo(
    () => ({ week: planFor(kinds, { days, minutes, kit }), help: helps(kinds, { days, minutes, kit }) }),
    [key],
  );
  const week = wish.week ?? made.week;
  const at = Math.min(day, week.length - 1);

  const put = (w: Wish) => {
    last = w;
    set(w);
    setOpen(null);
  };
  /** Another wish makes a new plan. What was changed by hand can be brought back. */
  const ask = (w: Partial<Wish>) => {
    const { week: mine, ...rest } = wish;
    put({ ...rest, ...w });
    if (mine) say(t('plans.anew'), () => bring(wish));
  };
  const bring = (w: Wish) => {
    put(w);
  };
  const toggle = (k: Kind) => {
    const next = kinds.includes(k) ? kinds.filter(o => o !== k) : [...kinds, k];
    if (next.length) ask({ kinds: next });
  };
  const edit = (f: (items: Move[]) => void, said?: string) => {
    const next = structuredClone(week);
    f(next[at]!);
    put({ ...wish, week: next });
    if (said) say(said, () => bring(wish));
  };
  /** A plan that was changed by hand, or made for another gym, is not made anew: only what is missing here is swapped. */
  const fit = () => {
    const days = week.map(d => fitted(d, here()));
    put({
      ...wish,
      week: days.map((d, n) =>
        d.items.map((i, k) => {
          const was = week[n]![k]!;
          return i.ex === was.ex ? i : { ...i, instead: was.instead ?? was.ex };
        }),
      ),
    });
    say(
      t('plans.fitted', {
        n: new Set(week.flatMap((d, n) => d.filter((i, k) => i.ex !== days[n]!.items[k]!.ex).map(i => i.ex))).size,
      }),
      () => bring(wish),
    );
  };
  const templates = templatesOf(week, goalNames(kinds));
  const save = () => {
    const ids = new Set(templates.map(o => o.id));
    update(s => {
      s.templates = [...s.templates, ...templates];
    });
    close();
    say(t('plans.saved', { n: templates.length }), () => {
      update(s => {
        s.templates = s.templates.filter(o => !ids.has(o.id));
      });
    });
  };
  return (
    <div class="screen">
      <Bar title={t('plans')} />
      <main class="scroll pad plans">
        <section>
          <div class="chips" role="group" aria-label={t('plans.goals')}>
            {KINDS.map(k => (
              <button
                type="button"
                key={k}
                aria-pressed={kinds.includes(k)}
                disabled={!kinds.includes(k) && kinds.length >= MOST_GOALS}
                onClick={() => toggle(k)}
              >
                {/* Which one is first, as soon as it matters. */}
                {kinds.length > 1 && kinds.includes(k) && <i>{num(kinds.indexOf(k) + 1)}</i>}
                {t(`goal.${k}`)}
              </button>
            ))}
          </div>
          <p class="dim">{t('plans.most_goals', { n: MOST_GOALS })}</p>
        </section>
        <section>
          <h3>{t('plans.days')}</h3>
          <Seg label={t('plans.days')} value={days} options={DAYS.map(n => [n, num(n)])} onPick={n => ask({ days: n })} />
          <h3>{t('plans.minutes')}</h3>
          <Seg
            label={t('plans.minutes')}
            value={minutes}
            options={MINUTES.map(n => [n, num(n)])}
            onPick={n => ask({ minutes: n })}
          />
          <OnlyHere />
        </section>
        <section>
          <Fewer kinds={kinds} days={days} filled={week.length} />
          <Fits week={week} nothing={wish.week || !fitsHere() ? [] : nothingFor(kinds, kit)} onFit={fit} />
          <Seg
            label={t('plans.workout')}
            value={at}
            options={week.map((d, k) => [k, `${letter(k)}, ${t('plans.min', { n: minutesOf(d) })}`])}
            onPick={k => {
              setDay(k);
              setOpen(null);
            }}
          />
          <ul class="rows">
            {week[at]!.map((i, k) => (
              <Row
                key={i.ex}
                i={i}
                day={week[at]!}
                open={open === i.ex}
                onOpen={() => setOpen(open === i.ex ? null : i.ex)}
                onSets={by =>
                  edit(d => {
                    d[k]!.sets += by;
                  })
                }
                onSwap={ex =>
                  edit(
                    d => {
                      // A hold cannot take over reps, nor the other way round.
                      d[k] =
                        exercise(ex).timed === exercise(i.ex).timed
                          ? { ex, sets: i.sets, target: i.target }
                          : moveOf(ex, i.sets, USUAL);
                    },
                    t('undo.swapped', { what: nameOf(i.ex), to: nameOf(ex) }),
                  )
                }
                onRemove={() => edit(d => d.splice(k, 1), t('undo.removed', { what: nameOf(i.ex) }))}
              />
            ))}
          </ul>
        </section>
        <Marks week={week} kinds={kinds} help={wish.week ? [] : made.help} />
        {clashesOf(kinds).map(c => (
          <p key={c.text} class="note">
            {t(`plans.clash_${c.text}`)} <small>{t(c.studies ? 'plans.studies' : 'plans.ours')}</small>
          </p>
        ))}
        <More label={t('plans.made')}>
          <p>{t('plans.marks')}</p>
          <p>{t('plans.about')}</p>
        </More>
      </main>
      <div class="dock">
        <button type="button" class="btn main" onClick={save}>
          {t('plans.save', { n: templates.length })}
        </button>
      </div>
    </div>
  );
}
/** Why there are fewer workouts than asked for. */
function Fewer({ kinds, days, filled }: { kinds: Kind[]; days: number; filled: number }) {
  if (days <= filled) return null;
  return <p class="note">{t(days > mostDays(kinds) ? 'plans.enough_days' : 'plans.few_parts', { n: filled })}</p>;
}
/** What the gym has to do with this plan. */
function Fits({ week, nothing, onFit }: { week: Week; nothing: string[]; onFit: () => void }) {
  const all = week.flat();
  const lack = all.filter(i => missing(exercise(i.ex), here()).length);
  const fits = week.map(d => fitted(d, here()));
  const can = fits.some(f => f.swapped);
  // Left as it is even after a swap: a hand-made plan loses nothing unasked.
  const none = [
    ...new Set(fits.flatMap(f => f.items.filter(i => missing(exercise(i.ex), here()).length).map(i => plainName(i.ex)))),
  ];
  const swapped = new Set(all.filter(i => i.instead).map(i => i.instead)).size;
  return (
    <>
      {lack.length > 0 ? (
        <div class="note">
          <p>{t('home.not_here', { n: new Set(lack.map(i => i.ex)).size })}</p>
          {none.length > 0 && <p>{t('plans.none_close', { what: list(none) })}</p>}
          {can && (
            <button type="button" class="btn small" onClick={onFit}>
              {t('plans.fit')}
            </button>
          )}
        </div>
      ) : (
        fitsHere() && <p>{swapped ? t('plans.swapped', { n: swapped }) : t('plans.fits')}</p>
      )}
      {nothing.length > 0 && <p class="note">{t('plans.nothing', { what: list(nothing.map(plainName)) })}</p>}
    </>
  );
}
function Row({
  i,
  day,
  open,
  onOpen,
  onSets,
  onSwap,
  onRemove,
}: {
  i: Move;
  day: Move[];
  open: boolean;
  onOpen: () => void;
  onSets: (by: 1 | -1) => void;
  onSwap: (ex: string) => void;
  onRemove: () => void;
}) {
  const e = exercise(i.ex);
  const what = nameOf(i.ex);
  const lack = missing(e, here());
  const swaps = open ? substitutes(e, here()).filter(o => !day.some(q => q.ex === o.id)) : [];
  return (
    <li class={open ? 'open' : ''}>
      <button type="button" class="row-main" aria-expanded={open} onClick={onOpen}>
        <b>{plainName(i.ex)}</b>
        <InEnglish ex={i.ex} />
        {versionName(i.ex) && <small>{versionName(i.ex)}</small>}
        <small>{targetText(i.ex, i.target)}</small>
        {i.instead && baseId(i.instead) !== baseId(i.ex) && <small>{t('plans.instead', { what: plainName(i.instead) })}</small>}
        {lack.length > 0 && <small class="warn-text">{t('missing', { parts: list(lack.map(partName)) })}</small>}
      </button>
      <div class="stepper">
        <button type="button" aria-label={t('plan.set_less', { what })} disabled={i.sets <= 1} onClick={() => onSets(-1)}>
          <Icon name="minus" />
        </button>
        <span>{t('count.sets', { n: i.sets })}</span>
        <button type="button" aria-label={t('plan.set_more', { what })} disabled={i.sets >= MOST_SETS} onClick={() => onSets(1)}>
          <Icon name="plus" />
        </button>
      </div>
      {open && (
        <div class="chips">
          {swaps.slice(0, SWAPS).map(o => (
            <button type="button" key={o.id} aria-label={t('use_instead', { what: nameOf(o.id) })} onClick={() => onSwap(o.id)}>
              <Icon name="swap" />
              {nameOf(o.id)}
              <PracticeToo ex={o.id} />
            </button>
          ))}
          <button type="button" onClick={() => go({ at: 'exercise', ex: i.ex })}>
            {t('plans.look')}
          </button>
          <button type="button" disabled={day.length < 2} onClick={onRemove}>
            <Icon name="close" />
            {t('remove_what', { what: plainName(i.ex) })}
          </button>
        </div>
      )}
    </li>
  );
}
/** What the week adds up to, beside what the goals ask for. */
function Marks({ week, kinds, help }: { week: Week; kinds: Kind[]; help: ReturnType<typeof helps> }) {
  const sets = weekSets(week);
  const marks = Object.entries(marksOf(kinds)).sort((a, b) => b[1] - a[1] || (sets[b[0]] ?? 0) - (sets[a[0]] ?? 0));
  const below = belowMark(week, kinds);
  return (
    <section>
      <h3>{t('plans.week')}</h3>
      <div class="bars">
        {marks.map(([m, mark]) => {
          const n = sets[m] ?? 0;
          return (
            <div key={m}>
              <span>{muscleName(m)}</span>
              <span class="track">
                <em style={{ left: `${(100 * mark) / FULL}%` }} />
                <i class={below.includes(m) ? 'under' : ''} style={{ width: `${Math.min(100, (100 * n) / FULL)}%` }} />
              </span>
              <b>{num(n, 1)}</b>
            </div>
          );
        })}
      </div>
      <p>
        {below.length ? t('plans.below', { n: below.length, all: marks.length }) : t('plans.all_reach')}
        {help.map(h => ` ${t(`plans.more_${h.what}`, { n: h.left })}`)}
      </p>
    </section>
  );
}
