// How the body looks: a page in the settings, and a sheet over a large body, so that each choice shows on what is looked at.
import { useLayoutEffect, useRef } from 'preact/hooks';
import { SCALES } from '../../../body-viewer/src/colors.js';
import { STYLES } from '../../../body-viewer/src/renderer.js';
import { stopsNow, TURNS, UPS, upShade, VERDICTS } from '../body/colours';
import { modelOf } from '../body/engine';
import { Figure, Legend, StrongerLegend } from '../body/Figure';
import { named, t } from '../i18n/i18n';
import { S, type Settings, say, styleNow, update } from '../shared/store';
import { Bar, Radio, Seg, Sheet, Switch } from '../shared/ui';

const set = <K extends keyof Settings>(k: K, v: Settings[K]) =>
  update(o => {
    o.settings[k] = v;
  });
const styleName = (k: string) => named('styles', k, STYLES.find(([id]) => id === k)?.[1] ?? k);

function MuscleColours() {
  const s = S.settings;
  return (
    <>
      <h2>{t('settings.colours')}</h2>
      <Radio
        ours
        label={t('settings.colours')}
        value={s.scale}
        options={Object.entries(SCALES).map(([k, c]) => ({
          id: k,
          name: named('scales', k, c.name),
          colours: `linear-gradient(90deg,${stopsNow(k).join(',')})`,
        }))}
        onPick={v => set('scale', v)}
      />
      {TURNS.includes(s.scale) && (
        <>
          <h2>{t('settings.more')}</h2>
          <Seg
            label={t('settings.more')}
            value={s.more}
            options={(['redder', 'brighter', 'theme'] as const).map(v => [v, t(`more.${v}`)])}
            onPick={v => set('more', v)}
          />
        </>
      )}
      <h2>{t('settings.up')}</h2>
      <Radio
        ours
        label={t('settings.up')}
        value={s.up}
        options={UPS.map(id => ({ id, name: t(`up.${id as 'mint'}`), colours: upShade(id) }))}
        onPick={v => set('up', v)}
      />
      <Switch label={t('settings.lower')} on={s.lower} set={v => set('lower', v)} />
      <Switch label={t('settings.legend')} on={s.legend} set={v => set('legend', v)} />
    </>
  );
}
/** The one style with drawn lines. */
const COMIC = '6';
function Choices() {
  return (
    <>
      <Seg
        label={t('settings.figure')}
        value={S.settings.figure}
        options={[
          ['male', t('figure.male')],
          ['female', t('figure.female')],
        ]}
        onPick={v => void pickFigure(v)}
      />
      <Seg
        label={t('settings.look_as')}
        value={S.settings.look}
        options={[
          ['muscle', t('look.muscle')],
          ['xray', t('look.xray')],
          ['wire', t('look.wire')],
        ]}
        onPick={v => set('look', v)}
      />
      {S.settings.look !== 'wire' && (
        <div class="chips" role="group" aria-label={t('settings.style')}>
          {STYLES.map(([k]) => (
            <button type="button" key={k} aria-pressed={styleNow() === k} onClick={() => set('style', k)}>
              {styleName(k)}
            </button>
          ))}
        </div>
      )}
      {S.settings.look !== 'wire' && styleNow() === COMIC && (
        <section>
          <h2>{t('settings.outline')}</h2>
          <Seg
            label={t('settings.outline')}
            value={S.settings.outline}
            options={[
              ['double', t('outline.double')],
              ['white', t('outline.white')],
              ['black', t('outline.black')],
            ]}
            onPick={v => set('outline', v)}
          />
        </section>
      )}
      {S.settings.look === 'muscle' && (
        <section>
          <h2>{t('settings.under')}</h2>
          <Seg
            label={t('settings.under')}
            value={S.settings.under}
            options={[
              ['window', t('under.window')],
              ['whole', t('under.whole')],
              ['stripes', t('under.stripes')],
            ]}
            onPick={v => set('under', v)}
          />
        </section>
      )}
      <MuscleColours />
    </>
  );
}
/** Fetched first, so that without a connection the old one stays. */
async function pickFigure(v: Settings['figure']) {
  try {
    await modelOf(v);
    set('figure', v);
  } catch {
    say(t('error.offline'));
  }
}
const SHOWN = {
  chest: 0.75,
  abs: 0.55,
  obliques: 0.35,
  shoulders_front: 0.9,
  shoulders_side: 0.45,
  biceps: 0.65,
  quads: 0.8,
  deep_core: 0.9,
}; // the last one works under another
/** Up twice, the same twice, and lower once, for those who want to see it. */
const { up, same, down } = VERDICTS;
const verdicts = () => ({
  chest: up,
  quads: up,
  abs: same,
  biceps: same,
  ...(S.settings.lower ? { shoulders_front: down } : {}),
});
/** What got stronger is shown as long as its own two settings were the last ones touched. */
function useStronger() {
  const { up, lower, scale, more } = S.settings;
  const last = useRef({ theirs: `${up} ${lower}`, trained: `${scale} ${more}`, stronger: false });
  const now = { theirs: `${up} ${lower}`, trained: `${scale} ${more}` };
  const { theirs, trained, stronger } = last.current;
  last.current = { ...now, stronger: theirs !== now.theirs || (stronger && trained === now.trained) };
  return last.current.stronger;
}
export function StyleScreen() {
  const stronger = useStronger();
  return (
    <div class="screen">
      <Bar title={t('settings.style')} />
      <div class="stage tried">
        <Figure near legend stronger={stronger} effort={stronger ? verdicts() : SHOWN} label={t('settings.style_preview')} />
        <div class="stage-foot">{stronger ? <StrongerLegend /> : <Legend unit={t('body.unit')} />}</div>
      </div>
      <main data-app class="scroll pad">
        <Choices />
      </main>
    </div>
  );
}
/** The same choices below a large body, which moves up to stay in sight. */
export function StyleSheet() {
  useLayoutEffect(() => {
    document.body.classList.add('styling');
    return () => document.body.classList.remove('styling');
  }, []);
  return (
    <Sheet title={t('settings.style')} low>
      <Choices />
    </Sheet>
  );
}
