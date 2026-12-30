// The first minute with Svalo: one made-up set, from its weight to the body and to the next time. Offered on Home, and under Help for later.
import { useState } from 'preact/hooks';
import { Bars, Figure } from '../body/Figure';
import { motionOf } from '../body/motion';
import { exercise } from '../exercises/exercises';
import { num, t } from '../i18n/i18n';
import { nameOf, plainName } from '../i18n/names';
import { back, go, replace } from '../shared/nav';
import { gymNow, S, say } from '../shared/store';
import { Bar, Icon, Seg, Stepper } from '../shared/ui';
import { also, effortColour, LEFT, leftText, unit } from '../shared/words';
import { countsWords, FIRST, offered, seen, TRY, whatItDid } from './try';
import { nextWeight, toShown } from './weight';

/** First on Home for somebody new. The question about the body weight comes after it. */
export function TryCard() {
  if (!offered()) return null;
  const later = () => {
    seen();
    say(t('try.where', { you: t('tab.you'), help: t('help') }));
  };
  const open = () => {
    seen();
    go({ at: 'try' });
  };
  return (
    <section class="question">
      <h2>{t('try.title')}</h2>
      <p>{t('try.what')}</p>
      <div class="pair">
        <button type="button" class="btn" onClick={later}>
          {t('weigh.later')}
        </button>
        <button type="button" class="btn main" onClick={open}>
          {t('try.start')}
        </button>
      </div>
    </section>
  );
}
/** The answer "4 or more" is kept as 5, as in a real set. */
const LEFTS = LEFT.map((text, k): [number, string] => [k === 4 ? 5 : k, text]);
const MOST = 6;
const REPS = 30;

/** The same steps as in a workout, but nothing here reaches the person's own data. */
export function TryScreen() {
  const [set, change] = useState(FIRST);
  const [done, tick] = useState(false);
  const [rir, answer] = useState<number | null>(null);
  const [times, repeat] = useState(1);
  const [muscle, pick] = useState<string | null>(null);
  const e = exercise(TRY);
  const mode = S.settings.weight;
  const kg = (up: boolean) => change({ ...set, kg: nextWeight(e, set.kg, up, set.bar) });
  const reps = (by: number) => change({ ...set, n: Math.min(REPS, Math.max(1, set.n + by)) });
  const did = rir == null ? null : whatItDid({ ...set, rir }, times);
  return (
    <div class="screen try">
      <Bar close title={t('try.title')} sub={t('try.step', { n: did ? 3 : done ? 2 : 1 })} />
      <div class="stage">
        {did ? (
          <Figure
            key="did"
            effort={did.colours}
            spots={[]}
            worked
            selected={muscle}
            onTap={m => pick(m === muscle ? null : m)}
            label={t('body.map')}
          />
        ) : (
          <Figure key="lift" effort={e.muscles} motion={motionOf(e)?.play} label={t('exercise.picture', { what: nameOf(TRY) })} />
        )}
      </div>
      <main class="scroll pad" key={did ? 'did' : 'lift'}>
        {did ? (
          <>
            <div class="split-row">
              <h2>{t('try.sets')}</h2>
              <Stepper
                text={num(times)}
                less={t('try.less')}
                more={t('try.more')}
                noLess={times < 2}
                onLess={() => repeat(times - 1)}
                onMore={() => repeat(Math.min(MOST, times + 1))}
              />
            </div>
            <div class="split-row left-row">
              <h2>{t('ask.short')}</h2>
              <Seg label={t('ask.question')} value={rir!} options={LEFTS} onPick={answer} />
            </div>
            <section>
              <h2>{t('body.unit')}</h2>
              <Bars
                sets={did.sets}
                colours={did.colours}
                limit={3}
                selected={muscle}
                onPick={m => pick(m === muscle ? null : m)}
              />
              <p class="dim">{countsWords({ ...set, rir: rir! })}</p>
            </section>
            {did.next && (
              <section>
                <h2>{t('try.next')}</h2>
                <p>
                  <b>{did.next[0]}</b> {did.next[1]}
                </p>
              </section>
            )}
          </>
        ) : (
          <>
            <h2>{t('try.set')}</h2>
            <ol class="sets">
              <li class="on">
                <div class="set-head">
                  <b>{plainName(TRY)}</b>
                  <span class="grow" />
                  <button
                    type="button"
                    role="checkbox"
                    class="set-box"
                    aria-checked={done}
                    aria-label={`${t('set_no', { n: 1 })}, ${t('done_already')}`}
                    onClick={() => tick(!done)}
                  >
                    <i class={done ? 'tick done' : 'tick open'}>{done && <Icon name="check" />}</i>
                  </button>
                </div>
                <div class="editor">
                  <Dial
                    value={num(toShown(set.kg!, e.load, mode, set.bar))}
                    unit={[unit(e, mode), also(TRY, set.kg!, set.bar)]}
                    less={t('editor.less')}
                    more={t('editor.more')}
                    move={kg}
                  />
                  <Dial
                    value={num(set.n)}
                    unit={[t('reps'), '']}
                    less={t('editor.fewer_reps')}
                    more={t('editor.more_reps')}
                    move={up => reps(up ? 1 : -1)}
                  />
                </div>
              </li>
            </ol>
          </>
        )}
      </main>
      <div class="dock">
        {did ? (
          <Ways />
        ) : done ? (
          <div class="ask" role="group" aria-label={t('ask.question')}>
            <p>
              <b>{t('ask.question')}</b>
            </p>
            <div class="answers">
              {LEFTS.map(([v, text], k) => (
                <button type="button" key={text} aria-label={leftText(v)} onClick={() => answer(v)}>
                  <i style={{ background: effortColour(k) }} />
                  {text}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <button type="button" class="btn main" onClick={() => tick(true)}>
            {t('done')}
          </button>
        )}
      </div>
    </div>
  );
}
const Dial = ({
  value,
  unit: [of, more],
  less,
  more: moreOf,
  move,
}: {
  value: string;
  unit: [string, string];
  less: string;
  more: string;
  move: (up: boolean) => void;
}) => (
  <div class="dial">
    <span class="value">{value}</span>
    <span class="unit">
      {of}
      <br />
      {more || '\u00a0'}
    </span>
    <div class="pm">
      <button type="button" aria-label={less} onClick={() => move(false)}>
        <Icon name="minus" />
      </button>
      <button type="button" aria-label={moreOf} onClick={() => move(true)}>
        <Icon name="plus" />
      </button>
    </div>
  </div>
);
/** Where a real one begins: the gym first, then a template. Who has trained already only looked at it again. */
function Ways() {
  if (S.mine.length || S.live)
    return (
      <button type="button" class="btn main" onClick={back}>
        {t('close')}
      </button>
    );
  const gym = !!gymNow().name;
  return (
    <div class="split first-wide">
      <button type="button" class="btn main" onClick={() => replace({ at: gym ? 'ready' : 'gyms' })}>
        {t(gym ? 'ready' : 'gyms.title')}
      </button>
      <button type="button" class="btn main quiet" onClick={back}>
        {t('close')}
      </button>
    </div>
  );
}
