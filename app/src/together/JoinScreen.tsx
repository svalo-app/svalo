// Joining a training with a phone of one's own, from a code or a link. The server's address is shown first, as somebody else chose it.
import { useEffect, useRef, useState } from 'preact/hooks';
import { APP_NAME } from '../config';
import { list, t } from '../i18n/i18n';
import { nameOf } from '../i18n/names';
import { InsideChat } from '../library/Elsewhere';
import { clean } from '../library/received';
import { copyText } from '../shared/copy';
import { replace } from '../shared/nav';
import { S } from '../shared/store';
import { Bar } from '../shared/ui';
import { signedIn } from '../sync/account';
import { hereHost } from '../sync/address';
import { insideApp } from '../sync/passkey';
import { NAME_MOST } from './buddies';
import { isFull, join, type Peek, peek, type RoomCode, reaches, roomLink, type Why } from './room';
import { canSeal } from './seal';

export function JoinScreen({ code }: { code: RoomCode }) {
  const [got, set] = useState<Peek | 'gone' | 'offline' | 'full' | 'asking' | null>(null);
  const inside = insideApp();
  const can = !inside && reaches(code) && canSeal() && !S.live;
  const look = async () => {
    set('asking');
    set(await peek(code));
  };
  // Another server is asked only after a tap.
  useEffect(() => {
    if (can && code.host === hereHost()) void look();
  }, []);
  return (
    <div class="screen">
      <Bar title={t('join.title')} />
      <main class="scroll pad settings">
        <p>
          {t('join.server')} <b data-own>{code.host.replace('https://', '')}</b>
        </p>
        {inside && <InsideChat link={roomLink(code)} />}
        {S.live ? (
          <>
            <p class="warn-text">{t('join.busy')}</p>
            <button type="button" class="btn" onClick={() => replace({ at: 'workout' })}>
              {t('running.continue')}
            </button>
          </>
        ) : !inside && !reaches(code) ? (
          <>
            <p>{t('join.other_web', { app: APP_NAME })}</p>
            <button type="button" class="btn" onClick={() => void copyText(roomLink(code))}>
              {t('invite.copy_link')}
            </button>
          </>
        ) : !inside && !canSeal() ? (
          <p class="warn-text">{t('join.no_lock')}</p>
        ) : null}
        {can && got === null && code.host !== hereHost() && (
          <button type="button" class="btn main" onClick={look}>
            {t('join.connect')}
          </button>
        )}
        {got === 'asking' && <p class="dim">{t('join.asking')}</p>}
        {(got === 'gone' || got === 'offline' || got === 'full') && (
          <>
            <p class="warn-text">{t(got === 'gone' ? 'join.gone' : 'join.offline')}</p>
            <button type="button" class="btn" onClick={look}>
              {t('join.again')}
            </button>
          </>
        )}
        {can && got && typeof got === 'object' && <Who from={got} again={set} />}
      </main>
    </div>
  );
}
function Who({ from, again }: { from: Peek; again: (now: Peek | Why) => void }) {
  const free = from.people.filter(p => !p.phone);
  /** Nobody is chosen beforehand, or two people who do not look would both be the first one. */
  const [as, setAs] = useState(free.length ? null : '');
  const [taken, setTaken] = useState('');
  const [busy, setBusy] = useState(false);
  const here = useRef(true);
  useEffect(
    () => () => {
      here.current = false;
    },
    [],
  );
  const [name, setName] = useState(signedIn()?.me.name ?? '');
  const typed = [...name.replace(/\s+/g, ' ').trim()].slice(0, NAME_MOST).join('');
  const chosen = free.find(p => p.id === as);
  const full = as === '' && isFull(from);
  const start = async () => {
    // Somebody may have joined since this page was opened.
    setBusy(true);
    const heard = await peek(from.code);
    // Gone back while it was asked: then they do not want to join.
    if (!here.current) return;
    setBusy(false);
    // Without an answer a new person joins with what was seen before. The phones meet later.
    const now = heard === 'offline' && !chosen ? from : heard;
    if (typeof now !== 'object') return again(now);
    const same = chosen && now.people.find(p => p.id === chosen.id);
    if (chosen && (!same || same.phone)) {
      setTaken(chosen.name);
      setAs(now.people.some(p => !p.phone) ? null : '');
      return again(now);
    }
    if (!chosen && isFull(now)) return again(now);
    join(now, chosen?.name ?? typed, chosen?.id);
    clean();
    replace({ at: 'workout' });
  };
  return (
    <>
      <h2 data-own>{from.title}</h2>
      <p data-own>{list(from.people.map(p => p.name))}</p>
      <p class="dim" data-own>
        {list(from.exercises.map(nameOf))}
      </p>
      {free.length > 0 && (
        <>
          <h3>{t('join.who')}</h3>
          <div class="menu" role="group" aria-label={t('join.who')} data-own>
            {[...free, { id: '', name: t('join.somebody') }].map(p => (
              <button type="button" key={p.id} aria-current={as === p.id} onClick={() => setAs(p.id)}>
                {p.name}
              </button>
            ))}
          </div>
        </>
      )}
      {taken && (
        <p class="warn-text" data-own>
          {t('join.taken', { name: taken })}
        </p>
      )}
      {as === '' && !full && (
        <label class="field">
          <span>{t('join.name')}</span>
          <input type="text" value={name} maxLength={NAME_MOST} onInput={e => setName(e.currentTarget.value)} />
        </label>
      )}
      {full && <p class="warn-text">{t('turns.full')}</p>}
      <p class="dim">{t('join.what')}</p>
      <button type="button" class="btn main" disabled={busy || full || as === null || (!chosen && !typed)} onClick={start}>
        {t('join.go')}
      </button>
      {busy && (
        <p class="dim" role="status">
          {t('join.asking')}
        </p>
      )}
    </>
  );
}
