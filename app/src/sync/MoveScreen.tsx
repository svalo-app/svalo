// Moves somebody's account from their own server to the official one. The phone carries everything, the two servers never talk to each other.
import { useEffect, useState } from 'preact/hooks';
import { HOME } from '../config';
import { saveBackup } from '../data/backup';
import { t } from '../i18n/i18n';
import { back, go } from '../shared/nav';
import { book, hush, S, say } from '../shared/store';
import { Bar } from '../shared/ui';
import { arrivingAs, canMove, endMove, move, movedFrom, moveOn, signedIn, stayHere, unheardAt } from './account';
import { serverNow } from './address';
import { sync } from './engine';
import { codeAddress } from './links';
import { useBusy } from './waits';

/** On the Account screen: the way to move, or what is still to be said about the old server. */
export function MoveLine() {
  const from = movedFrom();
  if (!canMove() && !from) return null;
  return (
    <section>
      <button type="button" class="btn wide" onClick={() => go({ at: 'move' })}>
        {from ? t('move.old', { from: said(from) }) : t('move.title', { to: said(HOME) })}
      </button>
    </section>
  );
}
export const MoveScreen = () => (
  <div class="screen">
    <Bar title={t('move.title', { to: said(HOME) })} />
    <main class="scroll pad settings">{movedFrom() ? <After /> : canMove() ? <Before /> : null}</main>
  </div>
);
function Before() {
  const from = serverNow();
  const to = said(HOME);
  const [busy, run] = useBusy();
  const [code, setCode] = useState('');
  /** undefined: still asking. */
  const [heard, setHeard] = useState<boolean>();
  const last = async () => {
    const before = Date.now();
    await sync(true);
    setHeard((signedIn()?.synced ?? 0) >= before);
  };
  // What other devices and this one changed last, while the old server is still the one.
  useEffect(() => {
    void last();
    return () => void stayHere();
  }, []);
  const left = unheardAt();
  const name = arrivingAs();
  if (name !== undefined)
    return (
      <section class="stack">
        <p data-own>{t('account.moves', { from: said(from), to })}</p>
        <Lost {...left} from={from} />
        <button type="button" class="btn main" data-own onClick={moveOn}>
          {S.mine.length ? t('account.other_keep', { n: S.mine.length, name }) : t('account.other_keep_rest', { name })}
        </button>
        <button type="button" class="btn wide" onClick={() => void stayHere()}>
          {t('cancel')}
        </button>
      </section>
    );
  return (
    <>
      <section>
        <p data-own>{t('account.moves', { from: said(from), to })}</p>
        <p>{t('move.along')}</p>
        <p>{t('move.behind')}</p>
        <p data-own>{t('move.copy_stays', { from: said(from), to })}</p>
        <button type="button" class="btn" onClick={() => void saveBackup()}>
          {t('data.save')}
        </button>
      </section>
      {heard === false && (
        <div class="warn">
          <p data-own>{t('move.silent', { from: said(from) })}</p>
          <button type="button" class="btn" disabled={busy} onClick={() => run(last)}>
            {t('account.sync')}
          </button>
        </div>
      )}
      {heard !== undefined && <Lost {...left} from={from} />}
      <section>
        <p data-own>{t('move.how', { to, account: t('account'), add: t('account.add_device') })}</p>
        <button type="button" class="btn" onClick={() => void open(codeAddress(HOME), '_blank')}>
          {t('move.open', { to })}
        </button>
      </section>
      <section>
        <h2>{t('account.code_app')}</h2>
        <input
          type="text"
          class="code"
          value={code}
          maxLength={9}
          aria-label={t('account.code_app')}
          autocapitalize="characters"
          autocomplete="one-time-code"
          onInput={e => setCode(e.currentTarget.value)}
        />
        <button
          type="button"
          class="btn main"
          disabled={busy || heard === undefined || code.replace(/\W/g, '').length < 8}
          onClick={() => run(() => move(code), hush)}
        >
          {t('move.go')}
        </button>
      </section>
    </>
  );
}
function After() {
  const from = movedFrom()!;
  const to = said(HOME);
  const a = signedIn();
  const { waiting, refused } = book.left;
  const there = !!a?.synced && !waiting;
  const [busy, run] = useBusy();
  if (!there)
    return (
      <section>
        <p data-own>{t('move.sending', { to })}</p>
        <p>{t('account.unsent', { n: waiting })}</p>
        {a?.paused && <p class="warn">{t('error.paused')}</p>}
        {a?.stuck && <p class="warn">{t('account.stuck')}</p>}
        <button type="button" class="btn" disabled={busy} onClick={() => run(() => sync(true))}>
          {t('account.sync')}
        </button>
      </section>
    );
  const end = (then: () => void) => {
    void endMove();
    back();
    then();
  };
  return (
    <>
      <section>
        {refused ? (
          <p class="warn" data-own>
            {t('move.refused', { n: refused, to, from: said(from) })}
          </p>
        ) : (
          <p data-own>{t('move.done', { n: S.mine.length, to })}</p>
        )}
      </section>
      <section>
        <h2 data-own>{t('move.old', { from: said(from) })}</h2>
        <p data-own>{t('move.leave_what', { from: said(from) })}</p>
        <button type="button" class="btn wide" onClick={() => end(() => say(t('move.left', { from: said(from) })))}>
          {t('move.leave')}
        </button>
        {!refused && (
          <>
            <p data-own>{t('move.delete_what', { from: said(from), account: t('account') })}</p>
            <button type="button" class="btn wide danger" onClick={() => end(() => void open(from, '_blank'))}>
              {t('move.delete')}
            </button>
          </>
        )}
      </section>
    </>
  );
}
/** An address as people say it. What is not encrypted, for tests, stays whole. */
export const said = (at: string) => at.replace(/^https:\/\//, '');
export function Lost({ gyms, changes, messages, from }: { gyms: number; changes: number; messages: number; from: string }) {
  const lost = [
    changes > 0 && t('account.lost_changes', { n: changes }),
    messages > 0 && t('account.lost_messages', { n: messages }),
  ].filter(Boolean);
  return (
    <>
      {gyms > 0 && <p>{t('account.moves_gyms', { n: gyms })}</p>}
      {lost.length > 0 && (
        <div class="warn">
          {lost.map(l => (
            <p key={l as string}>{l}</p>
          ))}
          <p data-own>{t('account.lost_why', { from: said(from) })}</p>
        </div>
      )}
    </>
  );
}
