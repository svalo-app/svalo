// The website's part of signing in to the Android app: the app opened this page, and gets a link back.
import { useEffect, useState } from 'preact/hooks';
import { LINK } from '../config';
import { t } from '../i18n/i18n';
import { confirmed, me, prove, signedIn, signIn, undecided } from './account';
import { ApiError, call } from './api';
import { OtherWays } from './ByMail';
import { forWhom, sent } from './links';
import { openCode } from './mail';
import { joinsFreely, NewAccount } from './Plan';
import { passkeys } from './passkey';
import { BySpareKey } from './SpareKey';
import { useBusy } from './waits';

/** The code in the link lives for a minute. */
const FRESH = 55_000;
/** late: too old, or this server does not know the way. */
type State = 'asking' | 'offline' | 'ready' | 'late' | 'went';
export function LetIn() {
  const challenge = sent('app');
  const as = forWhom();
  const [state, setState] = useState<State>('asking');
  const [link, setLink] = useState('');
  const [busy, run] = useBusy();
  /** Shown in this very round, which a confirmation needs. */
  const [proved, setProved] = useState(false);
  /** Somebody signs in with an address: nothing else is on the page until that is done or left. */
  const [alone, setAlone] = useState(false);
  /** Somebody who is new makes the account here, and the app then gets it. */
  const [fresh, setFresh] = useState(!!openCode('join'));
  const here = !!me() && !signedIn()!.out;

  const start = () =>
    run(async () => {
      try {
        await call('POST', '/app/start', { challenge });
        setState('ready');
      } catch (e) {
        const none = e instanceof ApiError && ['not_found', 'invalid', 'forbidden'].includes(e.code);
        setState(none ? 'late' : 'offline');
        if (!none) throw e;
      }
    });
  useEffect(start, []);
  useEffect(() => {
    if (!link) return;
    const timer = setTimeout(() => setLink(''), FRESH);
    return () => clearTimeout(timer);
  }, [link]);

  const give = async () => {
    if (undecided()) return; // that question comes first
    try {
      const a = await confirmed(() => call<{ link: string }>('POST', '/app/let-in', { challenge, ...(as ? { as } : {}) }));
      // Nothing but the way back into our app, whatever the server says.
      if (!LINK || !a.link.startsWith(`${LINK}#code=`)) throw new ApiError('server');
      setLink(a.link);
    } catch (e) {
      if (!(e instanceof ApiError) || !['forbidden', 'not_found'].includes(e.code)) throw e;
      setState('late');
    }
  };
  /** Whoever has just used their passkey on this page says yes with the tap on the link, under the question with their name. All others are asked first. */
  const enter = () =>
    run(async () => {
      setLink('');
      await signIn();
      setProved(true);
      await give();
    });
  const yes = () =>
    run(async () => {
      if (as && !proved) {
        await prove();
        setProved(true);
      }
      await give();
    });

  if (state === 'asking') return null;
  if (state === 'offline')
    return (
      <section>
        <button type="button" class="btn main" disabled={busy} onClick={start}>
          {t('invite.again')}
        </button>
      </section>
    );
  if (state === 'late' || state === 'went')
    return (
      <section>
        <h2>{t(state === 'late' ? 'account.app_late' : 'account.app_went')}</h2>
        <p>{t(state === 'late' ? 'account.app_late_what' : 'account.app_went_what')}</p>
      </section>
    );
  if (!here && fresh && !as) return <NewAccount onOther={() => setFresh(false)} then={() => setProved(true)} />;
  if (!here)
    return (
      <>
        <section>
          <h2>{t('account.app_first')}</h2>
          {!alone && passkeys() && (
            <button type="button" class="btn main" disabled={busy} onClick={enter}>
              {t('account.sign_in')}
            </button>
          )}
        </section>
        <OtherWays at="" alone={setAlone} then={() => setProved(true)} />
        {!alone && (
          <>
            <BySpareKey at="" then={() => setProved(true)} />
            {joinsFreely() && !as ? (
              <button type="button" class="btn wide" onClick={() => setFresh(true)}>
                {t('plan.new')}
              </button>
            ) : (
              <p class="dim">{t('account.app_invite')}</p>
            )}
          </>
        )}
      </>
    );
  const name = me()!.name;
  return (
    <section>
      <h2 data-own>{t(as ? 'account.app_confirm' : 'account.app_as', { name })}</h2>
      {link ? (
        // A tap and never by itself: a page of somebody else could have led here.
        <a class="btn main" href={link} rel="noreferrer" onClick={() => setTimeout(() => setState('went'))}>
          {t('account.app_open')}
        </a>
      ) : (
        <button type="button" class="btn main" disabled={busy} onClick={yes}>
          {t(as ? 'account.app_yes_confirm' : 'account.app_yes')}
        </button>
      )}
      {!as && passkeys() && (
        <button type="button" class="link centre" disabled={busy} onClick={enter}>
          {t('account.app_other')}
        </button>
      )}
    </section>
  );
}
