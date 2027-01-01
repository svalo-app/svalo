// Everything that slides up over the logging screen.

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { BAR_KG } from '../config';
import { exercise } from '../exercises/exercises';
import { InEnglish } from '../exercises/InEnglish';
import { baseId, withHelp } from '../exercises/versions';
import { edit } from '../gym/edits';
import { barKind, barsIn, machine, missing } from '../gym/gym';
import { isToday } from '../hurts/HurtsScreen';
import { facts, num, t } from '../i18n/i18n';
import { nameOf, partName, plainName } from '../i18n/names';
import { KgField } from '../settings/BodyWeight';
import { isoDay, isoMinute } from '../shared/days';
import { back, close, closeInto, replace } from '../shared/nav';
import { gymNow, heaviest, here, noteOf, S, say, update } from '../shared/store';
import { IconButton, Sheet, Sortable, Stepper } from '../shared/ui';
import { sum, unit, weightless, weightText } from '../shared/words';
import { nameAt } from '../together/Lanes';
import { everybody, keptHere, mustFinish, personOf, placeOf, unheard } from '../together/turns';
import {
  current,
  desk,
  discard,
  doLater,
  finish,
  focus,
  joinWith,
  removeItem,
  reorder,
  saidIn,
  split,
  swap,
  templateFrom,
  waysOf,
} from './actions';
import { pairing } from './defaults';
import { retarget } from './first-weight';
import { doneSets, FURTHEST, newId, openSets, setDisplay, setReps, setWeight } from './plan';
import type { Item, Target } from './types';
import { bodyIn, bodyKnown, fromShown, least, looksWrong, toShown } from './weight';

export function MoreSheet() {
  const l = desk();
  const i = l && current(l);
  if (!i) return null;
  const last = l.workout.items.at(-1) === waysOf(l, i).at(-1);
  return (
    <Sheet title={nameOf(i.ex)} menu>
      <div class="menu">
        <button type="button" onClick={() => replace({ at: 'pick', for: 'workout', swap: i.id })}>
          {t('more.swap')}
        </button>
        {!last && (
          <button
            type="button"
            onClick={() => {
              doLater(i.id);
              back();
            }}
          >
            {t('pick.later')}
          </button>
        )}
        {isToday(l) && (
          <button type="button" data-health onClick={() => replace({ at: 'hurts' })}>
            {t('hurts.ask')}
          </button>
        )}
        <button type="button" onClick={() => replace({ at: 'note', ex: i.ex })}>
          {t(noteOf(i.ex) ? 'more.note_edit' : 'more.note_add')}
        </button>
        <button type="button" onClick={() => replace({ at: 'target' })}>
          {t(i.target ? 'more.target_edit' : 'more.target_add')}
        </button>
        {i.ss ? (
          <button
            type="button"
            onClick={() => {
              split(i.id);
              back();
            }}
          >
            {t('more.split')}
          </button>
        ) : (
          <button type="button" onClick={() => replace({ at: 'join' })}>
            {t('more.join')}
          </button>
        )}
        <button type="button" onClick={() => replace({ at: 'exercise', ex: i.ex })}>
          {t('more.about')}
        </button>
        <button
          type="button"
          class="danger"
          onClick={() => {
            close();
            removeItem(i.id, true);
          }}
        >
          {t('more.remove')}
        </button>
      </div>
    </Sheet>
  );
}
export function OrderSheet() {
  const w = desk()?.workout;
  if (!w) return null;
  return (
    <Sheet title={t('workout.exercises')}>
      <Sortable
        list={w.items}
        id={i => i.id}
        name={i => nameOf(i.ex)}
        onMove={reorder}
        row={i => (
          <>
            <button
              type="button"
              class="row-main"
              onClick={() => {
                back();
                focus(i.id);
              }}
            >
              <b>{nameOf(i.ex)}</b>
              <InEnglish ex={i.ex} />
              <small>
                {[t('workout.done_of', { done: i.sets.filter(s => s.done).length, n: i.sets.length }), i.ss ? t('superset') : '']
                  .filter(Boolean)
                  .join(', ')}
              </small>
            </button>
            <IconButton
              icon="swap"
              label={t('swap_what', { what: nameOf(i.ex) })}
              onClick={() => replace({ at: 'pick', for: 'workout', swap: i.id })}
            />
            <IconButton icon="close" label={t('remove_what', { what: nameOf(i.ex) })} onClick={() => removeItem(i.id)} />
          </>
        )}
      />
      <button type="button" class="btn wide" onClick={() => replace({ at: 'pick', for: 'workout' })}>
        {t('pick.title')}
      </button>
    </Sheet>
  );
}
export function JoinSheet() {
  const l = desk();
  const i = l && current(l);
  if (!i) return null;
  const fit = (o: Item) => pairing(exercise(i.ex), exercise(o.ex));
  const order = ['opposite', 'other', 'same'];
  const partners = l.workout.items.filter(o => o !== i).sort((a, b) => order.indexOf(fit(a)) - order.indexOf(fit(b)));
  return (
    <Sheet title={t('more.join')}>
      <div class="menu">
        {partners.map(o => (
          <button
            type="button"
            key={o.id}
            onClick={() => {
              joinWith(i.id, o.id);
              back();
            }}
          >
            {nameOf(o.ex)}
            <InEnglish ex={o.ex} />
            {fit(o) !== 'other' && <small>{t(`join.${fit(o) as 'opposite' | 'same'}`)}</small>}
          </button>
        ))}
        <button type="button" onClick={() => replace({ at: 'pick', for: 'workout', join: i.id })}>
          {t('join.other')}
        </button>
      </div>
    </Sheet>
  );
}
export function FinishSheet() {
  const l = S.live;
  if (!l) return null;
  const all = keptHere(l).map(p => p.workout);
  const done = all.reduce((n, w) => n + doneSets(w), 0);
  const open = mustFinish(l).reduce((n, id) => n + openSets(placeOf(l, id).workout), 0);
  const missed = everybody(l)
    .map(p => ({ p, n: doneSets({ ...p.workout, items: unheard(l, p) }) }))
    .filter(o => o.n);
  const save = () => {
    const id = finish();
    if (id === '') return closeInto({ at: 'buddies' });
    if (!id) return;
    if (l.was) close(2);
    else closeInto({ at: 'summary', id });
  };
  return (
    <Sheet title={t(l.was ? 'leave.title' : done ? 'finish.title' : 'finish.nothing')}>
      {done > 0 && open > 0 && <p>{t('finish.open', { n: open })}</p>}
      {missed.map(({ p, n }) => (
        <p key={p.workout.id}>{t('finish.unheard', { n, name: personOf(p)!.name })}</p>
      ))}
      <div class="stack">
        {done > 0 && (
          <button type="button" class="btn main" onClick={save}>
            {l.was ? t('save') : t('finish.save', { n: done })}
          </button>
        )}
        <button type="button" class="btn wide" onClick={back}>
          {t(l.was ? 'leave.stay' : 'finish.keep')}
        </button>
        <button type="button" class="btn wide danger" onClick={discard}>
          {t(l.was ? 'leave.drop' : done ? 'finish.throw' : 'finish.close')}
        </button>
      </div>
    </Sheet>
  );
}
/** For a workout written down afterwards, or one that was left open. */
export function WhenSheet() {
  const l = S.live;
  const was = new Date(l?.workout.start ?? Date.now());
  const [date, setDate] = useState(isoDay(was));
  const [time, setTime] = useState(isoMinute(was));
  const [m, setM] = useState(l?.later?.minutes ?? Math.max(5, Math.round((Date.now() - was.getTime()) / 3e5) * 5));
  const first = l?.workout.bodyKg != null || bodyKnown ? bodyIn(l?.workout ?? { start: 0 }) : null;
  const [kg, setKg] = useState(l?.was || l?.workout.bodyKg != null ? first : bodyKnown ? S.settings.bodyKg : null);
  if (!l) return null;
  const from = new Date(`${date}T${time}`).getTime();
  const ok = from <= Date.now();
  // With a phone each the training goes on, only its start was wrong.
  const link = l.together?.link;
  const save = () => {
    update(() => {
      for (const p of everybody(l)) {
        if (p === l || keptHere(l).includes(p)) p.workout.start = from;
        if (link) continue;
        p.later = { minutes: m };
        delete p.rest;
        delete p.hold;
        delete p.warm;
      }
      if (l.later && kg != null && kg !== first) l.workout.bodyKg = kg;
    });
    back();
  };
  return (
    <Sheet title={t('when.title')}>
      <div class="range two">
        <input
          type="date"
          value={date}
          max={isoDay(new Date())}
          aria-label={t('when.date')}
          onInput={e => setDate(e.currentTarget.value)}
        />
        <input type="time" value={time} aria-label={t('when.start')} onInput={e => setTime(e.currentTarget.value)} />
      </div>
      {!link && (
        <Stepper
          wide
          text={t('minutes', { n: m })}
          less={t('when.shorter')}
          more={t('when.longer')}
          onLess={() => setM(Math.max(5, m - 5))}
          onMore={() => setM(m + 5)}
        />
      )}
      {l.later && (
        <>
          <h3>{t('weigh.that_day')}</h3>
          <KgField kg={kg} put={setKg} label={t('weigh.that_day')} />
        </>
      )}
      {!ok && <p class="warn">{t(Number.isNaN(from) ? 'when.pick' : 'when.future')}</p>}
      <button type="button" class="btn main" disabled={!ok} onClick={save}>
        {t('save')}
      </button>
    </Sheet>
  );
}
export function NoteSheet({ ex }: { ex: string }) {
  const id = baseId(ex);
  const was = noteOf(id) ?? '';
  const [text, set] = useState(was);
  const typed = useRef(was);
  typed.current = text;
  const put = (words: string) =>
    update(s => {
      const { [id]: _, ...rest } = s.notes;
      s.notes = words.trim() ? { ...rest, [id]: words.trim() } : rest;
    });
  // Closed another way than with Save: what was typed stays, and can be taken back.
  useEffect(
    () => () => {
      if (typed.current.trim() === (noteOf(id) ?? '')) return;
      put(typed.current);
      say(t('note.kept'), () => put(was));
    },
    [],
  );
  const save = () => {
    put(text);
    back();
  };
  return (
    <Sheet title={t('note.title', { what: plainName(id) })}>
      <textarea
        rows={3}
        value={text}
        aria-label={t('note')}
        placeholder={t('note.hint')}
        onInput={e => set(e.currentTarget.value)}
      />
      <button type="button" class="btn main" onClick={save}>
        {t('save')}
      </button>
    </Sheet>
  );
}

/** What a number looks like after one more key. */
const typeKey = (now: string, k: string): string => {
  if (k === 'del') return now.slice(0, -1);
  if (k === '.') return now.includes('.') ? now : `${now || '0'}.`;
  if (now.replace('.', '').length >= 5) return now;
  return now === '0' ? k : now + k;
};
/** Types reps, seconds or weight. For a bar or a plate machine it shows the whole sum; the keys fill the framed number, the weight or the bar. */
export function Keypad({ field }: { field: 'kg' | 'n' }) {
  const l = desk();
  const i = l && current(l);
  const s = l && i?.sets[l.set];
  const [typed, set] = useState('');
  const [bar, setBar] = useState(s?.bar);
  /** What is typed into the bar, or null while the keys fill the weight. */
  const [barText, setBarText] = useState<string | null>(null);
  /** Kilograms of help from a machine instead of extra ones. */
  const [help, setHelp] = useState(!!(i && exercise(i.ex).helped));
  /** A weight that looks like a slip of the finger, asked about once. */
  const [doubt, setDoubt] = useState<{ most: number | null } | null>(null);
  const typeOn = useRef<(e: KeyboardEvent) => void>(() => {});
  // Before the pad is seen: a digit typed at once must not go nowhere, 62.5 would become 2.5.
  useLayoutEffect(() => {
    const key = (e: KeyboardEvent) => typeOn.current(e);
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  if (!l || !i || !s) return null;
  const e = exercise(i.ex);
  const g = gymNow();
  /** The same version with help and without: what a minus before the number would mean. */
  const other = withHelp(exercise(baseId(i.ex)), i.ex, e.helped ? '' : 'machine');
  const both = field === 'kg' && !e.aided && !s.done && other && (e.helped || !missing(exercise(other), here()).length);
  const mode = S.settings.weight;
  const kg = field === 'kg';
  const isBar = kg && e.load === 'barbell';
  const isMachine = kg && e.load === 'plates';
  const held = isBar ? (bar ?? BAR_KG) : bar;
  // Without a weight yet, the empty bar is already a valid one.
  const from = s.kg ?? (isBar ? held! : null);
  const was = kg ? (from == null ? '' : String(toShown(from, e.load, mode, held))) : String(s.n);
  const text = typed || was;
  const v = Number(text);
  const load = fromShown(v, e.load, mode, held);
  const ok = text !== '' && Number.isFinite(v) && (kg ? load >= least(e.load, held) : v >= 1);
  /** The plates stay on; only what they hang on changes. */
  const change = (to: number | undefined) => {
    if (ok) set(String(toShown(isBar ? load - held! + (to ?? BAR_KG) : load, e.load, mode, to)));
    setBar(to);
  };
  const press = (k: string) => {
    setDoubt(null);
    if (barText == null) return set(typeKey(typed || (k === 'del' ? was : ''), k));
    const next = typeKey(barText, k);
    setBarText(next);
    const n = Number(next);
    if (n > 0) change(n);
    else if (isMachine) change(undefined);
  };
  const save = () => {
    // What was lifted without help says nothing about help, and the owner's past nothing about a friend.
    const most = personOf(l) || (both && help !== !!e.helped) ? null : heaviest(i.ex);
    if (kg && !doubt && looksWrong(e.load, load, most)) return setDoubt({ most });
    if (both && help !== !!e.helped) {
      back();
      swap(i.id, other);
      return update(() => setWeight(current(l)!, l.set, load));
    }
    update(() => {
      if (kg) setWeight(i, l.set, load, held);
      else setReps(i, l.set, Math.round(v));
    });
    if (isBar && !barsIn(g, e).some(b => b.kg === held)) edit(g.id, 'bar', newId(), { part: barKind(e), kg: held! });
    if (isMachine) edit(g.id, 'empty', machine(e), held ?? null);
    back();
  };
  typeOn.current = o => {
    if (o.ctrlKey || o.metaKey || o.altKey) return;
    const on = document.activeElement;
    const k = o.key === 'Backspace' ? 'del' : o.key === ',' ? '.' : o.key;
    if (/^\d$/.test(k) || k === 'del' || (k === '.' && kg)) press(k);
    // On a key that was clicked Enter would type it once more. Every other button keeps its own Enter.
    else if (k !== 'Enter' || !ok || (on?.matches('button, input') && !on.closest('.keys'))) return;
    else if (!o.repeat) save();
    o.preventDefault();
  };
  const shown = (x: string) => x.replace('.', num(1.5)[1]!);
  const word = both ? t(help ? 'unit.help' : 'unit.extra') : kg ? unit(e, mode) : t(e.timed ? 'seconds' : 'reps');
  return (
    <Sheet title={facts(t(kg ? 'weight' : e.timed ? 'seconds_title' : 'reps_title'), S.live?.together && nameAt(l))}>
      <button
        type="button"
        class={`typed ${typed ? '' : 'old'} ${barText == null ? '' : 'idle'}`}
        aria-pressed={barText == null}
        onClick={() => setBarText(null)}
      >
        <output>{shown(text) || '0'}</output>
        <span>{word}</span>
      </button>
      {kg && (isBar || isMachine) && (
        <p class={`sum ${text && !ok ? 'warn-text' : ''}`}>
          {ok ? sum(load, e.load, held) : isBar ? t('sum.bar_only', { bar: held! }) : '\u00a0'}
        </p>
      )}
      {both && (
        <div class="chips bar-pick" role="group" aria-label={t('weight')}>
          {[true, false].map(v => (
            <button type="button" key={String(v)} aria-pressed={help === v} onClick={() => setHelp(v)}>
              {t(v ? 'keypad.help' : 'keypad.extra')}
            </button>
          ))}
        </div>
      )}
      {isBar && (
        <div class="chips bar-pick" role="group" aria-label={t('bar')}>
          {barsIn(g, e).map(b => (
            <button
              type="button"
              key={b.id}
              aria-pressed={barText == null && b.kg === held}
              onClick={() => {
                setBarText(null);
                change(b.kg);
              }}
            >
              {b.part === 'barbell' ? t('bar.plain', { kg: b.kg }) : `${partName(b.part)} ${num(b.kg)}`}
            </button>
          ))}
          <button type="button" aria-pressed={barText != null} onClick={() => setBarText(barText ?? '')}>
            {barText == null ? t('bar.other') : t('bar.typing', { kg: shown(barText) || '?' })}
          </button>
        </div>
      )}
      {isMachine && (
        <div class="chips bar-pick">
          <button type="button" aria-pressed={barText != null} onClick={() => setBarText(barText == null ? '' : null)}>
            {t('machine.empty', { kg: barText == null ? (bar == null ? '?' : num(bar)) : shown(barText) || '?' })}
          </button>
        </div>
      )}
      <div class="keys">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', kg ? '.' : '', '0', 'del'].map((k, n) =>
          k ? (
            <button type="button" key={n} aria-label={k === 'del' ? t('delete') : shown(k)} onClick={() => press(k)}>
              {k === 'del' ? '⌫' : shown(k)}
            </button>
          ) : (
            <span key={n} />
          ),
        )}
      </div>
      {doubt && (
        <p class="warn" role="status">
          {t(doubt.most ? 'keypad.far' : 'keypad.much', { most: weightText(i.ex, doubt.most, held) })}
        </p>
      )}
      <button type="button" class="btn main" disabled={!ok} onClick={save}>
        {doubt ? t('keypad.keep') : t('set')}
      </button>
    </Sheet>
  );
}

/** Weight and reps from and to. Tells the new target after every change; undefined when all is empty. */
export function TargetFields({
  ex,
  was,
  bar,
  onChange,
}: {
  ex: string;
  was: Target | undefined;
  bar?: number | undefined;
  onChange: (g: Target | undefined) => void;
}) {
  const e = exercise(ex);
  const mode = S.settings.weight;
  const show = (g: [number, number] | undefined, weight: boolean) =>
    g ? g.map(k => num(weight ? toShown(k, e.load, mode, bar) : k)) : ['', ''];
  const [v, set] = useState([...show(was?.kg, true), ...show(was?.n, false)]);
  const weighs = e.load !== 'band' && !weightless(e);
  const pair = (a: string, b: string): [number, number] | undefined => {
    const n = [a || b, b || a].map(x => Number(x.replace(',', '.')));
    return (a || b) && n.every(Number.isFinite) ? [Math.min(...n), Math.max(...n)] : undefined;
  };
  const type = (k: number, text: string) => {
    const now = v.with(k, text);
    set(now);
    const kg = weighs ? pair(now[0]!, now[1]!) : undefined;
    const n = pair(now[2]!, now[3]!);
    onChange(
      kg || n
        ? {
            ...(kg ? { kg: [fromShown(kg[0], e.load, mode, bar), fromShown(kg[1], e.load, mode, bar)] } : {}),
            ...(n ? { n } : {}),
          }
        : undefined,
    );
  };
  const row = (k: number, name: string) => (
    <div class="field">
      <span>{name}</span>
      <div class="range">
        <input
          type="text"
          inputMode="decimal"
          value={v[k]!}
          aria-label={t('target.from', { what: name })}
          placeholder={t('any')}
          onInput={o => type(k, o.currentTarget.value)}
        />
        <span>{t('to')}</span>
        <input
          type="text"
          inputMode="decimal"
          value={v[k + 1]!}
          aria-label={t('target.to', { what: name })}
          placeholder={t('any')}
          onInput={o => type(k + 1, o.currentTarget.value)}
        />
      </div>
    </div>
  );
  return (
    <>
      {weighs && row(0, t('target.weight', { unit: unit(e, mode) }))}
      {row(2, t(e.timed ? 'seconds_title' : e.sides ? 'target.reps_each_side' : 'reps_title'))}
    </>
  );
}
export function TargetSheet() {
  const l = desk();
  const i = l && current(l);
  const [target, set] = useState(i?.target);
  if (!i) return null;
  const said = i.coach ? '' : saidIn(l.workout.template, i.ex, S.live?.said);
  const save = () => {
    update(() => retarget(l, i, target));
    back();
  };
  return (
    <Sheet title={t('target')}>
      {i.coach && <p>{t('coach.says', { text: i.coach })}</p>}
      {said && <p class="said">{t('said', { text: said })}</p>}
      <TargetFields ex={i.ex} was={i.target} bar={i.sets[0]?.bar} onChange={set} />
      <button type="button" class="btn main" onClick={save}>
        {t('save')}
      </button>
    </Sheet>
  );
}
/** What the display of the machine says after a set. Both numbers may stay empty. */
export function DisplaySheet({ set }: { set: number }) {
  const l = desk();
  const i = l && current(l);
  const s = i?.sets[set];
  const [m, setM] = useState(String(s?.m ?? ''));
  const [kcal, setKcal] = useState(String(s?.kcal ?? ''));
  if (!s) return null;
  const save = () => {
    update(() => setDisplay(s, { m: Number(m), kcal: Number(kcal) }));
    back();
  };
  const field = (name: string, value: string, change: (v: string) => void, most: number) => (
    <label class="field">
      <span>{name}</span>
      <input
        type="text"
        inputMode="numeric"
        maxLength={String(most).length}
        value={value}
        onInput={o => {
          o.currentTarget.value = o.currentTarget.value.replace(/\D/g, '');
          change(o.currentTarget.value);
        }}
      />
    </label>
  );
  return (
    <Sheet title={t('display.title')}>
      <form
        class="stack"
        onSubmit={o => {
          o.preventDefault();
          save();
        }}
      >
        {field(t('display.metres'), m, setM, FURTHEST.m)}
        {field(t('display.kcal'), kcal, setKcal, FURTHEST.kcal)}
        <button type="submit" class="btn main">
          {t('save')}
        </button>
      </form>
    </Sheet>
  );
}
/** Makes a template out of a finished workout. */
export function NameSheet({ id }: { id: string }) {
  const w = S.mine.find(o => o.id === id);
  const taken = S.templates.some(o => o.name === w?.name);
  const [text, set] = useState(w ? (taken ? t('template.second', { name: w.name }) : w.name) : '');
  if (!w) return null;
  const save = () => {
    templateFrom(w, text.trim());
    back();
  };
  return (
    <Sheet title={t('template.save_as')}>
      <input type="text" value={text} aria-label={t('name')} onInput={e => set(e.currentTarget.value)} />
      <button type="button" class="btn main" disabled={!text.trim()} onClick={save}>
        {t('save')}
      </button>
    </Sheet>
  );
}
