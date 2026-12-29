// Everybody at this exercise, one under the other: whose turn it is with the sets open, the others in one row.
import type { ComponentChildren } from 'preact';
import { t } from '../i18n/i18n';
import { plainName } from '../i18n/names';
import { S, update } from '../shared/store';
import { Icon, IconButton, Seg, Stepper, useNow } from '../shared/ui';
import { clock, setsText } from '../shared/words';
import { current, tickRound, undoLast } from '../workout/actions';
import { Blocks } from '../workout/Blocks';
import { proposed } from '../workout/first-weight';
import { nextSet, pending } from '../workout/plan';
import type { Item, Place, WorkSet } from '../workout/types';
import { deskId, giveTurn, itemAt, lastDone, personOf, placeOf, present, skipTo, waiting, wayAt } from './turns';
import type { Way } from './types';

export const nameAt = (p: Place) => personOf(p)?.name ?? t('turns.you');
const one = (l: Place, i: Item, s: WorkSet) =>
  setsText({ ...i, sets: [{ ...s, done: 1 }] }) + (proposed(l, i).includes(s) ? ` (${t('recommended.short')})` : '');

/** How long somebody still rests. Nobody has to wait for it. */
function Rested({ p }: { p: Place }) {
  useNow(1000);
  if (!p.rest) return null;
  const left = p.rest.until - Date.now();
  return <small>{left > 0 ? t('turns.rests', { time: clock(left + 999) }) : t('turns.ready')}</small>;
}
/** The switch between one by one and a whole round, beside the name of the exercise. */
export function Ways({ station }: { station: string }) {
  const l = S.live!;
  if (waiting(l, station).length < 2) return null;
  return (
    <Seg<Way>
      label={t('turns.way')}
      value={wayAt(l, station)}
      options={[
        ['one', t('turns.one')],
        ['round', t('turns.round')],
      ]}
      onPick={v =>
        update(() => {
          l.together!.ways[station] = v;
        })
      }
    />
  );
}
/** open: whose sets are open while a round goes. children: the sets of whoever has the turn. */
export function Lanes({
  station,
  open,
  setOpen,
  children,
}: {
  station: string;
  open: string;
  setOpen: (id: string) => void;
  children: ComponentChildren;
}) {
  const l = S.live!;
  const { order, away } = l.together!;
  const turn = deskId(l);
  const round = wayAt(l, station) === 'round';
  const shown = round ? open : turn;
  const last = lastDone(l);
  const asking = present(l).some(id => placeOf(l, id).ask);
  const lane = (id: string) => {
    const p = placeOf(l, id);
    const i = itemAt(l, p, station);
    const name = (
      <b data-own class="who">
        {nameAt(p)}
      </b>
    );
    if (away.includes(id) || !i)
      return (
        <li key={id} class="faint">
          <div class="lane-row">
            {name}
            <small>{away.includes(id) ? t('turns.left') : plainName(current(p)?.ex ?? '')}</small>
          </div>
        </li>
      );
    const s = i.sets[nextSet(i)]!;
    const now = current(l);
    const other = now && i.ex !== now.ex ? plainName(i.ex) : '';
    const on = shown === id;
    const pick = () => {
      update(() => giveTurn(l, id, station));
      if (round) setOpen(on ? '' : id);
    };
    const head = (
      <button type="button" class="lane-row" aria-expanded={on} onClick={pick}>
        {name}
        <Blocks item={i} w={p.workout} />
        {!on && other && <small>{other}</small>}
        {!on && !round && (
          <small>{pending(i) ? t('turns.next', { set: one(p, i, s) }) : t('turns.done_here', { sets: setsText(i) })}</small>
        )}
        {!on && !round && pending(i) && <Rested p={p} />}
      </button>
    );
    return (
      <li key={id} class={on ? 'on' : ''}>
        <div class="lane-head">
          {head}
          {on && !round && !asking && skipTo(l) && (
            <button type="button" class="link" onClick={() => update(() => giveTurn(l, skipTo(l)!))}>
              {t('turns.skip')}
            </button>
          )}
          {round && pending(i) && (
            <IconButton icon="check" label={t('turns.only', { name: nameAt(p) })} onClick={() => tickRound(station, id)} />
          )}
        </div>
        {on ? (
          children
        ) : round && pending(i) ? (
          <div class="lane-set">
            <span>{one(p, i, s)}</span>
            <Stepper
              text={String(s.n)}
              less={t('editor.fewer_reps')}
              more={t('editor.more_reps')}
              noLess={s.n < 2}
              onLess={() =>
                update(() => {
                  s.n--;
                })
              }
              onMore={() =>
                update(() => {
                  s.n++;
                })
              }
            />
          </div>
        ) : null}
      </li>
    );
  };
  return (
    <>
      <ul class="lanes">{order.map(lane)}</ul>
      {last && !asking && (
        <button type="button" class="link undo-set" onClick={undoLast}>
          <Icon name="undo" />
          <span>
            {t('turns.undo')} <span data-own>{nameAt(placeOf(l, last.id))}</span>
          </span>
        </button>
      )}
    </>
  );
}
