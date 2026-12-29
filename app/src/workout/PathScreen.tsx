// The path to a first pull-up: switching it on, its page, today's part and the first try.

import { Fragment } from 'preact';
import { useState } from 'preact/hooks';
import { exercise } from '../exercises/exercises';
import { InEnglish } from '../exercises/InEnglish';
import { baseId } from '../exercises/versions';
import { tired } from '../history/periods';
import { day, list, t } from '../i18n/i18n';
import { nameOf, plainName } from '../i18n/names';
import { BodyWeight } from '../settings/BodyWeight';
import { back, go, replace } from '../shared/nav';
import { here, logged, S, update } from '../shared/store';
import { Bar, IconButton, More, Radio, Sheet, Switch } from '../shared/ui';
import { personOf } from '../together/turns';
import { addPart, type Desk, instead, notToday, plan, tryNow } from './actions';
import {
  CHIN,
  chinDone,
  firstFree,
  goalOf,
  isFree,
  isOn,
  PATHS,
  type Part,
  type Path,
  partOf,
  type Step,
  standing,
  withChin,
} from './path';
import type { Item, Place, WorkSet } from './types';
import { bodyIn, bodyKnown } from './weight';

const STEPS: Step[] = [1, 2, 3];
/** The texts of the last step, which can be a chin-up, a pull-up, or a pull-up after the chin-up. */
const LAST = { chin: 'chin', only: '3', after: '4' } as const;
const last = (p: Path) => LAST[!p.via ? 'only' : goalOf(p, logged()) === CHIN ? 'chin' : 'after'];
const named = (p: Path, n: Step) => t(`path.step_${n === 3 ? last(p) : n}`);
const forChin = (p: Path) => goalOf(p, logged()) === CHIN;
/** The path that is switched on, for this exercise or for any. */
export const myPath = (ex?: string): Path | null => {
  const p = S.settings.path;
  return isOn(p, logged()) && (!ex || [p.ex, goalOf(p, logged())].includes(baseId(ex))) ? p : null;
};
/** Without a known weight, help on a machine says nothing about how close somebody is. */
const weighed = () => logged().map(w => ({ ...w, bodyKg: bodyKnown ? bodyIn(w) : 0 }));
const stand = (p: Path) => standing(p, weighed(), 0, Date.now(), S.settings.notToday);
const today = (p: Path) => partOf(p, stand(p), logged(), here(), S.settings.bands);
const setPath = (p: Path) =>
  update(s => {
    s.settings.path = p;
  });

const open = (ex: string, how: typeof go) => how(myPath(ex) ? { at: 'path' } : { at: 'pathStart', ex: baseId(ex) });
/** On the exercise's page: the way in while there is no free one yet, then the path, then the day of the first one. */
export function PathLine({ ex }: { ex: string }) {
  const id = baseId(ex);
  const p = S.settings.path;
  if (id === CHIN && p?.via && !p.off) {
    const chin = chinDone(p, logged());
    if (chin)
      return (
        <p>
          <b>{t('path.first_chin')}</b> {day(chin.start, true)}
        </p>
      );
    return myPath(id) ? <PathLink ex={id} /> : null;
  }
  if (!PATHS.includes(id)) return null;
  const first = firstFree(id, logged());
  if (p?.ex === id && !p.off && first && !myPath(id))
    return (
      <p>
        <b>{t('path.first')}</b> {day(first.start, true)}
      </p>
    );
  if (first && !myPath(id)) return null;
  return <PathLink ex={id} />;
}
const PathLink = ({ ex }: { ex: string }) => (
  <button type="button" class="link" onClick={() => open(ex, go)}>
    {t('path.title')}
  </button>
);
/** Among the easier ways it is always there, also for somebody who has done one before. */
export const PathButton = ({ ex }: { ex: string }) =>
  PATHS.includes(baseId(ex)) ? (
    <button type="button" onClick={() => open(ex, replace)}>
      {t('path.title')}
    </button>
  ) : null;

/** On Home while the path is on, with the step somebody is at. */
export function PathRow() {
  const p = myPath();
  if (!p) return null;
  return (
    <button type="button" class="row-main" onClick={() => go({ at: 'path' })}>
      <b>{t('path.plan')}</b>
      <small>{named(p, stand(p).step)}</small>
    </button>
  );
}

/** A choice, never set for somebody who is on the path already. */
const ChinFirst = ({ on, set }: { on: boolean; set: (on: boolean) => void }) => (
  <>
    <Switch label={t('path.chin')} on={on} set={set} />
    <p class="dim">{t('path.chin_why')}</p>
  </>
);

export function PathStartSheet({ ex }: { ex: string }) {
  // Whoever has done a chin-up before needs none on the way.
  const [chin, setChin] = useState(() => !firstFree(CHIN, logged()));
  const blank: Path = { ex, from: Date.now(), ...(chin ? { via: CHIN } : {}) };
  // What the log says, which changes with the body weight below, until the person picks an answer.
  const shown = stand(blank).step;
  const [picked, set] = useState<Step | null>(null);
  const step = picked ?? shown;
  const start = () => {
    // Only what differs from the log is saved, and from then on the log counts anew.
    setPath(step === shown ? blank : { ...blank, step, at: blank.from });
    replace({ at: 'path' });
  };
  return (
    <Sheet title={t('path.title')}>
      <h3>{t('path.where')}</h3>
      <Radio
        ours
        label={t('path.where')}
        value={String(step)}
        options={STEPS.map(n => ({ id: String(n), name: t(`path.answer_${n}`) }))}
        onPick={v => set(Number(v) as Step)}
      />
      <ChinFirst on={chin} set={setChin} />
      <h3>{t('path.weigh')}</h3>
      <BodyWeight />
      <p class="dim">{t('path.weigh_why')}</p>
      <button type="button" class="btn main" onClick={start}>
        {t('path.on')}
      </button>
    </Sheet>
  );
}

const partText = (p: Part) => {
  const chin = baseId(p.ex) === CHIN;
  const n = p.n?.[0] ?? 30;
  const text = t(p.kind === 'hang' ? 'path.sets_hang' : p.kind === 'negatives' ? 'path.sets_down' : 'path.sets', {
    sets: p.sets,
    n,
    to: p.n?.[1] ?? n,
  });
  return p.first ? t(chin ? 'path.first_one_chin' : 'path.first_one', { rest: text }) : text;
};
const Parts = ({ parts, remove }: { parts: Part[]; remove?: (p: Part) => void }) => (
  <ul class="parts">
    {parts.map(p => (
      <li key={p.ex}>
        <button type="button" class="row-main" onClick={() => go({ at: 'exercise', ex: p.ex, down: p.kind === 'negatives' })}>
          <b>{nameOf(p.ex)}</b>
          <InEnglish ex={p.ex} />
          <small>{partText(p)}</small>
        </button>
        {remove && <IconButton icon="close" label={t('remove_what', { what: nameOf(p.ex) })} onClick={() => remove(p)} />}
      </li>
    ))}
  </ul>
);
const NoBar = () => <p class="dim">{t('path.no_bar')}</p>;

export function PathScreen() {
  const p = myPath();
  if (!p)
    return (
      <div class="screen">
        <Bar title={t('path.title')} />
        <main class="scroll pad">
          <p class="dim">{t('path.none')}</p>
        </main>
      </div>
    );
  const now = stand(p);
  const { parts, noBar } = today(p);
  const chin = chinDone(p, logged());
  const live = S.live && !S.live.was ? S.live : null;
  const use = () => {
    if (live) {
      addPart('workout', parts);
      return replace({ at: 'workout' });
    }
    plan({ name: t('path.plan') });
    addPart('draft', parts);
  };
  return (
    <div class="screen">
      <Bar title={t('path.title')} />
      <main class="scroll pad path">
        {now.weeks != null && <p>{t('path.break', { n: now.weeks })}</p>}
        <ol>
          {STEPS.map(n => (
            <Fragment key={n}>
              {n === 3 && chin && (
                <li class="card">
                  <h3>{t('path.step_chin')}</h3>
                  <p class="dim">{day(chin.start, true)}</p>
                </li>
              )}
              <li class="card" aria-current={n === now.step ? 'step' : undefined}>
                <h3>{named(p, n)}</h3>
                {n === now.step ? (
                  <>
                    <p class="dim">{t(`path.what_${n === 3 ? last(p) : n}`)}</p>
                    <Parts parts={parts} />
                    {noBar && <NoBar />}
                    <button type="button" class="btn main" onClick={use}>
                      {t(live ? 'path.add' : 'path.plan_it')}
                    </button>
                  </>
                ) : (
                  <button type="button" class="link" onClick={() => setPath({ ...p, step: n, at: Date.now() })}>
                    {t('path.go')}
                  </button>
                )}
              </li>
            </Fragment>
          ))}
          {forChin(p) && (
            <li class="card">
              <h3>{t('path.step_4')}</h3>
              <p class="dim">{t('path.after')}</p>
            </li>
          )}
        </ol>
        {!chin && (!!p.via || !firstFree(CHIN, logged())) && (
          <ChinFirst on={!!p.via} set={on => setPath(withChin(p, on, weighed(), 0, Date.now()))} />
        )}
        <p class="dim">{t('path.stop')}</p>
        <More label={t('path.long')}>
          <p>{t('path.days')}</p>
          <p>{t('path.long_answer')}</p>
        </More>
        <button
          type="button"
          class="link centre"
          onClick={() => {
            setPath({ ...p, off: true });
            back();
          }}
        >
          {t('path.off')}
        </button>
      </main>
    </div>
  );
}

/** On top of the list when something is added to a workout or a plan. */
export function TodaysPart({ to }: { to: Desk | 'workout' }) {
  const [gone, setGone] = useState<string[]>([]);
  const [swap, setSwap] = useState(false);
  const p = myPath();
  if (!p || (to === 'workout' && S.live?.was)) return null;
  const items = to === 'workout' ? (S.live?.workout.items ?? []) : (S[to]?.items ?? []);
  const { parts, noBar } = today(p);
  const mine = parts.filter(o => !gone.includes(o.ex) && !items.some(i => i.ex === o.ex));
  if (!mine.length) return null;
  const pulls = mine.some(o => o.kind === 'help' || o.kind === 'negatives');
  const out = pulls ? instead(to, parts, p.ex) : [];
  const late = Object.keys(exercise(p.ex).muscles)[0]!;
  return (
    <section class="card path">
      <h3>{t('path.today')}</h3>
      {tired().has(late) && <p class="dim">{t('path.tired')}</p>}
      <Parts parts={mine} remove={o => setGone([...gone, o.ex])} />
      {noBar && <NoBar />}
      {out.length > 0 && (
        <Switch label={t('path.instead', { what: list(out.map(k => plainName(items[k]!.ex))) })} on={swap} set={setSwap} />
      )}
      <button
        type="button"
        class="btn"
        onClick={() => {
          addPart(to, mine, swap ? out : []);
          back();
        }}
      >
        {t('pick.add', { n: mine.length })}
      </button>
    </section>
  );
}

/** What could be tried today, in the place of the usual tip. */
export function pathTip(l: Place, i: Item) {
  const p = !personOf(l) && !l.was && !l.later ? myPath(i.ex) : null;
  if (!p || i.sets.some(s => s.done)) return null;
  const { offer } = stand(p);
  if (!offer) return null;
  const { items } = l.workout;
  const goal = goalOf(p, logged());
  // Taken already, in this exercise or in another one.
  const taken = items.some(o => isFree(o.ex, goal) && o.sets.some(s => (offer.kind === 'try' ? !s.down && s.n === 1 : s.down)));
  if (taken) return null;
  return (
    <div class="tip">
      <p>
        <b>{t(offer.kind !== 'try' ? 'path.lower' : goal === CHIN ? 'path.try_chin' : 'path.try')}</b>{' '}
        {offer.by !== 'you' && t(`path.by_${offer.by}`)}
      </p>
      <button type="button" class="btn small" onClick={() => tryNow(l, i, offer.kind, goal)}>
        {t('tip.use')}
      </button>
      {offer.kind === 'try' && (
        <button type="button" class="link" onClick={() => notToday(l)}>
          {t('path.not_today')}
        </button>
      )}
    </div>
  );
}
/** Under the first try itself. */
export function NotToday({ l, i, s }: { l: Place; i: Item; s: WorkSet }) {
  if (s.done || s.down || s.n !== 1 || l.was || l.later || personOf(l)) return null;
  const p = myPath(i.ex);
  if (!p || !isFree(i.ex, goalOf(p, logged()))) return null;
  return (
    <button type="button" class="link" onClick={() => notToday(l, i, s)}>
      {t('path.not_today')}
    </button>
  );
}
