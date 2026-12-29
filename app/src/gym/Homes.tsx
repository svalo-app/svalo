// Gyms that somebody calls a home, for the owner of the server. Such a word never counts by time alone,
// and strangers do not get the gym until it is settled, so somebody has to hear of it.
import { useState } from 'preact/hooks';
import { day, t } from '../i18n/i18n';
import { redraw, S } from '../shared/store';
import { me, onNewPerson } from '../sync/account';
import { ApiError, call, part } from '../sync/api';
import { takeGym } from '../sync/engine';
import type { SharedGym } from '../sync/types';
import { useBusy } from '../sync/waits';
import { newId } from '../workout/plan';
import type { Address } from './gym';
import { addressLine } from './places';

interface Claim {
  id: string;
  name: string;
  address: Address | null;
  since: number;
}
let claims: Claim[] = [];
onNewPerson(() => {
  claims = [];
});
export const homeClaims = () => claims.length;
export async function readHomeClaims() {
  if (!me()?.owner) return;
  try {
    const { homes } = await call<{ homes: Claim[] }>('GET', '/gym-homes');
    claims = Array.isArray(homes) ? homes : [];
    redraw();
  } catch (e) {
    // An older server does not know it, and without a connection there is nothing to answer.
    if (!(e instanceof ApiError)) throw e;
  }
}
export function HomeClaims() {
  const [sure, setSure] = useState('');
  const [busy, run] = useBusy();
  if (!claims.length) return null;
  const settle = (id: string, to: boolean) =>
    run(async () => {
      const edits = [{ id: newId(), field: 'home', from: false, to }];
      const { gym } = await call<{ gym: SharedGym }>('POST', `/gyms/${part(id)}/edits`, { edits });
      if (S.gyms.some(g => g.id === id && !g.private)) takeGym(gym);
      await readHomeClaims();
    });
  return (
    <section>
      <h2>{t('gym.homes')}</h2>
      <p>{t('gym.homes_what')}</p>
      {claims.map(c => (
        <div class="card" key={c.id}>
          <div class="row-main" data-own>
            <b>{c.name}</b>
            <p class="said">{c.address ? addressLine(c.address) : t('gym.no_address')}</p>
            <small>{day(c.since)}</small>
          </div>
          <div class="split-row">
            <button type="button" class="btn small" disabled={busy} onClick={() => settle(c.id, false)}>
              {t('gym.not_a_home')}
            </button>
            <button
              type="button"
              class="btn small danger"
              disabled={busy}
              onClick={() => (sure === c.id ? settle(c.id, true) : setSure(c.id))}
            >
              {t(sure === c.id ? 'gym.is_home_yes' : 'gym.is_home')}
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
