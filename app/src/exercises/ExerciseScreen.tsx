import { useState } from 'preact/hooks';
import { Figure, lookedAt, MuscleUse } from '../body/Figure';
import { useHeight } from '../body/framing';
import { type Motion, motionOf, negativesOf } from '../body/motion';
import { takeShot } from '../feedback/seen';
import { missing, substitutes, unsaid } from '../gym/gym';
import { day, facts, languageNow, list, num, t } from '../i18n/i18n';
import { englishName, gymName, muscleName, muscleUse, nameOf, partName, plainName, versionName } from '../i18n/names';
import { go } from '../shared/nav';
import { favourite, gymNow, here, isFavourite, logged, noteOf, S } from '../shared/store';
import { Bar, IconButton, Seg, Sheet } from '../shared/ui';
import { setsText } from '../shared/words';
import { Blocks } from '../workout/Blocks';
import { hintFor } from '../workout/defaults';
import { advised, hasWays } from '../workout/easier';
import { PathLine } from '../workout/PathScreen';
import { comparedWith } from './compared';
import { exercise } from './exercises';
import { HALVES, halvesOf, paintHalves } from './halves';
import { howDown, howTo, stepsFrom } from './howto';
import { mineOf } from './made';
import { readyMove } from './moves';
import { JoinedHere, OwnLines } from './OwnScreen';
import { kindOf, ORDER, originOf, originsOf, sourceOf } from './origins';
import { Practice } from './Practice';
import { Progress } from './Progress';
import { LargeButton } from './VariantSheet';
import { baseId } from './versions';

const FROM_BEHIND = ['lats', 'upper_back', 'hamstrings', 'glutes', 'calves', 'shoulders_rear', 'triceps'];

/** With `down` it opens at the negatives, as in a set that is one. */
export function ExerciseScreen({ ex, down }: { ex: string; down?: boolean | undefined }) {
  const id = baseId(ex);
  const e = exercise(ex);
  const [sel, pick] = useState<string | null>(null);
  const miss = missing(e, here());
  const open = miss.length ? [] : unsaid(e, gymNow()).filter(id => id !== 'band' || !S.settings.myBands);
  const sub = miss.length ? substitutes(e, here())[0] : undefined;
  const motion =
    motionOf(e) ?? (__WORKSHOP__ && e.own && readyMove(e.id) ? { play: [e.id] as Motion, drawn: 'exact' as const } : undefined);
  const lowering = negativesOf(e);
  const [slow, setSlow] = useState(!!down);
  const shown = slow && lowering ? lowering : motion?.play;
  // One height for both ways, so that the switch below stays under the finger.
  const box = useHeight(motion?.play);
  const how = slow && lowering ? howDown(ex) : howTo(ex);
  const times = logged().filter(w => w.items.some(i => baseId(i.ex) === id));
  const parts = halvesOf(ex);
  const does = (m: string) => {
    const share = parts[m] ?? e.muscles[m] ?? 0;
    return t(share >= 0.7 ? 'exercise.main_muscle' : share >= 0.3 ? 'exercise.helping_muscle' : 'exercise.hardly');
  };
  const muscles = Object.entries(e.muscles).sort((a, b) => b[1] - a[1]);
  const main = muscles.filter(([, v]) => v >= 0.7);
  const help = muscles.filter(([, v]) => v >= 0.3 && v < 0.7);
  const names = (l: [string, number][]) => (
    <span class="muscles">
      {l.map(([m]) => (
        <button type="button" key={m} aria-pressed={sel === m} onClick={() => pick(sel === m ? null : m)}>
          {muscleName(m)}
        </button>
      ))}
    </span>
  );
  const needs = e.needs.length ? list(e.needs.map(g => partName(g[0]!))) : t('exercise.no_equipment');
  const hint = hintFor(id);
  const best = advised(ex);
  const about = facts(e.own && t('own'), englishName(ex), versionName(ex), needs);
  /** Somebody else's, seen in a template that came by link or belongs to a client. */
  const foreign = !!e.own && !mineOf(e.id);
  return (
    <div class="screen">
      <Bar title={plainName(id)} sub={about}>
        {!foreign && (
          <IconButton
            icon="star"
            fill={isFavourite(id)}
            pressed={isFavourite(id)}
            label={t('favourite')}
            onClick={() => favourite(id)}
          />
        )}
      </Bar>
      <main class="scroll">
        <div class="stage short" ref={box}>
          <Figure
            effort={{ ...e.muscles, ...paintHalves(ex) }}
            motion={shown}
            selected={sel}
            onTap={m => pick(sel === m ? null : m)}
            caption={does}
            label={t('exercise.picture', { what: nameOf(ex) })}
            back={FROM_BEHIND.includes(main[0]?.[0] ?? '')}
          />
          {motion && <LargeButton onClick={() => go({ at: 'large', ex, down: slow })} />}
        </div>
        <div class="pad">
          {lowering && (
            <Seg
              label={t('exercise.picture_of')}
              value={slow ? 'down' : 'both'}
              options={[
                ['both', t('exercise.both_ways')],
                ['down', t('negatives.name')],
              ]}
              onPick={v => setSlow(v === 'down')}
            />
          )}
          <Practice ex={ex} />
          <MuscleUse of={sel} />
          {HALVES.filter(h => h.of === sel && parts[h.id] === 0).map(h => (
            <p class="dim" key={h.id}>
              {t('exercise.leaves_out', { part: muscleName(h.id) })}
            </p>
          ))}
          {motion && shown === motion.play && motion.drawn !== 'exact' && (
            <p class="dim">{t(`exercise.drawn_${motion.drawn}`)}</p>
          )}
          {miss.length > 0 && (
            <p class="warn">
              {facts(
                t('missing', { parts: list(miss.map(partName)) }),
                sub && t('exercise.closest', { what: nameOf(sub.id) }),
                sub?.practice && t('practice'),
              )}
            </p>
          )}
          {open.length > 0 && <p class="dim">{t('gym.unsaid', { gym: gymName(gymNow()), parts: list(open.map(partName)) })}</p>}
          <dl class="facts">
            {main.length > 0 && (
              <>
                <dt>{t('exercise.main')}</dt>
                <dd>{names(main)}</dd>
              </>
            )}
            {help.length > 0 && (
              <>
                <dt>{t('exercise.helping')}</dt>
                <dd>{names(help)}</dd>
              </>
            )}
          </dl>
          {e.own ? (
            <OwnLines o={e.own} />
          ) : (
            <>
              {e.light && <p class="dim">{t('exercise.light')}</p>}
              {!motion && <p class="dim">{t('exercise.not_animated')}</p>}
              <JoinedHere id={id} />
            </>
          )}
          {hint && <p data-app>{cs(hint.note, hint.note_cs)}</p>}
          {e.own?.note && (
            <>
              <h3>{t('exercise.how')}</h3>
              <p class="note" data-own>
                {e.own.note}
              </p>
            </>
          )}
          {how && (
            <>
              <h3>{t('exercise.how')}</h3>
              <ol class="cues" data-app>
                {how.steps.map(c => (
                  <li key={c}>{c}</li>
                ))}
              </ol>
            </>
          )}
          {best && (
            <>
              <button type="button" class="link" onClick={() => go({ at: 'exercise', ex: best.ex })}>
                {nameOf(best.ex)}
              </button>
              <p class="dim">{t(best.why)}</p>
            </>
          )}
          {hasWays(ex) && (
            <button type="button" class="link" onClick={() => go({ at: 'variant', ex })}>
              {t('variant.all')}
            </button>
          )}
          <PathLine ex={ex} />
          {!foreign && (
            <>
              <h3>{t('note')}</h3>
              <button type="button" class="note" data-own onClick={() => go({ at: 'note', ex })}>
                {noteOf(id) ?? t('note.empty')}
              </button>
            </>
          )}
          <h3>{t('exercise.history')}</h3>
          {times.length ? (
            <>
              <Progress ex={ex} />
              <ul class="plain">
                {times.slice(0, 8).map(w => (
                  <li key={w.id}>
                    <button type="button" onClick={() => go({ at: 'past', id: w.id })}>
                      <span class="with-blocks">
                        <b>{day(w.start)}</b>
                        {w.items
                          .filter(i => baseId(i.ex) === id)
                          .map(i => (
                            <Blocks key={i.id} item={i} w={w} />
                          ))}
                      </span>
                      {w.items
                        .filter(i => baseId(i.ex) === id)
                        .map(i => (
                          <span key={i.id}>{versionName(i.ex) ? `${versionName(i.ex)}: ${setsText(i)}` : setsText(i)}</span>
                        ))}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p class="dim">{t('exercise.never')}</p>
          )}
          {!e.own && (
            <div class="links ends">
              <Origin ex={ex} />
              <button
                type="button"
                class="link"
                onClick={() => {
                  takeShot();
                  go({ at: 'report', ex, ...(motion && lookedAt()) });
                }}
              >
                {t('feedback.report')}
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

const cs = <T,>(en: T, czech: T | undefined) => (languageNow() === 'cs' && czech ? czech : en);
/** The kind of evidence in the person's language. The names come with the data; until then the app has its own word for estimates. */
const kindName = (k: (typeof ORDER)[number]) => {
  const o = kindOf(k);
  return o ? cs(o.name, o.name_cs) : t('origin.estimate');
};
/** Where the muscle values and the tip come from, for whoever asks. */
function Origin({ ex }: { ex: string }) {
  const all = Object.keys(exercise(ex).muscles).filter(m => (exercise(ex).muscles[m] ?? 0) >= 0.3);
  const first = all.sort((a, b) => ORDER.indexOf(originOf(ex, a).kind) - ORDER.indexOf(originOf(ex, b).kind))[0];
  if (!first) return null;
  return (
    <button type="button" class="link" onClick={() => go({ at: 'origin', ex, muscle: first })}>
      {t('origin.open')}
    </button>
  );
}
export function OriginSheet({ ex, muscle }: { ex: string; muscle: string }) {
  const [now, set] = useState(muscle);
  const e = exercise(ex);
  const all = Object.entries(e.muscles)
    .filter(([, v]) => v >= 0.3)
    .sort((a, b) => b[1] - a[1])
    .map(([m]) => m);
  const o = originOf(ex, now);
  const kind = kindOf(o.kind);
  const known = Object.keys(originsOf(ex)).length > 0;
  const hint = hintFor(ex);
  const movement = comparedWith(e);
  const steps = stepsFrom(ex);
  return (
    <Sheet title={t('origin.title', { what: plainName(ex) })}>
      <div class="chips" role="group" aria-label={t('origin.muscle')}>
        {all.map(m => (
          <button type="button" key={m} aria-pressed={m === now} onClick={() => set(m)}>
            {muscleName(m)}
          </button>
        ))}
      </div>
      <p class="dim">{muscleUse(now)}</p>
      <div data-app class="texts">
        <h3>
          {kindName(o.kind)}, {num(Math.round((e.muscles[now] ?? 0) * 100))} %
        </h3>
        <p>{kind ? cs(kind.says, kind.says_cs) : t('origin.estimate_says')}</p>
        {known && o.note && <p>{cs(o.note, o.note_cs)}</p>}
        {o.like && <p>{t('origin.like', { what: plainName(o.like) })}</p>}
        {(o.from ?? []).map(id => {
          const s = sourceOf(id);
          return (
            s && (
              <p key={id}>
                <a class="source" href={s.url} target="_blank" rel="noreferrer">
                  {s.text}
                </a>
                {s.via && <small>{t('origin.via', { review: s.via.split('. ')[0]! })}</small>}
              </p>
            )
          );
        })}
        {movement.length > 0 && (
          <>
            <h3>{t('origin.movement')}</h3>
            <p>{t('origin.movement_says')}</p>
            {movement.map(s => (
              <p key={s.url}>
                <a class="source" href={s.url} target="_blank" rel="noreferrer">
                  {s.text}
                </a>
              </p>
            ))}
          </>
        )}
        {steps && (
          <>
            <h3>{t('origin.steps')}</h3>
            <p>{t(`origin.steps_${steps.whose}`)}</p>
            {steps.whose !== 'ours' && (
              <p>
                <a
                  class="source"
                  href={`https://laurentwu.github.io/open-exercises-dataset/${steps.page ? `#${steps.page}` : ''}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open Exercises Dataset, CC BY 4.0
                </a>
              </p>
            )}
            {steps.whose === 'theirs' && (
              <p>
                <a class="source" href="https://github.com/PajaInzenyr/hypertrophica" target="_blank" rel="noreferrer">
                  Hypertrophica, MIT
                </a>
              </p>
            )}
          </>
        )}
        {hint && hint.sources.length > 0 && (
          <>
            <h3>{t('origin.tip')}</h3>
            <p>{cs(hint.note, hint.note_cs)}</p>
            {hint.sources.map(s => (
              <p key={s.url}>
                <a class="source" href={s.url} target="_blank" rel="noreferrer">
                  {s.text}
                </a>
              </p>
            ))}
          </>
        )}
      </div>
    </Sheet>
  );
}
