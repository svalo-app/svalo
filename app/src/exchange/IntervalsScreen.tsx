// intervals.icu: connecting, and the question after a workout. Nothing is sent before it was shown and tapped.
import { useEffect, useState } from 'preact/hooks';
import { HOME } from '../config';
import { date, day, facts, t, time } from '../i18n/i18n';
import { go, routes } from '../shared/nav';
import { S, say } from '../shared/store';
import { Bar, Icon, Line } from '../shared/ui';
import { attempt, signedIn, signInFor, undecided } from '../sync/account';
import { serverNow } from '../sync/address';
import { useBusy } from '../sync/waits';
import type { Workout } from '../workout/types';
import { type Activity, countSets, strengthOf, THERE } from './intervals';
import {
  best,
  changedSince,
  connect,
  connected,
  decline,
  declined,
  disconnect,
  foundFor,
  late,
  link,
  look,
  lookBack,
  mayConnect,
  offered,
  recent,
  send,
  sendable,
  sendNew,
  sentOf,
  strange,
  takeBack,
  undecline,
  waiting,
} from './intervals-link';

export const NAME = 'intervals.icu';
/** In the settings, beside the files of other apps. Not there while this app is not registered at intervals.icu. */
export const IntervalsLine = () =>
  offered() && !undecided() ? (
    <Line
      icon="timer"
      label={NAME}
      sub={t('intervals.short')}
      value={t(connected() ? 'on' : 'off')}
      onClick={() => go({ at: 'intervals' })}
    />
  ) : null;
/** Back from their sign-in in the browser. */
export const whenBack = (after: Promise<boolean>) =>
  void attempt(async () => {
    if (!(await after)) return;
    // Connected again from a workout: that one is still on the screen, and asks now.
    if (!['intervals', 'past', 'summary'].includes(routes.at(-1)!.at)) go({ at: 'intervals' });
    say(t('intervals.connected'));
  });

const name = (address: string) => address.replace(/^https?:\/\//, '');
export function IntervalsScreen() {
  const l = connected();
  const may = mayConnect();
  const [busy, run] = useBusy();
  return (
    <div class="screen">
      <Bar title={NAME} />
      <main class="scroll pad settings">
        {l ? (
          <>
            <section>
              <h2>{t('intervals.connected')}</h2>
              {l.name && <p data-own>{l.name}</p>}
              <p class="dim">{t('intervals.asks')}</p>
            </section>
            <First />
          </>
        ) : may !== 'yes' ? (
          <section>
            <h2>{t('intervals.first')}</h2>
            <p>{t('intervals.official', { host: name(HOME) })}</p>
            {may === 'elsewhere' && (
              <p class="dim">
                {t('intervals.elsewhere')} <span data-own>{name(serverNow())}</span>
              </p>
            )}
            {!signedIn() && (
              <button type="button" class="btn main" onClick={() => signInFor('intervals')}>
                {t('intervals.sign_in')}
              </button>
            )}
            <p class="dim">{t('intervals.then')}</p>
          </section>
        ) : (
          <section>
            <p>{t('intervals.what')}</p>
            {link()?.out && <p class="warn">{t('error.intervals_out')}</p>}
            <ol class="steps">
              <li>{t('intervals.step_go')}</li>
              <li>{t('intervals.step_allow')}</li>
              <li>{t('intervals.step_add')}</li>
            </ol>
            <button type="button" class="btn main" disabled={busy} onClick={() => run(connect)}>
              {t('intervals.connect')}
            </button>
            <p class="dim">{t('intervals.watch')}</p>
          </section>
        )}
        <section class="lines">
          <Line label={t('intervals.info')} onClick={() => go({ at: 'intervalsInfo' })} />
        </section>
        {l && (
          <button
            type="button"
            class="btn wide danger"
            onClick={() => {
              disconnect();
              say(t('intervals.disconnected'));
            }}
          >
            {t('intervals.disconnect')}
          </button>
        )}
      </main>
    </div>
  );
}
/** Their page where a watch is connected. */
const WatchThere = () => (
  <button type="button" class="btn main" onClick={() => void window.open(`${THERE}/settings`, '_blank')}>
    {t('intervals.watch_there')}
  </button>
);
/** Something to do right away: the newest workout that fits an activity there, and then the others. */
function First() {
  const [busy, run] = useBusy();
  const [id, setId] = useState('');
  const [looked, setLooked] = useState(false);
  const again = () => run(() => lookBack().finally(() => setLooked(true)));
  useEffect(again, []);
  const all = recent();
  const picked = id && S.mine.find(w => w.id === id && !declined(w));
  const w = picked || (looked && !busy ? best(all) : undefined);
  // It stays when it was sent, with the way to take it back.
  useEffect(() => {
    if (w && w.id !== id) setId(w.id);
  }, [w?.id]);
  const others = all.filter(o => o.id !== w?.id);
  return (
    <>
      {w ? (
        sentOf(w) ? (
          <Done w={w} />
        ) : (
          <Question key={w.id} w={w} where="first" />
        )
      ) : all.length === 0 ? null : busy || !looked ? (
        <p>{t('intervals.looking')}</p>
      ) : (
        <section>
          <p>{t(all.some(foundFor) ? 'intervals.nothing_fits' : 'intervals.not_looked')}</p>
          {all.some(foundFor) && <WatchThere />}
          <button type="button" class="btn" onClick={again}>
            {t('intervals.look')}
          </button>
        </section>
      )}
      {others.length > 0 && (
        <section>
          <h2>{t(w ? 'intervals.others' : 'intervals.left')}</h2>
          <div class="lines">
            {others.map(o => (
              <Line key={o.id} label={o.name} value={day(o.start)} onClick={() => setId(o.id)} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}
/** What goes there, what the permission allows, and whom to ask. */
export function IntervalsInfoScreen() {
  return (
    <div class="screen">
      <Bar title={t('intervals.info')} />
      <main data-app class="scroll pad settings">
        {(['sent', 'read', 'key', 'end', 'who'] as const).map(k => (
          <section key={k}>
            <h2>{t(`intervals.info_${k}`)}</h2>
            <p>{t(`intervals.info_${k}_what`)}</p>
          </section>
        ))}
        <section class="lines">
          <Line label={t('feedback')} onClick={() => go({ at: 'feedback' })} />
        </section>
        <a class="source" href={THERE} target="_blank" rel="noreferrer">
          {NAME}
        </a>
      </main>
    </div>
  );
}

const placeOf = (a: Pick<Activity, 'name' | 'start'>) => `${a.name || t('intervals.unnamed')}, ${time(a.start)}`;
/** On Home, the last workout nobody has decided about. Quiet until there is something to tap. */
export function WaitingCard() {
  const w = S.live ? undefined : waiting();
  const f = w && foundFor(w);
  if (!f || !(f.sure.length || f.maybe.length || late(w))) return null;
  return <Question w={w} where="home" />;
}
/** intervals.icu no longer takes the key. What was sent stays known for when it is connected again. */
function Ended() {
  const [busy, run] = useBusy();
  return (
    <section class="question">
      <h2>{NAME}</h2>
      <p>{t('error.intervals_out')}</p>
      <button type="button" class="btn main" disabled={busy} onClick={() => run(connect)}>
        {t('intervals.connect')}
      </button>
    </section>
  );
}
/** After a workout, and in the history. */
export function SendCard({ w, where }: { w: Workout; where: 'summary' | 'past' }) {
  const on = !!connected() && sendable(w);
  const asks = on && !sentOf(w) && !declined(w);
  const [open, setOpen] = useState(where === 'summary');
  if (!on) return link()?.out && mayConnect() === 'yes' && sendable(w) && !link()!.no.includes(w.id) ? <Ended /> : null;
  if (sentOf(w)) return <Done w={w} />;
  if (asks && open) return <Question w={w} where={where} />;
  if (where === 'summary') return null;
  return (
    <div class="pad">
      <button
        type="button"
        class="btn wide"
        onClick={() => {
          undecline(w);
          setOpen(true);
        }}
      >
        {t('intervals.add_short')}
      </button>
    </div>
  );
}
function Done({ w }: { w: Workout }) {
  const [busy, run] = useBusy();
  const s = sentOf(w)!;
  const changed = changedSince(w);
  const back = () =>
    run(async () => {
      if (!(await takeBack(w))) say(t('intervals.not_ours'));
    });
  const again = (over = false) =>
    run(async () => {
      if (await send(w, s, over)) return say(t('intervals.sent', { n: sentOf(w)?.sets ?? 0 }));
      say(t('intervals.changed_there'), () => again(true), t('intervals.replace'));
    });
  return (
    <section class="question">
      <h2>{t(changed ? 'intervals.changed' : 'intervals.there', { n: s.sets })}</h2>
      <p data-own>{facts(placeOf(s), date(s.start, { day: 'numeric', month: 'short' }))}</p>
      <div class="pair">
        <button type="button" class="btn" disabled={busy} onClick={back}>
          {t('intervals.take_back')}
        </button>
        {changed && (
          <button type="button" class="btn" disabled={busy} onClick={() => again()}>
            {t('intervals.again')}
          </button>
        )}
      </div>
    </section>
  );
}
function Question({ w, where }: { w: Workout; where: 'home' | 'summary' | 'past' | 'first' }) {
  const [busy, run] = useBusy();
  /** The activity whose sets of another program would be replaced. */
  const [over, setOver] = useState('');
  const f = foundFor(w);
  useEffect(() => {
    if (!f) run(() => look(w));
  }, [w.id]);
  const n = countSets(strengthOf(w));
  const list = f ? (f.sure.length ? f.sure : f.maybe) : [];
  const sent = () => {
    say(t('intervals.sent', { n }), () => {
      void attempt(() => takeBack(w));
    });
  };
  const add = (a: Activity) => {
    if (strange(a, sentOf(w)) && over !== a.id) return setOver(a.id);
    run(async () => {
      if (await send(w, a, over === a.id)) sent();
      else setOver(a.id);
    });
  };
  const what = !f ? (busy ? 'looking' : 'not_looked') : f.strava && !list.length ? 'strava' : late(w) ? 'none_late' : 'none';
  return (
    <section class="question">
      <h2>{list.length ? t('intervals.add', { n }) : NAME}</h2>
      {(where === 'home' || where === 'first') && <p data-own>{facts(w.name, day(w.start))}</p>}
      {list.length > 0 && !f!.sure.length && <p>{t('intervals.differs')}</p>}
      {list.map(a => (
        <button type="button" class="btn two" key={a.id} disabled={busy} onClick={() => add(a)}>
          <Icon name="plus" />
          <b data-own>{placeOf(a)}</b>
          <small>{facts(t('minutes', { n: Math.round(a.seconds / 60) }), a.device)}</small>
          {strange(a, sentOf(w)) && (
            <small class="warn-text">{t(over === a.id ? 'intervals.really' : 'intervals.has', { n: a.sets })}</small>
          )}
        </button>
      ))}
      {!list.length && <p>{t(`intervals.${what}`, { time: time(w.start) })}</p>}
      {what === 'strava' && !list.length && <WatchThere />}
      <div class="two-btn">
        {!list.length && (
          <button type="button" class="btn" disabled={busy} onClick={() => run(() => look(w))}>
            {t('intervals.look')}
          </button>
        )}
        {f && !list.length && late(w) && (
          <button type="button" class="btn" disabled={busy} onClick={() => run(() => sendNew(w), sent)}>
            {t('intervals.new')}
          </button>
        )}
        <button type="button" class="btn" disabled={busy} onClick={() => decline(w)}>
          {t('intervals.no')}
        </button>
      </div>
    </section>
  );
}
