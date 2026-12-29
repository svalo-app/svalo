// Making and changing an exercise of one's own, joining it to one of ours, and asking for its movement.

import { useState } from 'preact/hooks';
import { receivers } from '../feedback/makers';
import { sendQuietly, stillHere, write } from '../feedback/outbox';
import { WhoReads } from '../feedback/ShowsName';
import { missing, PARTS } from '../gym/gym';
import { list, num, t } from '../i18n/i18n';
import { groupName, gymName, muscleName, nameOf, partName, regionName } from '../i18n/names';
import { cut } from '../library/link';
import { back, close, go, routes } from '../shared/nav';
import { chosenGym, gymNow, here, S, say, update } from '../shared/store';
import { Bar, Icon, Sheet, Switch } from '../shared/ui';
import { onNewPerson } from '../sync/account';
import { useBusy } from '../sync/waits';
import { ExerciseList } from './ExerciseList';
import { type Exercise, exercise, OFFERED, offered, REGIONS } from './exercises';
import { InEnglish } from './InEnglish';
import { alike, arrived, change, inWorkouts, join, mineOf, part, removeOwn } from './made';
import { checkAgain, dropMove, makeMove, verdictOn } from './moves';
import { HELPS, LOADS, MAIN, MOST_OWN, newOwnId, type OwnExercise } from './own';
import { find } from './search';
import { baseId } from './versions';

const GROUPS = [...new Set(PARTS.map(p => p.group))];
/** A new one that is not saved yet. It is still there when somebody left the form for a moment. */
let begun: OwnExercise | null = null;
onNewPerson(() => {
  begun = null;
});
const fresh = (name: string): OwnExercise => ({ id: newOwnId(), name, load: 'single', needs: [], muscles: {} });

/** How strongly it works, in the words of the form. */
const level = (v: number | undefined) => (!v ? 'none' : v >= 0.7 ? 'main' : v >= 0.3 ? 'helps' : 'little');
/** What our list knows of the similar one, as the start. Its versions, steps and movement stay with it. */
const from = (e: Exercise, o: OwnExercise, fixed: boolean): OwnExercise => {
  const { timed: _t, sides: _s, lifts: _l, ...rest } = o;
  return {
    ...rest,
    ...(e.own ? {} : { like: e.id }),
    needs: structuredClone(e.own?.needs ?? e.needs).slice(0, MOST_OWN.groups),
    muscles: { ...e.muscles },
    ...(fixed ? flags(o) : { load: e.load, ...flags({ ...e, lifts: e.lifts && !e.helped && !e.aided }) }),
  };
};
const flags = (e: { timed?: boolean | undefined; sides?: boolean | undefined; lifts?: boolean | undefined }) => ({
  ...(e.timed ? { timed: true } : {}),
  ...(e.sides ? { sides: true } : {}),
  ...(e.lifts ? { lifts: true } : {}),
});

export function OwnScreen({ id, name = '' }: { id?: string | undefined; name?: string | undefined }) {
  const old = S.own.find(o => o.id === id);
  const [o, put] = useState<OwnExercise>(() => {
    if (old) return structuredClone(old);
    return begun ? { ...begun, name: cut(name, MOST_OWN.name) || begun.name } : fresh(cut(name, MOST_OWN.name));
  });
  const set = (next: OwnExercise) => {
    if (!old) begun = next;
    put(next);
  };
  // Sets that are logged already would mean something else with another kind of weight.
  const fixed = !!old && inWorkouts(old.id);
  const all = offered().filter(e => e.id !== o.id);
  const near = !old && o.name.trim().length > 2 ? closest(o.name, all) : [];
  const named = cut(o.name, MOST_OWN.name);
  const save = () => {
    const other = cut(o.other?.name ?? '', MOST_OWN.other);
    const note = cut(o.note ?? '', MOST_OWN.note);
    const { other: _o, note: _n, lifts, from: sender, ...rest } = o;
    // Muscles somebody changed here are not the sender's estimate any more.
    const theirs = sender && JSON.stringify(old?.muscles) === JSON.stringify(o.muscles);
    const ready: OwnExercise = {
      ...rest,
      name: named,
      ...(theirs ? { from: sender } : {}),
      ...(lifts && o.load === 'body' ? { lifts } : {}),
      ...(other ? { other: { name: other, gyms: o.other!.gyms } } : {}),
      ...(note ? { note } : {}),
    };
    begun = null;
    if (old) change(old.id, () => ready);
    else
      update(s => {
        s.own = [...s.own, ready];
      });
    close();
    say(t(old ? 'own.saved' : 'own.added', { name: named }));
  };
  const remove = () => {
    if (!old) return;
    // The page of an exercise that is gone would have nothing to show.
    const page = routes.at(-2);
    close(!removeOwn(old.id) && page?.at === 'exercise' && baseId(page.ex) === old.id ? 2 : 1);
    say(t('undo.removed', { what: old.name }), () =>
      update(s => {
        s.own = [...s.own.filter(q => q.id !== old.id), old];
      }),
    );
  };
  // Said before it is saved, so that nobody looks for it in vain afterwards.
  const typed = o.other?.name.trim();
  const lacks = chosenGym()
    ? [
        ...missing({ ...exercise(o.id), needs: o.needs }, here()).map(partName),
        ...(typed && !o.other!.gyms.includes(S.gymId) ? [typed] : []),
      ]
    : [];
  return (
    <div class="screen">
      <Bar close title={t(old ? 'own.edit' : 'own.new')} />
      <main class="scroll pad settings">
        <section>
          <label class="field">
            <span>{t('name')}</span>
            <input
              type="text"
              value={o.name}
              maxLength={MOST_OWN.name}
              onInput={e => set({ ...o, name: e.currentTarget.value })}
            />
          </label>
          {near.length > 0 && (
            <>
              <h3>{t('own.one_of_these')}</h3>
              <ul class="rows">
                {near.map(e => (
                  <li key={e.id}>
                    <button type="button" class="row-main" onClick={() => go({ at: 'exercise', ex: e.id })}>
                      <b>{nameOf(e.id)}</b>
                      <InEnglish ex={e.id} />
                    </button>
                    <button
                      type="button"
                      class="btn small"
                      aria-pressed={o.like === e.id}
                      aria-label={t('own.similar_to', { what: nameOf(e.id) })}
                      onClick={() => set(from(e, o, fixed))}
                    >
                      {o.like === e.id && <Icon name="check" />}
                      {t('own.similar')}
                    </button>
                  </li>
                ))}
              </ul>
              <p class="dim">{t('own.similar_how')}</p>
            </>
          )}
        </section>
        <section>
          <h2>{t('own.weight')}</h2>
          <div class="chips" role="group" aria-label={t('own.weight')}>
            {LOADS.map(l => (
              <button type="button" key={l} aria-pressed={o.load === l} disabled={fixed} onClick={() => set({ ...o, load: l })}>
                {t(`own.load_${l}`)}
              </button>
            ))}
          </div>
          {fixed ? (
            <p class="dim">{t('own.fixed')}</p>
          ) : (
            <>
              {o.load === 'body' && <Switch label={t('own.lifts')} on={!!o.lifts} set={lifts => set({ ...o, lifts })} />}
              <Switch label={t('own.sides')} on={!!o.sides} set={sides => set({ ...o, sides })} />
              <Switch label={t('own.timed')} on={!!o.timed} set={timed => set({ ...o, timed })} />
            </>
          )}
        </section>
        <section>
          <h2>{t('own.muscles')}</h2>
          <p class="dim">{t(Object.keys(o.muscles).length ? 'own.muscles_how' : 'own.muscles_none')}</p>
          <Muscles of={o.muscles} set={muscles => set({ ...o, muscles })} />
        </section>
        <section>
          <h2>{t('own.equipment')}</h2>
          <p class="dim">{needsText(o) || t('own.no_equipment')}</p>
          <Equipment of={o.needs} set={needs => set({ ...o, needs })} />
          <label class="field">
            <span>{t('own.other')}</span>
            <input
              type="text"
              value={o.other?.name ?? ''}
              maxLength={MOST_OWN.other}
              onInput={e => {
                const typed = e.currentTarget.value;
                set({ ...o, other: { name: typed, gyms: o.other?.gyms ?? (S.gymId ? [S.gymId] : []) } });
              }}
            />
          </label>
          {o.other?.name.trim() && S.gyms.length > 0 && (
            <>
              <h3>{t('own.which_gyms')}</h3>
              {S.gyms.map(g => (
                <Switch
                  own
                  key={g.id}
                  label={gymName(g)}
                  on={o.other!.gyms.includes(g.id)}
                  set={on => {
                    const gyms = o.other!.gyms.filter(k => k !== g.id);
                    set({ ...o, other: { ...o.other!, gyms: on ? [...gyms, g.id] : gyms } });
                  }}
                />
              ))}
            </>
          )}
        </section>
        <section>
          <label class="field">
            <span>{t('own.how')}</span>
            <textarea
              rows={4}
              value={o.note ?? ''}
              maxLength={MOST_OWN.note}
              onInput={e => set({ ...o, note: e.currentTarget.value })}
            />
          </label>
        </section>
        {old && !old.old && (
          <section>
            <button type="button" class="btn danger" onClick={remove}>
              {t('own.remove')}
            </button>
          </section>
        )}
      </main>
      <div class="dock">
        {lacks.length > 0 && (
          <p class="dim" role="status">
            {t('own.not_here', { gym: gymName(gymNow()), parts: list(lacks) })}
          </p>
        )}
        <button type="button" class="btn main" disabled={!named} onClick={save}>
          {t('save')}
        </button>
      </div>
    </div>
  );
}
/** Up to three that fit the typed name, the best first. Words that fit nothing are left out one by one from the end. */
function closest(name: string, all: Exercise[]): Exercise[] {
  const words = name.trim().split(/\s+/);
  const ids = all.map(e => e.id);
  for (let k = words.length; k > 0; k--) {
    const fit = [...find(words.slice(words.length - k).join(' '), ids)].sort((a, b) => b[1] - a[1]);
    if (fit.length) return fit.slice(0, 3).map(([id]) => exercise(id));
  }
  return [];
}
/** None, main, helping: each tap is the next one. Finer values from a similar exercise stay until somebody taps them. */
function Muscles({ of, set }: { of: Record<string, number>; set: (m: Record<string, number>) => void }) {
  const tap = (m: string) => {
    const { [m]: now, ...rest } = of;
    const next = level(now) === 'none' ? MAIN : level(now) === 'main' ? HELPS : 0;
    set(next ? { ...rest, [m]: next } : rest);
  };
  return (
    <>
      {REGIONS.map(r => (
        <div key={r.id}>
          <h3>{regionName(r.id)}</h3>
          <div class="chips" role="group" aria-label={regionName(r.id)}>
            {r.muscles.map(m => {
              const now = level(of[m]);
              return (
                <button type="button" key={m} class={now} aria-pressed={now !== 'none'} onClick={() => tap(m)}>
                  {muscleName(m)}
                  {now !== 'none' && <small>{t(`own.${now}`)}</small>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </>
  );
}
/** "Barbell, Bench or Box": every group once, with what may stand in for it. */
const needsText = (o: Pick<OwnExercise, 'needs' | 'other'>) =>
  list([
    ...o.needs.map(g => g.map(partName).reduce((a, b) => t('own.or', { a, b }))),
    ...(o.other?.name.trim() ? [o.other.name.trim()] : []),
  ]);
/** A tap adds a part as one that is needed. Parts that may stand in for each other come only from a similar exercise. */
function Equipment({ of, set }: { of: string[][]; set: (n: string[][]) => void }) {
  const has = (p: string) => of.some(g => g.includes(p));
  const tap = (p: string) => set(has(p) ? of.map(g => g.filter(q => q !== p)).filter(g => g.length) : [...of, [p]]);
  return (
    <div class="folds">
      {GROUPS.map(n => {
        const parts = PARTS.filter(p => p.group === n);
        const chosen = parts.filter(p => has(p.id)).length;
        return (
          <details key={n}>
            <summary>
              {groupName(n)}
              {chosen > 0 && <small>{num(chosen)}</small>}
            </summary>
            <div class="chips" role="group" aria-label={groupName(n)}>
              {parts.map(p => (
                <button
                  type="button"
                  key={p.id}
                  aria-pressed={has(p.id)}
                  disabled={!has(p.id) && of.length >= MOST_OWN.groups}
                  onClick={() => tap(p.id)}
                >
                  {partName(p.id)}
                </button>
              ))}
            </div>
          </details>
        );
      })}
    </div>
  );
}

/** On the exercise of ours: which own ones count here. */
export function JoinedHere({ id }: { id: string }) {
  return (
    <>
      {S.own
        .filter(o => o.now === id)
        .map(o => (
          <p key={o.id}>
            {t('own.counts_here', { name: o.name })}{' '}
            <button type="button" class="link" onClick={() => part(o)}>
              {t('own.separate')}
            </button>
          </p>
        ))}
    </>
  );
}
/** Under the picture of an own exercise. */
export function OwnLines({ o }: { o: OwnExercise }) {
  const mine = mineOf(o.id);
  const ours = mine && arrived(mine);
  return (
    <>
      {ours && (
        <section class="advice">
          <p>{t('own.arrived', { what: nameOf(ours.id) })}</p>
          <button type="button" class="btn" onClick={() => join(mine, ours)}>
            {t('own.join')}
          </button>
        </section>
      )}
      <p class="dim">
        {t(!Object.keys(o.muscles).length ? 'own.not_counted' : o.from || !mine ? 'own.estimate_theirs' : 'own.estimate')}
      </p>
      {o.like && !exercise(o.like).unknown && (
        <button type="button" class="link" onClick={() => go({ at: 'exercise', ex: o.like! })}>
          {t('own.see_similar', { what: nameOf(o.like) })}
        </button>
      )}
      {__WORKSHOP__ && mine && !mine.old && !mine.now && <OwnMove o={mine} />}
      {mine && (
        <div class="pair">
          <button type="button" class="btn" onClick={() => go({ at: 'own', id: o.id })}>
            {t('own.change')}
          </button>
          {mine.old ? (
            <button
              type="button"
              class="btn"
              onClick={() =>
                change(o.id, q => {
                  const { old: _, ...rest } = q;
                  return rest;
                })
              }
            >
              {t('own.use_again')}
            </button>
          ) : (
            <button type="button" class="btn" onClick={() => go({ at: 'ownAsk', id: o.id })}>
              {t(mine.asked ? 'own.ask_again' : 'own.ask')}
            </button>
          )}
        </div>
      )}
      {mine && !ours && !mine.old && (
        <button type="button" class="link" onClick={() => go({ at: 'ownJoin', id: o.id })}>
          {t('own.join_other')}
        </button>
      )}
    </>
  );
}
/** Its movement: what the check says of it, and the page where it is made. */
function OwnMove({ o }: { o: OwnExercise }) {
  const v = o.move && verdictOn(o.move);
  return (
    <>
      {v && <p class="dim">{t(typeof v === 'object' ? 'own.move_shown' : `own.move_${v}`)}</p>}
      <div class="pair">
        <button type="button" class="btn" onClick={() => makeMove(o)}>
          {t(o.move ? 'own.move_change' : 'own.move_make')}
        </button>
        {o.move && (
          <button type="button" class="btn danger" onClick={() => dropMove(o)}>
            {t('own.move_remove')}
          </button>
        )}
      </div>
      {v === 'later' && (
        <button type="button" class="link" onClick={() => checkAgain(o.move!)}>
          {t('own.move_again')}
        </button>
      )}
    </>
  );
}
/** Any of ours to join it to, for one that came under another name. */
export function OwnJoinScreen({ id }: { id: string }) {
  const [regions, setRegions] = useState<string[]>([]);
  const o = mineOf(id);
  if (!o) return null;
  return (
    <div class="screen">
      <Bar close title={t('own.join_title', { name: o.name })} />
      <main class="scroll pad">
        <p>{t('own.join_how')}</p>
        <ExerciseList
          regions={regions}
          setRegions={setRegions}
          plain
          among={OFFERED.filter(e => alike(o, e))}
          verb="load.pick_this"
          icon="check"
          onPick={ex => {
            back();
            join(o, exercise(ex));
          }}
        />
      </main>
    </div>
  );
}

/** What is asked, as text: every word of the person that is sent. The id of the exercise goes along with it. */
function askText(o: OwnExercise, words: string, video: string): string {
  const muscles = Object.entries(o.muscles)
    .sort((a, b) => b[1] - a[1])
    .map(([m, v]) => `${muscleName(m)} (${t(`own.${level(v) as 'main' | 'helps' | 'little'}`)})`);
  const kind = [t(`own.load_${o.load}`), o.lifts && t('own.lifts'), o.sides && t('own.sides'), o.timed && t('own.timed')].filter(
    Boolean,
  );
  return [
    o.name,
    `${t('own.weight')}: ${kind.join(', ')}`,
    `${t('own.equipment')}: ${needsText(o) || t('exercise.no_equipment')}`,
    `${t('own.muscles')}: ${muscles.join(', ') || t('own.unknown')}`,
    o.like && t('own.similar_to', { what: nameOf(o.like) }),
    words && `${t('own.how')}: ${words}`,
    video && `${t('own.video')}: ${video}`,
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 2000);
}
/** Asks the people behind Svalo for the movement. */
export function OwnAskSheet({ id }: { id: string }) {
  const o = mineOf(id);
  const [words, setWords] = useState(o?.note ?? '');
  const [video, setVideo] = useState('');
  const [busy, run] = useBusy();
  if (!o) return null;
  const text = askText(o, cut(words, MOST_OWN.note), cut(video, 300));
  const send = () =>
    run(async () => {
      const asked = write({ kind: 'exercise', about: 'missing', exercise: o.id, text });
      change(o.id, q => ({ ...q, asked }));
      await sendQuietly();
      back();
      say(t(stillHere(asked) ? 'feedback.kept' : 'feedback.thanks'));
    });
  return (
    <Sheet title={t('own.ask')}>
      <p>{t(receivers().includes('makers') ? 'own.ask_why_makers' : 'own.ask_why')}</p>
      <label class="field">
        <span>{t('own.how')}</span>
        <textarea rows={3} value={words} maxLength={MOST_OWN.note} onInput={e => setWords(e.currentTarget.value)} />
      </label>
      <label class="field">
        <span>{t('own.video')}</span>
        <input type="text" inputMode="url" value={video} maxLength={300} onInput={e => setVideo(e.currentTarget.value)} />
      </label>
      <h3>{t('own.sent')}</h3>
      <p class="said" data-own>
        {text}
      </p>
      <WhoReads />
      <p class="dim">{t('own.ask_who')}</p>
      <button type="button" class="btn main" disabled={busy} onClick={send}>
        {t('feedback.send')}
      </button>
    </Sheet>
  );
}
