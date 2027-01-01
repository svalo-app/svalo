// Inviting somebody, and arriving with an invite.
import { useEffect, useState } from 'preact/hooks';
import { APP_NAME, SHELL } from '../config';
import { canGive, giveLink } from '../data/phone';
import { date, t } from '../i18n/i18n';
import { copyText } from '../shared/copy';
import { replace, tab } from '../shared/nav';
import { redraw } from '../shared/store';
import { Icon, Switch } from '../shared/ui';
import { attempt, type Invited, invite, join, joinByKey, look, mayInvite, me, moment, onNewPerson, undecided } from './account';
import { ApiError } from './api';
import { CodeByMail, useWays } from './ByMail';
import { clients, refreshCoach } from './coaching';
import { giftLink, isGift, openedLink, sent, used } from './links';
import { openCode } from './mail';
import { whole } from './Paying';
import { insideApp, passkeys, usualBrowser } from './passkey';
import { useDomain } from './SpareKey';
import { askWayBack, OrKey } from './WayBack';
import { useBusy } from './waits';

interface Made {
  link: string;
  expires: number;
  gift: boolean;
  given: boolean;
}
/** Links made since the app was opened. The server keeps no link that could be shown again. */
let made: Made[] = [];
onNewPerson(() => {
  made = [];
});
/** A gift only before Christmas and at Christmas. */
const season = (d = new Date()) => d.getMonth() === 11 && d.getDate() <= 26;

export function Inviting() {
  const [busy, run] = useBusy();
  const [gift, setGift] = useState(season());
  if (!mayInvite()) return null;
  const make = () =>
    run(async () => {
      const { link, expires } = await invite();
      made = [...made, { link: gift ? giftLink(link) : link, expires, gift, given: false }];
      redraw();
    });
  const given = (m: Made) => {
    made = made.map(o => (o.link === m.link ? { ...o, given: true } : o));
    redraw();
  };
  const share = async (m: Made) => {
    // Android's own sheet does not say whether something was sent. To take it as given is safer: a link works once.
    if (SHELL) return void giveLink(m.link).then(() => given(m));
    try {
      await navigator.share({ url: m.link });
      given(m);
    } catch (e) {
      // Closed without sending, or not possible here: then it can still be copied.
      if ((e as Error).name !== 'AbortError') void copyText(m.link).then(() => given(m));
    }
  };
  return (
    <section>
      <h2>{t('account.invite')}</h2>
      {made.length > 0 && (
        <>
          <ul class="rows invites">
            {made.map((m, k) => (
              <li key={m.link}>
                <div class="row-main">
                  <b>
                    {t('invite.link', { n: k + 1 })} {m.given && <Icon name="check" />}
                  </b>
                  <small>
                    {t(m.gift ? 'invite.gift_until' : 'invite.until', {
                      day: date(m.expires, { day: 'numeric', month: 'long' }),
                    })}
                  </small>
                </div>
                <button type="button" class="btn small" onClick={() => void copyText(m.link).then(() => given(m))}>
                  {t('invite.copy')}
                </button>
                {canGive() && (
                  <button type="button" class="btn small" onClick={() => void share(m)}>
                    {t('invite.share')}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p class="dim">{t('invite.one_each')}</p>
        </>
      )}
      {season() && <Switch label={t('invite.as_gift')} on={gift} set={setGift} />}
      <button type="button" class={made.length ? 'btn' : 'btn main'} disabled={busy} onClick={make}>
        {t(made.length ? 'invite.another' : 'account.make_link')}
      </button>
    </section>
  );
}

/** later: a link back into an account that does not work yet. */
type Found =
  | { kind: Invited; from: string | null; history: boolean; weight?: boolean; free?: number | null }
  | { later: number }
  | 'gone'
  | 'failed';
/** What a coach will see beside the templates. */
const sees = (o: { history: boolean; weight?: boolean }) =>
  o.history && <p>{t(o.weight ? 'coach.offer_weight' : 'coach.offer_history')}</p>;
/** An invited person sees only what the invite is for. With a coach's link they plan for its sender at once. */
export function Join({ onOther }: { onOther: () => void }) {
  const plans = !!sent('coach');
  const code = sent('join') || sent('coach');
  const [busy, run] = useBusy();
  const [name, setName] = useState(openCode('join')?.name ?? '');
  const [mailing, setMailing] = useState(!!openCode('join'));
  const ways = useWays('');
  const [what, setWhat] = useState<Found | null>(null);
  const [here, setHere] = useState(passkeys() && !insideApp());
  /** The passkey window was closed, or never opened. */
  const [stuck, setStuck] = useState(false);
  const domain = useDomain('');
  /** Where a code by e-mail works too, the key is the small second choice. */
  const [keyAsked, setKeyAsked] = useState(false);
  /** Where a passkey cannot be made, or none came, a spare key can take its place. */
  const byKey = !!domain && !insideApp() && (stuck || !passkeys());
  /** With an address nothing has to be kept on this phone, but a small browser inside another app still loses the sign-in. */
  const byMail = ways.mail && !insideApp();
  const refused = (e: unknown) => e instanceof ApiError && ['forbidden', 'not_found', 'passkey', 'link'].includes(e.code);
  /** True while the invite can still be used. */
  const read = async () => {
    try {
      const found = await look(code);
      // The owner of the server alone may invite again: it still works for a coach who has an account.
      const good = found.kind !== 'coach' || !!found.joins;
      setWhat(good ? found : 'gone');
      return good;
    } catch (e) {
      if (e instanceof ApiError && e.code === 'not_yet' && e.when) {
        setWhat({ later: e.when });
        return false;
      }
      setWhat(refused(e) ? 'gone' : 'failed');
      if (!refused(e)) throw e;
      return false;
    }
  };
  const find = () => run(read);
  useEffect(find, []);
  const inside = (withKey = false) => {
    used();
    if (undecided()) return;
    // The key is shown only once. Everything else can wait: Home asks for a way back as well.
    if (plans && !withKey)
      return void attempt(refreshCoach).then(() => {
        const [first] = clients();
        replace(first ? { at: 'client', id: first.id } : { at: 'coach' });
      });
    replace({ at: withKey ? 'spareKey' : askWayBack() ? 'wayBack' : 'gyms', hello: me()!.name });
  };
  const enter = (withKey: boolean) =>
    run(
      async () => {
        try {
          await (withKey ? joinByKey(code, name.trim(), domain) : join(code, name.trim()));
        } catch (e) {
          // Somebody else was faster, or it only took too long: the invite itself knows.
          if (refused(e) && !(await read())) throw new ApiError('cancelled'); // the page says it already
          if (e instanceof ApiError && e.code === 'cancelled') setStuck(true);
          throw e;
        }
      },
      () => inside(withKey),
    );
  if (!what) return null;
  if (what === 'gone')
    return (
      <section>
        <h2>{t('invite.gone')}</h2>
        <p>{t('invite.gone_why')}</p>
        <Without />
        <Other onOther={onOther} />
      </section>
    );
  if (what === 'failed')
    return (
      <section>
        <button type="button" class="btn main" disabled={busy} onClick={find}>
          {t('invite.again')}
        </button>
      </section>
    );
  if ('later' in what)
    return (
      <section>
        <h2>{t('error.not_yet_when', { when: moment(what.later) })}</h2>
        <Without />
        <Other onOther={onOther} />
      </section>
    );
  const back = what.kind === 'recover'; // a link for somebody who lost their passkeys
  const title = back
    ? t('account.recover')
    : plans
      ? t('coach.offer', { who: what.from ?? '?' })
      : what.from
        ? t(isGift() ? 'invite.gift_from' : 'account.join_from', { who: what.from })
        : isGift()
          ? t('invite.gift')
          : '';
  return (
    <>
      <section>
        {!back && isGift() && <Icon name="gift" />}
        {title && <h2 data-own={plans}>{title}</h2>}
        {!back && <p>{t('invite.what', { app: APP_NAME })}</p>}
        {plans && sees(what)}
        {!back && !!what.free && <p>{t('plan.invited', { day: whole(Date.now() + what.free * 864e5), app: APP_NAME })}</p>}
        {here || byKey || (byMail && !back) ? (
          <>
            {!back && (
              <input
                type="text"
                value={name}
                maxLength={60}
                aria-label={t('account.your_name')}
                placeholder={t('account.your_name')}
                autocomplete="name"
                onInput={e => setName(e.currentTarget.value)}
              />
            )}
            {here && !mailing && (
              <button type="button" class="btn main" disabled={busy || (!back && !name.trim())} onClick={() => enter(false)}>
                {t(back ? 'account.add_passkey' : 'account.create')}
              </button>
            )}
            {here && !back && !mailing && <p class="dim">{t('invite.how')}</p>}
            {byMail &&
              !back &&
              (mailing ? (
                <>
                  <p>{t('mail.join_what')}</p>
                  <CodeByMail why="join" at="" name={name.trim()} label={t('mail.join')} then={inside} />
                  {!openCode('join') && here && (
                    <button type="button" class="link centre" onClick={() => setMailing(false)}>
                      {t('mail.join_not')}
                    </button>
                  )}
                </>
              ) : (
                <button type="button" class={here ? 'btn wide' : 'btn main'} onClick={() => setMailing(true)}>
                  {t('mail.join')}
                </button>
              ))}
            {byKey && !mailing && byMail && !back && !keyAsked && <OrKey onClick={() => setKeyAsked(true)} />}
            {byKey && !mailing && (keyAsked || !byMail || back) && (
              <>
                <p>{t(byMail && !back ? 'spare.finder' : here ? 'spare.join_stuck' : 'spare.join_what')}</p>
                <button
                  type="button"
                  class={here || keyAsked ? 'btn wide' : 'btn main'}
                  disabled={busy || (!back && !name.trim())}
                  onClick={() => enter(true)}
                >
                  {t('spare.join')}
                </button>
              </>
            )}
          </>
        ) : (
          <Elsewhere onHere={() => setHere(true)} />
        )}
      </section>
      {here && stuck && (
        <section>
          <h2>{t('invite.stuck')}</h2>
          <Elsewhere />
        </section>
      )}
      {(here || byKey || byMail) && <Other onOther={onOther} />}
    </>
  );
}
const Other = ({ onOther }: { onOther: () => void }) => (
  <button type="button" class="link centre" onClick={onOther}>
    {t('account.have_one')}
  </button>
);
/** The app needs no account, so nobody stands before a closed door. */
const Without = () => (
  <button
    type="button"
    class="btn main"
    onClick={() => {
      used();
      tab('home');
    }}
  >
    {t('invite.without')}
  </button>
);
/** Inside a chat app: the way to a real browser. */
function Elsewhere({ onHere }: { onHere?: () => void }) {
  const link = openedLink();
  const browser = usualBrowser();
  return (
    <>
      <p>{t('invite.elsewhere', { browser })}</p>
      <button type="button" class="btn main" onClick={() => void copyText(link)}>
        {t('invite.copy_link')}
      </button>
      {/* Some of these small browsers cannot copy, but let the text be held and copied. */}
      <input
        type="text"
        class="whole-link"
        readOnly
        value={link}
        aria-label={t('invite.copy_link')}
        onFocus={e => e.currentTarget.select()}
      />
      {onHere && passkeys() && (
        <button type="button" class="link centre" onClick={onHere}>
          {t('invite.here')}
        </button>
      )}
    </>
  );
}
/** Somebody opened a coach's link and is not signed in: who asks, and what it takes. */
export function CoachAsks({ onHere, onJoin }: { onHere?: (() => void) | undefined; onJoin?: () => void }) {
  const [who, setWho] = useState<string | null>('');
  const [joins, setJoins] = useState(false);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    look(sent('coach')).then(
      a => {
        setWho(a.from);
        setJoins(!!a.joins);
      },
      e => setGone(e instanceof ApiError && ['forbidden', 'not_found', 'link'].includes(e.code)),
    );
  }, []);
  if (gone)
    return (
      <section>
        <h2>{t('invite.gone')}</h2>
        <p>{t('invite.gone_why')}</p>
      </section>
    );
  return (
    <section>
      {who && <h2 data-own>{t('coach.offer', { who })}</h2>}
      {onHere ? (
        <Elsewhere onHere={onHere} />
      ) : (
        <>
          <p>{t('coach.sign_in_first')}</p>
          {joins && onJoin ? (
            <button type="button" class="btn wide" onClick={onJoin}>
              {t('coach.new_here')}
            </button>
          ) : (
            <p class="dim">{t('coach.no_account')}</p>
          )}
        </>
      )}
    </section>
  );
}
/** For somebody who has an account here already and opened an invite. */
export const Already = () => (sent('join') ? <p class="note">{t('invite.already')}</p> : null);
