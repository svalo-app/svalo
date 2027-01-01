// What a plan would do: the muscles it works, and what is still missing for the goals after it, or in a usual week with all templates. Nothing here changes a plan.
import { useState } from 'preact/hooks';
import MUSCLES from '../../../body-viewer/data/muscles.json';
import { workoutColours } from '../body/colours';
import { Flat } from '../body/Flat';
import { realWeek } from '../history/periods';
import { num, t } from '../i18n/i18n';
import { muscleName } from '../i18n/names';
import { go } from '../shared/nav';
import { focusNow, logged, S, update } from '../shared/store';
import { Bar, Icon, More, Seg, Stepper } from '../shared/ui';
import { type Desk, templateOf } from '../workout/actions';
import { mostFirst } from '../workout/score';
import type { Template } from '../workout/types';
import { isSet } from './focus';
import { GoalBars, Plenty } from './GoalBars';
import {
  added,
  inWords,
  MOST_TIMES,
  missing,
  ofMark,
  parts,
  planned,
  plannedWork,
  plenty,
  reached,
  type Sets,
  times,
  timesOf,
} from './week';

const ALL = Object.keys(MUSCLES.groups);
/** Muscles named on the card in a plan. */
const NAMED = 3;
type Of = 'after' | 'week';

/** The templates of a usual week. The one that is open counts as it stands on the screen. */
function usual(desk: Desk) {
  const d = S[desk]!;
  const open = templateOf(d);
  const work = planned(d);
  const rows = S.templates.map(o => ({
    o: o as Template | null,
    name: o.id === open ? d.name || o.name : o.name,
    n: o.id === open ? Math.max(1, timesOf(o, logged())) : timesOf(o, logged()),
    sets:
      o.id === open
        ? work
        : planned({ items: o.items, ...(o.begin ? { begin: o.begin } : {}), goal: { kind: 'template', id: o.id } }),
  }));
  if (!open || !rows.some(r => r.o?.id === open)) rows.push({ o: null, name: d.name || t('goals.this_plan'), n: 1, sets: work });
  // What is done in a week stands on top.
  return rows.sort((a, b) => Number(b.n > 0) - Number(a.n > 0));
}
/** Where a plan starts from, and what it adds. */
function ahead(desk: Desk, of: Of): { from: Sets; plus: Sets; rows: ReturnType<typeof usual>; atOnce: Sets } {
  if (of === 'after') {
    const plus = planned(S[desk]!);
    return { from: realWeek(), plus, rows: [], atOnce: plus };
  }
  const rows = usual(desk);
  const atOnce: Sets = {};
  for (const r of rows) if (r.n) for (const [m, v] of Object.entries(r.sets)) atOnce[m] = Math.max(atOnce[m] ?? 0, v);
  return { from: {}, plus: added(...rows.map(r => times(r.sets, r.n))), rows, atOnce };
}
/** A plan for today is judged by the days before it, a template by the week it is part of. */
const begins = (desk: Desk): Of => (desk === 'draft' && !S.draft?.goal ? 'after' : 'week');

/** In a plan: the body as it would look after it, and what is still missing then. */
export function AheadCard({ desk }: { desk: Desk }) {
  const d = S[desk]!;
  // A client has goals of their own, and a day in the past is no plan.
  if (!d.items.length || d.goal?.kind === 'client' || d.on != null) return null;
  const work = planned(d);
  const f = focusNow();
  const { from, plus } = isSet(f) ? ahead(desk, begins(desk)) : { from: {}, plus: work };
  const left = parts(added(from, plus), f, ALL).filter(p => !reached(p));
  const most = Object.entries(work)
    .sort(mostFirst(plannedWork(d)))
    .slice(0, NAMED);
  return (
    <button type="button" class="card-row ahead" onClick={() => go({ at: 'ahead', desk })}>
      <Flat colours={workoutColours(work)} how="planned" />
      <span class="row-main">
        <b>{t(!isSet(f) ? 'goals.what_adds' : begins(desk) === 'after' ? 'goals.after' : 'goals.week')}</b>
        {isSet(f) ? (
          <>
            <small>{left.length ? t('goals.still') : t('goals.all_reached')}</small>
            {left.slice(0, NAMED).map(p => (
              <span key={p.muscle}>
                {muscleName(p.muscle)} <b>{(f.easy ? inWords : ofMark)(p.sets, p.mark)}</b>
              </span>
            ))}
          </>
        ) : (
          most.map(([m, v]) => (
            <span key={m}>
              {muscleName(m)} <b>{num(v, 1)}</b>
            </span>
          ))
        )}
      </span>
      <Icon name="next" />
    </button>
  );
}

export function AheadScreen({ desk }: { desk: Desk }) {
  const [of, set] = useState<Of>(begins(desk));
  const d = S[desk];
  if (!d) return null;
  const f = focusNow();
  const { from, plus, rows, atOnce } = ahead(desk, of);
  const total = added(from, plus);
  // The order is that of the whole, the bar shows both parts of it.
  const all = parts(total, f, ALL).map(p => ({ ...p, sets: from[p.muscle] ?? 0 }));
  const done = (p: (typeof all)[number]) => reached({ ...p, sets: total[p.muscle] ?? 0 });
  const much = all.filter(p => done(p) && plenty({ ...p, sets: total[p.muscle] ?? 0 }, atOnce));
  const enough = all.filter(p => done(p) && !much.includes(p));
  const say = (o: Template, n: number) =>
    update(s => {
      s.templates = s.templates.map(q => (q.id === o.id ? { ...q, times: n } : q));
    });
  return (
    <div class="screen">
      <Bar title={t('goals.what_adds')} sub={d.name} />
      <main class="scroll pad">
        <Seg
          label={t('goals.span')}
          value={of}
          options={[
            ['after', t('goals.after')],
            ['week', t('goals.week')],
          ]}
          onPick={set}
        />
        <div class="ahead-bodies">
          <figure>
            <Flat colours={workoutColours(planned(d))} how="planned" />
            <figcaption>{t('goals.this_plan')}</figcaption>
          </figure>
          {isSet(f) && (
            <figure>
              <Flat colours={missing(parts(total, f, ALL))} how="missing" />
              <figcaption>{t('goals.still')}</figcaption>
            </figure>
          )}
        </div>
        {isSet(f) ? (
          <>
            <div class="split-row">
              <h2>{t(all.every(done) ? 'goals.reached' : 'goals.still')}</h2>
              <small class="ahead-key">
                {of === 'after' && (
                  <span>
                    <i />
                    {t('goals.done')}
                  </span>
                )}
                <span>
                  <i class="planned" />
                  {t('goals.planned')}
                </span>
              </small>
            </div>
            <GoalBars of={all.filter(p => !done(p))} plus={plus} />
            {enough.length > 0 && !all.every(done) && <h3>{t('goals.reached')}</h3>}
            <GoalBars of={enough} plus={plus} />
            <Plenty of={much} plus={plus} />
          </>
        ) : (
          <>
            <ul class="card from">
              {Object.entries(total)
                .filter(([, v]) => v >= 0.05)
                .sort(mostFirst(plannedWork(d)))
                .map(([m, v]) => (
                  <li key={m}>
                    <span>{muscleName(m)}</span>
                    <b>{num(v, 1)}</b>
                  </li>
                ))}
            </ul>
            <button type="button" class="btn" onClick={() => go({ at: 'focus' })}>
              <Icon name="target" />
              {t('focus.title')}
            </button>
          </>
        )}
        {of === 'week' && (
          <section>
            <h2>{t('goals.week_is')}</h2>
            <ul class="rows">
              {rows.map(({ o, name, n }) => (
                <li key={o?.id ?? ''} class="week-row">
                  <b>{name}</b>
                  {o ? (
                    <Stepper
                      text={t('goals.times', { n: num(n) })}
                      less={t('goals.times_less', { name })}
                      more={t('goals.times_more', { name })}
                      noLess={n === 0}
                      onLess={() => say(o, n - 1)}
                      onMore={() => say(o, Math.min(MOST_TIMES, n + 1))}
                    />
                  ) : (
                    <span>{t('goals.times', { n: num(n) })}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        <More label={t('goals.how')}>
          {of === 'week' && <p>{t('goals.times_how')}</p>}
          <p>{t('goals.count')}</p>
          {isSet(f) && <p>{t(f.easy ? 'goals.easy_marks' : 'focus.marks')}</p>}
        </More>
      </main>
    </div>
  );
}
