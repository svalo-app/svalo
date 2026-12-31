// The one editor for a plan: today's workout, a template, or a template of somebody this person coaches. Only the button at the bottom differs.

import { useRef, useState } from 'preact/hooks';
import { exercise } from '../exercises/exercises';
import { InEnglish } from '../exercises/InEnglish';
import { PracticeToo } from '../exercises/Practice';
import { AheadCard } from '../focus/Ahead';
import { missing, substitutes } from '../gym/gym';
import { HurtsLine, HurtsMark } from '../hurts/HurtsScreen';
import { day, facts, list, num, t, upper } from '../i18n/i18n';
import { nameOf, partName, plainName, versionName } from '../i18n/names';
import { back, close, go, replace, routes } from '../shared/nav';
import { logged, S, say, update } from '../shared/store';
import { Bar, Icon, IconButton, Sheet, Sortable, Stepper } from '../shared/ui';
import { targetText, unit, weightShort } from '../shared/words';
import { LastTime, NoPast } from '../sync/ClientPast';
import { kitFor, saveForClient } from '../sync/coaching';
import {
  type Desk,
  deleteTemplate,
  editPlan,
  fillPlan,
  fromTemplate,
  fromWorkout,
  nameFor,
  removeFromPlan,
  saidIn,
  saveTemplate,
  start,
  startsDown,
  templateOf,
  unsay,
} from './actions';
import { addSet, type Before, type Begins, dropSet, setsLine, setsOf, typeSet, weighs } from './begin';
import { hasWays } from './easier';
import { move, newId, putInstead, tidy } from './plan';
import { TargetFields } from './Sheets';
import type { Planned } from './types';
import { fromShown, least, toShown } from './weight';

const keys = new WeakMap<Planned, string>();
let count = 0;
const key = (p: Planned) => {
  if (!keys.has(p)) keys.set(p, `p${count++}`);
  return keys.get(p)!;
};
const setCount = (items: Planned[]) => items.reduce((a, p) => a + p.sets, 0);

/** What an empty plan can be filled with at once. */
function Ready() {
  const rows = [
    ...S.templates.map(o => ({ id: o.id, name: o.name, from: fromTemplate(o) })),
    ...logged()
      .slice(0, 5)
      .map(w => ({ id: w.id, name: t('home.past_title', { name: w.name, day: day(w.start) }), from: fromWorkout(w) })),
  ];
  if (!rows.length) return null;
  return (
    <section>
      <h2>{t('plan.same_as')}</h2>
      <ul class="rows">
        {rows.map(r => (
          <li key={r.id}>
            <button type="button" class="row-main" onClick={() => fillPlan(r.from)}>
              <b>{r.name}</b>
              <small>{r.from.items.map(p => plainName(p.ex)).join(', ')}</small>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
export function PlanScreen({ desk }: { desk: Desk }) {
  const d = S[desk];
  const [open, setOpen] = useState<string[]>([]);
  if (!d) return null;
  const { goal } = d;
  const save = async () => {
    if (goal?.kind === 'client') {
      if (!(await saveForClient(d))) return;
      // On a wide screen the next exercise may be open beside it by now. It closes too.
      const k = routes.findLastIndex(r => r.at === 'plan');
      if (k > 0) close(routes.length - k);
      return;
    }
    saveTemplate(d);
    close();
    say(t('plan.saved'));
  };
  const id = goal?.kind === 'template' ? goal.id : undefined;
  const isToday = desk === 'draft' && !goal && !d.on;
  return (
    <div class="screen">
      <Bar
        title={goal ? t(goal.kind === 'template' && !goal.id ? 'template.new' : 'template.edit') : d.name}
        sub={
          d.items.length
            ? `${d.on ? `${day(d.on)}, ` : ''}${t('count.exercises', { n: d.items.length })}, ${t('count.sets', { n: setCount(d.items) })}`
            : d.on
              ? day(d.on)
              : ''
        }
      >
        {id && (
          <button
            type="button"
            class="btn small danger"
            onClick={() => {
              close();
              deleteTemplate(id);
            }}
          >
            {t('delete')}
          </button>
        )}
      </Bar>
      <main class={goal?.kind === 'client' ? 'scroll pad with-last' : 'scroll pad'}>
        {goal && (
          <label class="field">
            <span>{t('name')}</span>
            <input
              type="text"
              value={d.name}
              placeholder={d.items.length ? nameFor(d.items) : ''}
              onInput={e =>
                editPlan(desk, o => {
                  o.name = e.currentTarget.value;
                })
              }
            />
          </label>
        )}
        {goal?.kind === 'client' && <NoPast client={goal.person} />}
        {isToday && d.items.length > 0 && <HurtsLine />}
        <AheadCard desk={desk} />
        {d.items.length > 0 && (
          <Sortable
            list={d.items}
            id={key}
            name={p => nameOf(p.ex)}
            onMove={(a, b) => editPlan(desk, o => move(o.items, a, b))}
            row={(p, k) => (
              <Row
                desk={desk}
                p={p}
                k={k}
                open={open.includes(key(p))}
                toggle={() => setOpen(open.includes(key(p)) ? open.filter(o => o !== key(p)) : [...open, key(p)])}
              />
            )}
          />
        )}
        <button
          type="button"
          class={d.items.length ? 'btn' : 'btn strong'}
          onClick={() => go({ at: 'pick', for: desk, regions: d.regions })}
        >
          <Icon name="plus" />
          {t('plan.add')}
        </button>
        {goal?.kind === 'template' && d.items.length > 0 && (
          <button type="button" class="btn" onClick={() => go({ at: 'send' })}>
            {t('send')}
          </button>
        )}
        {desk === 'draft' && !d.items.length && <Ready />}
      </main>
      {(goal || d.items.length > 0) && (
        <div class="dock">
          {goal ? (
            <button type="button" class="btn main" disabled={!d.items.length} onClick={() => void save()}>
              {t('save')}
            </button>
          ) : (
            <>
              {d.items.length > 0 && !d.on && !S.live && (
                <button type="button" class="link centre" onClick={() => start(d, true)}>
                  {t('plan.fill_in')}
                </button>
              )}
              <button type="button" class="btn main" disabled={!!S.live} onClick={() => start(d)}>
                {d.on ? t('plan.fill_in_day', { day: day(d.on) }) : t('plan.start', { n: d.items.length })}
              </button>
              {d.items.length > 0 && !d.on && !S.live && (
                <button type="button" class="btn wide two-lines" onClick={() => go({ at: 'turns', draft: true })}>
                  {t('turns')}
                  <small>{t('turns.line')}</small>
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Row({ desk, p, k, open, toggle }: { desk: Desk; p: Planned; k: number; open: boolean; toggle: () => void }) {
  const e = exercise(p.ex);
  const kit = kitFor(desk);
  const d = S[desk]!;
  const lack = missing(e, kit);
  const sub = lack.length ? substitutes(e, kit)[0] : undefined;
  const what = nameOf(p.ex);
  const said = p.coach ? '' : saidIn(templateOf(d), p.ex, d.said);
  const down = startsDown(p);
  const extra = facts(down && upper(t('negatives')), p.ss && t('superset'), p.target && targetText(p.ex, p.target, down));
  // The weights on this device are the coach's own. For a client only the sets are planned.
  const client = d.goal?.kind === 'client' ? d.goal.person : undefined;
  const sets = client ? [] : setsOf(d, p);
  return (
    <>
      <div class="row-main">
        <button
          type="button"
          class="name"
          {...(client ? {} : { 'aria-expanded': open })}
          onClick={() => (client ? go({ at: 'exercise', ex: p.ex }) : toggle())}
        >
          <b>{plainName(p.ex)}</b>
          <InEnglish ex={p.ex} />
          {!client && <span class="begins">{setsLine(sets)}</span>}
        </button>
        {hasWays(p.ex) && versionName(p.ex) && (
          <button type="button" class="version" onClick={() => go({ at: 'variant', desk, k })}>
            {versionName(p.ex)}
          </button>
        )}
        {extra && <small>{extra}</small>}
        {p.coach && <small>{t('coach.says', { text: p.coach })}</small>}
        {said && <small class="said">{t('said', { text: said })}</small>}
        {desk === 'draft' && !d.on && <HurtsMark ex={p.ex} k={k} />}
        {lack.length > 0 && (
          <small class="warn-text">
            {t('missing', { parts: list(lack.map(partName)) })}
            {sub && (
              <button type="button" class="link" onClick={() => editPlan(desk, d => putInstead(d, k, sub.id))}>
                {t('use_instead', { what: nameOf(sub.id) })}
                <PracticeToo ex={sub.id} />
              </button>
            )}
          </small>
        )}
      </div>
      {client && (
        <Stepper
          text={t('count.sets', { n: p.sets })}
          less={t(p.sets > 1 ? 'plan.set_less' : 'remove_what', { what })}
          more={t('plan.set_more', { what })}
          onLess={() =>
            p.sets > 1
              ? editPlan(desk, () => {
                  p.sets--;
                })
              : removeFromPlan(desk, k)
          }
          onMore={() =>
            editPlan(desk, () => {
              p.sets++;
            })
          }
        />
      )}
      <IconButton icon="more" label={t('more_for', { what })} onClick={() => go({ at: 'planned', desk, k })} />
      {client && <LastTime client={client} ex={p.ex} />}
      {open && <Sets desk={desk} p={p} k={k} sets={sets} />}
    </>
  );
}

/** A number that counts with every key, so that nothing typed is lost on the way out. Emptied or impossible, the one from before comes back. */
function Num({
  value,
  label,
  ok,
  put,
}: {
  value: string;
  label: string;
  ok: (v: number) => boolean;
  put: (v: number | null) => void;
}) {
  const [typed, set] = useState<string | null>(null);
  return (
    <input
      type="text"
      inputMode="decimal"
      value={typed ?? value}
      placeholder="?"
      aria-label={label}
      onFocus={o => o.currentTarget.select()}
      onInput={o => {
        const text = o.currentTarget.value.trim();
        const v = Number(text.replace(',', '.'));
        set(o.currentTarget.value);
        put(text && ok(v) ? v : null);
      }}
      onBlur={() => set(null)}
      onKeyDown={o => o.key === 'Enter' && o.currentTarget.blur()}
    />
  );
}
/** The sets of one exercise, each with its weight and reps. */
function Sets({ desk, p, k, sets }: { desk: Desk; p: Planned; k: number; sets: Begins[] }) {
  // The sets as they were before the first key in a field, for the ones that follow.
  const was = useRef<Before>({ sets, begin: S[desk]?.begin });
  const e = exercise(p.ex);
  const mode = S.settings.weight;
  const alike = sets.every(s => s.ex === sets[0]!.ex);
  const kilos = sets.some(s => weighs(exercise(s.ex)));
  const what = nameOf(p.ex);
  return (
    <div class={kilos ? 'plan-sets' : 'plan-sets light'}>
      <div class="plan-set dim">
        <span />
        {kilos && <span>{alike ? unit(exercise(sets[0]!.ex), mode) : t('weight')}</span>}
        <span>{t(e.timed ? 'seconds_title' : 'reps_title')}</span>
      </div>
      {sets.map((s, n) => {
        const o = exercise(s.ex);
        const of = { n: n + 1, what };
        return (
          <div class="plan-set" key={n} onFocusIn={() => (was.current = { sets, begin: S[desk]?.begin })}>
            <span>
              {num(n + 1)}
              {!alike && <small>{versionName(s.ex) || t('variant.usual')}</small>}
            </span>
            {kilos &&
              (weighs(o) ? (
                <Num
                  value={s.kg == null ? '' : num(toShown(s.kg, o.load, mode, s.bar))}
                  label={t('plan.kg_of', of)}
                  ok={v => v >= 0 && fromShown(v, o.load, mode, s.bar) >= least(o.load, s.bar) && v < 1000}
                  put={v => typeSet(desk, p, was.current, n, v == null ? null : { kg: fromShown(v, o.load, mode, s.bar) })}
                />
              ) : (
                <span class="dim">{o.load === 'band' ? weightShort(s.ex, s.kg) : ''}</span>
              ))}
            <Num
              value={num(s.n)}
              label={t(e.timed ? 'plan.seconds_of' : 'plan.reps_of', of)}
              ok={v => v >= 1 && v < 10000 && Number.isInteger(v)}
              put={v => typeSet(desk, p, was.current, n, v == null ? null : { n: v })}
            />
            <IconButton icon="close" label={t('plan.set_remove', of)} onClick={() => dropSet(desk, p, n)} />
          </div>
        );
      })}
      <div class="pair">
        <button type="button" class="btn small" onClick={() => addSet(desk, p)}>
          <Icon name="plus" />
          {t('add_set')}
        </button>
        <button type="button" class="btn small" onClick={() => go({ at: 'pick', for: desk, k })}>
          <Icon name="swap" />
          {t('more.swap')}
        </button>
      </div>
    </div>
  );
}

/** Everything a plan can say about one exercise. */
export function PlannedSheet({ desk, k }: { desk: Desk; k: number }) {
  const d = S[desk];
  const p = d?.items[k];
  const [coach, setCoach] = useState(p?.coach ?? '');
  const [target, setTarget] = useState(p?.target);
  if (!d || !p) return null;
  const said = saidIn(templateOf(d), p.ex, d?.said);
  const next = d.items[k + 1];
  const joined = !!p.ss && next?.ss === p.ss;
  const together = () =>
    editPlan(desk, o => {
      if (joined) {
        // Cut here: what follows becomes a superset of its own, if it still has company.
        const fresh = newId();
        const ss = p.ss!;
        for (const q of o.items.slice(k + 1)) if (q.ss === ss) q.ss = fresh;
      } else if (next) {
        const ss = p.ss ?? next.ss ?? newId();
        p.ss = ss;
        next.ss = ss;
      }
      tidy(o.items);
    });
  const save = () => {
    editPlan(desk, () => {
      if (coach.trim()) p.coach = coach.trim();
      else delete p.coach;
      if (target) p.target = target;
      else delete p.target;
    });
    back();
  };
  return (
    <Sheet title={nameOf(p.ex)}>
      <div class="menu">
        <button type="button" onClick={() => replace({ at: 'pick', for: desk, k })}>
          {t('more.swap')}
        </button>
        {hasWays(p.ex) && (
          <button type="button" onClick={() => go({ at: 'variant', desk, k })}>
            {t('variant')}
          </button>
        )}
        {next && (
          <button type="button" onClick={together}>
            {t(joined ? 'more.split_from' : 'more.join_with', { what: plainName(next.ex) })}
          </button>
        )}
        <button type="button" onClick={() => replace({ at: 'exercise', ex: p.ex })}>
          {t('more.about')}
        </button>
      </div>
      <TargetFields ex={p.ex} was={target} onChange={setTarget} />
      <label class="field">
        <span>{t('plan.instruction')}</span>
        <textarea
          rows={2}
          value={coach}
          placeholder={t('plan.instruction_hint')}
          onInput={o => setCoach(o.currentTarget.value)}
        />
      </label>
      {said && (
        <>
          <p class="said">{t('said', { text: said })}</p>
          <button type="button" class="link" onClick={() => unsay(d, p.ex)}>
            {t('said.remove')}
          </button>
        </>
      )}
      <button type="button" class="btn main" onClick={save}>
        {t('save')}
      </button>
      <button
        type="button"
        class="btn wide danger"
        onClick={() => {
          close();
          removeFromPlan(desk, k);
        }}
      >
        {t('remove_what', { what: plainName(p.ex) })}
      </button>
    </Sheet>
  );
}
/** Asked when the editor is left with changes in it. */
export function LeaveSheet() {
  const d = S.edit;
  if (!d) return null;
  const drop = () => {
    update(s => {
      s.edit = null;
    });
    close(2);
  };
  return (
    <Sheet title={t('leave.title')}>
      <div class="stack">
        <button
          type="button"
          class="btn main"
          disabled={!d.items.length}
          onClick={async () => {
            if (d.goal?.kind === 'client') {
              if (!(await saveForClient(d))) return;
            } else saveTemplate(d);
            close(2);
          }}
        >
          {t('save')}
        </button>
        <button type="button" class="btn wide danger" onClick={drop}>
          {t('leave.drop')}
        </button>
        <button type="button" class="btn wide" onClick={back}>
          {t('leave.stay')}
        </button>
      </div>
    </Sheet>
  );
}
