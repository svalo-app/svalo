// Joining without an invite, and until when the copy on the server goes on.
// The Android app shows this without a word about where to pay: that is in Paying.tsx, on the website alone.
import { useEffect, useState } from 'preact/hooks';
import { APP_NAME, SHELL } from '../config';
import { t } from '../i18n/i18n';
import { go, replace } from '../shared/nav';
import { say } from '../shared/store';
import { Icon, IconButton, Switch } from '../shared/ui';
import { changeMe, known, me, nowKnown, refreshMe } from './account';
import { serverNow } from './address';
import { CodeByMail, useWays } from './ByMail';
import { sync } from './engine';
import { backFromPaying, openedByApp } from './links';
import { openCode } from './mail';
import { Page, Paying, whole } from './Paying';
import type { Plan } from './types';
import { askWayBack } from './WayBack';
import { useBusy } from './waits';
import { waysAt } from './ways';

/** Anybody may make an account here, not only somebody with an invite. */
export const joinsFreely = () => !SHELL && !!waysAt('')?.signup;
/** then: once they are in. Without it, on to the gyms like everybody who joins. */
export function NewAccount({ onOther, then }: { onOther: () => void; then?: () => void }) {
  const { signup } = useWays('');
  const waiting = openCode('join');
  const [name, setName] = useState(waiting?.name ?? '');
  const [terms, setTerms] = useState(!!waiting);
  const [health, setHealth] = useState(!!waiting);
  // Other terms since the page was opened: that is another question.
  const [seen, setSeen] = useState(signup);
  useEffect(() => {
    if (signup === seen) return;
    setSeen(signup);
    if (seen) setTerms(false);
  }, [signup]);
  const inside = () => replace({ at: askWayBack() ? 'wayBack' : 'gyms', hello: me()!.name });
  return (
    <section class="stack">
      <h2>{t('plan.new')}</h2>
      <p>{t('plan.new_what', { app: APP_NAME })}</p>
      <input
        type="text"
        value={name}
        maxLength={60}
        aria-label={t('account.your_name')}
        placeholder={t('account.your_name')}
        autocomplete="name"
        onInput={e => setName(e.currentTarget.value)}
      />
      <Switch label={t('plan.terms_yes')} on={terms} set={setTerms} />
      <div class="split-row">
        <Page to="/terms" label={t('plan.terms')} />
        <Page to="/privacy" label={t('privacy')} />
      </div>
      <Switch label={t('plan.health_yes')} on={health} set={setHealth} />
      {!waiting && !(terms && health && name.trim()) && <p class="dim">{t('plan.first')}</p>}
      <CodeByMail
        why="join"
        at=""
        name={terms && health ? name.trim() : ''}
        terms={terms && health ? seen : ''}
        label={t('account.create')}
        then={then ?? inside}
      />
      <button type="button" class="link centre" onClick={onOther}>
        {t('account.have_one')}
      </button>
    </section>
  );
}

/** For whoever has an account from before there were terms, or came by an invite. */
export function AgreeCard() {
  const [busy, run] = useBusy();
  const [terms, setTerms] = useState(false);
  const [health, setHealth] = useState(false);
  const version = me()?.terms;
  // Other terms in the meantime: that is another question.
  useEffect(() => setTerms(false), [version]);
  if (!version) return null;
  const yes = () =>
    run(
      () => changeMe('POST', '/plan/terms', { terms: version, health: true }),
      () => say(t('plan.agreed')),
    );
  return (
    <section class="stack">
      <h2>{t('plan.agree')}</h2>
      <p>{t(me()?.plan ? 'plan.agree_what' : 'plan.agree_endless')}</p>
      <Switch label={t('plan.terms_yes')} on={terms} set={setTerms} />
      <div class="split-row">
        <Page to="/terms" label={t('plan.terms')} />
        <Page to="/privacy" label={t('privacy')} />
      </div>
      <Switch label={t('plan.health_yes')} on={health} set={setHealth} />
      <button type="button" class="btn main" disabled={busy || !terms || !health} onClick={yes}>
        {t('plan.agree_yes')}
      </button>
    </section>
  );
}
/** On Home until it is answered or closed. The question itself stays on the Account screen. */
export function AgreeLine() {
  const version = me()?.terms;
  if (!version || known(`terms ${version}`)) return null;
  return (
    <div class="card-row">
      <button type="button" class="row-main" onClick={() => go({ at: 'account' })}>
        <b>{t('plan.agree')}</b>
        <small>{t('plan.agree_why')}</small>
      </button>
      <IconButton icon="close" label={t('app.hide')} onClick={() => nowKnown(`terms ${version}`)} />
    </div>
  );
}

/** It takes a moment until the server has heard of a payment. */
const ASKS = [0, 1000, 2000, 4000, 8000];
/** On the Account screen. For whoever has no end there is nothing, and nothing is asked for. */
export function PlanCard() {
  const p = me()?.plan;
  return p && p.state !== 'unsure' ? <Until p={p} /> : null;
}
function Until({ p }: { p: Plan }) {
  const { pay, prices } = useWays(SHELL ? serverNow() : '');
  /** Just back from paying: asking, or it takes longer. */
  const [late, setLate] = useState<'asking' | 'longer' | null>(null);
  useEffect(() => {
    const back = backFromPaying();
    if (back !== 'done' && back !== 'wait') return;
    // Whoever pays for a second year has paid already, so only more time counts
    const before = me()?.plan?.state === 'paid' && back === 'wait' ? me()!.plan!.until : 0;
    let gone = false;
    const look = async () => {
      setLate('asking');
      for (const wait of ASKS) {
        await new Promise(ok => setTimeout(ok, wait));
        if (gone) return;
        await refreshMe().catch(() => {});
        const now = me()?.plan;
        if (now?.state !== 'paid' || now.until <= before) continue;
        setLate(null);
        say(t('plan.thanks'));
        return void sync(true);
      }
      setLate('longer');
    };
    void look();
    return () => {
      gone = true;
    };
  }, []);
  const words = SHELL || openedByApp();
  const until = whole(p.until);
  const says = {
    free: () => t('plan.free', { day: until }),
    paid: () => t('plan.paid', { day: until }),
    late: () => t(words ? 'plan.late' : 'plan.late_card', { day: until }),
    ended: () => t('plan.ended', { day: until }),
  }[p.state as Exclude<Plan['state'], 'unsure'>];
  return (
    <section class="stack">
      <h2>{t('plan.title')}</h2>
      {(p.test || pay === 'test') && !SHELL && <p class="warn">{t('plan.test')}</p>}
      <p class={p.state === 'late' || p.state === 'ended' ? 'warn' : ''}>{says()}</p>
      {p.state === 'paid' && (
        <p class="dim">
          {p.renews
            ? t('plan.renews', { day: whole(p.next ?? p.until) })
            : t(p.every === 'year' ? 'plan.once_paid' : 'plan.stops')}
        </p>
      )}
      {p.state === 'free' && <p class="dim">{t('plan.after')}</p>}
      {p.state === 'ended' && <p class="dim">{t('plan.rests')}</p>}
      {p.state === 'ended' && !!p.deleted && <p class="warn">{t('plan.deleted', { day: whole(p.deleted) })}</p>}
      {/* In words only: a link to it would not be allowed at Google Play, and all Android files show the same pages. So also on a page that the app opened. */}
      {words && !!pay && p.state !== 'paid' && <p>{t('plan.on_web')}</p>}
      {words && !!p.renews && <p>{t('plan.on_web_cancel')}</p>}
      {late && (
        <p class="note">
          {late === 'longer' && <Icon name="check" />} {t(late === 'asking' ? 'plan.asking' : 'plan.longer')}
        </p>
      )}
      {typeof __PAYING__ !== 'undefined' && __PAYING__ && !!pay && !words && (
        <Paying p={p} pay={pay} prices={prices} asking={!!late} />
      )}
    </section>
  );
}
