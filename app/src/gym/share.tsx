// Making a private gym one that everyone on the server has, and the question whether it is there already.
import { t } from '../i18n/i18n';
import { S, update } from '../shared/store';
import { ApiError } from '../sync/api';
import { fetchGym, shareGym } from '../sync/engine';
import { useBusy } from '../sync/waits';
import { choose } from './choose';
import type { Address, Gym } from './gym';
import { addressLine, soundAddress } from './places';

export interface Like {
  id: string;
  name: string;
  where: string;
}
/** The gyms the server has at the same address. */
const likeIn = (now: unknown): Like[] => {
  const all = (now as { same?: unknown } | null)?.same;
  if (!Array.isArray(all)) return [];
  return all
    .filter(o => typeof o?.id === 'string' && typeof o.name === 'string')
    .map(o => ({ id: o.id, name: o.name, where: soundAddress(o.address) ? addressLine(o.address) : '' }));
};
/** Shares it, or gives the gyms that may be the same one: then nothing has happened yet. */
export async function shareAs(g: Gym, address: Address | 'home', at?: Gym['at']): Promise<Like[] | null> {
  try {
    await shareGym(g, address, false, address === 'home' ? undefined : at);
    return null;
  } catch (e) {
    const found = e instanceof ApiError && e.code === 'conflict' ? likeIn(e.now) : [];
    if (!found.length) throw e;
    return found;
  }
}
export function IsIt({
  like,
  g,
  address,
  at,
  fresh,
  done,
}: {
  like: Like[];
  g: Gym;
  address: Address | 'home';
  at?: Gym['at'] | undefined;
  /** It was made a moment ago and goes again when it is one of these. */
  fresh?: boolean;
  done: () => void;
}) {
  const [busy, run] = useBusy();
  const take = (other: string) =>
    run(async () => {
      if (!(await fetchGym(other))) throw new ApiError('not_found');
      choose(other);
      if (fresh)
        update(s => {
          s.gyms = s.gyms.filter(o => o.id !== g.id);
        });
    }, done);
  const another = () =>
    run(() => shareGym(S.gyms.find(o => o.id === g.id) ?? g, address, true, address === 'home' ? undefined : at), done);
  return (
    <>
      <p>{t('gym.is_it_what')}</p>
      <ul class="rows" data-own>
        {like.map(o => (
          <li key={o.id}>
            <button type="button" class="row-main" disabled={busy} onClick={() => take(o.id)}>
              <b>{o.name}</b>
              <small>{o.where}</small>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" class="btn wide" disabled={busy} onClick={another}>
        {t('gym.is_another')}
      </button>
    </>
  );
}
