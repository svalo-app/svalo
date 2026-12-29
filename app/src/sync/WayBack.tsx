// A way back in for whoever has none: an address first, a spare key as the small second choice. Never forced, and the passkey stays the first way everywhere.
import { useState } from 'preact/hooks';
import { SHELL } from '../config';
import { t } from '../i18n/i18n';
import { back, go, replace } from '../shared/nav';
import { Bar, IconButton } from '../shared/ui';
import { canConfirm, known, makeKey, me, nowKnown, signedIn } from './account';
import { serverNow } from './address';
import { CodeByMail, useWays } from './ByMail';
import { useDomain } from './SpareKey';
import { shownTo } from './spare';
import { useBusy } from './waits';
import { waysAt } from './ways';

const here = () => (SHELL ? serverNow() : '');
/** What this person can still get, when they have neither. An older server says nothing about one it doesn't know. */
function missing() {
  const mine = me();
  if (!mine || signedIn()!.out || mine.email || mine.spareKey || shownTo(mine.id) || !canConfirm()) return null;
  return { mail: mine.email === null, key: mine.spareKey === null };
}
/** Whether to ask right after joining: only where the server sends mails. Elsewhere the card on Home offers the key. */
export const askWayBack = () => !!missing()?.mail && !!waysAt(here())?.mail;

/** hello: right after joining, on to the gyms. */
export function WayBackScreen({ hello }: { hello?: string | undefined }) {
  const [busy, run] = useBusy();
  const [byKey, setByKey] = useState(false);
  const domain = useDomain(serverNow());
  const on = () => (hello === undefined ? back() : replace({ at: 'gyms', hello }));
  const make = () =>
    run(
      () => makeKey(domain),
      () => replace(hello === undefined ? { at: 'spareKey' } : { at: 'spareKey', hello }),
    );
  return (
    <div class="screen">
      <Bar title={t('spare.offer')} />
      <main class="scroll pad settings">
        <section>
          <h2>{t('mail.title')}</h2>
          <p>{t('mail.why')}</p>
          <CodeByMail why="email" at={here()} label={t('mail.use')} then={on} />
          <p class="dim">{t('mail.whoever')}</p>
        </section>
        {domain && byKey && (
          <section>
            <h2>{t('spare.title')}</h2>
            <p>{t('spare.finder')}</p>
            <button type="button" class="btn wide" disabled={busy} onClick={make}>
              {t('spare.make')}
            </button>
          </section>
        )}
        <button type="button" class="btn" onClick={on}>
          {t('weigh.later')}
        </button>
        {domain && !byKey && <OrKey onClick={() => setByKey(true)} />}
      </main>
    </div>
  );
}
/** The small second choice. */
export const OrKey = ({ onClick }: { onClick: () => void }) => (
  <button type="button" class="link centre" onClick={onClick}>
    {t('spare.or')}
  </button>
);
/** On Home until it is closed. */
export function WayBackCard() {
  return missing() && !known('spare') ? <Card /> : null;
}
function Card() {
  useWays(here());
  const ways = waysAt(here());
  const lacks = missing();
  // Until the server has said what it offers there is nothing to do here.
  if (!ways || !lacks) return null;
  const mail = ways.mail && lacks.mail;
  if (!mail && !lacks.key) return null;
  return (
    <div class="card-row">
      <button type="button" class="row-main" onClick={() => go({ at: mail ? 'wayBack' : 'account' })}>
        <b>{t('spare.offer')}</b>
        <small>{t(mail ? 'mail.offer_why' : 'spare.offer_why')}</small>
      </button>
      <IconButton icon="close" label={t('app.hide')} onClick={() => nowKnown('spare')} />
    </div>
  );
}
