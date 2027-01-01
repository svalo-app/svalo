import { useEffect, useState } from 'preact/hooks';
import { APP_NAME, HOME, SHELL } from '../config';
import { day, t, time } from '../i18n/i18n';
import { CloudCard } from '../settings/Cloud';
import { copyText } from '../shared/copy';
import { back, go, type Next, replace, routes } from '../shared/nav';
import { book, hush, S, say } from '../shared/store';
import { Bar, IconButton, Line, More, Seg, Sheet, Switch } from '../shared/ui';
import {
  addPasskey,
  attempt,
  confirmed,
  decide,
  deleteAccount,
  drop,
  me,
  moment,
  newUntil,
  pair,
  pairCode,
  refreshMe,
  rename,
  signedIn,
  signIn,
  signOut,
  undecide,
  undecided,
} from './account';
import { hereHost, serverNow, typedAddress } from './address';
import { answers, call } from './api';
import { AddressChanged, AddressSection, OtherWays } from './ByMail';
import { byBrowser, type Came, leaveNow, openBrowser, round } from './browser';
import { sync } from './engine';
import { Already, CoachAsks, Inviting, Join } from './Invite';
import { LetIn } from './LetIn';
import { codeAddress, codeShown, sent, wantsCode } from './links';
import { Away, Lost, MoveLine, said } from './MoveScreen';
import { openCode } from './mail';
import { AgreeCard, joinsFreely, NewAccount, PlanCard } from './Plan';
import { insideApp, passkeys } from './passkey';
import { BySpareKey, CameIn, NewHere, SpareKeySection } from './SpareKey';
import { useBusy, useFresh } from './waits';

export function AccountScreen({ next }: { next?: Next | undefined }) {
  const mine = me() && !signedIn()!.out;
  /** Somebody makes an account without an invite. */
  const [fresh, setFresh] = useState(!SHELL && !sent('join') && !sent('coach') && !!openCode('join'));
  const [invited, setInvited] = useState((!!sent('join') || (!!sent('coach') && !!openCode('join'))) && !SHELL);
  const app = !SHELL && !!sent('app');
  return (
    <div class="screen">
      <Bar title={invited && !mine ? t('invite.title', { app: APP_NAME }) : t('account')} />
      <main class="scroll pad settings">
        {undecided() ? (
          <Whose next={next} />
        ) : app ? (
          <LetIn />
        ) : mine ? (
          <Mine />
        ) : invited ? (
          <Join onOther={() => setInvited(false)} />
        ) : fresh && !signedIn() ? (
          <NewAccount onOther={() => setFresh(false)} />
        ) : (
          <SignIn next={next} onNew={() => setFresh(true)} onJoin={SHELL ? undefined : () => setInvited(true)} />
        )}
      </main>
    </div>
  );
}
/** Another server: what the last one never got, and what only it knew. */
function Moves({ m }: { m: NonNullable<NonNullable<ReturnType<typeof undecided>>['moves']> }) {
  return (
    <>
      <p data-own>{t('account.moves', { from: said(m.from), to: said(m.to) })}</p>
      <Lost {...m} />
    </>
  );
}
/** Somebody else signed in: what is on this device is not theirs. */
function Whose({ next }: { next?: Next | undefined }) {
  const w = undecided()!;
  const [busy, run] = useBusy();
  const choose = (what: 'keep' | 'clear') => {
    decide(what);
    entered(next);
  };
  return (
    <section class="stack">
      <h2>{w.moves ? t('account.other_place') : t('account.other', { whose: w.whose })}</h2>
      {w.moves && <Moves m={w.moves} />}
      <button type="button" class="btn wide" onClick={() => choose('clear')}>
        {t('account.other_clear', { name: w.name })}
      </button>
      <button type="button" class="btn wide" onClick={() => choose('keep')}>
        {S.mine.length
          ? t('account.other_keep', { n: S.mine.length, name: w.name })
          : t('account.other_keep_rest', { name: w.name })}
      </button>
      <button type="button" class="btn wide" disabled={busy} onClick={() => run(undecide)}>
        {t('cancel')}
      </button>
    </section>
  );
}
/** After signing in: on to what the link was for. */
const entered = (next?: Next) => {
  if (undecided()) return;
  if (sent('coach')) replace({ at: 'coach' });
  else if (wantsCode()) replace({ at: 'devices', code: true });
  else if (next && routes.at(-2)?.at === next) back();
  else if (next) replace({ at: next });
};
/** Which server the code is for, in full, before anything is sent there. */
function Where({ at, onPick }: { at: string; onPick: (at: string) => void }) {
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const [busy, run] = useBusy();
  const pick = (to: string) => {
    hush(); // what was wrong with the last one
    onPick(to);
    setTyping(false);
    setText('');
  };
  const use = () => {
    const to = typedAddress(text);
    if (!to) return say(t('account.address_wrong'));
    run(async () => ((await answers(to)) ? pick(to) : say(t('account.address_silent', { at: said(to) }))));
  };
  return (
    <>
      {at !== HOME && (
        <p class="note">
          {t('account.at')} <b data-own>{at}</b>
        </p>
      )}
      {/* A sign-in that ran out belongs to its server. Signing out comes first. */}
      {!signedIn() &&
        (typing ? (
          <div class="stack">
            <input
              type="text"
              inputmode="url"
              value={text}
              maxLength={200}
              aria-label={t('account.address')}
              placeholder={t('account.address')}
              autocapitalize="none"
              autocomplete="off"
              onInput={e => setText(e.currentTarget.value)}
            />
            <div class="pair">
              <button type="button" class="btn" onClick={() => setTyping(false)}>
                {t('cancel')}
              </button>
              <button type="button" class="btn" disabled={busy || !text.trim()} onClick={use}>
                {t('account.address_use')}
              </button>
            </div>
          </div>
        ) : (
          <div class="split-row">
            <button type="button" class="link" onClick={() => setTyping(true)}>
              {t('account.address_other')}
            </button>
            {at !== HOME && (
              <button type="button" class="link" onClick={() => pick(HOME)}>
                {said(HOME)}
              </button>
            )}
          </div>
        ))}
    </>
  );
}
/** The app opens the website, where the passkey works, and is signed in when it comes back. */
function InBrowser({ at, next, onCode }: { at: string; next?: Next | undefined; onCode: () => void }) {
  const [busy, run] = useBusy();
  const open = async () => {
    if (!(await openBrowser(at, { next }))) onCode();
  };
  return (
    <section>
      {round() && <p class="note">{t('account.unfinished')}</p>}
      <button type="button" class="btn main" disabled={busy} onClick={() => run(open)}>
        {t('account.sign_in')}
      </button>
      <p class="dim" data-own>
        {t('account.in_browser', { host: said(at) })}
      </p>
    </section>
  );
}
/** A confirmation needs the browser. Nobody is sent there without a word. */
export function ToBrowserSheet() {
  useEffect(() => () => leaveNow(false), []);
  const open = () => {
    leaveNow(true);
    back();
  };
  return (
    <Sheet title={t('account.confirm')}>
      <p data-own>{t('account.to_browser', { host: said(serverNow()) })}</p>
      <button type="button" class="btn main" onClick={open}>
        {t('account.open_browser')}
      </button>
    </Sheet>
  );
}
/** A code from another device, or in the Android app one from the website. */
function ByCode({ at, then }: { at: string; then: () => void }) {
  const [busy, run] = useBusy();
  const [code, setCode] = useState('');
  return (
    <section>
      <h2>{t(SHELL ? 'account.code_app' : 'account.code')}</h2>
      {SHELL && (
        <>
          <p data-own>{t('account.code_from', { at: said(at) })}</p>
          <button type="button" class="btn main" onClick={() => void open(codeAddress(at), '_blank')}>
            {t('account.code_get')}
          </button>
        </>
      )}
      <input
        type="text"
        class="code"
        value={code}
        maxLength={9}
        aria-label={t(SHELL ? 'account.code_app' : 'account.code')}
        placeholder={SHELL ? t('account.code_here') : undefined}
        autocapitalize="characters"
        autocomplete="one-time-code"
        onInput={e => setCode(e.currentTarget.value)}
      />
      <button
        type="button"
        class="btn wide"
        disabled={busy || code.replace(/\W/g, '').length < 8}
        onClick={() => run(() => pair(code, at), then)}
      >
        {t('account.use_code')}
      </button>
      {SHELL && !byBrowser(at) && <p class="dim">{t('account.code_none')}</p>}
    </section>
  );
}
function SignIn({ next, onNew, onJoin }: { next?: Next | undefined; onNew: () => void; onJoin?: (() => void) | undefined }) {
  const [busy, run] = useBusy();
  const [at, setAt] = useState(serverNow());
  const [typing, setTyping] = useState(false);
  /** Somebody signs in with an address: nothing else is on the screen until that is done or left. */
  const [alone, setAlone] = useState(false);
  const [anyway, setAnyway] = useState(!insideApp());
  const here = SHELL ? at : '';
  const browser = SHELL && !typing && byBrowser(at);
  const on = () => entered(next);
  // A chat app's own browser loses whoever signs in there, so the way to the real one comes first.
  if (sent('coach') && !anyway) return <CoachAsks onHere={() => setAnyway(true)} />;
  return (
    <>
      {signedIn()?.out && <p class="warn">{t(signedIn()!.ending ? 'account.maybe_gone' : 'account.ran_out')}</p>}
      {sent('coach') && <CoachAsks {...(onJoin ? { onJoin } : {})} />}
      {wantsCode() && <p class="note">{t('account.code_sign_in')}</p>}
      {!alone && passkeys() && (
        <section>
          <button type="button" class="btn main" disabled={busy} onClick={() => run(signIn, on)}>
            {t('account.sign_in')}
          </button>
        </section>
      )}
      {!alone && !signedIn() && !sent('coach') && joinsFreely() && (
        <button type="button" class="btn wide" onClick={onNew}>
          {t('plan.new')}
        </button>
      )}
      {!alone && browser && <InBrowser at={at} next={next} onCode={() => setTyping(true)} />}
      <OtherWays key={at} at={here} alone={setAlone} then={on} />
      {!alone && (
        <>
          {!browser && <ByCode key={at} at={at} then={on} />}
          {browser && (
            <button type="button" class="link centre" onClick={() => setTyping(true)}>
              {t('account.code_instead')}
            </button>
          )}
          {typing && byBrowser(at) && (
            <button type="button" class="link centre" onClick={() => setTyping(false)}>
              {t('account.no_code')}
            </button>
          )}
          <BySpareKey at={at} then={on} />
          <AddressChanged at={here} />
          {SHELL && (
            <Where
              at={at}
              onPick={to => {
                setAt(to);
                setTyping(false);
              }}
            />
          )}
          {signedIn()?.out ? (
            <button type="button" class="btn wide" onClick={() => run(() => signOut(false))}>
              {t('account.sign_out')}
            </button>
          ) : (
            <>
              <CloudCard />
              <More label={t('account.why')}>
                <p>{t('account.optional')}</p>
                <p>{t('account.new')}</p>
              </More>
            </>
          )}
        </>
      )}
    </>
  );
}
/** Back from the browser, on whatever screen the app is by now. */
export const whenIn = (after: Promise<Came>) =>
  void attempt(async () => {
    const came = await after;
    if (!came) {
      if (!me()) say(t('account.nobody_asked'));
      return;
    }
    const top = routes.at(-1)!.at;
    if (undecided()) return top === 'account' ? undefined : go({ at: 'account' });
    if (came.as) {
      if (came.next && top === 'home') go({ at: came.next });
      return say(t('account.confirmed'));
    }
    if (!me() || signedIn()!.out) return;
    if (top === 'account') entered(came.next);
    else if (came.next && top !== came.next) go({ at: came.next });
    say(t('account.signed_in', { name: me()!.name }));
  });
interface Server {
  inviting: 'owner' | 'everyone';
  hosted: boolean;
  /** Only where the owner has set up that somebody asks, from server 0.3.1. */
  news?: {
    on: boolean;
    from: string;
    running: string;
    newer: { version: string; day: string; security: boolean; link: string } | null;
  };
}
/** Only the owner of the server sees this. */
function OwnServer() {
  const [s, set] = useState<Server | null>(null);
  const [busy, run] = useBusy();
  useEffect(() => {
    // An older server does not know it.
    void call<Server>('GET', '/server').then(set, () => {});
  }, []);
  if (!s) return null;
  const change = (what: { inviting: Server['inviting'] } | { news: boolean }) =>
    run(async () => set(await confirmed(() => call<Server>('PATCH', '/server', what))));
  const pick = (inviting: Server['inviting']) => change({ inviting });
  const news = s.news && <ServerNews n={s.news} busy={busy} set={on => change({ news: on })} />;
  if (s.hosted) return news || null;
  return (
    <>
      {news}
      <section>
        <h2>{t('account.who_invites')}</h2>
        <fieldset disabled={busy}>
          <Seg
            label={t('account.who_invites')}
            value={s.inviting}
            options={[
              ['owner', t('account.only_me')],
              ['everyone', t('account.everyone')],
            ]}
            onPick={pick}
          />
        </fieldset>
      </section>
    </>
  );
}
/** Whether there is a newer server program. The server never installs it by itself. */
function ServerNews({ n, busy, set }: { n: NonNullable<Server['news']>; busy: boolean; set: (on: boolean) => void }) {
  const { newer } = n;
  return (
    <section>
      <h2>{t('server.yours')}</h2>
      {newer && (
        <div class="stack">
          <b class={newer.security ? 'warn-text' : ''}>
            {t(newer.security ? 'notice.new_server_repair' : 'notice.new_server', { who: newer.version })}
          </b>
          {/* Only ever to GitHub, whatever a server says. */}
          {newer.link.startsWith('https://github.com/') && (
            <a class="source" href={newer.link} target="_blank" rel="noreferrer">
              {t('server.at_github')}
            </a>
          )}
        </div>
      )}
      <p class="dim">{t('server.running', { version: n.running })}</p>
      <fieldset disabled={busy}>
        <Switch label={t('server.news')} on={n.on} set={set} />
      </fieldset>
      <p class="dim" data-own>
        {t('server.news_what', { from: n.from })}
      </p>
    </section>
  );
}
/** A code that signs in one more device. forApp: somebody came from the app to fetch it. */
function NewCode({ forApp }: { forApp?: boolean }) {
  const [busy, run] = useBusy();
  const [code, setCode] = useState<{ code: string; expires: number } | null>(null);
  if (!code)
    return (
      <button
        type="button"
        class={forApp ? 'btn main' : 'btn'}
        disabled={busy}
        onClick={() => run(async () => setCode(await pairCode()))}
      >
        {t(forApp ? 'app.make_code' : 'account.add_device')}
      </button>
    );
  return (
    <div class="give">
      <b class="code">{code.code}</b>
      <button type="button" class="btn" onClick={() => void copyText(code.code, true)}>
        {t('invite.copy')}
      </button>
      <small>{t(forApp ? 'account.code_back' : 'account.code_until', { time: time(code.expires) })}</small>
      <small>{t('account.code_secret')}</small>
    </div>
  );
}
/** Who is signed in where. One tap signs a device out. */
function Devices({ forApp }: { forApp?: boolean }) {
  const [, run] = useBusy();
  const { devices } = signedIn()!.me;
  return (
    <section>
      <h2>{t('account.devices')}</h2>
      <ul class="rows">
        {devices.map(d => (
          <li key={d.id}>
            <div class="row-main">
              <b>{d.name}</b>
              <small>{d.current ? t('account.this_device') : t('account.used', { when: day(d.used) })}</small>
            </div>
            {!d.current && (
              <IconButton
                icon="close"
                label={t('account.sign_out_device', { name: d.name })}
                onClick={() => run(() => drop('devices', d.id))}
              />
            )}
          </li>
        ))}
      </ul>
      {!forApp && <NewCode />}
    </section>
  );
}
export function DevicesScreen({ code }: { code?: boolean | undefined }) {
  useFresh(refreshMe);
  useEffect(codeShown, []);
  return (
    <div class="screen">
      <Bar title={t('account.devices')} />
      <main class="scroll pad settings">
        {signedIn() && !signedIn()!.out && (
          <>
            {code && (
              <section>
                <h2>{t('account.code_for_app')}</h2>
                <NewCode forApp />
              </section>
            )}
            <Devices forApp={!!code} />
          </>
        )}
      </main>
    </div>
  );
}
function Mine() {
  useFresh(refreshMe);
  const a = signedIn()!;
  const { left } = book;
  const until = newUntil();
  const [busy, run] = useBusy();
  const [name, setName] = useState(a.me.name);
  const [leaving, setLeaving] = useState<'out' | 'delete' | null>(null);
  /** Still here: then it waits, and the card about it is far up. */
  const waits = () => {
    const l = me()?.later?.find(o => o.what === 'leave');
    if (l) say(t('later.leave', { when: moment(l.due) }));
    setLeaving(null);
  };
  return (
    <>
      <Already />
      <Away whole />
      <CameIn />
      <NewHere />
      <section>
        <h2>{t('account.your_name')}</h2>
        <div class="split-row">
          <input type="text" value={name} aria-label={t('account.your_name')} onInput={e => setName(e.currentTarget.value)} />
          <button
            type="button"
            class="btn"
            disabled={busy || !name.trim() || name.trim() === a.me.name}
            onClick={() => run(() => rename(name.trim()))}
          >
            {t('save')}
          </button>
        </div>
      </section>
      <section>
        <div class="split-row">
          <span>{a.synced ? t('account.synced', { when: moment(a.synced) }) : t('account.not_synced')}</span>
          <button type="button" class="btn small" onClick={() => void sync(true)}>
            {t('account.sync')}
          </button>
        </div>
        {SHELL && (
          <p class="dim">
            {t('account.at')} <span data-own>{serverNow()}</span>
          </p>
        )}
        {a.paused && <p class="warn">{t('error.paused')}</p>}
        {a.stuck && <p class="warn">{t('account.stuck')}</p>}
        {left.waiting > 0 && <p class="dim">{t('account.unsent', { n: left.waiting })}</p>}
        {left.refused > 0 && (
          <p class="warn">
            {until
              ? t('account.refused_new', { n: left.refused, when: moment(until) })
              : t('account.refused', { n: left.refused })}
          </p>
        )}
      </section>
      <AgreeCard />
      <PlanCard />
      <Devices />
      {passkeys() && (
        <section>
          <h2>{t('account.passkeys')}</h2>
          <ul class="rows">
            {a.me.passkeys.map(p => (
              <li key={p.id}>
                <div class="row-main">
                  <b>{p.name}</b>
                  <small>{t('account.since', { when: day(p.created) })}</small>
                </div>
                {(a.me.passkeys.length > 1 || a.me.email) && (
                  <IconButton
                    icon="close"
                    label={t('remove_what', { what: p.name })}
                    onClick={() => run(() => drop('passkeys', p.id))}
                  />
                )}
              </li>
            ))}
          </ul>
          <button type="button" class="btn" disabled={busy} onClick={() => run(addPasskey)}>
            {t('account.add_passkey')}
          </button>
        </section>
      )}
      <SpareKeySection />
      <AddressSection />
      {a.me.gymCare && <Line label={t('care.hidden')} onClick={() => go({ at: 'gymHidden' })} />}
      <MoveLine />
      {a.me.owner && <OwnServer />}
      <Inviting />
      <section>
        {leaving === null ? (
          <div class="pair">
            <button type="button" class="btn" onClick={() => setLeaving('out')}>
              {t('account.sign_out')}
            </button>
            <button type="button" class="btn danger" onClick={() => setLeaving('delete')}>
              {t('account.delete')}
            </button>
          </div>
        ) : leaving === 'out' ? (
          <div class="stack">
            <button type="button" class="btn wide" disabled={busy} onClick={() => run(() => signOut(false))}>
              {t('account.out_keep', { n: S.mine.length })}
            </button>
            <button type="button" class="btn wide danger" disabled={busy} onClick={() => run(() => signOut(true))}>
              {t('account.out_clear')}
            </button>
            <button type="button" class="btn wide" onClick={() => setLeaving(null)}>
              {t('cancel')}
            </button>
          </div>
        ) : (
          <div class="stack">
            <p>{t('account.delete_what')}</p>
            {(a.me.plan?.state === 'paid' || a.me.plan?.state === 'late') && !SHELL && (
              <p>{t(a.me.plan.withdraw ? 'plan.delete_withdraw' : 'plan.delete')}</p>
            )}
            <p>{t(hereHost() === HOME ? 'copies.here' : 'copies.other')}</p>
            <button type="button" class="btn wide danger" disabled={busy} onClick={() => run(deleteAccount, waits)}>
              {t('account.delete_yes')}
            </button>
            <button type="button" class="btn wide" onClick={() => setLeaving(null)}>
              {t('cancel')}
            </button>
          </div>
        )}
      </section>
    </>
  );
}
