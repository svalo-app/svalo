import { useEffect, useState } from 'preact/hooks';
import MUSCLES from '../../../body-viewer/data/muscles.json';
import { workoutColours } from '../body/colours';
import { Bars, Figure, Legend, MuscleUse } from '../body/Figure';
import { Flat } from '../body/Flat';
import { SendCard } from '../exchange/IntervalsScreen';
import { ShareButton } from '../exchange/ShareSheet';
import { exercise } from '../exercises/exercises';
import { InEnglish } from '../exercises/InEnglish';
import { Kettlebell } from '../face/Kettlebell';
import { NO_GYM } from '../gym/gym';
import { Learn } from '../gym/Learn';
import { CoachLine } from '../hurts/CoachLine';
import { change, date, day, facts, locale, num, t, upper } from '../i18n/i18n';
import { gymName, muscleName, nameOf } from '../i18n/names';
import { go, tab } from '../shared/nav';
import { useOpened } from '../shared/nav-context';
import { best, history, musclesIn, S, samples, update, workIn } from '../shared/store';
import { Bar, IconButton, TellButton } from '../shared/ui';
import { leftLong, minutes, setsText } from '../shared/words';
import { TrainedAlong } from '../together/BuddiesScreen';
import { addToWorkout, correct, deleteWorkout, plan, planAgain, repeat } from '../workout/actions';
import { changed } from '../workout/busy-week';
import { P } from '../workout/effort.js';
import { doneSets, planOf } from '../workout/plan';
import { WorkoutName } from '../workout/Rename';
import { mostFirst } from '../workout/score';
import type { Workout } from '../workout/types';
import { WeighLine } from '../workout/WeighLine';
import { type Against, against, better, moved } from './against';
import { MadeUpNote } from './MadeUpScreen';

/** Monday first, in the person's language. 1 January 2024 was a Monday. */
const weekdays = () =>
  Array.from({ length: 7 }, (_, k) => new Date(2024, 0, 1 + k).toLocaleDateString(locale(), { weekday: 'short' }));

const HOUR = 36e5;
let opens = 0;
/** Months from this one to the one of a moment, 0 or less. */
const monthsTo = (at: number) => {
  const [d, now] = [new Date(at), new Date()];
  return Math.min(0, (d.getFullYear() - now.getFullYear()) * 12 + d.getMonth() - now.getMonth());
};
/** The history opens once with the month of this moment. */
export function openAt(at: number) {
  opens = monthsTo(at);
}
export function HistoryScreen() {
  const [m, set] = useState(() => opens);
  useEffect(() => {
    opens = 0;
  }, []);
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + m, 1);
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const at = (n: number, hour = 18) => new Date(first.getFullYear(), first.getMonth(), n, hour).getTime();
  const all = history().filter(w => {
    const d = new Date(w.start);
    return d.getFullYear() === first.getFullYear() && d.getMonth() === first.getMonth();
  });
  // On the first days of a month everything done before would look lost.
  const before = all.length ? undefined : history().find(w => w.start < first.getTime());
  const name = (n: number) => date(at(n), { day: 'numeric', month: 'long' });
  const cell = (n: number) => {
    const w = all.filter(o => new Date(o.start).getDate() === n);
    const today = m === 0 && n === now.getDate();
    const future = m === 0 && n > now.getDate();
    if (w.length)
      return (
        <button
          type="button"
          key={n}
          class={`on${today ? ' today' : ''}${w[0]!.sample ? ' made-up' : ''}`}
          aria-label={`${name(n)}, ${w.map(o => o.name).join(', ')}`}
          onClick={() => go({ at: 'past', id: w[0]!.id })}
        >
          {n}
        </button>
      );
    if (future || S.live)
      return (
        <b key={n} class={today ? 'today' : ''}>
          {n}
        </b>
      );
    // An empty day is where a forgotten training gets written down.
    return (
      <button
        type="button"
        key={n}
        class={today ? 'today' : ''}
        aria-label={t('history.fill_in', { day: name(n) })}
        // Shortly after midnight an hour ago was the day before.
        onClick={() => plan({ on: Math.max(at(n, 0), Math.min(at(n), Date.now() - HOUR)) })}
      >
        {n}
      </button>
    );
  };
  return (
    <div class="screen">
      <header class="bar tabbed">
        <h1>{upper(first.toLocaleDateString(locale(), { month: 'long', year: 'numeric' }))}</h1>
        <TellButton />
        <IconButton icon="back" label={t('history.earlier')} onClick={() => set(m - 1)} />
        <IconButton icon="next" label={t('history.later')} onClick={() => set(Math.min(0, m + 1))} />
      </header>
      <main class="scroll pad">
        <MadeUpNote />
        <div class="cal">
          {weekdays().map(d => (
            <span key={d}>{d}</span>
          ))}
          {Array.from({ length: lead }, (_, k) => (
            <i key={`x${k}`} />
          ))}
          {Array.from({ length: days }, (_, k) => cell(k + 1))}
        </div>
        {all.length ? (
          <ul class={samples() ? 'rows made-up' : 'rows'}>
            {all.map(w => (
              <li key={w.id}>
                <Did w={w} />
              </li>
            ))}
          </ul>
        ) : (
          <>
            <Kettlebell place="empty" />
            <p class="empty">{t('history.empty')}</p>
            {before && (
              <button type="button" class="btn" onClick={() => set(monthsTo(before.start))}>
                {upper(date(before.start, { month: 'long', year: 'numeric' }))}
              </button>
            )}
          </>
        )}
        {S.trash.length > 0 && (
          <button type="button" class="link centre" onClick={() => go({ at: 'trash' })}>
            {t('data.deleted')}
          </button>
        )}
      </main>
    </div>
  );
}

/** One workout in the list: which muscles, how long, and whether anything went better. */
function Did({ w }: { w: Workout }) {
  const opened = useOpened();
  best(); // keeps the scores of the muscles up to date
  const sets = musclesIn(w);
  const most = Object.keys(MUSCLES.groups)
    .map((m): [string, number] => [m, sets[m] ?? 0])
    .filter(([, n]) => n >= 0.5)
    .sort(mostFirst(workIn(w)))
    .slice(0, 3)
    .map(([m]) => m);
  const { up, of } = better(w);
  return (
    <button type="button" class="row-main did" aria-current={opened('past', w.id)} onClick={() => go({ at: 'past', id: w.id })}>
      <Flat colours={workoutColours(sets)} />
      <span>
        <b>{w.name}</b>
        <small>
          {[
            date(w.start, { weekday: 'short', day: 'numeric', month: 'short' }),
            minutes(w),
            t('count.sets', { n: doneSets(w) }),
            w.sample ? t('made_up') : '',
          ]
            .filter(Boolean)
            .join(', ')}
        </small>
        {most.length > 0 && <small>{upper(most.map(muscleName).join(', '))}</small>}
        {up > 0 && <small class="up">{t('history.better', { n: up, of })}</small>}
      </span>
    </button>
  );
}
function Facts({ w }: { w: Workout }) {
  const { up, of } = better(w);
  const kg = Math.round(moved(w));
  const long = Math.max(1, Math.round(((w.end ?? w.start) - w.start) / 6e4));
  const sets = doneSets(w);
  return (
    <ul class="did-facts">
      <li>
        <b>{num(long)}</b> {t('did.minutes', { n: long })}
      </li>
      <li>
        <b>{num(sets)}</b> {t('did.sets', { n: sets })}
      </li>
      {kg > 0 && (
        <li>
          <b>{num(kg)}</b> {t('did.kg')}
        </li>
      )}
      {of > 0 && (
        <li>
          <b class={up ? 'up' : ''}>{`${num(up)}/${num(of)}`}</b> {t('did.better')}
        </li>
      )}
    </ul>
  );
}
/** "+3.6%", "+1 rep" or "same". What went lower is told only to those who asked for it. */
function verdict(ex: string, { says, percent, more }: Against): string {
  if (!says || (says === 'down' && !S.settings.lower)) return '';
  if (says === 'same') return t('did.same');
  if (percent) return change(percent, 1);
  return `${more > 0 ? '+' : '−'}${t(exercise(ex).timed ? 'amount.seconds' : 'amount.reps', { n: Math.abs(more) })}`;
}
function Work({ w }: { w: Workout }) {
  const all = against(w);
  return (
    <ul class="rows did-work">
      {w.items.map((i, k) => {
        const end = i.sets.at(-1);
        const was = all[k];
        const said = was ? verdict(i.ex, was) : '';
        return (
          <li key={i.id}>
            <button type="button" class="row-main" onClick={() => go({ at: 'exercise', ex: i.ex })}>
              <b>{nameOf(i.ex)}</b>
              <InEnglish ex={i.ex} />
              <small>{facts(setsText(i), end?.rir != null && leftLong(end.rir))}</small>
              {was && <small>{t('did.before', { day: day(was.at), sets: setsText(was.item) })}</small>}
            </button>
            {/* With a weight on the belt, the body's own could be worked out from the percentage. */}
            {said && (
              <span class={was!.says === 'up' ? 'up' : 'dim'} data-own={exercise(i.ex).load === 'body' || undefined}>
                {said}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
function MuscleMap({ w }: { w: Workout }) {
  best(); // keeps the scores of the muscles up to date
  const [sel, pick] = useState<string | null>(null);
  const toggle = (g: string | null) => pick(g === sel ? null : g);
  const sets = musclesIn(w);
  const c = workoutColours(sets);
  const v = sel ? (sets[sel] ?? 0) : 0;
  return (
    <>
      <div class="stage short">
        <Figure
          legend
          effort={c}
          selected={sel}
          onTap={toggle}
          caption={v >= 0.05 ? t('body.hard_sets', { n: Math.round(v * 10) / 10 }) : t('body.not_trained')}
          label={t('history.picture')}
        />
        <div class="stage-foot">
          <Legend full={P.sessionFull} unit={t('body.unit')} />
        </div>
      </div>
      <div class="pad">
        <MuscleUse of={sel} />
        <Bars sets={sets} colours={c} limit={6} order={mostFirst(workIn(w))} selected={sel} onPick={toggle} />
      </div>
    </>
  );
}
export function PastScreen({ id }: { id: string }) {
  const w = history().find(o => o.id === id);
  if (!w)
    return (
      <div class="screen">
        <Bar title={t('plan.unnamed')} />
        <main class="scroll pad">
          <p class="empty">{t('history.gone')}</p>
        </main>
      </div>
    );
  const at = w.gym ?? NO_GYM.id;
  const where = S.gyms.find(g => g.id === at);
  const gym = S.gyms.length > 1 ? (where ? gymName(where) : t(at === NO_GYM.id ? 'gym.other' : 'gym.deleted')) : '';
  const busy = !!S.live;
  return (
    <div class="screen">
      <Bar
        title={w.sample ? w.name : <WorkoutName w={w} id={id} />}
        sub={[
          day(w.start, true),
          minutes(w),
          w.warmup ? t('history.warmup', { n: w.warmup }) : '',
          gym,
          w.sample ? t('made_up') : '',
        ]
          .filter(Boolean)
          .join(', ')}
      >
        <ShareButton w={w} />
        {!w.sample && !busy && (
          <button type="button" class="btn small" onClick={() => correct(w)}>
            {t('edit')}
          </button>
        )}
      </Bar>
      <main class="scroll">
        <CoachLine w={w} />
        <MuscleMap w={w} />
        <SendCard w={w} where="past" />
        <div class="pad">
          <Facts w={w} />
          <Work w={w} />
          {!w.sample && (
            <div class="pair">
              <button type="button" class="btn" onClick={() => go({ at: 'nameTemplate', id })}>
                {t('template.save_as')}
              </button>
              <button type="button" class="btn" onClick={() => go({ at: 'send', past: id })}>
                {t('send')}
              </button>
            </div>
          )}
          {!w.sample && (
            <button type="button" class="link danger" onClick={() => deleteWorkout(id)}>
              {t('history.delete')}
            </button>
          )}
        </div>
      </main>
      {!w.sample && (
        <div class="dock">
          <button type="button" class="btn main" onClick={() => (busy ? addToWorkout(planAgain(w)) : repeat(w))}>
            {t(busy ? 'home.add_to_this' : 'history.repeat')}
          </button>
        </div>
      )}
    </div>
  );
}
export function SummaryScreen({ id }: { id: string }) {
  const w = S.mine.find(o => o.id === id);
  const [answered, set] = useState('');
  if (!w) return null;
  const from = S.templates.find(o => o.id === w.template);
  const ask = from && !answered && changed(w, from);
  const refresh = () => {
    update(s => {
      s.templates = s.templates.map(o => (o === from ? { ...o, items: planOf(w) } : o));
    });
    set(t('summary.updated', { name: from!.name }));
  };
  return (
    <div class="screen">
      <header class="bar tabbed">
        <div class="bar-text">
          <h1>
            <WorkoutName w={w} id={id} text={t('summary.saved', { name: w.name })} />
          </h1>
          <p>
            {[minutes(w), t('count.sets', { n: doneSets(w) }), w.warmup ? t('history.warmup', { n: w.warmup }) : '']
              .filter(Boolean)
              .join(', ')}
          </p>
        </div>
        <TellButton />
        <ShareButton w={w} />
      </header>
      <main class="scroll">
        <WeighLine w={w} after />
        <CoachLine w={w} />
        {ask && (
          <section class="question">
            <h2>{t('summary.differs', { name: from.name })}</h2>
            <div class="stack">
              <button type="button" class="btn wide" onClick={() => set(t('summary.left'))}>
                {t('summary.just_today')}
              </button>
              <button type="button" class="btn wide" onClick={refresh}>
                {t('summary.update', { name: from.name })}
              </button>
              <button type="button" class="btn wide" onClick={() => go({ at: 'nameTemplate', id })}>
                {t('template.save_as')}
              </button>
            </div>
          </section>
        )}
        {answered && <p class="pad dim">{answered}</p>}
        <Learn g={S.gyms.find(g => g.id === w.gym)} workouts={[w]} />
        <TrainedAlong w={w} />
        <SendCard w={w} where="summary" />
        <MuscleMap w={w} />
        <div class="pad">
          <Facts w={w} />
          <Work w={w} />
          <div class="pair">
            {!from && (
              <button type="button" class="btn" onClick={() => go({ at: 'nameTemplate', id })}>
                {t('template.save_as')}
              </button>
            )}
            <button type="button" class="btn" onClick={() => correct(w)}>
              {t('edit')}
            </button>
          </div>
        </div>
      </main>
      <div class="dock">
        <button type="button" class="btn main" onClick={() => tab('home')}>
          {t('close')}
        </button>
      </div>
    </div>
  );
}
