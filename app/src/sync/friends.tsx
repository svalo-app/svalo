// Friends see on which days somebody trained, and nothing else. Only among people who switched it on themselves.
import { date, facts, t } from '../i18n/i18n';
import { isoDay } from '../shared/days';
import { go } from '../shared/nav';
import { redraw } from '../shared/store';
import { Bar, Icon, Switch } from '../shared/ui';
import { note, signedIn } from './account';
import { ApiError, call } from './api';
import type { Friend, Friends } from './types';
import { useBusy, useFresh } from './waits';

/** Minutes to add to UTC to get this person's day. */
const offset = () => -new Date().getTimezoneOffset();
async function tell(what: { sharing?: boolean }) {
  const now = offset();
  note({ friends: await call<Friends>('PATCH', '/friends', { ...what, offset: now }), offset: now });
}
/** An older server does not know it: then there is nothing to show. */
export async function refreshFriends() {
  if (!signedIn()) return;
  try {
    const f = await call<Friends>('GET', '/friends');
    // After travelling or a change of the clocks the days would be counted wrong.
    note({ friends: f.available === false ? undefined : f });
    if (f.sharing && signedIn()?.offset !== offset()) await tell({});
  } catch (e) {
    if (!(e instanceof ApiError) || !['not_found', 'invalid', 'ended'].includes(e.code)) throw e;
    // Some servers refuse a new offset by itself. Saying "on" with it could undo a "no" from another device.
    if (e.code === 'not_found') note({ friends: undefined });
  }
}
const DAYS = 14;
/** The day as the server writes it, this many days ago. */
function dayAgo(k: number): string {
  const d = new Date();
  d.setDate(d.getDate() - k);
  return isoDay(d);
}
/** "today", "yesterday" or the date. */
function lastDay(f: Friend): string {
  const [last] = f.days;
  if (!last) return '';
  if (last >= dayAgo(0)) return t('day.today');
  if (last === dayAgo(1)) return t('day.yesterday');
  return date(new Date(`${last}T12:00`).getTime(), { weekday: 'short', day: 'numeric', month: 'short' });
}
export function FriendsScreen() {
  useFresh(refreshFriends);
  const [busy, run] = useBusy();
  const f = signedIn()?.friends;
  const share = (sharing: boolean) =>
    run(async () => {
      await tell({ sharing });
      redraw();
    });
  return (
    <div class="screen">
      <Bar title={t('friends')} />
      <main class="scroll pad settings">
        {f && (
          <>
            <section>
              <p>{t('friends.why')}</p>
              <Switch label={t('friends.share')} on={f.sharing} set={v => !busy && share(v)} />
              <p class="dim">{t('friends.what')}</p>
            </section>
            {f.sharing && !f.friends.length && <p class="empty">{t('friends.none')}</p>}
            {f.friends.length > 0 && (
              <ul class="rows">
                {f.friends.map(o => (
                  <li key={o.id} class="friend">
                    <div class="row-main">
                      <b>{o.name}</b>
                      <small>{lastDay(o)}</small>
                    </div>
                    <Dots days={o.days} />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </main>
    </div>
  );
}
/** The last two weeks, today on the right. Days without training are simply empty. */
const Dots = ({ days }: { days: string[] }) => (
  <span class="days" aria-hidden="true">
    {Array.from({ length: DAYS }, (_, k) => dayAgo(DAYS - 1 - k)).map(d => (
      <i key={d} class={days.includes(d) ? 'on' : ''} />
    ))}
  </span>
);
/** On the first screen: who trained today or yesterday. Nothing at all when nobody did. */
export function FriendsLine() {
  const recent = signedIn()?.friends?.friends.filter(f => (f.days[0] ?? '') >= dayAgo(1)) ?? [];
  if (!recent.length) return null;
  return (
    <button type="button" class="line" onClick={() => go({ at: 'friends' })}>
      <span>{facts(...recent.map(f => t('friends.trained', { who: f.name, day: lastDay(f) })))}</span>
      <Icon name="next" />
    </button>
  );
}
