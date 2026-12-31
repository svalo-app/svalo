// Shared gyms are seen by many: the server's rules, reporting a gym or a change to whoever runs the server, and hiding a person.
// A person is hidden by a gym or a change of theirs, because a server may keep all names to itself.
import { useEffect, useState } from 'preact/hooks';
import { day, facts, t } from '../i18n/i18n';
import { back, close, go, routes } from '../shared/nav';
import { redraw, S, say } from '../shared/store';
import { Bar, Line, Sheet } from '../shared/ui';
import { attempt, me, onNewPerson } from '../sync/account';
import { hereHost } from '../sync/address';
import { call, part } from '../sync/api';
import { fetchEdits, fetchGym } from '../sync/engine';
import { useBusy, useFresh } from '../sync/waits';
import { newId } from '../workout/plan';
import { editsOf } from './edits';
import { forgetListed } from './known';
import { acceptRules, answer, blocks, readRules, rulesNow, rulesText } from './rules';

/** This server takes reports and knows hidden people. */
export const cares = () => !!me()?.gymCare;

/** Closes this sheet after an answer that may come late. Whoever closed it meanwhile loses nothing else. */
const done = (at: 'gymRules' | 'gymReport', n = 1) => {
  if (routes.at(-1)!.at === at) close(n);
};
export function GymRulesSheet() {
  useFresh(readRules);
  // Closed in any way without a yes.
  useEffect(() => () => answer(false), []);
  const [busy, run] = useBusy();
  const rules = rulesNow();
  const { lang, text } = rules ? rulesText(rules) : { lang: undefined, text: '' };
  const agree = () => {
    done('gymRules');
    answer(true);
  };
  const open = me()?.gymCare?.rules?.accepted === false;
  return (
    <Sheet title={t('care.rules')}>
      <div class="stack rules" lang={lang}>
        {blocks(text).map((b, k) => (
          <div key={k}>
            {b.head && <h3>{b.head}</h3>}
            {b.list ? (
              <ul>
                {b.lines.map(l => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            ) : (
              <p>{b.lines.join(' ')}</p>
            )}
          </div>
        ))}
      </div>
      {open && (
        <>
          <button
            type="button"
            class="btn main"
            disabled={busy || !rules}
            onClick={() => run(() => acceptRules(rules!.version), agree)}
          >
            {t('care.accept')}
          </button>
          <button type="button" class="btn wide" onClick={back}>
            {t('weigh.later')}
          </button>
        </>
      )}
    </Sheet>
  );
}

const WHY = ['offensive', 'private', 'false', 'ad', 'other'] as const;
/** The way to a report, at the end of a gym that somebody else added. */
export const Say = ({ gym, name }: { gym: string; name: string }) =>
  cares() && !S.gyms.find(g => g.id === gym)?.mine ? (
    <button type="button" class="link centre" onClick={() => go({ at: 'gymReport', gym, name })}>
      {t('care.say')}
    </button>
  ) : null;
export function GymReportSheet({ gym, name, edit }: { gym: string; name: string; edit?: string | undefined }) {
  const [why, setWhy] = useState<(typeof WHY)[number] | ''>('');
  const [text, setText] = useState('');
  const [busy, run] = useBusy();
  // Once for this sheet, so that a second tap after a lost answer is the same report.
  const [id] = useState(() => newId());
  const which = { gym, ...(edit ? { edit } : {}) };
  const mine = edit ? editsOf(gym).find(e => e.id === edit)?.by === undefined : S.gyms.find(g => g.id === gym)?.mine;
  const report = () =>
    run(
      () => call('PUT', `/gym-reports/${id}`, { ...which, why, ...(text.trim() ? { text: text.trim() } : {}) }),
      () => {
        done('gymReport');
        say(t('feedback.thanks'));
      },
    );
  const hide = () =>
    run(async () => {
      const { id } = await call<{ id: string }>('POST', '/gym-hidden', which);
      await fresh();
      // A gym from the list is gone from there now.
      const seen = routes.at(-2)?.at === 'gymSeen' && !S.gyms.some(g => g.id === gym);
      done('gymReport', seen ? 2 : 1);
      say(t('care.hid'), () => void attempt(() => unhide(id)));
    });
  return (
    <Sheet title={t('care.say')}>
      <p data-own>{name}</p>
      <div class="chips">
        {WHY.map(w => (
          <button type="button" key={w} aria-pressed={why === w} onClick={() => setWhy(why === w ? '' : w)}>
            {t(`care.why_${w}`)}
          </button>
        ))}
      </div>
      {why && (
        <textarea
          rows={2}
          maxLength={500}
          value={text}
          aria-label={t('feedback.text')}
          placeholder={t('feedback.text')}
          onInput={e => setText(e.currentTarget.value)}
        />
      )}
      <button type="button" class="btn main" disabled={busy || !why || (why === 'other' && !text.trim())} onClick={report}>
        {t('care.report')}
      </button>
      <p class="dim">{t('care.report_to', { host: hereHost() })}</p>
      {!mine && (
        <>
          <button type="button" class="btn wide" disabled={busy} onClick={hide}>
            {t('care.hide')}
          </button>
          <p class="dim">{t('care.hide_what')}</p>
        </>
      )}
    </Sheet>
  );
}

interface Hidden {
  id: string;
  at: number;
  /** The gym it was done from. */
  gym: string;
  by?: string;
}
let hidden: Hidden[] | null = null;
onNewPerson(() => {
  hidden = null;
});
/** What was shown before somebody was hidden, or no longer is, is asked for again. */
async function fresh() {
  forgetListed();
  redraw();
  for (const { id } of S.gyms.filter(g => !g.private && (g.id === S.gymId || g.doubts))) {
    await fetchGym(id);
    if (id === S.gymId) await fetchEdits(id);
  }
}
const readHidden = async () => {
  const a = await call<{ hidden: Hidden[] }>('GET', '/gym-hidden');
  hidden = Array.isArray(a.hidden) ? a.hidden : [];
  redraw();
};
async function unhide(id: string) {
  await call('DELETE', `/gym-hidden/${part(id)}`);
  await fresh();
}
export function GymHiddenScreen() {
  useFresh(readHidden);
  const [busy, run] = useBusy();
  return (
    <div class="screen">
      <Bar title={t('care.hidden')} />
      <main class="scroll pad">
        {hidden && !hidden.length && <p class="empty">{t('care.hidden_none')}</p>}
        <ul class="rows">
          {hidden?.map(h => (
            <li key={h.id}>
              <div class="row-main" data-own>
                <b>{h.by || t('log.somebody')}</b>
                <small>{facts(h.gym, day(h.at))}</small>
              </div>
              <button type="button" class="btn small" disabled={busy} onClick={() => run(() => unhide(h.id).then(readHidden))}>
                {t('care.unhide')}
              </button>
            </li>
          ))}
        </ul>
        {me()?.gymCare?.rules && <Line label={t('care.rules')} onClick={() => go({ at: 'gymRules' })} />}
      </main>
    </div>
  );
}
