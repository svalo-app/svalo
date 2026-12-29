// A template somebody sent by link: to look at, and to add or not. Its words are a stranger's, so this screen is never drawn into a report.

import { SHELL } from '../config';
import { exercise } from '../exercises/exercises';
import { InEnglish } from '../exercises/InEnglish';
import { PracticeToo } from '../exercises/Practice';
import { Kettlebell } from '../face/Kettlebell';
import { ReceivedGym } from '../gym/FindGym';
import { missing, substitutes } from '../gym/gym';
import { fromWall } from '../gym/list';
import { facts, list, t } from '../i18n/i18n';
import { gymName, nameOf, partName, plainName, versionName } from '../i18n/names';
import { close, go, routes, tab } from '../shared/nav';
import { gymNow, here, S } from '../shared/store';
import { Bar, Icon, IconButton } from '../shared/ui';
import { targetText } from '../shared/words';
import { insideApp } from '../sync/passkey';
import { JoinScreen } from '../together/JoinScreen';
import { TakeScreen } from '../together/TakeScreen';
import { nameFor } from '../workout/actions';
import { targetFor } from '../workout/plan';
import { TwoWeights } from '../workout/TwoWeights';
import { InsideChat, OtherSvalo } from './Elsewhere';
import { type Received, type Refused, wordsFor } from './link';
import { settle } from './plain';
import { addReceived, change, haveIt, received, receivedCode, useToday } from './received';

export function ReceivedScreen() {
  const r = received();
  if (typeof r === 'string') return <Closed why={r} />;
  if ('day' in r) return <ReceivedGym from={fromWall(r)} key={receivedCode()} />;
  if ('room' in r) return <JoinScreen code={r} key={r.room} />;
  return 'workout' in r ? <TakeScreen from={r} key={receivedCode()} /> : <Preview from={r} key={receivedCode()} />;
}
function Closed({ why }: { why: Refused }) {
  return (
    <div class="screen">
      <Bar title={t('received')} />
      <main data-app class="scroll pad">
        <p>{t(`link.${why}`)}</p>
        {why === 'newer' && SHELL && (
          <button type="button" class="btn" onClick={() => go({ at: 'phoneApp' })}>
            {t('received.update')}
          </button>
        )}
        {why === 'newer' && !SHELL && (
          <button type="button" class="btn" onClick={() => location.reload()}>
            {t('received.update')}
          </button>
        )}
      </main>
    </div>
  );
}
function Preview({ from: r }: { from: Received }) {
  const set = change;
  const unclear = r.unclear ?? [];
  const has = here();
  const lack = r.items.filter(p => missing(exercise(p.ex), has).length).length;
  const theirs = r.own.filter(o => r.items.some(p => p.ex === o.id)).length;
  const inside = insideApp();
  const have = haveIt(r);
  /** The sender's words were about the other exercise. */
  const swap = (k: number, ex: string) => {
    const was = r.items[k]!;
    const { target: _, ...rest } = was;
    const items = r.items.map((p, j) => (j === k ? { ...rest, ex, ...targetFor(ex, was.ex, was.target) } : p));
    set({ ...r, items });
  };
  const add = () => {
    addReceived(r);
    // A workout that is running, or whatever was open below, goes on where it was.
    if (S.live || routes.length > 2) close();
    else tab('library');
  };
  return (
    <div class="screen">
      <Bar title={t(r.written ? 'received.workout' : 'received')} />
      <main class="scroll pad">
        {!r.unknown && !r.usual.length && !unclear.length && <Kettlebell place="friend" />}
        <p>{t(r.written ? 'received.written' : 'received.from')}</p>
        {inside && <InsideChat />}
        <h2 data-own>{r.name || nameFor(r.items)}</h2>
        {have && <p>{t('received.have')}</p>}
        {!r.written && r.items.some(p => p.target?.kg) && <p class="dim">{t('received.kg')}</p>}
        {theirs > 0 && <p>{t('received.own', { n: theirs })}</p>}
        {r.unknown > 0 && <p class="warn-text">{t('received.unknown', { n: r.unknown })}</p>}
        {r.usual.length > 0 && <p class="warn-text">{t('received.usual', { what: list(r.usual.map(plainName)) })}</p>}
        {r.more > 0 && <p class="dim">{t('received.more')}</p>}
        {lack > 0 && <p class="dim">{t('received.gym', { gym: gymName(gymNow()) })}</p>}
        {unclear.map((u, k) => (
          <Which key={`${u.at} ${u.name}`} r={r} k={k} />
        ))}
        {!!r.lost?.length && (
          <p class="warn-text" data-own>
            {t('received.lost', { what: list(r.lost.map(s => `“${s}”`)) })}
          </p>
        )}
        <ul class="rows" data-own>
          {r.items.map((p, k) => {
            const e = exercise(p.ex);
            const no = missing(e, has);
            const sub = no.length ? substitutes(e, has)[0] : undefined;
            const words = wordsFor(r, p);
            const what = [
              e.own && t('own'),
              versionName(p.ex),
              t('count.sets', { n: p.sets }),
              p.target ? targetText(p.ex, p.target) : '',
              p.ss ? t('superset') : '',
            ];
            return (
              <li key={`${k} ${p.ex}`}>
                <div class="row-main">
                  <button type="button" class="name" onClick={() => go({ at: 'exercise', ex: p.ex })}>
                    <b>{plainName(p.ex)}</b>
                    <InEnglish ex={p.ex} />
                  </button>
                  <small>{facts(...what)}</small>
                  {words && <small class="said">{t('said', { text: words })}</small>}
                  {no.length > 0 && (
                    <small class="warn-text">
                      {t('missing', { parts: list(no.map(partName)) })}
                      {sub && (
                        <button type="button" class="link" onClick={() => swap(k, sub.id)}>
                          {t('use_instead', { what: nameOf(sub.id) })}
                          <PracticeToo ex={sub.id} />
                        </button>
                      )}
                    </small>
                  )}
                  <TwoWeights p={p} set={exact => set({ ...r, items: r.items.map((o, j) => (j === k ? { ...o, exact } : o)) })} />
                </div>
                {r.written && (
                  <IconButton
                    icon="swap"
                    label={t('received.other_for', { what: nameOf(p.ex) })}
                    onClick={() => go({ at: 'pickReceived', item: k })}
                  />
                )}
              </li>
            );
          })}
        </ul>
        {!SHELL && !inside && <OtherSvalo />}
      </main>
      {!inside && r.items.length > 0 && (
        <div class="dock">
          {!S.live && (
            <button type="button" class="btn main" disabled={unclear.length > 0} onClick={() => useToday(r)}>
              {t('ai.use')}
            </button>
          )}
          <button type="button" class={S.live ? 'btn main' : 'btn wide'} disabled={unclear.length > 0} onClick={add}>
            {t(have ? 'received.again' : 'received.add')}
          </button>
        </div>
      )}
    </div>
  );
}
/** An exercise the text does not name clearly. Nothing is taken until the person says which one it is. */
function Which({ r, k }: { r: Received; k: number }) {
  const u = r.unclear![k]!;
  return (
    <section class="question" data-own>
      <h2>{t('received.which', { what: u.name })}</h2>
      <div class="stack">
        {u.options.map(ex => (
          <button type="button" class="btn wide" key={ex} onClick={() => change(settle(r, k, ex))}>
            {nameOf(ex)}
          </button>
        ))}
        <button type="button" class="btn wide" onClick={() => go({ at: 'pickReceived', unclear: k })}>
          <Icon name="swap" />
          {t('received.other')}
        </button>
        <button type="button" class="link centre" onClick={() => change(settle(r, k, null))}>
          {t('received.leave_out')}
        </button>
      </div>
    </section>
  );
}
