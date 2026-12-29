// What a coach sees of a client's training: the last time under each exercise of a plan, and every time of one exercise.
// Only with the client's switch "Sees your past workouts"; coaching.ts gives nothing out without it.

import { exercise, record } from '../exercises/exercises';
import { InEnglish } from '../exercises/InEnglish';
import { Progress, type Whose } from '../exercises/Progress';
import { baseId } from '../exercises/versions';
import { NO_GYM } from '../gym/gym';
import { day, facts, t } from '../i18n/i18n';
import { nameOf, plainName, versionName } from '../i18n/names';
import { go } from '../shared/nav';
import { redraw } from '../shared/store';
import { Bar, Icon } from '../shared/ui';
import { leftOver, setsText } from '../shared/words';
import type { Item, Workout } from '../workout/types';
import { clients, lastOf, loadPast, pastOf, timesOf } from './coaching';
import { useBusy } from './waits';

const did = (i: Item) => facts(setsText(i), leftOver(i));
const clientOf = (id: string) => clients().find(c => c.id === id);

/** The exercises of one workout. A tap shows every time of that exercise. */
export const PastWork = ({ client, w }: { client: string; w: Workout }) => (
  <ul class="plain">
    {w.items.map(i => (
      <li key={i.id}>
        <button type="button" onClick={() => go({ at: 'times', client, ex: i.ex })}>
          <b>{nameOf(i.ex)}</b>
          <InEnglish ex={i.ex} />
          <span>{did(i)}</span>
        </button>
      </li>
    ))}
  </ul>
);
/** Above a client's plan: why no last weights stand in it. */
export const NoPast = ({ client }: { client: string }) =>
  clientOf(client)?.history === false ? <p class="dim">{t('coach.no_last')}</p> : null;

/** Under an exercise in a client's plan. Theirs, not the coach's, so a report covers it. */
export function LastTime({ client, ex }: { client: string; ex: string }) {
  const past = pastOf(client);
  if (!past) return null;
  const last = lastOf(client, ex);
  if (!last) return <small class="last-time">{t(past.more ? 'coach.not_lately' : 'last.first')}</small>;
  const other = record(last.item.ex) !== record(ex) && (versionName(last.item.ex) || t('variant.usual'));
  const left = leftOver(last.item);
  return (
    <button type="button" class="last-time" data-own onClick={() => go({ at: 'times', client, ex })}>
      <b>{t('last.when', { day: day(last.at) })}</b> {facts(other, setsText(last.item))}
      {left && (
        <>
          {' '}
          · <span>{left}</span>
        </>
      )}
      <Icon name="next" />
    </button>
  );
}
/** What the chart may use. Without the body weight a lifted body with extra weight or help would only look stronger or weaker: then no chart. */
export function chartOf(client: string, ex: string): Whose | null {
  const times = timesOf(client, ex);
  const workouts = times.map(o => o.w);
  const lifted = exercise(ex).load === 'body';
  const body = lifted && workouts.every(w => w.bodyKg != null);
  if (lifted && !body && times.some(o => o.items.some(i => i.sets.some(q => q.kg)))) return null;
  return { workouts, gym: workouts[0]?.gym ?? NO_GYM.id, body };
}
export function TimesScreen({ client, ex }: { client: string; ex: string }) {
  const [busy, run] = useBusy();
  const c = clientOf(client);
  if (!c) return null;
  const past = pastOf(client);
  const times = timesOf(client, ex);
  const chart = chartOf(client, ex);
  return (
    <div class="screen">
      <Bar title={plainName(baseId(ex))} sub={c.name} />
      <main class="scroll pad">
        {!past && <p class="dim">{t('coach.no_history')}</p>}
        {past && !times.length && <p class="dim">{t(past.more ? 'coach.not_lately' : 'exercise.never')}</p>}
        {chart && times.length > 1 && <Progress ex={ex} of={chart} />}
        <ul class="plain">
          {times.map(({ w, items }) => (
            <li key={w.id} class="time">
              <b>{day(w.start)}</b>
              {items.map(i => (
                <span key={i.id}>{versionName(i.ex) ? `${versionName(i.ex)}: ${did(i)}` : did(i)}</span>
              ))}
            </li>
          ))}
        </ul>
        {past?.more && (
          <button type="button" class="btn" disabled={busy} onClick={() => run(() => loadPast(client, true).then(redraw))}>
            {t('show_more')}
          </button>
        )}
      </main>
    </div>
  );
}
