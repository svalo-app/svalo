// Coaching: letting somebody plan for you, planning for others, and the notices that follow.
import { useState } from 'preact/hooks';
import { partNames } from '../hurts/parts';
import { hurtIn, takeAllOut } from '../hurts/told';
import { date, day, facts, lower, num, t, time } from '../i18n/i18n';
import { plainName } from '../i18n/names';
import { Give } from '../library/ShareSheets';
import { go, type Route, replace } from '../shared/nav';
import { redraw, S, settled, update } from '../shared/store';
import { Bar, Icon, Switch } from '../shared/ui';
import { editTemplate } from '../workout/actions';
import { changes } from '../workout/changes';
import { newId } from '../workout/plan';
import type { Template } from '../workout/types';
import { confirmed, look, note, onNewPerson } from './account';
import { type Asked, ProposalRow, proposals, refreshProposals } from './ai';
import { ApiError, about, call, part } from './api';
import { PastWork } from './ClientPast';
import {
  clients,
  loadClient,
  loadPast,
  myCoaches,
  newCoachByLink,
  pastOf,
  refreshCoach,
  showHurts,
  templatesOf,
} from './coaching';
import { sync, takeIn } from './engine';
import { coachLink, codeIn, sent, used } from './links';
import { away } from './moved';
import { type Seen, Sees, SeesNew } from './Sees';
import type { Client, Notice, ServerRec } from './types';
import { useBusy, useFresh } from './waits';

export function CoachScreen() {
  useFresh(refreshCoach);
  const [busy, run] = useBusy();
  const [sees, setSees] = useState<Seen>({ history: false });
  /** The coach has no account here yet. */
  const [newcomer, setNewcomer] = useState(false);
  const [code, setCode] = useState<{ code: string; expires: number; newcomer?: boolean } | null>(null);
  const [got, setGot] = useState('');
  const change = (f: () => Promise<unknown>) =>
    run(async () => {
      await f();
      await refreshCoach();
    });
  return (
    <div class="screen">
      <Bar title={t('coach')} />
      <main class="scroll pad settings">
        <Offer />
        <section>
          <h2>{t('coach.mine')}</h2>
          {myCoaches().map(c => (
            <div class="card" key={c.id}>
              <div class="split-row">
                <b>{c.name}</b>
                <button
                  type="button"
                  class="btn small danger"
                  disabled={busy}
                  onClick={() =>
                    change(async () => {
                      await call('DELETE', `/coach/coaches/${part(c.id)}`);
                      setCode(null); // the server ends unused codes with it
                    })
                  }
                >
                  {t('coach.end')}
                </button>
              </div>
              <Sees
                c={c}
                set={v =>
                  change(async () => {
                    await confirmed(() => call('PATCH', `/coach/coaches/${part(c.id)}`, v));
                    // Codes nobody has used yet end with it.
                    if (Object.values(v).includes(false)) setCode(null);
                  })
                }
              />
              {c.history && c.hurts !== undefined && (
                <Switch label={t('coach.sees_hurts')} on={c.hurts} set={v => change(() => showHurts(c.id, v))} />
              )}
            </div>
          ))}
          {S.mine.some(w => hurtIn(w).length) && (
            <button type="button" class="link danger" data-health onClick={takeAllOut}>
              {t('hurts.out_all')}
            </button>
          )}
          {code ? (
            <div class="stack">
              <Give link={coachLink(code.code)} />
              <small>
                {t(code.newcomer ? 'coach.link_until' : 'coach.code_until', {
                  day: date(code.expires, { day: 'numeric', month: 'long' }),
                })}
              </small>
            </div>
          ) : (
            <>
              <p class="dim">{t('coach.sees_gym')}</p>
              <SeesNew sees={sees} set={setSees} />
              {newCoachByLink() && (
                <>
                  <Switch label={t('coach.newcomer')} on={newcomer} set={setNewcomer} />
                  {newcomer && <p class="dim">{t('coach.newcomer_what')}</p>}
                </>
              )}
              <button
                type="button"
                class="btn"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const asks = newCoachByLink() && newcomer ? { ...sees, newcomer } : sees;
                    setCode(await confirmed(() => call('POST', '/coach/invites', asks)));
                  })
                }
              >
                {t('coach.invite')}
              </button>
            </>
          )}
        </section>
        <section>
          <h2>{t('coach.clients')}</h2>
          <Clients />
          <div class="split-row">
            <input
              type="text"
              value={got}
              aria-label={t('coach.code')}
              placeholder={t('coach.code')}
              onInput={e => setGot(e.currentTarget.value)}
            />
            <button
              type="button"
              class="btn"
              disabled={busy || !got.trim()}
              onClick={() =>
                change(() => about('link', call('POST', '/coach/accept', { code: codeIn(got) })).then(() => setGot('')))
              }
            >
              {t('add')}
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
/** Somebody sent a link and asks this person to plan for them. */
function Offer() {
  const code = sent('coach');
  const [from, setFrom] = useState<({ who: string } & Seen) | null>(null);
  const [busy, run] = useBusy();
  useFresh(async () => {
    if (!code) return;
    const a = await about('link', look(code));
    setFrom({ who: a.from ?? '?', history: a.history, weight: a.weight });
  });
  if (!code || !from) return null;
  const accept = () =>
    run(async () => {
      const c = await about('link', call<Client>('POST', '/coach/accept', { code }));
      used();
      await refreshCoach();
      replace({ at: 'client', id: c.id });
    });
  return (
    <section class="question">
      <h2>{t('coach.offer', { who: from.who })}</h2>
      {from.history && <p>{t(from.weight ? 'coach.offer_weight' : 'coach.offer_history')}</p>}
      <div class="stack">
        <button type="button" class="btn main" disabled={busy} onClick={accept}>
          {t('coach.accept')}
        </button>
        <button
          type="button"
          class="btn wide"
          onClick={() => {
            used();
            setFrom(null);
          }}
        >
          {t('ai.dismiss')}
        </button>
      </div>
    </section>
  );
}
export function Clients() {
  if (!clients().length) return null;
  return (
    <ul class="rows">
      {clients().map(c => (
        <li key={c.id}>
          <button type="button" class="row-main split-row" onClick={() => go({ at: 'client', id: c.id })}>
            <b>{c.name}</b>
            <Icon name="next" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function ClientScreen({ id }: { id: string }) {
  const c = clients().find(o => o.id === id);
  const past = pastOf(id);
  const [busy, run] = useBusy();
  useFresh(async () => {
    await loadClient(id);
    redraw();
    if (c?.history) await loadPast(id);
    redraw();
  });
  if (!c) return null;
  const open = (r?: ServerRec) => {
    const o = r?.body as Template | undefined;
    update(s => {
      s.edit = {
        name: o?.name ?? '',
        regions: [],
        items: structuredClone(o?.items ?? []),
        goal: { kind: 'client', person: id, id: r?.id ?? newId(), base: r?.rev ?? 0 },
      };
    });
    go({ at: 'plan', desk: 'edit' });
  };
  return (
    <div class="screen">
      <Bar title={c.name} />
      <main class="scroll pad settings">
        <section>
          <h2>{t('templates')}</h2>
          <ul class="rows">
            {templatesOf(id)
              .filter(r => r.body)
              .map(r => {
                const o = r.body as Template;
                return (
                  <li key={r.id}>
                    <button type="button" class="row-main" onClick={() => open(r)}>
                      <b>{o.name}</b>
                      <small>{o.items.map(i => plainName(i.ex)).join(', ')}</small>
                    </button>
                  </li>
                );
              })}
          </ul>
          <button type="button" class="btn" onClick={() => open()}>
            <Icon name="plus" />
            {t('template.new')}
          </button>
        </section>
        <section>
          <h2>{t('tab.history')}</h2>
          {!c.history && <p class="dim">{t('coach.no_history')}</p>}
          {past?.workouts.map(w => (
            <details class="card" key={w.id}>
              <summary>
                <b>{w.name}</b>{' '}
                <small>
                  {facts(
                    day(w.start),
                    w.bodyKg ? t('coach.weighed', { kg: num(w.bodyKg) }) : '',
                    hurtIn(w).length ? t('coach.hurt', { parts: lower(partNames(hurtIn(w))) }) : '',
                  )}
                </small>
              </summary>
              <PastWork client={id} w={w} />
            </details>
          ))}
          {past?.more && (
            <button type="button" class="btn" disabled={busy} onClick={() => run(() => loadPast(id, true))}>
              {t('show_more')}
            </button>
          )}
        </section>
        <section>
          <button
            type="button"
            class="btn danger"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await call('DELETE', `/coach/clients/${part(id)}`);
                await refreshCoach();
              })
            }
          >
            {t('coach.stop')}
          </button>
        </section>
      </main>
    </div>
  );
}
// ---- notices

let notices: Notice[] = [];
onNewPerson(() => {
  notices = [];
});
const KINDS = [
  'coach_new',
  'coach_edit',
  'coach_joined',
  'coach_left',
  'ai_joined',
  'device_joined',
  'change_undone',
  'person_joined',
  'feedback',
  'hevy_connected',
  'link_asked',
  'spare_made',
  'password_set',
  'email_set',
  'email_removed',
  'later',
  'moved',
  'new_server',
  'new_server_repair',
  'plan_ends',
  'plan_ended',
  'plan_delete',
  'plan_late',
  'plan_withdrawn',
  'plan_refund',
  'plan_unclear',
] as const;
/** Where a notice leads when it is not about a template. */
const LEADS: Partial<Record<string, Route>> = {
  feedback: { at: 'inbox' },
  device_joined: { at: 'devices' },
  hevy_connected: { at: 'hevy' },
  link_asked: { at: 'account' },
  spare_made: { at: 'account' },
  password_set: { at: 'account' },
  email_set: { at: 'account' },
  email_removed: { at: 'account' },
  later: { at: 'account' },
  moved: { at: 'account' },
  new_server: { at: 'account' },
  new_server_repair: { at: 'account' },
  plan_ends: { at: 'account' },
  plan_ended: { at: 'account' },
  plan_delete: { at: 'account' },
  plan_late: { at: 'account' },
  plan_withdrawn: { at: 'account' },
};
/** A newer server may send kinds this app does not know. */
const title = (n: Notice) =>
  t(n.kind === 'feedback' && !n.who ? 'notice.feedback_nameless' : `notice.${KINDS.find(k => k === n.kind) ?? 'other'}`, {
    // The day it ends, as the server writes it.
    who: ['plan_ends', 'plan_delete', 'plan_late'].includes(n.kind) ? day(Date.parse(`${n.who}T12:00:00`)) : n.who,
    what: n.template?.name ?? '',
  });
async function refreshNotices() {
  await Promise.all([
    call<{ notices: Notice[] }>('GET', '/notices').then(a => {
      notices = a.notices;
    }),
    refreshProposals(),
  ]);
  redraw();
  const newest = Math.max(0, ...notices.filter(n => !n.read).map(n => n.id));
  // A server that somebody left takes nothing any more, not even this.
  if (newest && !away()) await call('POST', '/notices/read', { upTo: newest });
  note({ notices: 0 });
}
export function NoticesScreen() {
  useFresh(refreshNotices);
  const [busy, run] = useBusy();
  const [ask, setAsk] = useState<Asked>(null);
  const undo = (n: Notice, again = false) =>
    run(async () => {
      try {
        const r = await call<ServerRec>('POST', `/notices/${n.id}/undo`, again ? { again } : {});
        takeIn(r, true);
        settled();
        notices = notices.map(o => (o === n ? { ...o, undone: true } : o));
        setAsk(null);
        void sync();
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== 'conflict') throw e;
        setAsk(String(n.id));
      }
    });
  const open = proposals().filter(p => p.state === 'open');
  return (
    <div class="screen">
      <Bar title={t('news')} />
      <main class="scroll pad">
        {open.length > 0 && (
          <ul class="rows">
            {open.map(p => (
              <ProposalRow key={p.id} p={p} />
            ))}
          </ul>
        )}
        <ul class="rows">
          {notices.map(n => {
            const known = n.template && S.templates.find(o => o.id === n.template!.id);
            return (
              <li key={n.id}>
                <button
                  type="button"
                  class={`row-main ${n.undone ? 'faint' : ''}`}
                  disabled={!known && !LEADS[n.kind]}
                  onClick={() => (LEADS[n.kind] ? go(LEADS[n.kind]!) : known && editTemplate(known))}
                >
                  <b>{title(n)}</b>
                  {!n.before && n.after && <small>{n.after.items.map(i => plainName(i.ex)).join(', ')}</small>}
                  {changes(n.before, n.after).map(c => (
                    <small key={c}>{c}</small>
                  ))}
                  <small>{facts(`${day(n.at)} ${time(n.at)}`, n.undone && t('log.undone'))}</small>
                  {ask === String(n.id) && <small class="warn-text">{t('notice.changed_since')}</small>}
                </button>
                {(n.kind === 'coach_edit' || n.kind === 'coach_new') && !n.undone && known && (
                  <button type="button" class="btn small" disabled={busy} onClick={() => undo(n, ask === String(n.id))}>
                    {t(ask === String(n.id) ? 'notice.undo_anyway' : 'undo')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {!notices.length && !open.length && <p class="empty">{t('news.none')}</p>}
      </main>
    </div>
  );
}
