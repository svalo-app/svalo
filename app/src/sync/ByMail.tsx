// Signing in, joining and confirming with an address: a code by e-mail, or a password.
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { SHELL } from '../config';
import { day, t, time } from '../i18n/i18n';
import { hush, say } from '../shared/store';
import { useNow } from '../shared/ui';
import { canConfirm, me, moment } from './account';
import { hereHost, serverNow } from './address';
import {
  addressBack,
  askCode,
  byPassword,
  dropAddress,
  dropCode,
  openCode,
  setPassword,
  typeCode,
  type Why,
  wholeAddress,
} from './mail';
import { useBusy } from './waits';
import { askWays, NONE, type Ways, waysAt } from './ways';

/** What this server offers. Nothing while it is asked, and nothing where it does not answer. */
export function useWays(at: string): Ways {
  useEffect(() => {
    void askWays(at).catch(() => {});
  }, [at]);
  return waysAt(at) ?? NONE;
}
/** A real form, so that the keyboard's own button sends it and a password manager knows what it sees. */
function Form({ onSend, children }: { onSend: () => void; children: ComponentChildren }) {
  return (
    <form
      class="stack"
      noValidate
      onSubmit={e => {
        e.preventDefault();
        hush(); // what was wrong with the last try
        onSend();
      }}
    >
      {children}
    </form>
  );
}
function Address({ value, set }: { value: string; set: (text: string) => void }) {
  return (
    <input
      type="email"
      data-own
      value={value}
      maxLength={254}
      aria-label={t('mail.address')}
      placeholder={t('mail.address')}
      autocomplete="username"
      autocapitalize="none"
      spellcheck={false}
      onInput={e => set(e.currentTarget.value)}
    />
  );
}
function Password({ value, set, fresh }: { value: string; set: (text: string) => void; fresh?: boolean }) {
  const [seen, setSeen] = useState(false);
  const label = t(fresh ? 'password.new' : 'password.title');
  const field = {
    'data-own': true,
    value,
    'aria-label': label,
    placeholder: label,
    autocomplete: fresh ? 'new-password' : 'current-password',
    autocapitalize: 'none',
    spellcheck: false,
    onInput: (e: { currentTarget: HTMLInputElement }) => set(e.currentTarget.value),
    /** What password managers go by when they make one. */
    ...(fresh ? { passwordrules: 'minlength: 15; maxlength: 128;' } : {}),
  } as const;
  return (
    <>
      <div class="split-row">
        {seen ? <input type="text" {...field} /> : <input type="password" {...field} />}
        <button type="button" class="btn" aria-pressed={seen} onClick={() => setSeen(!seen)}>
          {t('password.show')}
        </button>
      </div>
      {fresh && <p class="dim">{t('password.what', { host: new URL(hereHost()).host })}</p>}
    </>
  );
}
/** Checked here first, so that a slip of the finger costs no mail. */
const whole = (address: string) => {
  const good = wholeAddress(address);
  if (!good) say(t('mail.not_whole'));
  return good;
};

/** So long nobody asks for another one: mails take a moment. */
const PAUSE = 6e4;
/** From the address to the code in the mail. fresh: a new password comes along with the code. */
export function CodeByMail({
  why,
  at,
  label,
  name,
  terms,
  start = '',
  fresh,
  then,
}: {
  why: Why;
  at: string;
  /** The button that uses the code. */
  label: string;
  /** Of somebody who joins. '' = not typed yet. */
  name?: string;
  /** What they agreed to, see askCode. */
  terms?: string;
  start?: string;
  fresh?: boolean;
  then: () => void;
}) {
  const [address, setAddress] = useState(start);
  const [code, setCode] = useState('');
  const [password, setWord] = useState('');
  const [busy, run] = useBusy();
  const now = useNow(1000);
  const open = openCode(why, at);
  const ask = (to: string) =>
    run(
      () => askCode(why, at, to, name ?? open?.name, terms),
      () => setCode(''),
    );
  if (!open)
    return (
      <Form onSend={() => whole(address) && ask(address)}>
        <Address value={address} set={setAddress} />
        <button type="submit" class="btn wide" disabled={busy || !address.trim() || name === ''}>
          {t('mail.send')}
        </button>
      </Form>
    );
  return (
    // The name may still be corrected after the code was sent.
    <Form onSend={() => run(() => typeCode({ ...open, name: name || open.name }, code, fresh ? password : undefined), then)}>
      <p data-own>
        {t(why === 'signin' || why === 'forgot' ? 'mail.sent_if' : 'mail.sent', {
          address: open.address,
          time: time(open.expires),
        })}
      </p>
      {/* For the password manager: whose password this is. */}
      {fresh && <input type="email" value={open.address} autocomplete="username" readOnly hidden />}
      <input
        type="text"
        class="code"
        data-own
        value={code}
        maxLength={24}
        aria-label={t('mail.code')}
        placeholder={t('account.code_here')}
        autocapitalize="characters"
        autocomplete="one-time-code"
        spellcheck={false}
        onInput={e => setCode(e.currentTarget.value)}
      />
      {fresh && <Password value={password} set={setWord} fresh />}
      <button type="submit" class="btn main" disabled={busy || code.replace(/[^a-z\d]/gi, '').length < 8 || (fresh && !password)}>
        {label}
      </button>
      <p class="dim">{t('mail.only_here')}</p>
      <p class="dim">{t('mail.nothing')}</p>
      <div class="pair">
        <button type="button" class="btn" onClick={dropCode}>
          {t('mail.other')}
        </button>
        <button type="button" class="btn" disabled={busy || now < open.sent + PAUSE} onClick={() => ask(open.address)}>
          {t('mail.again')}
        </button>
      </div>
    </Form>
  );
}
function ByPassword({
  at,
  start,
  label,
  onForgot,
  then,
}: {
  at: string;
  start: string;
  label: string;
  onForgot?: (() => void) | undefined;
  then: () => void;
}) {
  const [address, setAddress] = useState(start);
  const [password, setWord] = useState('');
  const [busy, run] = useBusy();
  return (
    <Form onSend={() => whole(address) && run(() => byPassword(at, address, password), then)}>
      <Address value={address} set={setAddress} />
      <Password value={password} set={setWord} />
      <button type="submit" class="btn main" disabled={busy || !address.trim() || !password}>
        {label}
      </button>
      {onForgot && (
        <button type="button" class="link centre" onClick={onForgot}>
          {t('password.forgot')}
        </button>
      )}
    </Form>
  );
}
type Way = 'mail' | 'password' | 'forgot';
/**
 * Beside the passkey: a code by e-mail, or a password. In the Android app only the code, because a password manager would not know the page there.
 * mine: the person is signed in here, and only confirms with what they have. except: the way they came in, which proves nothing more.
 * alone: told when one of them is open, so that the screen shows nothing else.
 */
export function OtherWays({
  at,
  mine,
  except,
  alone,
  then,
}: {
  at: string;
  mine?: boolean;
  except?: string | undefined;
  alone?: (open: boolean) => void;
  then: () => void;
}) {
  const ways = useWays(at);
  const has = mine ? { mail: !!me()?.email, password: !!me()?.password } : { mail: true, password: true };
  const mail = ways.mail && has.mail && except !== 'mail';
  const password = ways.password && has.password && except !== 'password' && !SHELL;
  const [picked, pick] = useState<Way | null>(openCode('forgot', at) ? 'forgot' : openCode('signin', at) ? 'mail' : null);
  useEffect(() => alone?.(!!picked && (mail || password)), [picked, mail, password]);
  if (!mail && !password) return null;
  const start = (mine && me()?.email?.address) || '';
  const label = t(mine ? 'account.app_yes_confirm' : 'account.sign_in');
  const other = (way: Way | null) => () => {
    hush();
    dropCode();
    pick(way);
  };
  return (
    <section>
      {picked && <h2>{t(picked === 'mail' ? 'mail.by' : picked === 'forgot' ? 'password.new' : 'password.title')}</h2>}
      {picked === 'mail' && <CodeByMail key="mail" why="signin" at={at} start={start} label={label} then={then} />}
      {picked === 'password' && (
        <ByPassword at={at} start={start} label={label} onForgot={mine ? undefined : other('forgot')} then={then} />
      )}
      {picked === 'forgot' && (
        <CodeByMail key="forgot" why="forgot" at={at} start={start} fresh label={t('password.use')} then={then} />
      )}
      <div class={!picked && mail && password ? 'pair' : 'stack'}>
        {mail && picked !== 'mail' && (
          <button type="button" class={picked ? 'link centre' : 'btn'} onClick={other('mail')}>
            {t('mail.by')}
          </button>
        )}
        {password && picked !== 'password' && (
          <button type="button" class={picked ? 'link centre' : 'btn'} onClick={other('password')}>
            {t('password.title')}
          </button>
        )}
        {picked && alone && (
          <button type="button" class="link centre" onClick={other(null)}>
            {t('mail.all_ways')}
          </button>
        )}
      </div>
    </section>
  );
}
/** Named like this in the mail that brings the code. */
export function AddressChanged({ at }: { at: string }) {
  const ways = useWays(at);
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [busy, run] = useBusy();
  if (!ways.mail && !ways.password) return null;
  if (!open)
    return (
      <button type="button" class="link centre" onClick={() => setOpen(true)}>
        {t('mail.changed')}
      </button>
    );
  const take = () =>
    whole(address) &&
    run(
      () => addressBack(at, address, code),
      () => {
        say(t('mail.changed_done'));
        setOpen(false);
      },
    );
  return (
    <section>
      <h2>{t('mail.changed')}</h2>
      <p>{t('mail.changed_what')}</p>
      <Form onSend={take}>
        <Address value={address} set={setAddress} />
        <input
          type="text"
          class="code"
          data-own
          value={code}
          maxLength={24}
          aria-label={t('mail.code')}
          placeholder={t('account.code_here')}
          autocapitalize="characters"
          autocomplete="off"
          spellcheck={false}
          onInput={e => setCode(e.currentTarget.value)}
        />
        <button type="submit" class="btn wide" disabled={busy || !address.trim() || !code.trim()}>
          {t('mail.changed_do')}
        </button>
      </Form>
    </section>
  );
}
/** In the account: the address, and the password that belongs to it. */
export function AddressSection() {
  const at = SHELL ? serverNow() : '';
  const ways = useWays(at);
  const [busy, run] = useBusy();
  const [doing, setDoing] = useState<'address' | 'password' | 'remove' | null>(null);
  const [password, setWord] = useState('');
  const mine = me();
  if (!mine || mine.email === undefined || !(ways.mail || ways.password)) return null;
  const { email } = mine;
  const typing = doing === 'address' || !!openCode('email');
  const done = () => {
    setDoing(null);
    setWord('');
  };
  return (
    <section>
      <h2>{t('mail.title')}</h2>
      {email ? (
        <p data-own>
          <b class="address">{email.address}</b>
        </p>
      ) : (
        <p>{t('mail.why')}</p>
      )}
      {email?.shut && email.shut > Date.now() ? <p class="warn">{t('mail.shut', { when: moment(email.shut) })}</p> : null}
      {!canConfirm() ? (
        <p class="dim">{t(SHELL ? 'spare.on_website' : 'spare.with_passkey')}</p>
      ) : typing ? (
        <>
          <p>{t('mail.whoever')}</p>
          <CodeByMail why="email" at={at} label={t('mail.use')} then={done} />
          {!openCode('email') && (
            <button type="button" class="btn wide" onClick={done}>
              {t('cancel')}
            </button>
          )}
        </>
      ) : doing === 'password' ? (
        <Form onSend={() => run(() => setPassword(password), done)}>
          <input type="email" value={email?.address} autocomplete="username" readOnly hidden />
          <Password value={password} set={setWord} fresh />
          <div class="pair">
            <button type="button" class="btn" onClick={done}>
              {t('cancel')}
            </button>
            <button type="submit" class="btn" disabled={busy || !password}>
              {t('save')}
            </button>
          </div>
        </Form>
      ) : doing === 'remove' ? (
        <div class="stack">
          <p>{t(mine.password ? 'mail.remove_both' : 'mail.remove_what')}</p>
          <div class="pair">
            <button type="button" class="btn" onClick={done}>
              {t('cancel')}
            </button>
            <button type="button" class="btn danger" disabled={busy} onClick={() => run(dropAddress, done)}>
              {t('mail.remove')}
            </button>
          </div>
        </div>
      ) : email ? (
        <>
          <div class="pair">
            <button type="button" class="btn danger" onClick={() => setDoing('remove')}>
              {t('mail.remove')}
            </button>
            <button type="button" class="btn" onClick={() => setDoing('address')}>
              {t('mail.change')}
            </button>
          </div>
          {ways.password && !SHELL && (
            <div class="split-row">
              <span>{mine.password ? t('password.set', { when: day(mine.password.created) }) : t('password.none')}</span>
              <button type="button" class="btn small" onClick={() => setDoing('password')}>
                {t(mine.password ? 'mail.change' : 'password.make')}
              </button>
            </div>
          )}
        </>
      ) : (
        <button type="button" class="btn" onClick={() => setDoing('address')}>
          {t('mail.add')}
        </button>
      )}
    </section>
  );
}
