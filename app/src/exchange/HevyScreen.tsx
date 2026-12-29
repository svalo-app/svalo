// The connection to Hevy: off until the person gives their key, nothing added or sent before it was shown and tapped.

import { useState } from 'preact/hooks';
import { InEnglish } from '../exercises/InEnglish';
import { date, facts, t } from '../i18n/i18n';
import { nameOf } from '../i18n/names';
import { go } from '../shared/nav';
import { S, say, update } from '../shared/store';
import { Bar, Icon, Line, Seg, Switch } from '../shared/ui';
import { AccountScreen } from '../sync/AccountScreen';
import { confirmed, me, onNewPerson, signedIn } from '../sync/account';
import { call } from '../sync/api';
import { useBusy, useFresh } from '../sync/waits';
import { fromHevy, type HevyExercise, linkTo, namesThere, there, toHevy, toSend, updated } from './hevy';
import { change, type Found, read, sendAll, swap } from './hevy-link';
import { lookAt } from './LoadScreen';
import { keep, link } from './load';
import { likely } from './match';

export function HevyScreen() {
  const [on, set] = useState<boolean | null>(null);
  useFresh(async () => {
    if (me()) set((await call<{ connected: boolean }>('GET', '/hevy')).connected);
  });
  if (!me()) return <AccountScreen />;
  return (
    <div class="screen">
      <Bar title={t('hevy.sync')} />
      <main class="scroll pad settings">
        {on === false && <Connect done={() => set(true)} />}
        {on && <Connected done={() => set(false)} />}
      </main>
    </div>
  );
}
function Connect({ done }: { done: () => void }) {
  const [key, setKey] = useState('');
  const [busy, run] = useBusy();
  return (
    <section>
      <h2>{t('hevy.key')}</h2>
      <input
        type="password"
        value={key}
        aria-label={t('hevy.key')}
        autocomplete="off"
        spellcheck={false}
        onInput={e => setKey(e.currentTarget.value)}
      />
      <button
        type="button"
        class="btn main"
        disabled={busy || key.trim().length < 8}
        onClick={() => run(() => confirmed(() => call('PUT', '/hevy', { key: key.trim() })), done)}
      >
        {t('hevy.connect')}
      </button>
      <p class="dim">{t('hevy.pro')}</p>
      <p class="dim">{t('hevy.untested')}</p>
      <a class="source" href="https://hevy.com/settings?developer" target="_blank" rel="noreferrer">
        {t('hevy.get_key')}
      </a>
    </section>
  );
}
const openToFriends = (v: boolean) =>
  update(s => {
    s.settings.hevyOpen = v;
  });
onNewPerson(() => {
  if (S.settings.hevyOpen) openToFriends(false);
});
function Connected({ done }: { done: () => void }) {
  const [busy, run] = useBusy();
  const [found, set] = useState<Found | null>(null);
  const { send, since } = S.settings.hevy;
  const look = () => run(async () => set(await read()));
  return (
    <>
      <section>
        <h2>{t('hevy.ways')}</h2>
        <Seg
          label={t('hevy.ways')}
          value={send ? 'both' : 'in'}
          options={[
            ['in', t('hevy.in')],
            ['both', t('hevy.both')],
          ]}
          onPick={v => {
            change(h => ({ ...h, send: v === 'both' }));
            set(null);
          }}
        />
        {send && (
          <>
            <Switch label={t('hevy.open')} on={S.settings.hevyOpen} set={openToFriends} />
            <p class="dim">{t('hevy.open_what')}</p>
          </>
        )}
      </section>
      {found ? (
        <Result found={found} again={look} />
      ) : (
        <section>
          <button type="button" class="btn main" disabled={busy} onClick={look}>
            {t(busy ? 'hevy.reading' : 'hevy.compare')}
          </button>
        </section>
      )}
      <section class="stack">
        {since && (
          <button
            type="button"
            class="btn wide"
            disabled={busy}
            onClick={() => {
              change(h => ({ ...h, since: null }));
              look();
            }}
          >
            {t('hevy.from_start')}
          </button>
        )}
        <button
          type="button"
          class="btn wide danger"
          disabled={busy}
          onClick={() =>
            run(
              () => call('DELETE', '/hevy'),
              () => {
                change(h => ({ ...h, since: null, send: false }));
                openToFriends(false);
                done();
              },
            )
          }
        >
          {t('hevy.remove')}
        </button>
      </section>
    </>
  );
}
const names = (l: { title: string; start: number }[]) =>
  facts(...l.slice(0, 8).map(w => `${w.title}, ${date(w.start, { day: 'numeric', month: 'short' })}`), l.length > 8 && '…');

function Result({ found, again }: { found: Found; again: () => void }) {
  const { fresh, changed, both, pairs, gone } = found;
  /** What was read is remembered only when it was dealt with. */
  const readTo = () => change(h => ({ ...h, since: found.at }));
  const nothing = !fresh.length && !changed.length;
  useFresh(async () => {
    // The connection of a training logged in both apps changes nothing the person can see.
    if (pairs.length) swap(pairs.map(p => linkTo(p.mine, p.theirs)));
    if (nothing) readTo();
  });
  const add = () => lookAt(fromHevy(fresh), () => changed.length || readTo());
  const take = () => {
    const other = fromHevy(changed.map(c => c.theirs));
    const links = link(other, S.settings.matched);
    const known = namesThere(found.exercises);
    const idOf = (ex: string) => there(ex, known, S.settings.hevy.picked);
    const list = changed.flatMap(c => updated(c.mine, c.theirs, links, idOf) ?? []);
    const undo = keep(list);
    if (!fresh.length) readTo();
    again();
    say(t('load.updated', { n: list.length }), () => {
      undo();
      change(h => ({ ...h, since: null }));
    });
  };
  return (
    <>
      {fresh.length > 0 && (
        <section>
          <h2>{t('hevy.new_there', { n: fresh.length })}</h2>
          <p class="dim">{names(fresh.map(h => ({ title: h.title, start: Date.parse(h.start_time) })))}</p>
          <button type="button" class="btn main" onClick={add}>
            {t('hevy.look')}
          </button>
        </section>
      )}
      {changed.length > 0 && (
        <section>
          <h2>{t('hevy.changed_there', { n: changed.length })}</h2>
          <p class="dim">{names(changed.map(c => ({ title: c.mine.name, start: c.mine.start })))}</p>
          <button type="button" class="btn wide" onClick={take}>
            {t('hevy.take')}
          </button>
        </section>
      )}
      {both.length > 0 && (
        <section>
          <h2>{t('hevy.changed_both', { n: both.length })}</h2>
          <p class="dim">{names(both.map(c => ({ title: c.mine.name, start: c.mine.start })))}</p>
        </section>
      )}
      {gone.length > 0 && (
        <section>
          <h2>{t('hevy.gone', { n: gone.length })}</h2>
          <p class="dim">{names(gone.map(w => ({ title: w.name, start: w.start })))}</p>
        </section>
      )}
      {nothing && <p>{t('hevy.nothing_new')}</p>}
      {S.settings.hevy.send && <Send exercises={found.exercises} />}
    </>
  );
}
/** What would go to Hevy, each workout with a tick. */
function Send({ exercises }: { exercises: HevyExercise[] }) {
  const [no, setNo] = useState<string[]>([]);
  const [at, setAt] = useState<number | null>(null);
  const [, run] = useBusy();
  const [known] = useState(() => namesThere(exercises));
  const { picked } = S.settings.hevy;
  const idOf = (ex: string) => there(ex, known, picked);
  const list = toSend(S.mine);
  const some = list.filter(w => !no.includes(w.id) && toHevy(w, idOf));
  const missing = [...new Set(list.flatMap(w => w.items.map(i => i.ex)))].filter(ex => !idOf(ex));
  if (!list.length) return <p>{t('hevy.nothing_here')}</p>;
  const send = () =>
    run(async () => {
      try {
        const left = await sendAll(some, idOf, setAt);
        say(left.length ? t('hevy.left', { names: left.map(w => w.name).join(', ') }) : t('hevy.sent', { n: some.length }));
      } finally {
        setAt(null);
      }
    });
  return (
    <section>
      <h2>{t('hevy.new_here', { n: list.length })}</h2>
      <ul class="rows">
        {list.map(w => {
          const out = w.items.filter(i => !idOf(i.ex)).length;
          const on = some.includes(w);
          return (
            <li key={w.id}>
              <div class="row-main">
                <b>{w.name}</b>
                <small>{date(w.start, { day: 'numeric', month: 'long' })}</small>
                {out > 0 && <small class="warn-text">{t('hevy.without', { n: out })}</small>}
              </div>
              <button
                type="button"
                class="pick"
                aria-pressed={on}
                aria-label={w.name}
                disabled={at !== null || !toHevy(w, idOf)}
                onClick={() => setNo(on ? [...no, w.id] : no.filter(id => id !== w.id))}
              >
                {on && <Icon name="check" />}
              </button>
            </li>
          );
        })}
      </ul>
      {missing.length > 0 && (
        <>
          <h2>{t('hevy.unknown')}</h2>
          <ul class="rows links">
            {missing.map(ex => (
              <li key={ex}>
                <div class="row-main">
                  <b>{nameOf(ex)}</b>
                  <InEnglish ex={ex} />
                </div>
                <div class="chips guesses">
                  {likely(ex, exercises).map(e => (
                    <button type="button" key={e.id} onClick={() => change(h => ({ ...h, picked: { ...h.picked, [ex]: e.id } }))}>
                      {e.title}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" class="btn main" disabled={at !== null || !some.length} onClick={send}>
        {at === null ? t('hevy.send', { n: some.length }) : `${at + 1} / ${some.length}`}
      </button>
      <p class="dim">{t(S.settings.hevyOpen ? 'hevy.stays_open' : 'hevy.stays')}</p>
    </section>
  );
}
/** In the settings, beside the files of other apps. */
export const HevyLine = () =>
  signedIn()?.hevy ? <Line icon="swap" label={t('hevy.sync')} onClick={() => go({ at: 'hevy' })} /> : null;
