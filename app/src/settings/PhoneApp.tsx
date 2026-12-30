// The app on the phone's own screen: a file to install on Android, a web app added from the browser on iPhones.
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { APP_NAME, HOME, SHELL } from '../config';
import { saveBackup } from '../data/backup';
import { onIphone } from '../data/phone';
import { num, t, time } from '../i18n/i18n';
import { copyText } from '../shared/copy';
import { go } from '../shared/nav';
import { logged, S, update } from '../shared/store';
import { Bar, Icon, IconButton, Line } from '../shared/ui';
import { pairCode, signedIn } from '../sync/account';
import { insideApp } from '../sync/passkey';
import { apk, askNewest, newest } from '../sync/update';
import { useBusy } from '../sync/waits';

const agent = navigator.userAgent;
const installed = () => matchMedia('(display-mode: standalone)').matches;
type Offer = 'android' | 'iphone';
function useOffer(): Offer | null {
  useEffect(() => void (!SHELL && /Android/.test(agent) && askNewest()), []);
  if (SHELL) return null;
  if (onIphone()) return installed() ? null : 'iphone';
  return /Android/.test(agent) && !insideApp() && newest ? 'android' : null;
}
/** What svalo.app opens on an iPhone, so that the steps are there at once. Anywhere else it is only the start page. */
export const wantsSteps = () => {
  if (location.hash !== '#iphone') return false;
  // A chat app's own browser hands the address on to the real one, so there it stays.
  if (!insideApp()) window.history.replaceState(window.history.state, '', location.pathname + location.search);
  return onIphone() && !installed();
};

/** In the settings. */
export function PhoneAppLine() {
  const offer = useOffer();
  if (!offer) return null;
  return <Line label={t(`app.${offer}`)} onClick={() => go({ at: 'phoneApp' })} />;
}
/**
 * On the first screen until it is closed. On an iPhone from the first visit on: what is logged in the browser doesn't come along to the Home Screen.
 * Elsewhere after joining in the browser. In the app itself at its first start: maybe the workouts are in a browser.
 */
export function PhoneAppCard() {
  const offer = useOffer();
  const fresh = (SHELL || (onIphone() && installed())) && !signedIn() && !logged().length;
  if (S.settings.appSeen || !(fresh || offer === 'iphone' || (signedIn() && offer))) return null;
  const iphone = onIphone() && !SHELL;
  const title = fresh ? (iphone ? 'app.from_safari' : 'app.have_account') : iphone ? 'app.iphone' : 'app.android';
  const why = fresh ? (iphone ? 'app.from_safari_why' : 'app.have_account_why') : iphone ? 'app.iphone_why' : 'app.same_workouts';
  return (
    <div class="card-row">
      <button type="button" class="row-main" onClick={() => go({ at: fresh && SHELL ? 'account' : 'phoneApp' })}>
        <b>{t(title)}</b>
        <small>{t(why)}</small>
      </button>
      <IconButton
        icon="close"
        label={t('app.hide')}
        onClick={() =>
          update(s => {
            s.settings.appSeen = true;
          })
        }
      />
    </div>
  );
}
export function PhoneAppScreen() {
  const offer = useOffer();
  const apple = onIphone();
  const title = !apple ? 'app.android' : installed() ? 'app.from_safari' : 'app.iphone';
  return (
    <div class="screen">
      <Bar title={t(title)} />
      <main class="scroll pad settings">
        {!apple ? <OnAndroid /> : offer !== 'iphone' ? <FromSafari /> : insideApp() ? <InSafari /> : <OnIphone />}
      </main>
    </div>
  );
}

/**
 * Where Safari keeps its share button, by its version: from 27 on in the menu left of the address, in 26 behind three dots, before that at the bottom.
 * Chrome and Firefox have it in the address bar, others each somewhere else, and Brave calls itself Safari.
 * (Apple's iPhone guide, "Turn a website into an app in Safari", and the help pages of Chrome and Firefox, December 2026)
 */
function shareIn(a = agent): 'menu' | 'dots' | 'bar' | 'beside' | 'other' {
  if (/CriOS|FxiOS/.test(a)) return 'beside';
  const v = /EdgiOS|OPT\/|DuckDuckGo/.test(a) ? 0 : Number(/Version\/(\d+)/.exec(a)?.[1] ?? 0);
  return !v ? 'other' : v >= 27 ? 'menu' : v === 26 ? 'dots' : 'bar';
}
const Drawn = ({ children }: { children: ComponentChildren }) => (
  <span class="drawn" aria-hidden="true">
    {children}
  </span>
);
/** Nobody can add it for the person: iPhones offer no button for that to a page. */
function OnIphone() {
  const where = shareIn();
  // Since iOS 26 Safari's list is short at first, and the arrow opens the rest. Seen on a real iPhone, 30 December 2026.
  const short = where === 'menu' || where === 'dots';
  const inside = !!signedIn();
  const mine = logged().length;
  const share = (
    <i class="mark">
      <Icon name="share" />
    </i>
  );
  return (
    <>
      <p>{t('app.ios_what')}</p>
      <ol class="steps drawn-steps">
        <li>
          <b>{t(`app.ios_share_${where}`)}</b>
          <Drawn>
            {where === 'menu' && (
              <i class="mark">
                <Icon name="menu" />
              </i>
            )}
            {where !== 'other' && <span class="address">{location.host}</span>}
            {where === 'dots' && (
              <i class="mark">
                <Icon name="more" />
              </i>
            )}
            {short && <Icon name="next" />}
            {share}
          </Drawn>
          {short && <small>{t('app.ios_share_direct')}</small>}
        </li>
        <li>
          <b>{t(short ? 'app.ios_add_more' : 'app.ios_add')}</b>
          <Drawn>
            {short && (
              <>
                <i class="mark">
                  <Icon name="down" />
                </i>
                <Icon name="next" />
              </>
            )}
            <span>{t('app.ios_add_label')}</span>
            <i class="mark">
              <Icon name="boxed" />
            </i>
          </Drawn>
          {!short && <small>{t('app.ios_add_hidden')}</small>}
        </li>
        <li>
          <b>{t(where === 'bar' ? 'app.ios_confirm_old' : 'app.ios_confirm')}</b>
          {where !== 'bar' && (
            <Drawn>
              <span>{t('app.ios_web_app')}</span>
              <i class="on" />
            </Drawn>
          )}
        </li>
        <li>
          <b>{t('app.ios_open')}</b>
          <Drawn>
            <img src="icons/icon-180.png" alt="" width="52" height="52" />
            <span>{APP_NAME}</span>
          </Drawn>
          {inside ? <small>{t('app.ios_sign_in')}</small> : !mine && <small>{t('app.ios_log_there')}</small>}
        </li>
      </ol>
      {!inside && mine > 0 && (
        <section>
          <h2>{t('app.ios_take')}</h2>
          <p>{t('app.ios_take_how')}</p>
          <button type="button" class="btn" onClick={() => void saveBackup()}>
            {t('data.save')}
          </button>
        </section>
      )}
      <section>
        <h2>{t('app.ios_missing')}</h2>
        <ul class="bullets">
          <li>{t('app.ios_no_alarm')}</li>
          <li>{t('app.ios_no_lock')}</li>
          <li>{t('app.ios_no_intervals')}</li>
        </ul>
      </section>
    </>
  );
}
/** A chat app's own browser cannot add anything to the Home Screen. */
const InSafari = () => (
  <>
    <p>{t('app.ios_in_safari')}</p>
    <button type="button" class="btn main" onClick={() => void copyText(`${location.origin}/#iphone`)}>
      {t('invite.copy_link')}
    </button>
  </>
);
/** On the Home Screen, for somebody who began in a browser: iPhones keep them apart, and nobody can tell which one it was. */
const FromSafari = () => (
  <>
    <section>
      <p>{t('app.from_safari_account')}</p>
      <button type="button" class="btn main" onClick={() => go({ at: 'account' })}>
        {t('account')}
      </button>
    </section>
    <section>
      <p>{t('app.from_safari_file')}</p>
      <button type="button" class="btn" onClick={() => go({ at: 'data' })}>
        {t('data')}
      </button>
    </section>
  </>
);
function OnAndroid() {
  const [busy, run] = useBusy();
  const [code, setCode] = useState<{ code: string; expires: number } | null>(null);
  const a = signedIn();
  if (!newest) return <p>{t('app.not_yet')}</p>;
  if (!a || a.out)
    return (
      <section>
        <p>{t('app.sign_in_first')}</p>
        <button type="button" class="btn main" onClick={() => go({ at: 'account' })}>
          {t('account')}
        </button>
      </section>
    );
  return (
    <ol class="steps">
      <li>
        <a class="btn main" href={apk()} download>
          {t('app.download')}
        </a>
        <small>{t('app.file', { version: newest.versionName, size: num(newest.size / 1e6, 1) })}</small>
      </li>
      <li>{t('app.allow')}</li>
      {location.origin !== HOME && (
        <li>
          {t('app.type_address')} <b data-own>{location.origin}</b>
        </li>
      )}
      <li>
        <span>{t('app.type_code')}</span>
        {code ? (
          <div class="give">
            <b class="code">{code.code}</b>
            <small>{t('account.code_until', { time: time(code.expires) })}</small>
            <small>{t('account.code_secret')}</small>
          </div>
        ) : (
          <button type="button" class="btn" disabled={busy} onClick={() => run(async () => setCode(await pairCode()))}>
            {t('app.make_code')}
          </button>
        )}
      </li>
    </ol>
  );
}
