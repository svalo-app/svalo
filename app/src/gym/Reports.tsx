// What people reported about shared gyms, for the owner of the server. What the owner does here counts at once, without a second person.
import { useState } from 'preact/hooks';
import { day, facts, t } from '../i18n/i18n';
import { go } from '../shared/nav';
import { redraw, say } from '../shared/store';
import { attempt, me, onNewPerson } from '../sync/account';
import { call, part } from '../sync/api';
import type { SharedGym } from '../sync/types';
import { useBusy } from '../sync/waits';
import type { Address, GymEdit } from './gym';
import { fromList, NOWHERE, see } from './list';
import { addressLine } from './places';
import { spotText, valueText } from './words';

const WHY = ['offensive', 'private', 'false', 'ad', 'other'] as const;
interface Report {
  n: number;
  at: number;
  done: boolean;
  why: string;
  text: string;
  gym: { id: string; name: string; address: Address | null; removed: boolean };
  /** Who added the gym or made the change. Null: that account is gone. */
  by: string | null;
  /** Null: the change is no longer in the list. */
  edit?: (Pick<GymEdit, 'id' | 'field' | 'from' | 'to' | 'at'> & { key: string | null; undone: boolean }) | null;
}
let reports: Report[] = [];
let waiting = 0;
onNewPerson(() => {
  reports = [];
  waiting = 0;
});
export const gymReports = () => waiting;
export async function readGymReports() {
  if (!me()?.owner || !me()?.gymCare) return;
  const a = await call<{ reports: Report[]; waiting: number }>('GET', '/gym-reports');
  reports = Array.isArray(a.reports) ? a.reports.filter(r => !r.done) : [];
  waiting = a.waiting;
  redraw();
}
const whyText = (why: string) => {
  const known = WHY.find(w => w === why);
  return known ? t(`care.why_${known}`) : why;
};
export function GymReports() {
  const [sure, setSure] = useState(0);
  const [busy, run] = useBusy();
  if (!reports.length) return null;
  const tell = (r: Report, what: 'undo' | 'remove' | 'restore') =>
    call('POST', `/gym-reports/${r.n}/act`, { what }).then(readGymReports);
  const act = (r: Report, what: 'undo' | 'remove') => {
    if (sure !== r.n) return setSure(r.n);
    setSure(0);
    run(
      () => tell(r, what),
      () => {
        if (what === 'remove') say(t('undo.removed', { what: r.gym.name }), () => void attempt(() => tell(r, 'restore')));
      },
    );
  };
  const look = (r: Report) =>
    run(async () => {
      const g = await call<SharedGym>('GET', `/gyms/${part(r.gym.id)}`);
      see(fromList(g, g.address?.country ?? NOWHERE));
      go({ at: 'gymSeen' });
    });
  return (
    <section>
      <h2>{t('care.reports')}</h2>
      {reports.map(r => {
        const e = r.edit;
        const gone = e === null || !!(e ? e.undone : r.gym.removed);
        const spot = e && { field: e.field, ...(e.key ? { key: e.key } : {}) };
        return (
          <div class="card reported" key={r.n}>
            <div class="row-main" data-own>
              <b>{whyText(r.why)}</b>
              {r.text && <p class="said">{r.text}</p>}
              <p>{facts(r.gym.name, r.gym.address && addressLine(r.gym.address))}</p>
              {e && spot && !gone && (
                <p>
                  {spotText(spot, e.to ?? e.from)}:{' '}
                  {t('log.change', { from: valueText(e.field, e.from), to: valueText(e.field, e.to) })}
                </p>
              )}
              <small>
                {t(r.edit !== undefined ? 'care.changed_by' : 'care.added_by', { who: r.by ?? t('log.somebody') })}, {day(r.at)}
              </small>
            </div>
            <div class="split-row">
              <button type="button" class="btn small" disabled={busy} onClick={() => look(r)}>
                {t('gym.is_there_open')}
              </button>
              <button
                type="button"
                class="btn small"
                disabled={busy}
                onClick={() => run(() => call('PATCH', `/gym-reports/${r.n}`, { done: true }).then(readGymReports))}
              >
                {t('feedback.mark')}
              </button>
              {!gone && (
                <button type="button" class="btn small danger" disabled={busy} onClick={() => act(r, e ? 'undo' : 'remove')}>
                  {t(e ? (sure === r.n ? 'care.undo_yes' : 'care.undo') : sure === r.n ? 'care.remove_yes' : 'care.remove')}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
