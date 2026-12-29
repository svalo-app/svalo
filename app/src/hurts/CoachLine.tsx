// What hurt, on a finished workout: asks once for each coach whether they may see it, shows what they see, and takes it out again.
import { useEffect } from 'preact/hooks';
import { list, t } from '../i18n/i18n';
import { IconButton } from '../shared/ui';
import { signedIn } from '../sync/account';
import { ApiError } from '../sync/api';
import { refreshCoach, settleHurts, showHurts, toAsk } from '../sync/coaching';
import { useBusy } from '../sync/waits';
import type { Workout } from '../workout/types';
import { partNames } from './parts';
import { waiting } from './today';
import { askedAbout, hurtIn, takeOutOf } from './told';

/** Without a connection what hurt waits on this phone, and nobody has to hear about it. */
const askServer = () =>
  refreshCoach().catch(e => {
    if (!(e instanceof ApiError)) throw e;
  });
/** Asks now, and again when the person comes back, for example from the website with its passkey. */
function useCoaches(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const look = () => {
      if (!document.hidden) void askServer();
    };
    look();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [on]);
}

/** The server shows a coach what hurt from half a day before the yes on. */
const REACH = 12 * 36e5;
/** Says where the answer goes, as far as this phone knows. */
export function WhoSees() {
  useCoaches(true);
  const me = signedIn();
  if (me && !me.hurtTo) return <>{t('hurts.only_today')}</>;
  return <>{me?.hurtTo?.length ? t('hurts.seen_by', { who: list(me.hurtTo) }) : t('hurts.stays')}</>;
}

export function CoachLine({ w }: { w: Workout }) {
  const waits = waiting()[w.id] ?? [];
  const told = hurtIn(w);
  useCoaches(waits.length > 0);
  const [busy, run] = useBusy();
  const parts = partNames(told.length ? told : waits);
  if (!parts) return null;
  const recent = Date.now() - (w.end ?? w.start) < REACH;
  const c = recent && signedIn() ? toAsk() : undefined;
  const see = (recent && signedIn()?.hurtTo) || [];
  return (
    <>
      {told.length > 0 && (
        <div class="hurts-told" data-health>
          <div class="row-main">
            <b>{t('hurts.hurt', { parts })}</b>
            <small>{see.length ? t('hurts.told', { who: list(see) }) : t('hurts.saved')}</small>
          </div>
          <IconButton icon="close" label={t('hurts.out')} onClick={() => takeOutOf(w.id)} />
        </div>
      )}
      {c && (
        <section class="question hurts-told" data-health>
          <h2>{t('hurts.show_coach', { who: c.name })}</h2>
          <p>{t('hurts.show_what', { parts, who: c.name })}</p>
          <div class="pair">
            <button
              type="button"
              class="btn"
              disabled={busy}
              onClick={() => {
                askedAbout(c.id);
                settleHurts();
              }}
            >
              {t('hurts.show_no')}
            </button>
            <button type="button" class="btn" disabled={busy} onClick={() => run(() => showHurts(c.id, true))}>
              {t('hurts.show_yes')}
            </button>
          </div>
        </section>
      )}
    </>
  );
}
