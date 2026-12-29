// What an AI read from a photo of a machine: every change to the gym is shown, can be left out or corrected, and is only made here.
import { useRef, useState } from 'preact/hooks';
import { exercise } from '../exercises/exercises';
import { valueOf } from '../gym/edits';
import { EMPTY_STATED } from '../gym/gym';
import { list, num, t } from '../i18n/i18n';
import { gymName, partName, plainName } from '../i18n/names';
import { hush, S, settle } from '../shared/store';
import { NumField } from '../shared/ui';
import { chosen, FITS, knownChange, make, type Row } from './machine';
import type { Proposal } from './types';

export function MachineProposal({
  p,
  busy,
  close,
  dismiss,
}: {
  p: Proposal;
  busy: boolean;
  /** Tells the server, once the changes are saved on this phone. */
  close: (undo: () => void) => void;
  dismiss: () => void;
}) {
  const all = p.changes ?? [];
  const [rows, set] = useState<Row[]>(() =>
    all.filter(knownChange).map(c => ({ c, on: true, n: c.field === 'part' ? undefined : Number(c.to) })),
  );
  const g = S.gyms.find(o => o.id === p.gym);
  const strange = all.length - rows.length;
  const change = (k: number, r: Partial<Row>) => set(rows.map((o, j) => (j === k ? { ...o, ...r } : o)));
  const wanted = chosen(rows);
  const wrong = rows.some(r => r.on && r.c.field !== 'part' && (r.n == null || !FITS[r.c.field](r.n)));
  const allows = (p.allows ?? []).filter(id => !exercise(id).unknown);
  /** Takes back everything since this screen was opened. Accepting again after an error must not lose the first step. */
  const undo = useRef(hush);
  const accept = async () => {
    const before = undo.current;
    const last = make(g!, wanted);
    undo.current = () => {
      undo.current = hush;
      last();
      before();
    };
    await settle();
    close(() => undo.current());
  };
  const text = ({ c }: Row) => {
    if (c.field === 'part') return partName(c.key);
    return t(c.field === 'empty' ? 'gym.empty_of' : 'ratio.title', { what: partName(c.key) });
  };
  const was = ({ c }: Row) => {
    const v = g && valueOf(g, c.field, c.key);
    if (v == null) return t('machine.not_known');
    if (c.field === 'part') return t(v === 'here' ? 'gym.here' : 'gym.not_here');
    return t('machine.now', { value: c.field === 'empty' ? `${num(Number(v))} kg` : `${num(Number(v))} : 1` });
  };
  return (
    <>
      <main class="scroll pad">
        {p.reason && <p class="note">{p.reason}</p>}
        {p.doubts && (
          <p class="note">
            <b>{t('machine.doubts')}</b> {p.doubts}
          </p>
        )}
        {g ? <h2>{t('machine.changes', { gym: gymName(g) })}</h2> : <p class="warn-text">{t('machine.no_gym')}</p>}
        <ul class="rows machine">
          {rows.map((r, k) => {
            const without = rows.some(o => o.c.field === 'part' && o.c.key === r.c.key && !o.on);
            const { field, key } = r.c;
            const stated = field === 'empty' ? EMPTY_STATED[key] : undefined;
            return (
              <li key={`${field} ${key}`}>
                <label class={r.on && !without ? '' : 'faint'}>
                  <input
                    type="checkbox"
                    checked={r.on && !without}
                    disabled={without && field !== 'part'}
                    onChange={e => change(k, { on: e.currentTarget.checked })}
                  />
                  <span class="row-main">
                    <b>{text(r)}</b>
                    <small>{was(r)}</small>
                    {r.c.unsure && <small class="warn-text">{t('machine.unsure')}</small>}
                    {stated && <small>{t('machine.stated', { from: stated[0], to: stated[1] })}</small>}
                  </span>
                </label>
                {field !== 'part' && (
                  <NumField
                    strict
                    label={text(r)}
                    value={r.n}
                    unit={field === 'empty' ? 'kg' : ': 1'}
                    most={field === 'empty' ? 501 : 20.01}
                    onChange={n => change(k, { n })}
                  />
                )}
              </li>
            );
          })}
        </ul>
        {strange > 0 && <p class="warn-text">{t('machine.newer')}</p>}
        {g && !g.private && <p class="dim">{t('machine.shared')}</p>}
        {allows.length > 0 && (
          <section>
            <h2>{t('machine.allows', { n: allows.length })}</h2>
            <p>{list(allows.map(plainName))}</p>
          </section>
        )}
      </main>
      <div class="dock">
        <div class="split">
          <button
            type="button"
            class="btn main"
            disabled={busy || !g || p.state !== 'open' || strange > 0 || wrong || !wanted.length}
            onClick={() => void accept()}
          >
            {t('ai.accept')}
          </button>
          <button type="button" class="btn main quiet" disabled={busy || p.state !== 'open'} onClick={dismiss}>
            {t('ai.dismiss')}
          </button>
        </div>
      </div>
    </>
  );
}
