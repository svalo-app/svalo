// The spare key on screen, and what it brings along: somebody came in with it or with a link, and a link that waits. Rules: "Ways back in" in docs/api.md.
import { useEffect, useState } from 'preact/hooks';
import { SHELL } from '../config';
import { day, facts, type Key, t } from '../i18n/i18n';
import { copyText } from '../shared/copy';
import { back, go, replace } from '../shared/nav';
import { say } from '../shared/store';
import { Bar, IconButton, More, Sheet } from '../shared/ui';
import {
  byKey,
  canConfirm,
  dropKey,
  haveKey,
  known,
  makeKey,
  me,
  moment,
  neverWritten,
  newUntil,
  nowKnown,
  putBack,
  refreshMe,
  refuse,
  signedIn,
  signIn,
  useKey as signInWith,
  steps,
  stopLater,
  stopLink,
} from './account';
import { serverNow } from './address';
import { ApiError } from './api';
import { OtherWays } from './ByMail';
import { sync } from './engine';
import { passkeys } from './passkey';
import { cleaned, inFours, type Needs, proofGiven, shownTo, spareDomain } from './spare';
import type { Later, Return } from './types';
import { useBusy } from './waits';

/** What keys of this server are bound to. '' while it is asked, and where there are none: then nothing about them is shown. */
export function useDomain(at: string): string {
  const [found, set] = useState({ at, domain: '' });
  useEffect(() => {
    let here = true;
    void spareDomain(at).then(d => here && set({ at, domain: d ?? '' }));
    return () => {
      here = false;
    };
  }, [at]);
  return found.at === at ? found.domain : '';
}
/** Asked at the tap, so that a server that does not answer is told and not only a grey button. */
async function domainNow(): Promise<string> {
  const domain = await spareDomain(serverNow());
  if (!domain) throw new ApiError('offline');
  return domain;
}
/** The one time that the key can be seen. */
function Shown({ onHave }: { onHave: () => void }) {
  const key = shownTo(me()?.id);
  return (
    <div class="stack" data-own>
      <b class="code spare">{inFours(key)}</b>
      <p>{t('spare.once')}</p>
      <p>{t('spare.whoever')}</p>
      <div class="pair">
        <button type="button" class="btn" onClick={() => void copyText(inFours(key), true)}>
          {t('invite.copy')}
        </button>
        <button
          type="button"
          class="btn main"
          onClick={() => {
            haveKey();
            onHave();
          }}
        >
          {t('spare.have')}
        </button>
      </div>
    </div>
  );
}
/** After joining with one, and from Home while it was not said to be written down. */
export function SpareKeyScreen({ hello }: { hello?: string | undefined }) {
  const on = () => (hello === undefined ? back() : replace({ at: 'gyms', hello }));
  return (
    <div class="screen">
      <Bar title={t('spare.title')} />
      <main class="scroll pad settings">{shownTo(me()?.id) && <Shown onHave={on} />}</main>
    </div>
  );
}
function Field({ label, busy, onKey }: { label: string; busy: boolean; onKey: (key: string) => void }) {
  const [text, set] = useState('');
  const use = () => {
    const key = cleaned(text);
    if (key) onKey(key);
    else say(t('spare.not_whole'));
  };
  return (
    <div class="stack">
      <input
        type="text"
        class="code spare"
        data-own
        value={text}
        maxLength={60}
        aria-label={t('spare.title')}
        placeholder={t('spare.title')}
        autocapitalize="characters"
        autocomplete="off"
        autocorrect="off"
        spellcheck={false}
        onInput={e => set(e.currentTarget.value)}
      />
      <button type="button" class="btn wide" disabled={busy || !text.trim()} onClick={use}>
        {label}
      </button>
    </div>
  );
}
/** On the screen for signing in, below the usual ways. */
export function BySpareKey({ at, then }: { at: string; then: () => void }) {
  const domain = useDomain(at);
  const [open, setOpen] = useState(false);
  const [busy, run] = useBusy();
  if (!domain) return null;
  return open ? (
    <section>
      <h2>{t('spare.title')}</h2>
      <Field label={t('account.sign_in')} busy={busy} onKey={key => run(() => signInWith(key, domain, at), then)} />
    </section>
  ) : (
    <button type="button" class="link centre" onClick={() => setOpen(true)}>
      {t('spare.use')}
    </button>
  );
}
/** Asks for the key, a password or a code where others are asked for their passkey. */
export function ConfirmSheet({ needs }: { needs?: Needs | undefined }) {
  const [busy, run] = useBusy();
  useEffect(() => () => proofGiven(false), []);
  const mail = needs !== 'strong' && !!me()?.email;
  const given = () => {
    proofGiven(true);
    back();
  };
  return (
    <Sheet title={t(mail ? 'account.confirm' : 'spare.confirm')}>
      {!mail && neverWritten() && <p class="note">{t('spare.never_link')}</p>}
      {mail && <OtherWays at={SHELL ? serverNow() : ''} mine except={needs && 'mail'} then={given} />}
      {me()?.spareKey && (
        <>
          {mail && <h2>{t('spare.title')}</h2>}
          <Field label={t('spare.go_on')} busy={busy} onKey={key => run(async () => signInWith(key, await domainNow()), given)} />
        </>
      )}
    </Sheet>
  );
}
/** In the account: whether there is one, a new one, and no more. */
export function SpareKeySection() {
  const domain = useDomain(serverNow());
  const [busy, run] = useBusy();
  const [sure, setSure] = useState(false);
  const mine = me();
  if (!mine) return null;
  const key = mine.spareKey;
  const shown = shownTo(mine.id);
  if (!shown && (!domain || key === undefined)) return null;
  const make = () =>
    run(
      () => makeKey(domain),
      () => setSure(false),
    );
  return (
    <section>
      <h2>{t('spare.title')}</h2>
      {shown ? (
        <Shown onHave={() => {}} />
      ) : (
        <>
          {key ? <p>{t('spare.made', { when: day(key.created) })}</p> : <p>{t('spare.what')}</p>}
          {neverWritten() && (
            <>
              <p class="warn">{t('spare.never_why')}</p>
              <button type="button" class="btn" onClick={haveKey}>
                {t('spare.have')}
              </button>
            </>
          )}
          {key?.doubtful && <p class="warn">{t('spare.doubtful')}</p>}
          {!canConfirm() ? (
            <p class="dim">{t(SHELL ? 'spare.on_website' : 'spare.with_passkey')}</p>
          ) : sure ? (
            <div class="stack">
              <p>{t('spare.replaces')}</p>
              <div class="pair">
                <button type="button" class="btn" onClick={() => setSure(false)}>
                  {t('cancel')}
                </button>
                <button type="button" class="btn" disabled={busy} onClick={make}>
                  {t('spare.new')}
                </button>
              </div>
            </div>
          ) : (
            <div class={key && !byKey() ? 'pair' : 'stack'}>
              {key && !byKey() && (
                <button type="button" class="btn danger" disabled={busy} onClick={() => run(dropKey)}>
                  {t('spare.drop')}
                </button>
              )}
              <button type="button" class="btn" disabled={busy} onClick={() => (key ? setSure(true) : make())}>
                {t(key ? 'spare.new' : 'spare.make')}
              </button>
            </div>
          )}
          <More label={t('spare.how')}>
            <p>{t('spare.how_text')}</p>
          </More>
        </>
      )}
    </section>
  );
}

const newest = (l: Return[]) => [...l].sort((a, b) => b.at - a.at)[0];
const returns = () => (signedIn()?.out ? [] : (me()?.returns ?? []));
/** The key that let them in is the only way in for the person as well. */
const onlyWay = (r: Return) => r.how === 'spare' && byKey() && !me()?.email;
/** A way in that this app does not know is still one. */
const HOW: Partial<Record<string, Key>> = {
  spare: 'back.with_key',
  link: 'back.with_link',
  password: 'back.with_password',
  mail: 'back.with_mail',
  google: 'back.with_google',
};
const STEPS = new Map<string, Key>([
  ['passkey', 'later.passkey'],
  ['spare', 'later.spare'],
  ['email', 'later.email'],
  ['address', 'later.address'],
  ['leave', 'later.leave'],
  ['leave operator', 'later.operator'],
  ['spare replaced', 'later.spare_before'],
  ['password replaced', 'later.password_before'],
]);
/** When a step that waits happens, and for whom. */
const waiting = (l: Later) => t(STEPS.get(`${l.what} ${l.arg}`) ?? STEPS.get(l.what) ?? 'later.other', { when: moment(l.due) });
/** On Home and in the account, until it is answered. Several at once are asked about one after the other. */
export function CameIn() {
  const [busy, run] = useBusy();
  const r = newest(returns().filter(o => !o.mine && !o.refused && !known(o.id)));
  const undone = newest(returns().filter(o => o.refused && o.records > 0 && !known(`${o.id} back`)));
  const link = signedIn()?.out ? null : me()?.recover;
  const waits = link && link.expires > Date.now() ? link : null;
  return (
    <>
      {steps().map(l => (
        <section class="question" key={l.id}>
          <h2>{waiting(l)}</h2>
          <p data-own>
            {l.arg === 'operator' ? t('later.why_operator') : t('later.why', { device: l.device, when: moment(l.at) })}
          </p>
          {l.arg === 'replaced' && <p>{t('later.both')}</p>}
          <button
            type="button"
            class="btn"
            disabled={busy}
            onClick={() =>
              run(
                () => stopLater(l),
                () => say(t(l.arg === 'replaced' ? 'later.old_stays' : 'later.stopped')),
              )
            }
          >
            {t('back.stop')}
          </button>
        </section>
      ))}
      {r && (
        <section class="question" key={r.id}>
          <h2>{t(HOW[r.how] ?? 'back.with_other')}</h2>
          <p data-own>{facts(r.device, moment(r.at))}</p>
          <div class="pair">
            <button type="button" class="btn" onClick={() => nowKnown(r.id)}>
              {t('back.was_me')}
            </button>
            <button
              type="button"
              class="btn"
              disabled={busy}
              onClick={() =>
                onlyWay(r)
                  ? go({ at: 'notMe', id: r.id })
                  : run(
                      () => refuse(r.id),
                      () => ended(r),
                    )
              }
            >
              {t('back.not_me')}
            </button>
          </div>
          <More label={t('back.what')}>
            <p>{t('back.what_text')}</p>
          </More>
        </section>
      )}
      {undone && (
        <section class="question" key={`${undone.id} back`}>
          <h2>{t('back.changed', { n: undone.records })}</h2>
          <p>{t('back.changed_text')}</p>
          <div class="pair">
            <button type="button" class="btn" onClick={() => nowKnown(`${undone.id} back`)}>
              {t('back.leave')}
            </button>
            <button
              type="button"
              class="btn main"
              disabled={busy}
              onClick={() =>
                run(
                  () => putBack(undone.id),
                  () => {
                    say(t('back.put_back'));
                    void sync();
                  },
                )
              }
            >
              {t('back.put')}
            </button>
          </div>
        </section>
      )}
      {waits && (
        <section class="question">
          <h2>{t('back.link')}</h2>
          <p>{t(waits.starts > Date.now() ? 'back.link_from' : 'back.link_works', { when: moment(waits.starts) })}</p>
          <button type="button" class="btn" disabled={busy} onClick={() => run(stopLink, () => say(t('back.stopped')))}>
            {t('back.stop')}
          </button>
        </section>
      )}
    </>
  );
}
const ended = (r?: Return) =>
  say(t(r?.how === 'password' ? 'back.ended_password' : r?.how === 'mail' ? 'back.ended_mail' : 'back.ended'));
/** Their key is the only way in for the person too, and ends with the refusal. So a new one comes first. */
export function NotMeSheet({ id }: { id: string }) {
  const [busy, run] = useBusy();
  const [without, setWithout] = useState(false);
  const shown = shownTo(me()?.id);
  const end = () =>
    run(
      () => refuse(id),
      () => {
        ended();
        back();
      },
    );
  return (
    <Sheet title={t('back.not_me')}>
      {shown ? (
        <Shown onHave={end} />
      ) : without ? (
        <>
          <p>{t('back.without_text')}</p>
          <button type="button" class="btn wide" disabled={busy} onClick={end}>
            {t('back.end')}
          </button>
        </>
      ) : (
        <>
          <p>{t('back.new_first')}</p>
          <button type="button" class="btn main" disabled={busy} onClick={() => run(async () => makeKey(await domainNow()))}>
            {t('spare.new')}
          </button>
          <button type="button" class="link centre" onClick={() => setWithout(true)}>
            {t('back.without')}
          </button>
        </>
      )}
    </Sheet>
  );
}
/** On the device that came in like that: what is closed, until when, and how it opens now. */
export function NewHere() {
  const domain = useDomain(serverNow());
  const [busy, run] = useBusy();
  const [typing, setTyping] = useState(false);
  const r = newest(returns().filter(o => o.mine && !o.refused && o.until > Date.now()));
  const mine = me();
  if (!r || !mine) return null;
  /** Something here may be from before. */
  const others =
    (passkeys() && mine.passkeys.length > 0) ||
    (r.how !== 'spare' && !!mine.spareKey) ||
    (r.how !== 'mail' && r.how !== 'google' && !!mine.email) ||
    (r.how !== 'password' && !!mine.password && !SHELL);
  const checked = () =>
    void refreshMe().then(
      () => newUntil() > 0 && say(t('error.new_sign_in')),
      () => {},
    );
  return (
    <section class="question">
      <h2>{t('back.new_until', { when: moment(r.until) })}</h2>
      <p>{t('back.closed')}</p>
      {others && <p>{t('back.sooner')}</p>}
      {r.how === 'spare' && !me()?.spareKey && <p>{t('back.used_up')}</p>}
      {passkeys() && (me()?.passkeys.length ?? 0) > 0 && (
        <button type="button" class="btn" disabled={busy} onClick={() => run(signIn, checked)}>
          {t('back.older_passkey')}
        </button>
      )}
      {/* A code by e-mail and Google are both only as good as what else opens on an unlocked phone. */}
      <OtherWays at={SHELL ? serverNow() : ''} mine except={r.how === 'google' ? 'mail' : r.how} then={checked} />
      {r.how !== 'spare' &&
        domain &&
        (r.how === 'link' || me()?.spareKey) &&
        (typing ? (
          <Field label={t('spare.go_on')} busy={busy} onKey={key => run(() => signInWith(key, domain), checked)} />
        ) : (
          <button type="button" class="btn" onClick={() => setTyping(true)}>
            {t('back.older_key')}
          </button>
        ))}
    </section>
  );
}
/** On Home, high up: a key that nobody said to have yet, or one that was on screen when the app closed. */
export const OpenKey = () =>
  shownTo(me()?.id) ? (
    <button type="button" class="row-main card-row" onClick={() => go({ at: 'spareKey' })}>
      <b>{t('spare.not_yet')}</b>
      <small>{t('spare.not_yet_why')}</small>
    </button>
  ) : neverWritten() ? (
    <div class="card-row">
      <button type="button" class="row-main" onClick={() => go({ at: 'account' })}>
        <b>{t('spare.never')}</b>
        <small>{t('spare.never_why')}</small>
      </button>
      <IconButton icon="close" label={t('spare.have')} onClick={haveKey} />
    </div>
  ) : null;
