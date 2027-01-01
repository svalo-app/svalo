// Paying for the copy on the server, on the website alone. The Android app is the same file at Google Play, which allows no other way to pay than its own,
// so nothing of this is in it (tests/address.test.mjs).
import { useState } from 'preact/hooks';
import { APP_NAME, CONTACT } from '../config';
import { date, languageNow, locale, t } from '../i18n/i18n';
import { say } from '../shared/store';
import { Seg, Switch } from '../shared/ui';
import { changeMe, me, signedIn } from './account';
import { hereHost } from './address';
import { ApiError, call } from './api';
import type { Plan } from './types';
import { useBusy } from './waits';
import type { Price } from './ways';

export const whole = (at: number) => date(at, { day: 'numeric', month: 'long', year: 'numeric' });
export const Page = ({ to, label }: { to: string; label: string }) => (
  <a class="source" href={`${hereHost()}${to}`} target="_blank" rel="noreferrer">
    {label}
  </a>
);
const money = (cents: number, currency: Price['currency']) =>
  new Intl.NumberFormat(locale(), {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);

/** Only to the page of the payment service, whatever a server says. With pretended money on this very computer also to a pretended one. */
export function payingPage(url: string, test: boolean): string {
  let u: URL | null = null;
  try {
    u = new URL(url);
  } catch {
    // no address at all
  }
  const real =
    u?.protocol === 'https:' && ['gate.gopay.cz', 'gate.gopay.com', ...(test ? ['gw.sandbox.gopay.com'] : [])].includes(u.host);
  const pretended = test && u?.protocol === 'http:' && location.hostname === 'localhost' && u.hostname === 'localhost';
  if (!u || u.username || !(real || pretended)) throw new ApiError('server');
  return u.href;
}
/** asking: just back from there, so nobody pays twice. */
export function Paying({ p, pay, prices, asking }: { p: Plan; pay: 'real' | 'test'; prices: Price[]; asking: boolean }) {
  const [busy, run] = useBusy();
  const [each, setEach] = useState(false);
  // Crowns first for whoever reads Czech. Both stay a tap away.
  const [currency, setCurrency] = useState<Price['currency']>(languageNow() === 'cs' ? 'CZK' : 'EUR');
  const { year, month, ...price } = prices.find(one => one.currency === currency) ?? prices[0] ?? { currency, year: 0, month: 0 };
  const cost = (cents: number) => money(cents, price.currency);
  const leave = (body: { every: 'year' | 'month'; renews: boolean }) =>
    run(async () => {
      const { url } = await call<{ url: string }>('POST', '/plan/pay', {
        ...body,
        currency: price.currency,
        lang: languageNow(),
      });
      location.assign(payingPage(url, pay === 'test'));
    });
  // While a month renews by itself there is nothing to pay. Where the last one failed, paying anew replaces it.
  const open = !p.opens && (!p.renews || p.state === 'late');
  return (
    <>
      {/* The server takes no payment before the terms are agreed to. That question stands above. */}
      {!asking && !me()?.terms && open && (
        <>
          {(p.state === 'free' || p.state === 'paid') && <p class="dim">{t('plan.pays_later', { day: whole(p.until) })}</p>}
          {prices.length > 1 && (
            <Seg
              label={t('plan.currency')}
              value={price.currency}
              options={prices.map(one => [one.currency, one.currency === 'CZK' ? 'Kč' : '€'])}
              onPick={one => {
                setCurrency(one);
                setEach(false); // that yes was to another price
              }}
            />
          )}
          {!!year && (
            <>
              <button type="button" class="btn main" disabled={busy} onClick={() => leave({ every: 'year', renews: false })}>
                {t('plan.year', { price: cost(year) })}
              </button>
              <p class="dim">{t('plan.once')}</p>
            </>
          )}
          {!!month && (
            <>
              {/* A yes of its own, apart from the terms: the payment service asks for it, and it is fair. */}
              <Switch label={t('plan.each_month', { price: cost(month) })} on={each} set={setEach} />
              <p class="dim">{t('plan.each_month_what', { price: cost(month), contact: CONTACT })}</p>
              <Page to="/recurring" label={t('plan.each_month_more')} />
              <button
                type="button"
                class="btn wide"
                disabled={busy || !each}
                onClick={() => leave({ every: 'month', renews: true })}
              >
                {t('plan.month', { price: cost(month) })}
              </button>
            </>
          )}
          <p class="dim">{t('plan.can_withdraw', { button: t('plan.withdraw') })}</p>
          <p class="dim">{t('plan.seller', { app: APP_NAME })}</p>
          <Page to="/terms" label={t('plan.terms')} />
          {/* GoPay asks every shop for a link to it. */}
          <a class="source" href="https://www.gopay.com" target="_blank" rel="noreferrer">
            GoPay
          </a>
        </>
      )}
      {!!p.opens && !p.renews && <p class="dim">{t('plan.opens', { day: whole(p.opens) })}</p>}
      {p.renews && <Cancel p={p} busy={busy} run={run} />}
      {p.withdraw && <Withdraw until={p.withdraw} busy={busy} run={run} />}
    </>
  );
}
/** As easy as paying was. */
function Cancel({ p, busy, run }: { p: Plan; busy: boolean; run: ReturnType<typeof useBusy>[1] }) {
  const [sure, setSure] = useState(false);
  if (!sure)
    return (
      <button type="button" class="btn wide" onClick={() => setSure(true)}>
        {t('plan.cancel')}
      </button>
    );
  const send = () =>
    run(
      () => changeMe('POST', '/plan/cancel', {}),
      () => say(t('plan.cancelled')),
    );
  return (
    <div class="stack">
      <p>{p.state === 'late' ? t('plan.cancel_late') : t('plan.cancel_what', { day: whole(p.until) })}</p>
      <button type="button" class="btn wide danger" disabled={busy} onClick={send}>
        {t('plan.cancel_yes')}
      </button>
      <button type="button" class="btn wide" onClick={() => setSure(false)}>
        {t('plan.cancel_no')}
      </button>
    </div>
  );
}
/** Two steps with these very words: European law asks for them. */
function Withdraw({ until, busy, run }: { until: number; busy: boolean; run: ReturnType<typeof useBusy>[1] }) {
  const [sure, setSure] = useState(false);
  const who = signedIn()!.me;
  if (!sure)
    return (
      <>
        <button type="button" class="btn wide" onClick={() => setSure(true)}>
          {t('plan.withdraw')}
        </button>
        <p class="dim">{t('plan.withdraw_until', { day: whole(until) })}</p>
      </>
    );
  const send = () =>
    run(
      () => changeMe('POST', '/plan/withdraw', { sure: true }),
      () => {
        setSure(false);
        say(t('plan.withdrawn'));
      },
    );
  return (
    <div class="stack">
      <p data-own>{t('plan.withdraw_who', { name: who.name, app: APP_NAME })}</p>
      <p>{t('plan.withdraw_back')}</p>
      {who.email && <p data-own>{t('plan.withdraw_mail', { address: who.email.address })}</p>}
      <button type="button" class="btn wide danger" disabled={busy} onClick={send}>
        {t('plan.withdraw_yes')}
      </button>
      <button type="button" class="btn wide" onClick={() => setSure(false)}>
        {t('cancel')}
      </button>
    </div>
  );
}
