// AI tools the person connected. They can read what is allowed and propose; only a tap here makes a proposal count.

import { useState } from 'preact/hooks';
import { exercise } from '../exercises/exercises';
import { InEnglish } from '../exercises/InEnglish';
import { missing } from '../gym/gym';
import { day, list, t } from '../i18n/i18n';
import { nameOf, partName, plainName } from '../i18n/names';
import { copyText } from '../shared/copy';
import { close, go } from '../shared/nav';
import { here, redraw, S, say, settled, update } from '../shared/store';
import { Bar, Icon, IconButton, More } from '../shared/ui';
import { targetText } from '../shared/words';
import { deleteTemplate, plan } from '../workout/actions';
import { changes } from '../workout/changes';
import { TwoWeights } from '../workout/TwoWeights';
import { asChosen } from '../workout/two-weights';
import { attempt, confirmed, news, note, onNewPerson, signedIn } from './account';
import { ApiError, call, part } from './api';
import { takeIn } from './engine';
import { MachineProposal } from './MachineProposal';
import { partsOf } from './machine';
import { type Seen, Sees, SeesNew } from './Sees';
import type { Proposal, ServerRec } from './types';
import { useBusy, useFresh } from './waits';

/** Id of the row that waits for "do it anyway". */
export type Asked = string | null;
interface Ai {
  url: string;
  connections: {
    id: string;
    name: string;
    kind: 'key' | 'app';
    history: boolean;
    weight?: boolean;
    created: number;
    used: number | null;
  }[];
}
let ai: Ai | null = null;
let all: Proposal[] = [];
onNewPerson(() => {
  ai = null;
  all = [];
});
export const proposals = () => (signedIn() ? all : []);
export async function refreshProposals() {
  all = (await call<{ proposals: Proposal[] }>('GET', '/proposals')).proposals;
  note({ proposals: all.filter(p => p.state === 'open').length });
}
async function refreshAi() {
  ai = await call<Ai>('GET', '/ai');
  redraw();
}

export function AiScreen() {
  useFresh(refreshAi);
  useFresh(refreshProposals);
  const [busy, run] = useBusy();
  const [name, setName] = useState('');
  const [sees, setSees] = useState<Seen>({ history: false });
  const [made, setMade] = useState<{ id: string; key: string; name: string } | null>(null);
  /** The key just made, until it is removed again: then there is nothing left to copy. */
  const fresh = made && ai?.connections.some(c => c.id === made.id) ? made : null;
  const change = (f: () => Promise<unknown>) =>
    run(async () => {
      await f();
      await refreshAi();
    });
  const make = async () => {
    const what = name.trim();
    const a = await confirmed(() => call<{ id: string; key: string }>('POST', '/ai/keys', { name: what, ...sees }));
    setMade({ ...a, name: what });
    setName('');
  };
  return (
    <div class="screen">
      <Bar title={t('ai')} />
      <main class="scroll pad settings">
        {news() > 0 && all.some(p => p.state === 'open') && (
          <section>
            <h2>{t('ai.proposals')}</h2>
            <ul class="rows">
              {all
                .filter(p => p.state === 'open')
                .map(p => (
                  <ProposalRow key={p.id} p={p} />
                ))}
            </ul>
          </section>
        )}
        {ai && (
          <section>
            <h2>{t('ai.address')}</h2>
            <button type="button" class="btn wide" aria-label={t('ai.copy_address')} onClick={() => void copyText(ai!.url)}>
              <span class="address">{ai.url}</span>
              <Icon name="copy" />
            </button>
            <More label={t('how_it_works')}>
              <p>{t('ai.address_how')}</p>
              <p>{t('ai.photo')}</p>
            </More>
          </section>
        )}
        {ai && ai.connections.length > 0 && (
          <section>
            <h2>{t('ai.connected')}</h2>
            {ai.connections.map(c => (
              <div class="card" key={c.id}>
                <div class="split-row">
                  <span>
                    <b>{c.name}</b> <small>{c.used ? t('account.used', { when: day(c.used) }) : t('ai.unused')}</small>
                  </span>
                  <IconButton
                    icon="close"
                    label={t('remove_what', { what: c.name })}
                    onClick={() => change(() => call('DELETE', `/ai/${part(c.id)}`))}
                  />
                </div>
                <Sees c={c} set={v => change(() => confirmed(() => call('PATCH', `/ai/${part(c.id)}`, v)))} />
              </div>
            ))}
          </section>
        )}
        <section>
          <h2>{t('ai.key')}</h2>
          <div class="card new-key">
            {fresh ? (
              <>
                <b data-own>{fresh.name}</b>
                <button type="button" class="btn main" onClick={() => void copyText(fresh.key, true)}>
                  <Icon name="copy" />
                  {t('ai.copy_key')}
                </button>
                <small>{t('ai.once')}</small>
              </>
            ) : (
              <>
                <label class="field">
                  <span>{t('ai.key_name')}</span>
                  <input type="text" value={name} onInput={e => setName(e.currentTarget.value)} />
                </label>
                <SeesNew sees={sees} set={setSees} />
                <button type="button" class="btn main" disabled={busy || !name.trim()} onClick={() => change(make)}>
                  {t('ai.make_key')}
                </button>
              </>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
export const ProposalRow = ({ p }: { p: Proposal }) => (
  <li>
    <button type="button" class="row-main" onClick={() => go({ at: 'proposal', id: p.id })}>
      <b>{p.name}</b>
      <small>{t('ai.from', { who: p.from, when: day(p.at) })}</small>
      <small>{(p.kind === 'machine' ? partsOf(p) : p.items.map(i => plainName(i.ex))).join(', ')}</small>
    </button>
  </li>
);

export function ProposalScreen({ id }: { id: string }) {
  const p = proposals().find(o => o.id === id);
  const [busy, run] = useBusy();
  const [ask, setAsk] = useState<Asked>(null);
  /** The AI's weights count until the person taps their own. */
  const [own, setOwn] = useState<number[]>([]);
  if (!p) return null;
  const items = p.kind === 'workout' ? p.items.map((i, k) => ({ ...i, exact: !own.includes(k) })) : p.items;
  const has = here();
  const old = p.template && S.templates.find(o => o.id === p.template);
  const done = (state: Proposal['state']) => {
    all = all.map(o => (o.id === id ? { ...o, state } : o));
    note({ proposals: all.filter(o => o.state === 'open').length });
  };
  const accept = () =>
    run(async () => {
      try {
        const a = await call<{ record?: ServerRec }>('POST', `/proposals/${part(id)}/accept`, ask ? { again: true } : {});
        done('accepted');
        if (a.record) {
          takeIn(a.record, true);
          settled();
          close();
          const { id: made } = a.record;
          say(t('plan.saved'), () => {
            if (!old) return deleteTemplate(made);
            update(s => {
              s.templates = s.templates.map(o => (o.id === made ? old : o));
            });
          });
        } else {
          close();
          plan({ name: p.name, items: asChosen(items, true) });
        }
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== 'conflict') throw e;
        setAsk(id);
      }
    });
  /** The changes are made here, one by one. The server only closes the proposal. Without an answer they stay, with a way back. */
  const machines = (undo: () => void) =>
    run(async () => {
      try {
        await call('POST', `/proposals/${part(id)}/accept`, { done: true });
      } catch {
        return say(t('machine.kept'), undo);
      }
      done('accepted');
      close();
      say(t('plan.saved'), undo);
    });
  const dismiss = () =>
    void attempt(async () => {
      await call('POST', `/proposals/${part(id)}/dismiss`, {});
      done('dismissed');
      close();
    });
  const planned = (
    <>
      <main class="scroll pad">
        {p.reason && <p class="note">{p.reason}</p>}
        {old && (
          <section class="question">
            <h2>{t('ai.changes', { what: old.name })}</h2>
            {changes(old, { ...old, name: p.name, items: p.items }).map(c => (
              <p key={c}>{c}</p>
            ))}
          </section>
        )}
        <ul class="rows">
          {items.map((i, k) => {
            const lack = missing(exercise(i.ex), has);
            return (
              <li key={k} class="weighed">
                <button type="button" class="row-main" onClick={() => go({ at: 'exercise', ex: i.ex })}>
                  <b>{nameOf(i.ex)}</b>
                  <InEnglish ex={i.ex} />
                  <small>
                    {[t('count.sets', { n: i.sets }), i.target ? targetText(i.ex, i.target) : '', i.ss ? t('superset') : '']
                      .filter(Boolean)
                      .join(', ')}
                  </small>
                  {i.coach && <small>{i.coach}</small>}
                  {lack.length > 0 && <small class="warn-text">{t('missing', { parts: list(lack.map(partName)) })}</small>}
                </button>
                {p.kind === 'workout' && (
                  <TwoWeights p={i} set={exact => setOwn(exact ? own.filter(o => o !== k) : [...own, k])} />
                )}
              </li>
            );
          })}
        </ul>
        {ask && <p class="warn">{t('notice.changed_since')}</p>}
      </main>
      <div class="dock">
        <div class="split">
          <button
            type="button"
            class="btn main"
            disabled={busy || p.state !== 'open' || (p.kind === 'workout' && !!S.live)}
            onClick={accept}
          >
            {t(ask ? 'ai.anyway' : p.kind === 'workout' ? 'ai.use' : 'ai.accept')}
          </button>
          <button type="button" class="btn main quiet" disabled={busy || p.state !== 'open'} onClick={dismiss}>
            {t('ai.dismiss')}
          </button>
        </div>
      </div>
    </>
  );
  return (
    <div class="screen">
      <Bar title={p.name} sub={t('ai.from', { who: p.from, when: day(p.at) })} />
      {p.kind === 'machine' ? <MachineProposal p={p} busy={busy} close={machines} dismiss={dismiss} /> : planned}
    </div>
  );
}
